import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import {
    DeploymentEnvironmentGetResultV1Schema, DeploymentReceiptGetResultV1Schema,
} from '@happier-dev/protocol/deployments/deploymentActionsV1';
import type { ActionExecutorContext } from '@happier-dev/protocol';
import { DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { PluginError } from '@happier-dev/cli-common/plugins/errors';
import { readDeploymentTargetLinkForHost } from '../readTargetLinkForHost';
import { isRestrictedDeploymentCarrierCodecV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { createAccountArtifactStore, createCredentialedAccountArtifactStore, type AccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { normalizeServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { readRequesterAccountActionContext, readRequesterAccountActionTransportContext, requesterAccountEncryptionMode } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { readRequesterDeploymentArtifactStore } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { isServerProfileHomeIdentity } from '@/server/serverProfiles';
import type { StoredCredentials } from '@/persistence';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { createInvocationSavedSecretOperationContextV1, type SavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { createCliDeploymentActionDeps } from '../createCliDeploymentActionDeps';
import { createEnvironmentDatabaseReaderAdmission, createEnvironmentDeployerArtifactStore, openEnvironmentArtifactWithCustodianFallback } from '../openEnvironmentArtifactForHost';
import { readDeploymentEnvironmentForHost } from '../readEnvironmentForHost';
import { readDeploymentReceiptForHost } from '../readReceiptForHost';
import type { DeploymentTargetRoleAdmissionHost } from './admitDeploymentTargetRoleForHost';
import type { DeploymentTargetRoleAdmissionForHost } from './admitDeploymentTargetRoleForHost';
import { selectDeploymentSourceMaterializationForHost, type AdmittedDeploymentSourceV1 } from './ownServer/exactCommitRelease';
import { resolveOwnServerDeploymentIdentityForHost } from './ownServer/paths';
import { readDeploymentSourceIntentForHost } from '../readDeploymentSourceIntentForHost';
import { configuration } from '@/configuration';
import { createConnectedServiceCredentialApi } from '@/api/client/connectedServiceCredentialApi';
import { hasInstalledRuntimeAccountCustody, isCustodianMachineAdmission } from '@/daemon/lifecycle/requesterWorkAttribution';
import { resolveQualifiedConnectedAccountAtomicV4Negotiation } from '@/api/client/qualifiedConnectedAccountApi';
import { fetchServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { createRequesterConnectedAccountPurposeBindingRuntime } from '@/daemon/connectedServices/purposeBindings/createRequesterConnectedAccountPurposeBindingRuntime';
import { join } from 'node:path';

const refuse = (code: string, phase = 'deployment.target.admission.host_read', failureCause?: unknown): never => {
    const failure = normalizeActionExecutorThrownError(Object.assign(createActionExecuteFailureError({ ok: false, errorCode: code, error: code }), { failureCause }), phase);
    throw new PluginError({ code, failureCause: failure.failureCause });
};

/** Exact read composition for direct Actions. Shared ingress never borrows daemon custody, except the narrow Q020 M1 custodian fallback to resolve Link-scoped database definitions for Link-only Guests without exposing Environment content. */
export async function createDeploymentTargetRoleAdmissionHost(context: ActionExecutorContext, config: Readonly<{
    resolveRequesterIdentity: import('../readDeploymentSourceIntentForHost').DeploymentSourceRequesterIdentityResolver;
    accountExecution?: Readonly<{
        credentials: StoredCredentials;
        serverUrl: string;
        serverId?: string;
        /** Portable Home identity admitted by the containing Account runtime. */
        serverIdentityId?: string;
        machineId?: string;
        savedSecretOperationContext?: SavedSecretOperationContextV1;
        connectedAccountPurposes?: ReturnType<typeof createRequesterConnectedAccountPurposeBindingRuntime>['purposes'];
        resolveServerFeaturesSnapshot?: () => import('@/features/serverFeaturesClient').CliServerFeaturesSnapshot | undefined;
        isCurrent(): Promise<boolean>;
    }>;
    acquireServiceExportForward?: DeploymentTargetRoleAdmissionHost['acquireServiceExportForward'];
    connectedAccountRuntimeRegistry?: Parameters<typeof createRequesterConnectedAccountPurposeBindingRuntime>[0]['reloadController'];
    executeTeamCredentialBrokerAction?: Parameters<typeof createRequesterConnectedAccountPurposeBindingRuntime>[0]['executeTeamCredentialBrokerAction'];
    readCurrentMachineId(): string | null;
}>): Promise<DeploymentTargetRoleAdmissionHost | null> {
    const authorization = context.externalActionExecutionAuthorization;
    const requester = readRequesterAccountActionTransportContext(authorization);
    const captured = config.accountExecution;
    const capturedAccountId = captured ? readAccountIdFromToken(captured.credentials.token) : null;
    const bindingAccountId = typeof authorization?.binding.accountId === 'string' && authorization.binding.accountId.length > 0
        ? authorization.binding.accountId : null;
    const bindingServerIdentityId = typeof authorization?.binding.serverIdentityId === 'string' && authorization.binding.serverIdentityId.length > 0
        ? authorization.binding.serverIdentityId : null;
    const sameAccountHttpProjection = Boolean(
        authorization
        && !context.rpcSessionAuthorization
        && authorization.requesterHttpProjection
        && captured
        && bindingAccountId !== null
        && bindingServerIdentityId !== null
        && capturedAccountId === bindingAccountId
        && typeof captured.serverIdentityId === 'string'
        && captured.serverIdentityId === bindingServerIdentityId
        && authorization.requesterHttpProjection.accountId === bindingAccountId
        && authorization.requesterHttpProjection.serverIdentityId === bindingServerIdentityId
        && typeof authorization.requesterHttpProjection.serverHttpBaseUrl === 'string'
        && authorization.requesterHttpProjection.serverHttpBaseUrl.length > 0
        && typeof captured.serverUrl === 'string'
        && captured.serverUrl.length > 0
        && normalizeServerHttpBaseUrl(authorization.requesterHttpProjection.serverHttpBaseUrl)
            === normalizeServerHttpBaseUrl(captured.serverUrl),
    );
    const sameAccountCaptured = Boolean(
        sameAccountHttpProjection
        && !context.externalActionCredential
        && !('grant' in authorization!.binding),
    );
    const tokenArtifacts = authorization ? readRequesterDeploymentArtifactStore(authorization) : null;
    const sameAccountApiToken = Boolean(
        sameAccountHttpProjection
        && authorization
        && 'credentialId' in authorization.binding
        && authorization.requesterAccountProjection?.accountId === bindingAccountId
        && tokenArtifacts !== null
        && (!context.externalActionCredential || context.externalActionCredential.accountId === bindingAccountId),
    );
    const projection = authorization?.requesterHttpProjection;
    const machineId = config.readCurrentMachineId() ?? captured?.machineId;
    // The receiving Action has opened the one-use box. Its Home projection powers
    // scoped reads; installed custody is used only for deployment content.
    const scopedRead = authorization && projection && captured
        && isRestrictedDeploymentCarrierCodecV1(authorization.binding)
        && projection.accountId === bindingAccountId && projection.serverIdentityId === bindingServerIdentityId
        && capturedAccountId === authorization.binding.custodianAccountId
        && captured.serverIdentityId === bindingServerIdentityId && machineId === authorization.binding.machineId
        && normalizeServerHttpBaseUrl(projection.serverHttpBaseUrl) === normalizeServerHttpBaseUrl(captured.serverUrl);
    if (authorization
        ? (!scopedRead && !sameAccountCaptured && !sameAccountApiToken && (!requester || !authorization.requesterAccountProjection)) || !projection
        : context.externalActionCredential || context.rpcSessionAuthorization || !captured) return null;
    const credentials = scopedRead ? captured.credentials : requester?.credentials ?? captured?.credentials;
    const serverId = projection?.serverIdentityId ?? captured?.serverIdentityId;
    const serverHttpBaseUrl = projection?.serverHttpBaseUrl ?? requester?.serverHttpBaseUrl ?? captured?.serverUrl;
    const credentialOwnerAccountId = credentials ? readAccountIdFromToken(credentials.token) : null;
    if (!credentials || !serverId || !serverHttpBaseUrl || !machineId || !credentialOwnerAccountId
        || projection && !scopedRead && projection.accountId !== credentialOwnerAccountId) return null;
    const requesterOperation = readRequesterAccountActionContext(authorization);
    const saved = authorization
        ? requesterOperation?.savedSecretOperationContext ?? (sameAccountCaptured || sameAccountApiToken ? captured?.savedSecretOperationContext : undefined)
        : captured?.savedSecretOperationContext;
    const assertCurrent = async (current: ActionExecutorContext) => {
        current.signal?.throwIfAborted();
        if (saved && (saved.credentials.token !== credentials.token || !await saved.isCurrent(current.signal))) return refuse('authorityChanged');
        if (projection && !await projection.isCurrent()) return refuse('authorityChanged');
        if (authorization?.requesterAccountProjection && !await authorization.requesterAccountProjection.isCurrent()) return refuse('authorityChanged');
        if (requester) {
            if (!await requester.isCurrent()) return refuse('authorityChanged');
        } else if (!captured || !await captured.isCurrent()) return refuse('authorityChanged');
        current.signal?.throwIfAborted();
    };
    const headers = async (current: ActionExecutorContext, actionId: string,
        request: Readonly<{ method: string; path: string; body?: unknown }>) => {
        await assertCurrent(current);
        if (projection) {
            const signed = await projection.createRequestHeaders({ ...request,
                effectActionId: actionId === DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1 ? actionId
                    : requesterOperation?.deploymentChild?.actionId ?? authorization!.binding.actionId,
                ...(current.signal ? { signal: current.signal } : {}) });
            const mode = authorization?.requesterAccountProjection?.accountEncryptionMode
                ?? projection.accountEncryptionMode
                ?? authorization?.binding.accountEncryptionMode;
            return signed ? { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                ...(mode === undefined ? {} : { [requesterAccountEncryptionMode]: mode }),
                ...signed } : null;
        }
        return { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), Authorization: `Bearer ${credentials.token}` };
    };
    const deployment = createCliDeploymentActionDeps({ serverHttpBaseUrl,
        admitAccount: async (requestedServerId, current) => {
            if (!await isServerProfileHomeIdentity(requestedServerId, serverId)) return { ok: false, errorCode: 'server_scope_mismatch', error: 'server_scope_mismatch' };
            await assertCurrent(current); return null;
        }, resolveRequestHeaders: headers,
        dispatchReceipt: async () => refuse('unsupported_action'),
    });
    const storage = deployment.deploymentAction!;
    const artifacts = scopedRead ? createAccountArtifactStore({
        serverIdentityId: serverId,
        accountContent: { accountId: credentialOwnerAccountId, encryption: credentials.encryption },
        getAccountEncryptionMode: async () => projection.accountEncryptionMode ?? 'unknown',
    }) : tokenArtifacts ?? createEnvironmentDeployerArtifactStore({ requester: credentials, installed: captured?.credentials,
        serverHttpBaseUrl, context }) ?? createCredentialedAccountArtifactStore(credentials);
    const databaseRead = createEnvironmentDatabaseReaderAdmission({ credentials: captured?.credentials, serverHttpBaseUrl, context });
    type ReadAdmission = NonNullable<Parameters<AccountArtifactStore['read']>[1]>['admitOpened'];
    const open = async (artifactId: string, current: ActionExecutorContext, admitOpened?: ReadAdmission) => runWithServerHttpBaseUrl(serverHttpBaseUrl, () => artifacts.read(artifactId, {
        signal: current.signal, prepareRecipients: false, includeSharedAudience: false,
        ...(scopedRead ? { admitOpened } : {}),
        allowHostedDeploymentRead: current.authority !== 'account_automation',
        authorizationHeaders: async request => await headers(current, authorization?.binding.actionId ?? 'deployments.environments.get', request)
            ?? refuse('action_forbidden'),
    }));
    const openMany = async (artifactIds: readonly string[], current: ActionExecutorContext) => runWithServerHttpBaseUrl(serverHttpBaseUrl, () => artifacts.readArtifactContents(artifactIds, {
        signal: current.signal,
        allowHostedDeploymentRead: current.authority !== 'account_automation',
        authorizationHeaders: async request => await headers(current, authorization?.binding.actionId ?? 'deployments.environments.get', request)
            ?? refuse('action_forbidden'),
    }));
    const openWithCustodian = (artifactId: string, current: ActionExecutorContext, admitOpened?: ReadAdmission) =>
        openEnvironmentArtifactWithCustodianFallback({
            artifactId, serverId, serverHttpBaseUrl, context: current, admitOpened,
            openAsRequester: () => open(artifactId, current, admitOpened),
            assertRequesterCurrent: () => assertCurrent(current),
            custodian: captured
                ? { credentials: captured.credentials, serverIdentityId: captured.serverIdentityId, isCurrent: captured.isCurrent }
                : undefined,
            onAuthorityChanged: () => refuse('authorityChanged'),
        });
    type EnvironmentMetadata = Extract<ReturnType<typeof DeploymentEnvironmentGetResultV1Schema.parse>, { ok: true }>;
    const readEnvironmentMetadata = async (request: Readonly<{ environmentId: string; context: ActionExecutorContext }>): Promise<EnvironmentMetadata> => {
        const raw = await storage('deployments.environments.get', { serverId, environmentId: request.environmentId }, request.context);
        if ('ok' in raw && !raw.ok && 'errorCode' in raw) return refuse(raw.errorCode, 'deployment.target.admission.environment_read', 'failureCause' in raw ? raw.failureCause : undefined);
        const result = DeploymentEnvironmentGetResultV1Schema.parse(raw);
        if (!result.ok) return refuse(result.error);
        return result;
    };
    const installationId = readInstallationIdentityIfExistsSync()?.installationId;
    const isSameCapturedAccount = Boolean(
        captured
        && capturedAccountId !== null
        && capturedAccountId === credentialOwnerAccountId
        && captured.credentials.token === credentials.token
        && typeof captured.serverIdentityId === 'string'
        && captured.serverIdentityId === serverId
        && typeof captured.serverUrl === 'string'
        && captured.serverUrl.length > 0
        && normalizeServerHttpBaseUrl(captured.serverUrl) === normalizeServerHttpBaseUrl(serverHttpBaseUrl),
    );
    let requesterPurposes: ReturnType<typeof createRequesterConnectedAccountPurposeBindingRuntime> | undefined;
    let qualifiedV4SupportPromise: Promise<ReturnType<typeof resolveQualifiedConnectedAccountAtomicV4Negotiation>> | undefined;
    const readConnectedAccountPurposes: NonNullable<DeploymentTargetRoleAdmissionHost['readConnectedAccountPurposes']> = async (retainCleanup, databaseRead) => {
        if (scopedRead) {
            const { deploymentReadAdmission, deploymentDatabaseAccess } = authorization.binding;
            if (!databaseRead || !deploymentReadAdmission || !('databaseTarget' in deploymentReadAdmission)
                || !deploymentDatabaseAccess?.summary.canRead
                || !sameStrictJsonValue(deploymentReadAdmission.databaseTarget, databaseRead)
                || !captured.connectedAccountPurposes) return null;
            await assertCurrent(context);
            return captured.connectedAccountPurposes;
        }
        if (!config.connectedAccountRuntimeRegistry) return null;
        // The installed purpose owner already carries Account custody for this
        // daemon. Use it when ingress proved the requester is that custodian.
        if (!saved && sameAccountApiToken && isSameCapturedAccount && captured?.connectedAccountPurposes
            && authorization?.binding.machineId === machineId
            && hasInstalledRuntimeAccountCustody(context.machineAdmission, authorization)) {
            await assertCurrent(context);
            return captured.connectedAccountPurposes;
        }
        let operationContext = saved;
        const binding = authorization?.binding;
        const database = binding?.deploymentReadAdmission;
        const preparation = binding?.deploymentPreparationAdmission;
        const admittedSessionPurpose = binding?.sessionActionSource && (
            binding.deploymentDatabaseAccess && database && 'databaseTarget' in database
                && database.databaseTarget.kind === 'managed_deployment'
            || binding.actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1
                && preparation?.operation === 'create' && preparation.preview !== undefined
        );
        if (!operationContext && requester && retainCleanup && admittedSessionPurpose && binding) {
            // The Session's signed transport has the same Account and Machine grant
            // used at person ingress. Capture its settings in this invocation.
            const snapshot = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => bootstrapAccountSettingsContext({
                credentials, mode: 'blocking', refresh: 'force', publication: 'invocation',
                honorAccountSettingsModeEnv: false, allowCacheFallback: false,
                expectedAccountEncryptionMode: binding.accountEncryptionMode,
                ...(context.signal ? { signal: context.signal } : {}),
            }));
            if (snapshot.source !== 'network') return null;
            context.signal?.throwIfAborted();
            let disposed = false;
            const sessionOperation = createInvocationSavedSecretOperationContextV1({ credentials, snapshot, serverHttpBaseUrl,
                machineAdmission: { actorAccountId: binding.accountId, custodianAccountId: binding.custodianAccountId,
                    role: binding.admittedMachineRole },
                isCurrent: async () => !disposed && await requester.isCurrent(),
            });
            retainCleanup({ async dispose() {
                disposed = true;
                // !disposed short-circuits requester.isCurrent() (0 HTTP) while triggering local retire() key zeroing.
                await sessionOperation.isCurrent();
            } });
            operationContext = sessionOperation;
        }
        if (!operationContext) return null;
        const admitted = operationContext;
        const allowNativeAccountCredentials = admitted.machineAdmission?.actorAccountId === credentialOwnerAccountId
            && isCustodianMachineAdmission(admitted.machineAdmission);
        if (isSameCapturedAccount && allowNativeAccountCredentials && captured?.connectedAccountPurposes) {
            await assertCurrent(context);
            return captured.connectedAccountPurposes;
        }
        if (!requesterPurposes) {
            const credentialApi = createConnectedServiceCredentialApi(credentials);
            requesterPurposes = createRequesterConnectedAccountPurposeBindingRuntime({
                operationContext: admitted, accountId: credentialOwnerAccountId, serverId, machineId,
                resolvePlatformOperationRequestHeaders: request => headers(context, authorization?.binding.actionId ?? '', request),
                reloadController: config.connectedAccountRuntimeRegistry,
                getAccountEncryptionMode: options => runWithServerHttpBaseUrl(serverHttpBaseUrl,
                    () => credentialApi.getAccountEncryptionMode(options)),
                isCurrent: async signal => await admitted.isCurrent(signal) && (!projection || await projection.isCurrent()),
                allowNativeAccountCredentials,
                ...(context.signal ? { signal: context.signal } : {}),
                resolveQualifiedConnectedAccountV4Support: async () => {
                    if (isSameCapturedAccount && captured?.resolveServerFeaturesSnapshot) {
                        const retained = captured.resolveServerFeaturesSnapshot();
                        if (retained && retained.status !== 'error') {
                            return resolveQualifiedConnectedAccountAtomicV4Negotiation(retained);
                        }
                    }
                    qualifiedV4SupportPromise ??= fetchServerFeaturesSnapshot({ serverUrl: serverHttpBaseUrl, token: credentials.token,
                        ...(context.signal ? { signal: context.signal } : {}) })
                        .then(snapshot => resolveQualifiedConnectedAccountAtomicV4Negotiation(snapshot));
                    return await qualifiedV4SupportPromise;
                },
                ...(config.executeTeamCredentialBrokerAction
                    ? { executeTeamCredentialBrokerAction: config.executeTeamCredentialBrokerAction }
                    : {}),
            });
        }
        return requesterPurposes.purposes;
    };
    return {
        serverId, machineId, credentialOwnerAccountId, credentials, serverHttpBaseUrl, readConnectedAccountPurposes,
        resolveRequesterIdentity: config.resolveRequesterIdentity,
        ...(config.acquireServiceExportForward ? { acquireServiceExportForward: config.acquireServiceExportForward } : {}),
        resolveEnvironmentApprovalScope: deployment.resolveEnvironmentApprovalScope,
        ...(installationId ? { installationId } : {}),
        assertCurrent,
        listEnvironmentInventory: (input, current) => storage(DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1, input, current),
        async readEnvironment(request) {
            let metadata: EnvironmentMetadata | undefined;
            const openedLinks = new Map<string, PromiseSettledResult<Awaited<ReturnType<typeof openWithCustodian>>['document']>>();
            const isNeededTargetLink = (
                environment: EnvironmentMetadata['environment'],
                targetLink: EnvironmentMetadata['targetLinks'][number],
            ) => {
                const dataDiscovery = Boolean(request.includeDataTargetLinkContent) && environment.controllerMachineId === machineId
                    && targetLink.role === 'data'
                    && targetLink.source.kind === 'plugin' && targetLink.deletedAtMs === undefined && targetLink.detachedAtMs === undefined;
                return targetLink.id === request.targetLinkId || dataDiscovery
                    || databaseRead?.isList === true && targetLink.id === environment.runtimeTargetLinkId;
            };
            let custodianOpenedEnvironmentContent = false;
            const detail = await readDeploymentEnvironmentForHost(request, {
                assertCurrent,
                async readMetadata(current) {
                    metadata = await readEnvironmentMetadata(current);
                    return metadata;
                },
                async open(artifactId, current) {
                    const needed = metadata
                        ? metadata.targetLinks.filter(hasDeploymentArtifactContentV1)
                            .filter(targetLink => isNeededTargetLink(metadata!.environment, targetLink))
                        : [];
                    const selected = metadata;
                    const admitOpened = selected && databaseRead?.forContent(selected.environment, selected.targetLinks);
                    const environmentRead = openWithCustodian(artifactId, current, admitOpened).then(opened => {
                        custodianOpenedEnvironmentContent = opened.custodianOpened;
                        return opened.document;
                    });
                    const linkReads = selected && databaseRead
                        ? Promise.allSettled(needed.map(link => openWithCustodian(link.contentArtifactId, current,
                            databaseRead.forContent(selected.environment, selected.targetLinks, link.id)).then(opened => opened.document)))
                        : needed.length === 0 ? Promise.resolve([])
                            : needed.length === 1 ? Promise.allSettled([open(needed[0]!.contentArtifactId, current)])
                                : openMany(needed.map(link => link.contentArtifactId), current);
                    const [environmentResult, linkResults] = await Promise.all([
                        Promise.allSettled([environmentRead]).then(([result]) => result!),
                        linkReads,
                    ]);
                    needed.forEach((targetLink, index) => {
                        openedLinks.set(targetLink.id, linkResults[index]!);
                    });
                    if (environmentResult.status === 'rejected') throw environmentResult.reason;
                    return environmentResult.value;
                },
            });
            const targetLinks = detail.targetLinks.flatMap(targetLink => {
                const settled = openedLinks.get(targetLink.id);
                if (!settled) return databaseRead?.isList && !detail.plainContent ? [] : [{ targetLink }];
                if (settled.status === 'rejected') {
                    if (databaseRead?.isList && settled.reason?.code === 'deployment_content_unavailable') return [];
                    throw settled.reason;
                }
                const content = readDeploymentTargetLinkForHost(targetLink, settled.value, context, detail.environment);
                if (!content.ok) return refuse(content.error, undefined, content.failureCause);
                return [{ targetLink, content: content.content, ...(content.savedFor ? { savedFor: content.savedFor } : {}) }];
            });
            return { environment: detail.environment, content: detail.content, targetLinks,
                ...(detail.plainContent ? { plainContent: true as const } : {}),
                ...(custodianOpenedEnvironmentContent ? { custodianOpenedEnvironmentContent: true } : {}),
                ...(detail.savedSecretRevisions === undefined ? {} : { savedSecretRevisions: detail.savedSecretRevisions }) };
        },
        readReceipt: request => readDeploymentReceiptForHost(request, {
            open: async (artifactId, current) => {
                const detail = databaseRead && await readEnvironmentMetadata(request);
                return (await openWithCustodian(artifactId, current,
                    detail && databaseRead?.forContent(detail.environment, detail.targetLinks,
                        databaseRead.isList ? detail.environment.runtimeTargetLinkId ?? undefined : undefined))).document;
            },
            assertCurrent,
            async readMetadata(current) {
                const raw = await storage('deployments.receipts.get', { serverId, environmentId: current.environmentId,
                    deploymentId: current.deploymentId }, current.context);
                if ('ok' in raw && !raw.ok && 'errorCode' in raw) return refuse(raw.errorCode, 'deployment.target.admission.receipt_read', 'failureCause' in raw ? raw.failureCause : undefined);
                const result = DeploymentReceiptGetResultV1Schema.parse(raw);
                if (!result.ok) return refuse(result.error);
                return result;
            },
        }),
    };
}

/** Consume the role owner's captured records; source acquisition alone resolves the exact checkout. */
export function createDeploymentTargetRoleSourceAdmissionForHost(admission: DeploymentTargetRoleAdmissionForHost &
    Readonly<{ receipt: NonNullable<DeploymentTargetRoleAdmissionForHost['receipt']> }>,
    host: DeploymentTargetRoleAdmissionHost, context: ActionExecutorContext) {
    const { environment, receipt } = admission;
    const controller = admission.executionEnvironment ?? receipt.deployment.acceptedExecution!.controller;
    return async (_request: import('@happier-dev/plugin-sdk').DeploymentSourceMaterializationRequestV1,
        signal?: AbortSignal): Promise<AdmittedDeploymentSourceV1> => {
        const assertCurrent = async () => { signal?.throwIfAborted(); context.signal?.throwIfAborted(); };
        if (receipt.content.sourceIntent?.kind === 'repositoryRef') {
            throw createActionExecuteFailureError({ ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' });
        }
        const source = await readDeploymentSourceIntentForHost({ request: { environment, sourceIntent: receipt.content.sourceIntent,
            context, requireWorkspace: true }, host: { credentials: host.credentials, serverId: host.serverId,
            serverHttpBaseUrl: host.serverHttpBaseUrl, machineId: controller.machineId,
            resolveRequesterIdentity: host.resolveRequesterIdentity,
            signal, assertAuthority: assertCurrent } });
        const identity = await resolveOwnServerDeploymentIdentityForHost({ happierHomeDir: configuration.happyHomeDir,
            serverId: host.serverId, environmentId: environment.environment.id });
        return { environmentId: environment.environment.id, environmentInstanceId: identity.environmentInstanceId,
            deploymentId: receipt.deployment.id, machineId: controller.machineId, installationId: controller.installationId,
            deploymentRoot: identity.deploymentRoot, artifactDirectory: join(configuration.happyHomeDir, 'tmp', 'deployment-source'),
            ...(context.invocationServices?.deploymentBuildOutput ? { operationLog: true } : {}),
            ...selectDeploymentSourceMaterializationForHost(source), assertCurrent };
    };
}
