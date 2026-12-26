import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { requestHomeDomain } from '@/sync/api/home/homeServerActionTransport';
import { homeDomainFailureCode } from '@/sync/api/home/homeDomainActions';
import { AutomationDatabaseSubjectV1Schema } from '@happier-dev/protocol/automations/automationSubjectV1';
import { DeploymentTemplateDataV1Schema } from '@happier-dev/protocol/plugins/contributions/deploymentTemplates';
import { DeploymentPendingDeployStoredIntentV1Schema } from '@happier-dev/protocol/deployments/storedAppInputV1';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import type { DeploymentInventoryArtifactDelivery } from '@/sync/api/deployments/deploymentActions';
import { DATABASE_PLUGIN_ID_V1, DATABASE_TARGETS_LIST_ACTION_ID_V1,
    databaseActionLocalIdV1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { DatabaseTargetsListResultV1Schema, type DatabaseTargetsListResultV1, type DatabaseTargetsListInputV1 } from '@happier-dev/plugin-sdk/database';
import {
    readAutomationDatabaseSubjectV1,
    type AutomationDatabaseSubjectReadV1,
} from '@happier-dev/plugin-sdk/automations';
import {
    DeploymentActionFailureV1Schema, DeploymentEnvironmentAccessResultV1Schema, DeploymentEnvironmentGetResultV1Schema,
    DeploymentEnvironmentListResultV1Schema, DeploymentDataSizeResultV1Schema,
    DeploymentReceiptGetResultV1Schema, decodeDeploymentReceiptHistoryPageV1,
    DeploymentDomainListResultV1Schema, DeploymentDomainPageResultV1Schema, DeploymentDataPageResultV1Schema,
    type DeploymentDataPageSuccessV1, hasDeploymentReceiptContentV1,
} from '@happier-dev/protocol/deployments/deploymentActionsV1';
import {
    readDeploymentReceiptArtifactV1, readDeploymentTargetLinkArtifactV1,
} from '@happier-dev/deployment-protocol/v1';
import { projectDeploymentCancellationConsequenceV1, projectDeploymentReceiptCancellableV1, projectNativeDeploymentCancellationV1,
    type DeploymentReceiptDetailV1, type DeploymentReceiptHeaderV1 } from '@happier-dev/deployments/contracts/v1';
import { readDeploymentEnvironmentArtifactHeaderV1, readDeploymentEnvironmentArtifactV1, readDeploymentReceiptArtifactHeaderV1, readDeploymentDomainArtifactV1 } from '@happier-dev/deployments';
import type {
    DeploymentReadTransportV1, DeploymentReadScopeV1, DeploymentReadOptionsV1, DeploymentReadResultV1, DeploymentWorkbenchTargetReadV1,
    DeploymentDataServiceReadItemV1, DeploymentSelectedDatabaseV1,
    DeploymentCollectionReceiptV1, DeploymentObservedReceiptV1,
} from '@happier-dev/deployments';
import type { DeploymentEnvironmentCollectionV1, DeploymentEnvironmentDetailV1 } from '@happier-dev/deployments/contracts/v1';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { areServerProfileIdentifiersEquivalent, getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { captureLazyActionAccountContext, type LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { readMachineRows } from '@/sync/api/machines/machineRowsApi';
import { readDeploymentReceiptsBatch, type ReadDeploymentReceiptsBatchParams } from '@/sync/api/deployments/deploymentReceiptsBatchApi';
import type { DeploymentReceiptReadBatchItemV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { createFrontDoorUiActionExecutor } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { HappyError } from '@/utils/errors/errors';
import { resolveAuthCredentialsScopeKey } from '@/auth/storage/resolveAuthCredentialsScopeKey';
import { domainHealthObserver, environmentCollectionHealthObserver, environmentHealthObserver } from './observeEnvironmentHealth';
import { projectDeploymentReceiptHistoryPageV1, projectDeploymentReceiptUrlFactsV1, projectDeploymentReceiptSourceFactsV1,
    deploymentDataTargetOperands, readDeploymentDatabaseRuntimeNameV1, selectDeploymentRuntimeTargetLinkV1, selectDeploymentSingleDataMachineV1, isDeploymentDatabaseMoveCandidateV1 } from '@happier-dev/deployments';
import { DEPLOYMENT_DATA_SIZE_ACTION_ID_V1, DEPLOYMENT_DOMAIN_LIST_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1, DEPLOYMENT_RECEIPT_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { readDeploymentDomainServingUrlV1, selectPublicTelemetryCollectorDomainV1 } from '@happier-dev/protocol/deployments/deploymentDomainContentV1';
import { isOwnServerPreviewTargetV1, isReadyDeploymentPreviewDomainV1 } from '@happier-dev/protocol/deployments/deploymentPreviewProvenanceV1';
import type { DeploymentAppMachineAssociationV1 } from '@happier-dev/protocol/machines/enrollmentV1';
import type { DeploymentDatabaseSizeV1 } from '@happier-dev/protocol/deployments/deploymentReadsV1';
import { deploymentLiveAddressDemand, resolveDeploymentLiveAddress } from './deploymentLiveAddressFacts';
import { readDeploymentNativeServiceRoster } from './databasePresentation';
import { deploymentReadIssue } from './deploymentPresentation';
import { hasDeploymentManagedDataLink } from './deploymentRestore';
import { readPlatformResourceName } from './platformTargetLink';
import { createDeploymentTargetCatalogV1, listDeploymentTargetsFromManifestsV1, readDeploymentTargetDisplayNameV1 } from '@happier-dev/deployments';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';

const SHARED_ENVIRONMENT_FALLBACK_TITLE = 'Shared environment';

/** A Home nobody can reach right now may be asked again: the reader then keeps what the page already shows. */
function failure(code: string, retryable = deploymentReadIssue(code) === 'homeUnreachable'): Extract<DeploymentReadResultV1<never>, { ok: false }> {
    return { ok: false, failure: { code, retryable } };
}

function failureFromError(error: unknown): Extract<DeploymentReadResultV1<never>, { ok: false }> {
    if (error instanceof HappyError) return { ok: false, failure: {
        code: error.code ?? 'deployment_read_failed',
        retryable: error.canTryAgain || deploymentReadIssue(error.code) === 'homeUnreachable',
        ...(error.failureCause === undefined ? {} : { failureCause: error.failureCause }),
        ...(error.requestId === undefined ? {} : { requestId: error.requestId }),
        ...(error.effectAttempted === undefined ? {} : { effectAttempted: error.effectAttempted }),
    } };
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') return failure(error.code);
    return failure('deployment_read_failed', true);
}

export async function readDeploymentEnvironmentTelemetryRoute({ lifetime, environmentId, projectSourceId, signal }: Readonly<{
    lifetime: ServerAccountScopeLifetime;
    environmentId: string;
    projectSourceId?: string;
    signal: AbortSignal;
}>): Promise<DeploymentReadResultV1<Readonly<{
    serverId: string;
    projectSourceId: string;
    collectorMachineId: string;
}> | null>> {
    if (!lifetime.isCurrent()) return failure('action_account_scope_changed');
    const serverId = getServerProfileById(lifetime.scope.serverId)?.serverIdentityId ?? lifetime.scope.serverId;
    const result = await requestHomeDomain({ scope: lifetime.scope, path: '/v1/deployments/environments/access',
        input: { serverId, environmentIds: [environmentId], includeTelemetryRoute: true },
        schema: DeploymentEnvironmentAccessResultV1Schema, effect: 'read', signal,
        errorSchema: { safeParse: error => {
            const parsed = DeploymentActionFailureV1Schema.safeParse({ ok: false, error });
            return parsed.success ? { success: true, data: parsed.data.error } : { success: false };
        } },
    });
    if (!result.ok) {
        const { retryable, failureCause, requestId, effectAttempted } = result.failure;
        return { ok: false, failure: { code: homeDomainFailureCode(result.failure), retryable,
            failureCause, requestId, effectAttempted } };
    }
    if (!result.value.ok) return failure(result.value.error);
    const item = result.value.items.find(item => item.environmentId === environmentId);
    const route = item?.telemetryRoute;
    if (!route) return { ok: true, value: null };
    if (projectSourceId !== undefined && route.projectSourceId !== projectSourceId) return failure('invalid_response');
    return { ok: true, value: { serverId, ...route } };
}

function readEnvironmentPresentation(environment: DeploymentEnvironmentCollectionV1['items'][number]['environment'],
    artifact: Parameters<typeof readDeploymentEnvironmentArtifactV1>[1], sourceNames: ReadonlyMap<string, string>) {
    const opened = readDeploymentEnvironmentArtifactV1(environment, artifact);
    const label = opened.ok ? opened : readDeploymentEnvironmentArtifactHeaderV1(environment, artifact);
    return { opened, label, projectSourceName: sourceNames.get(environment.projectSourceId) ?? null };
}

function projectDatabaseExports(content: NonNullable<DeploymentEnvironmentDetailV1['content']>) {
    const data = content.template?.data;
    const serviceExports = content.ownServer?.serviceExports;
    if (!data?.length || !serviceExports?.length) return undefined;
    const databases = new Map(data.map(database => [database.service, database]));
    return serviceExports.flatMap(({ key, service }) => {
        const database = databases.get(service);
        return database ? [{ key, service, engine: database.engine, version: database.version }] : [];
    });
}

function projectCollectionReceipt(deployment: DeploymentReceiptHeaderV1,
    { title, steps }: Pick<DeploymentCollectionReceiptV1, 'title' | 'steps'>,
    content?: DeploymentReceiptDetailV1['content']): DeploymentCollectionReceiptV1 {
    const facts = content ? projectDeploymentReceiptSourceFactsV1(content) : null;
    if (!facts) return { ...deployment, title, steps };
    const { actor, commitSubject, source } = facts;
    return { ...deployment, title, steps, commitSubject, source, ...(actor ? { actor } : {}) };
}

type OpenedArtifactContent = Awaited<ReturnType<LazyActionAccountContext['readArtifactContent']>>;
type ReadArtifactContentResult = PromiseSettledResult<OpenedArtifactContent>;

function normalizeSettledArtifact(result: unknown): ReadArtifactContentResult {
    if (result && typeof result === 'object' && 'status' in result) {
        if (result.status === 'fulfilled' && 'value' in result) {
            return { status: 'fulfilled', value: result.value as OpenedArtifactContent };
        }
        if (result.status === 'rejected' && 'reason' in result) {
            return { status: 'rejected', reason: result.reason };
        }
    }
    return { status: 'fulfilled', value: null };
}

async function readAccountArtifactContents(
    account: LazyActionAccountContext,
    ids: readonly string[],
    options: Parameters<LazyActionAccountContext['readArtifactContents']>[1],
): Promise<ReadArtifactContentResult[]> {
    const results: readonly unknown[] = await account.readArtifactContents(ids, options);
    return results.map(normalizeSettledArtifact);
}

async function openOrReadAccountArtifactContents(
    account: LazyActionAccountContext,
    ids: readonly string[],
    inlineArtifacts: Parameters<DeploymentInventoryArtifactDelivery>[0] | undefined,
    options: Parameters<LazyActionAccountContext['readArtifactContents']>[1],
): Promise<ReadArtifactContentResult[]> {
    if (!inlineArtifacts) return readAccountArtifactContents(account, ids, options);
    const inlineById = new Map(inlineArtifacts.map(artifact => [artifact.id, artifact]));
    const uniqueIds = [...new Set(ids)];
    const inline = uniqueIds.flatMap(id => {
        const artifact = inlineById.get(id);
        return artifact ? [artifact] : [];
    });
    const missing = uniqueIds.filter(id => !inlineById.has(id));
    const [openedInline, fetchedMissing] = await Promise.all([
        inline.length ? account.openArtifactContents(inline, options) : Promise.resolve([]),
        missing.length ? readAccountArtifactContents(account, missing, options) : Promise.resolve([]),
    ]);
    const byId = new Map<string, ReadArtifactContentResult>();
    inline.forEach((artifact, index) => byId.set(artifact.id, normalizeSettledArtifact(openedInline[index])));
    missing.forEach((id, index) => {
        const result = fetchedMissing[index];
        if (result) byId.set(id, result);
    });
    return ids.map(id => byId.get(id) ?? { status: 'fulfilled', value: null });
}

async function readArtifactsByRow<T>(artifactIds: readonly (string | null)[], read: (ids: string[]) => Promise<readonly T[]>): Promise<(T | undefined)[]> {
    const ids = [...new Set(artifactIds.filter((id): id is string => id !== null))];
    const results = ids.length ? await read(ids) : [];
    const byId = new Map(ids.map((id, index) => [id, results[index]]));
    return artifactIds.map(id => id === null ? undefined : byId.get(id));
}

export type DeploymentTargetLinkChoiceV1 = Readonly<{
    targetLink: DeploymentEnvironmentDetailV1['targetLinks'][number]['targetLink'];
    title: string;
    content: NonNullable<DeploymentEnvironmentDetailV1['targetLinks'][number]['content']>;
}>;

async function openTargetLinks(account: LazyActionAccountContext,
    targetLinks: readonly DeploymentTargetLinkChoiceV1['targetLink'][], signal: AbortSignal,
    inlineArtifacts?: Parameters<DeploymentInventoryArtifactDelivery>[0]):
    Promise<DeploymentReadResultV1<DeploymentTargetLinkChoiceV1[]>> {
    const artifacts = await readArtifactsByRow(targetLinks.map(link => link.contentArtifactId),
        ids => openOrReadAccountArtifactContents(account, ids, inlineArtifacts, { signal }));
    const rows: DeploymentTargetLinkChoiceV1[] = [];
    for (const [index, targetLink] of targetLinks.entries()) {
        const artifact = artifacts[index];
        const opened = readDeploymentTargetLinkArtifactV1(targetLink, artifact?.status === 'fulfilled' ? artifact.value : null);
        if (!opened.ok) return failure(opened.error);
        rows.push({ targetLink, title: opened.title, content: opened.content });
    }
    return { ok: true, value: rows };
}

function findSelectedDataTargetLink(
    key: string,
    links: readonly DeploymentTargetLinkChoiceV1['targetLink'][],
): Readonly<{ target: DeploymentTargetLinkChoiceV1['targetLink']; detached: boolean }> | null {
    const target = links.find(link => link.id === key && link.role === 'data' && link.source.kind === 'plugin');
    if (!target) return null;
    const detached = target.state === 'detached' || target.detachedAtMs !== undefined;
    if (target.deletedAtMs !== undefined && !detached) return null;
    return { target, detached };
}

async function readSelectedDatabase(account: LazyActionAccountContext, signal: AbortSignal, key: string,
    data: Extract<DeploymentSelectedDatabaseV1, { kind: 'selfHosted' }>['data'] | undefined,
    links: readonly DeploymentTargetLinkChoiceV1['targetLink'][],
    batchedTargetLink?: Readonly<{ targetLinkId: string; artifact: ReadArtifactContentResult | undefined }>):
    Promise<DeploymentReadResultV1<DeploymentSelectedDatabaseV1 | null>> {
    if (data) return { ok: true, value: { kind: 'selfHosted', data } };
    const matched = findSelectedDataTargetLink(key, links);
    if (!matched) return { ok: true, value: null };
    const { target, detached } = matched;
    if (batchedTargetLink && batchedTargetLink.targetLinkId === target.id) {
        const opened = readDeploymentTargetLinkArtifactV1(target,
            batchedTargetLink.artifact?.status === 'fulfilled' ? batchedTargetLink.artifact.value : null);
        if (!opened.ok) return failure(opened.error);
        return { ok: true, value: { kind: detached ? 'detached' : 'managed',
            link: { targetLink: target, content: opened.content } } };
    }
    const opened = await openTargetLinks(account, [target], signal);
    if (!opened.ok) return opened;
    const link = opened.value[0];
    if (!link) return failure('deployment_content_unavailable');
    return { ok: true, value: { kind: detached ? 'detached' : 'managed', link } };
}
type EnvironmentPage = Extract<ReturnType<typeof DeploymentEnvironmentListResultV1Schema.parse>, { ok: true }>;
export type DeploymentEnvironmentNamePage = Readonly<Pick<EnvironmentPage, 'nextCursor' | 'coverage' | 'totalCount' | 'runtimeTargetLinks'> & {
    items: readonly (EnvironmentPage['items'][number] & Readonly<{ name: string }>)[];
}>;
function readEnvironmentName(environment: EnvironmentPage['items'][number],
    result: Awaited<ReturnType<LazyActionAccountContext['readArtifactHeaders']>>[number] | undefined) {
    const artifact = result?.status === 'fulfilled' ? result.value : null;
    return readDeploymentEnvironmentArtifactHeaderV1(environment,
        artifact?.isDecrypted && artifact.rawHeader && artifact.bodyVersion !== undefined ? {
            artifactId: artifact.id, header: artifact.rawHeader,
            revision: { headerVersion: artifact.headerVersion, bodyVersion: artifact.bodyVersion },
        } : null);
}

type DeploymentTargetIdentity = Readonly<{
    projectSourceId: string;
    name?: string;
    targetName?: string;
    platform?: string;
}>;
export type PublicCollectorDomainChoice = Readonly<{ domainId: string; endpoint: string }>;
export type PublicCollectorDomainPage = Readonly<{
    app: DeploymentAppMachineAssociationV1 | null;
    items: readonly PublicCollectorDomainChoice[];
    nextCursor: string | null;
}>;

export type DeploymentEnvironmentHeaderPage = Readonly<Pick<EnvironmentPage, 'items' | 'nextCursor' | 'coverage' | 'currentDeployments'>>;

type UiDeploymentReadTransport = Omit<DeploymentReadTransportV1, 'readEnvironment'> & Readonly<{
    listEnvironmentHeaders: (scope: DeploymentReadScopeV1,
        query: Omit<Parameters<DeploymentReadTransportV1['listEnvironments']>[1], 'includeDatabaseMoveCandidates'>,
        options: DeploymentReadOptionsV1) => Promise<DeploymentReadResultV1<DeploymentEnvironmentHeaderPage>>;
    listReceiptHeadersBatch: (scope: DeploymentReadScopeV1,
        query: Omit<ReadDeploymentReceiptsBatchParams, 'account' | 'signal'>,
        options: DeploymentReadOptionsV1) => Promise<DeploymentReadResultV1<readonly DeploymentReceiptReadBatchItemV1[]>>;
    openReceiptHeaders: (scope: DeploymentReadScopeV1,
        receipts: readonly DeploymentReceiptHeaderV1[],
        options: DeploymentReadOptionsV1) => Promise<DeploymentReadResultV1<ReturnType<typeof projectDeploymentReceiptHistoryPageV1>>>;
    listPublicCollectorDomains: (scope: DeploymentReadScopeV1, input: Readonly<{
        serverId: string;
        machineId: string;
        app?: DeploymentAppMachineAssociationV1;
        cursor?: string;
    }>, options: DeploymentReadOptionsV1) => Promise<DeploymentReadResultV1<PublicCollectorDomainPage>>;
    /** Menu pages and saved identities share private, header-only presentation. */
    readEnvironmentNames: (scope: DeploymentReadScopeV1, query: Readonly<{ cursor?: string; environmentId?: string }>,
        options: DeploymentReadOptionsV1) => Promise<DeploymentReadResultV1<DeploymentEnvironmentNamePage>>;
    readEnvironment: (scope: DeploymentReadScopeV1, environmentId: string, options: DeploymentReadOptionsV1)
        => Promise<DeploymentReadResultV1<DeploymentEnvironmentDetailV1>>;
    readEnvironmentTargetIdentity: (scope: DeploymentReadScopeV1, environmentId: string, targetLinkId: string,
        options: DeploymentReadOptionsV1) => Promise<DeploymentReadResultV1<DeploymentTargetIdentity>>;
    readTargetLinks: (scope: DeploymentReadScopeV1,
        targetLinks: readonly DeploymentTargetLinkChoiceV1['targetLink'][], options: DeploymentReadOptionsV1)
        => Promise<DeploymentReadResultV1<readonly DeploymentTargetLinkChoiceV1[]>>;
}>;

export async function readDeploymentDatabaseTargets(
    lifetime: ServerAccountScopeLifetime,
    machineId: string,
    input: DatabaseTargetsListInputV1,
    signal?: AbortSignal,
): Promise<DatabaseTargetsListResultV1> {
    const execute = createFrontDoorUiActionExecutor(undefined, {
        serverId: lifetime.scope.serverId, expectedAccountId: lifetime.scope.accountId,
    });
    const result = await execute(ACTION_INVOKE_ACTION_ID_V1, {
        action: { pluginId: DATABASE_PLUGIN_ID_V1, localId: databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1) },
        input,
    }, { signal, externalActionTarget: { kind: 'machine', machineId } });
    return DatabaseTargetsListResultV1Schema.parse(result);
}

type SharedDeploymentAccountHolder = Readonly<{
    acquire(signal: AbortSignal): Promise<LazyActionAccountContext>;
}>;

const sharedDeploymentAccountHolders = new WeakMap<ServerAccountScopeLifetime, SharedDeploymentAccountHolder>();

function raceWithAbortSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) {
        return Promise.reject(signal.reason ?? Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    }
    return new Promise<T>((resolve, reject) => {
        const onAbort = () => reject(signal.reason ?? Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        signal.addEventListener('abort', onAbort, { once: true });
        promise.then(
            value => { signal.removeEventListener('abort', onAbort); resolve(value); },
            error => { signal.removeEventListener('abort', onAbort); reject(error); },
        );
    });
}

function getSharedDeploymentAccountHolder(lifetime: ServerAccountScopeLifetime): SharedDeploymentAccountHolder {
    const existing = sharedDeploymentAccountHolders.get(lifetime);
    if (existing) return existing;
    const retireController = new AbortController();
    let settled: LazyActionAccountContext | undefined;
    let pending: Promise<LazyActionAccountContext> | undefined;
    let accountRetirement: Readonly<{ dispose(): void }> | undefined;
    let lifetimeRetirement: Readonly<{ dispose(): void }> | undefined;
    let retired = false;

    const releaseAccount = (account: LazyActionAccountContext | undefined) => {
        if (!account) return;
        if (settled === account) settled = undefined;
        accountRetirement?.dispose();
        accountRetirement = undefined;
        account.dispose();
    };

    const retire = () => {
        if (retired) return;
        retired = true;
        retireController.abort();
        sharedDeploymentAccountHolders.delete(lifetime);
        lifetimeRetirement?.dispose();
        lifetimeRetirement = undefined;
        releaseAccount(settled);
    };

    lifetimeRetirement = lifetime.onRetire(retire);

    const acquire = async (signal: AbortSignal): Promise<LazyActionAccountContext> => {
        if (retired || !lifetime.isCurrent()) {
            throw Object.assign(new Error('action_account_scope_changed'), { code: 'action_account_scope_changed' });
        }
        signal.throwIfAborted();
        if (settled) {
            if (settled.accountLifetime.isCurrent() && settled.accountId === lifetime.scope.accountId) {
                return settled;
            }
            releaseAccount(settled);
        }
        if (!pending) {
            const capture = captureLazyActionAccountContext(lifetime.scope.serverId, retireController.signal)
                .then(account => {
                    if (retired || !lifetime.isCurrent() || account.accountId !== lifetime.scope.accountId) {
                        account.dispose();
                        throw Object.assign(new Error('action_account_scope_changed'), { code: 'action_account_scope_changed' });
                    }
                    settled = account;
                    accountRetirement = account.accountLifetime.onRetire(() => {
                        if (settled === account) releaseAccount(account);
                    });
                    return account;
                })
                .finally(() => {
                    if (pending === capture) pending = undefined;
                });
            // Keep per-caller aborts from turning a later failed shared capture into an unhandled rejection.
            capture.catch(() => {});
            pending = capture;
        }
        return raceWithAbortSignal(pending, signal);
    };

    const holder: SharedDeploymentAccountHolder = { acquire };
    if (!retired) sharedDeploymentAccountHolders.set(lifetime, holder);
    return holder;
}

/** The shared controller consumes the existing Action and mode-aware Account Artifact owners. */
export function createDeploymentReadTransport(lifetime: ServerAccountScopeLifetime): UiDeploymentReadTransport {
    const execute = createFrontDoorUiActionExecutor(undefined, {
        serverId: lifetime.scope.serverId, expectedAccountId: lifetime.scope.accountId,
    });
    type ReceiptDocument = NonNullable<Parameters<typeof readDeploymentReceiptArtifactV1>[1]>;
    type ReceiptReader = {
        credentialKey: string;
        accountMode: Awaited<ReturnType<LazyActionAccountContext['resolveAccountMode']>>;
    };
    let latestHistory: (ReceiptReader & { documents: ReadonlyMap<string, ReceiptDocument> }) | undefined;
    let latestExact: (ReceiptReader & { document: ReceiptDocument }) | undefined;
    const isScopeCurrent = (scope: DeploymentReadScopeV1) => lifetime.isCurrent() && scope.accountId === lifetime.scope.accountId
        && areServerProfileIdentifiersEquivalent(scope.serverId, lifetime.scope.serverId);
    async function scopedMetadata<T>(scope: DeploymentReadScopeV1, options: DeploymentReadOptionsV1,
        read: () => Promise<DeploymentReadResultV1<T>>): Promise<DeploymentReadResultV1<T>> {
        try {
            if (!isScopeCurrent(scope)) return failure('action_account_scope_changed');
            options.signal.throwIfAborted();
            const result = await read();
            if (!isScopeCurrent(scope)) return failure('action_account_scope_changed');
            options.signal.throwIfAborted();
            return result;
        } catch (error) {
            if (!isScopeCurrent(scope)) return failure('action_account_scope_changed');
            if (options.signal.aborted) return failure('cancelled');
            return failureFromError(error);
        }
    }
    async function scoped<T>(scope: DeploymentReadScopeV1, options: DeploymentReadOptionsV1,
        read: (account: LazyActionAccountContext) => Promise<DeploymentReadResultV1<T>>): Promise<DeploymentReadResultV1<T>> {
        try {
            if (!isScopeCurrent(scope)) return failure('action_account_scope_changed');
            options.signal.throwIfAborted();
            const account = await getSharedDeploymentAccountHolder(lifetime).acquire(options.signal);
            if (!isScopeCurrent(scope) || account.accountId !== lifetime.scope.accountId) return failure('action_account_scope_changed');
            const result = await read(account);
            if (!isScopeCurrent(scope)) return failure('action_account_scope_changed');
            account.assertCurrent();
            options.signal.throwIfAborted();
            return result;
        } catch (error) {
            if (!isScopeCurrent(scope)) return failure('action_account_scope_changed');
            if (options.signal.aborted) return failure('cancelled');
            return failureFromError(error);
        }
    }
    const home = { serverId: lifetime.scope.serverId };
    const readDomainHeaders = async (environmentId: string, query: Readonly<{ cursor?: string; limit?: number }>,
        options: DeploymentReadOptionsV1) => {
        const parsed = DeploymentDomainListResultV1Schema.safeParse(await execute(DEPLOYMENT_DOMAIN_LIST_ACTION_ID_V1,
            { ...home, environmentId, ...query }, { signal: options.signal }));
        if (!parsed.success) return failure('invalid_response');
        const page = parsed.data;
        if (!page.ok) return failure(page.error);
        if (page.environmentId !== environmentId || page.domains.some(domain => domain.environmentId !== environmentId))
            return failure('invalid_response');
        return { ok: true as const, value: page };
    };
    const readEnvironmentMetadata = async (scope: DeploymentReadScopeV1, environmentId: string,
        options: DeploymentReadOptionsV1, deliverDeploymentInventoryArtifacts?: DeploymentInventoryArtifactDelivery) => {
        const parsed = DeploymentEnvironmentGetResultV1Schema.safeParse(await execute('deployments.environments.get',
            { ...home, environmentId }, { signal: options.signal, deliverDeploymentInventoryArtifacts }));
        if (!parsed.success) return failure('invalid_response');
        const detail = parsed.data;
        if (!detail.ok) return failure(detail.error);
        if (detail.environment.id !== environmentId
            || (scope.projectSourceId !== undefined && detail.environment.projectSourceId !== scope.projectSourceId)
            || !areServerProfileIdentifiersEquivalent(detail.environment.serverId, lifetime.scope.serverId)
            || !detail.targetLinks.every(link => link.environmentId === environmentId)) return failure('invalid_response');
        return { ok: true as const, value: detail };
    };
    const readEnvironmentPageMetadata = async (scope: DeploymentReadScopeV1,
        query: Omit<Parameters<DeploymentReadTransportV1['listEnvironments']>[1], 'includeDatabaseMoveCandidates' | 'namesOnly'>
            & Readonly<{ dataTargetLinks?: true; projection?: 'insights' }>,
        options: DeploymentReadOptionsV1, deliverDeploymentInventoryArtifacts?: DeploymentInventoryArtifactDelivery) => {
        const parsed = DeploymentEnvironmentListResultV1Schema.safeParse(await execute(DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1,
            { ...home, projectSourceId: scope.projectSourceId, ...query,
                ...(query.findPreview === undefined ? {} : { projection: 'findPreview' as const }) },
            { signal: options.signal, deliverDeploymentInventoryArtifacts }));
        if (!parsed.success) return failure('invalid_response');
        const page = parsed.data;
        if (!page.ok) return failure(page.error);
        const requestedEnvironmentIds = query.environmentIds === undefined ? undefined : new Set(query.environmentIds);
        if (!page.items.every(row => (scope.projectSourceId === undefined || row.projectSourceId === scope.projectSourceId)
            && (requestedEnvironmentIds === undefined || requestedEnvironmentIds.has(row.id))
            && areServerProfileIdentifiersEquivalent(row.serverId, lifetime.scope.serverId))) return failure('invalid_response');
        if (page.runtimeTargetLinks?.length || page.dataTargetLinks?.length) {
            const environmentsById = new Map(page.items.map(row => [row.id, row]));
            if (page.runtimeTargetLinks?.some(link => environmentsById.get(link.environmentId)?.runtimeTargetLinkId !== link.id)) {
                return failure('invalid_response');
            }
            if (page.dataTargetLinks?.some(link => link.role !== 'data' || !environmentsById.has(link.environmentId))) {
                return failure('invalid_response');
            }
        }
        return { ok: true as const, value: page };
    };
    type NamedEnvironment = DeploymentEnvironmentNamePage['items'][number];
    let lastNameWindow: Readonly<{ key: string; items: ReadonlyMap<string, NamedEnvironment> }> | undefined;
    async function readEnvironmentNamePage(scope: DeploymentReadScopeV1,
        query: Parameters<typeof readEnvironmentPageMetadata>[1], options: DeploymentReadOptionsV1,
        account: LazyActionAccountContext, windowKey?: string): Promise<DeploymentReadResultV1<DeploymentEnvironmentNamePage>> {
        // A saved identity is named from the list the viewer can read, including a Team member with view access.
        const metadata = await readEnvironmentPageMetadata(scope, query, options);
        if (!metadata.ok) {
            if (windowKey !== undefined) lastNameWindow = undefined;
            return metadata;
        }
        const page = metadata.value;
        // A new window can reuse versioned titles only after the current list admits their content.
        // A refresh of the same selection reads its headers again.
        const previous = windowKey !== undefined && lastNameWindow?.key !== windowKey ? lastNameWindow?.items : undefined;
        const retainedNames = page.items.map(row => {
            const prior = previous?.get(row.id);
            if (!prior || row.contentRedacted === true || prior.contentRedacted === true
                || prior.contentArtifactId !== row.contentArtifactId || prior.contentHeaderVersion !== row.contentHeaderVersion
                || prior.contentBodyVersion !== row.contentBodyVersion) return undefined;
            return prior.name;
        });
        const headers = await readArtifactsByRow(page.items.map((row, index) =>
            row.contentRedacted === true || retainedNames[index] !== undefined ? null : row.contentArtifactId),
            ids => account.readArtifactHeaders(ids, { signal: options.signal }));
        const items: NamedEnvironment[] = [];
        let coverage = page.coverage;
        for (const [index, environment] of page.items.entries()) {
            if (environment.contentRedacted === true || environment.contentArtifactId === null) {
                items.push({ ...environment, name: SHARED_ENVIRONMENT_FALLBACK_TITLE });
                continue;
            }
            const retainedName = retainedNames[index];
            if (retainedName !== undefined) {
                items.push({ ...environment, name: retainedName });
                continue;
            }
            const label = readEnvironmentName(environment, headers[index]);
            if (!label.ok) { coverage = 'partial'; continue; }
            items.push({ ...environment, name: label.title });
        }
        if (windowKey !== undefined) {
            options.signal.throwIfAborted();
            lastNameWindow = { key: windowKey, items: new Map(items.map(item => [item.id, item])) };
        }
        return { ok: true, value: { items, nextCursor: page.nextCursor, coverage,
            ...(page.runtimeTargetLinks === undefined ? {} : { runtimeTargetLinks: page.runtimeTargetLinks }),
            ...(page.totalCount === undefined ? {} : { totalCount: page.totalCount }) } };
    }
    const readReceiptHeaders = async (environmentId: string,
        query: Parameters<DeploymentReadTransportV1['listHistory']>[2] & Readonly<{ limit?: number }>,
        options: DeploymentReadOptionsV1) => {
        try {
            const page = decodeDeploymentReceiptHistoryPageV1(await execute(DEPLOYMENT_RECEIPT_LIST_ACTION_ID_V1,
                { ...home, environmentId, ...query }, { signal: options.signal }), environmentId);
            if (!page.ok) return failure(page.error);
            return { ok: true as const, value: page };
        } catch (error) {
            return failureFromError(error);
        }
    };
    const readReceipt = (
        scope: DeploymentReadScopeV1,
        environmentId: string,
        deploymentId: string,
        options: DeploymentReadOptionsV1,
    ) => scoped<DeploymentObservedReceiptV1>(scope, options, async account => {
        const parsed = DeploymentReceiptGetResultV1Schema.safeParse(await execute('deployments.receipts.get',
            { ...home, environmentId, deploymentId }, { signal: options.signal }));
        if (!parsed.success) return failure('invalid_response');
        const receipt = parsed.data;
        if (!receipt.ok) return failure(receipt.error);
        if (receipt.deployment.environmentId !== environmentId || receipt.deployment.id !== deploymentId) return failure('invalid_response');
        if (!hasDeploymentReceiptContentV1(receipt.deployment)) {
            return { ok: true, value: { deployment: { ...receipt.deployment, contentArtifactId: null }, content: null,
                ...(receipt.cancellable === undefined ? {} : { cancellable: receipt.cancellable }) } };
        }
        // The exact Home read admits the current receipt and supplies viewer-specific cancellation.
        // The Artifact reader can reuse an already opened document only at that admitted revision.
        const artifactId = receipt.deployment.contentArtifactId;
        const credentialKey = account && resolveAuthCredentialsScopeKey(account.credentials);
        let reused: { document: ReceiptDocument; content: ReturnType<typeof readDeploymentReceiptArtifactV1> } | undefined;
        if (account) {
            const candidates = [
                latestExact,
                latestHistory && { ...latestHistory, document: latestHistory.documents.get(artifactId) },
            ];
            for (const candidate of candidates) {
                if (!candidate?.document || candidate.credentialKey !== credentialKey) continue;
                const content = readDeploymentReceiptArtifactV1(receipt.deployment, candidate.document);
                if (!content.ok) continue;
                const { accountMode } = await account.resolveAccountEncryption(options.signal);
                if (accountMode === candidate.accountMode) reused = { document: candidate.document, content };
                break;
            }
        }
        const artifact = reused?.document ?? await account.readArtifactContent(artifactId, { signal: options.signal });
        const content = reused?.content ?? readDeploymentReceiptArtifactV1(receipt.deployment, artifact ?? null);
        if (!content.ok) return failure(content.error);
        if (account && credentialKey && artifact) {
            const { artifactId, header, body, revision } = artifact;
            latestExact = { credentialKey, accountMode: await account.resolveAccountMode(options.signal),
                document: { artifactId, header, body, revision } };
        }
        const openedReceipt = { deployment: receipt.deployment, content: content.content };
        const presentation = readDeploymentReceiptArtifactHeaderV1(receipt.deployment, artifact ?? null);
        const cancellationConsequence = projectDeploymentCancellationConsequenceV1(openedReceipt);
        const cancellable = projectDeploymentReceiptCancellableV1(openedReceipt, receipt.cancellable);
        const cancellation = projectNativeDeploymentCancellationV1(openedReceipt);
        return { ok: true, value: { ...openedReceipt,
            ...(presentation.ok ? { collectionReceipt: projectCollectionReceipt(receipt.deployment, presentation, content.content) } : {}),
            ...(cancellable === undefined ? {} : { cancellable }),
            ...(cancellationConsequence ? { cancellationConsequence } : {}),
            ...(cancellation === undefined ? {} : { cancellation }) } };
    });
    type InFlightDataSize = {
        controller: AbortController;
        waiters: number;
        promise: Promise<DeploymentDatabaseSizeV1>;
    };
    const inFlightDataSizes = new Map<string, InFlightDataSize>();
    const readDeduplicatedDataSize = (
        key: string,
        run: (signal: AbortSignal) => Promise<DeploymentDatabaseSizeV1>,
        signal: AbortSignal,
    ): Promise<DeploymentDatabaseSizeV1> => {
        if (signal.aborted) {
            return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
        }
        let entry = inFlightDataSizes.get(key);
        if (!entry) {
            const controller = new AbortController();
            const promise = run(controller.signal).finally(() => {
                if (inFlightDataSizes.get(key) === entry) inFlightDataSizes.delete(key);
            });
            entry = { controller, waiters: 0, promise };
            inFlightDataSizes.set(key, entry);
        }
        const activeEntry = entry;
        activeEntry.waiters += 1;
        return new Promise<DeploymentDatabaseSizeV1>((resolve, reject) => {
            let settled = false;
            const release = () => {
                signal.removeEventListener('abort', onAbort);
                activeEntry.waiters -= 1;
                if (activeEntry.waiters <= 0) {
                    activeEntry.controller.abort();
                }
            };
            const onAbort = () => {
                if (settled) return;
                settled = true;
                release();
                reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            };
            signal.addEventListener('abort', onAbort, { once: true });
            activeEntry.promise.then(
                value => {
                    if (settled) return;
                    settled = true;
                    signal.removeEventListener('abort', onAbort);
                    activeEntry.waiters -= 1;
                    resolve(value);
                },
                error => {
                    if (settled) return;
                    settled = true;
                    signal.removeEventListener('abort', onAbort);
                    activeEntry.waiters -= 1;
                    reject(error);
                },
            );
        });
    };

    const transport = {
        listDomainPage: (scope, query, options) => scoped(scope, options, async account => {
            const parsed = DeploymentDomainPageResultV1Schema.safeParse(await execute('deployments.domains.page',
                { ...home, projectSourceId: scope.projectSourceId, ...query }, { signal: options.signal }));
            if (!parsed.success) return failure('invalid_response');
            const page = parsed.data;
            if (!page.ok) return failure(page.error);
            if (!page.items.every(({ domain, environment }) => domain.environmentId === environment.id
                && (scope.projectSourceId === undefined || environment.projectSourceId === scope.projectSourceId)
                && areServerProfileIdentifiersEquivalent(environment.serverId, scope.serverId))) return failure('invalid_response');
            const opened = await account.openArtifactContents(page.artifacts, { signal: options.signal });
            const byId = new Map(page.artifacts.map((artifact, index) => [artifact.id, opened[index]]));
            const sourceNames = new Map(page.projectSources?.map(source => [source.id, source.name]));
            const items = [];
            let coverage = page.coverage;
            for (const { domain, environment } of page.items) {
                const artifact = domain.contentArtifactId === null ? undefined : byId.get(domain.contentArtifactId);
                const row = readDeploymentDomainArtifactV1(domain, artifact?.status === 'fulfilled' ? artifact.value : null);
                if (!row.ok) { coverage = 'partial'; continue; }
                const environmentArtifact = environment.contentArtifactId === null ? undefined : byId.get(environment.contentArtifactId);
                const presentation = readEnvironmentPresentation(environment,
                    environmentArtifact?.status === 'fulfilled' ? environmentArtifact.value : null, sourceNames);
                if (!presentation.label.ok) { coverage = 'partial'; continue; }
                if (!presentation.opened.ok) coverage = 'partial';
                items.push({ domain, environment, title: row.title, content: row.content,
                    environmentTitle: presentation.label.title, projectSourceName: presentation.projectSourceName });
            }
            return { ok: true, value: { items, nextCursor: page.nextCursor, ...(coverage === undefined ? {} : { coverage }) } };
        }),
        listDataServicePage: (scope, query, options) => scoped<Extract<Awaited<ReturnType<NonNullable<DeploymentReadTransportV1['listDataServicePage']>>>, { ok: true }>['value']>(scope, options, async account => {
            let page: Pick<DeploymentDataPageSuccessV1, 'items' | 'nextCursor' | 'coverage' | 'projectSources' | 'runtimeTargetLinks'>;
            let byId: Map<string, ReadArtifactContentResult | undefined>;
            let selectedMetadata: Extract<Awaited<ReturnType<typeof readEnvironmentMetadata>>, { ok: true }>['value'] | undefined;
            let selectedContent: Extract<ReturnType<typeof readDeploymentEnvironmentArtifactV1>, { ok: true }> | undefined;
            let selectedDataTargetBatch: Readonly<{ targetLinkId: string; artifact: ReadArtifactContentResult | undefined }> | undefined;
            const { operationalFacts, ...pageQuery } = query;
            const warmDetail = query.environmentId !== undefined && options.environmentDetail
                && options.environmentDetail.environment.id === query.environmentId
                && (scope.projectSourceId === undefined || options.environmentDetail.environment.projectSourceId === scope.projectSourceId)
                && areServerProfileIdentifiersEquivalent(options.environmentDetail.environment.serverId, scope.serverId)
                ? options.environmentDetail : undefined;
            if (query.environmentId !== undefined) {
                if (warmDetail) {
                    const environment = warmDetail.environment;
                    selectedMetadata = {
                        ok: true,
                        environment,
                        targetLinks: warmDetail.targetLinks.map(entry => entry.targetLink),
                        ...(warmDetail.savedSecretRevisions === undefined ? {} : { savedSecretRevisions: warmDetail.savedSecretRevisions }),
                        ...(warmDetail.secretScope === undefined ? {} : { secretScope: warmDetail.secretScope }),
                        ...(warmDetail.controller ? { controller: warmDetail.controller } : {}),
                    };
                    if (warmDetail.content !== null) {
                        selectedContent = { ok: true, title: warmDetail.content.name, content: warmDetail.content };
                    }
                    page = { items: [{ environment }], nextCursor: null };
                    byId = new Map();
                } else {
                    const metadata = await readEnvironmentMetadata(scope, query.environmentId, options);
                    if (!metadata.ok) return metadata;
                    selectedMetadata = metadata.value;
                    const environment = selectedMetadata.environment;
                    const matchedDataTarget = query.database !== undefined
                        ? findSelectedDataTargetLink(query.database, selectedMetadata.targetLinks) : null;
                    if (environment.contentRedacted === true || environment.contentArtifactId === null) {
                        if (matchedDataTarget && matchedDataTarget.target.contentArtifactId !== null) {
                            const [targetLinkArtifact] = await readAccountArtifactContents(account, [matchedDataTarget.target.contentArtifactId], { signal: options.signal });
                            selectedDataTargetBatch = { targetLinkId: matchedDataTarget.target.id, artifact: targetLinkArtifact };
                        }
                        page = { items: [{ environment }], nextCursor: null };
                        byId = new Map();
                    } else {
                        const artifactIds = matchedDataTarget && matchedDataTarget.target.contentArtifactId !== null
                            ? [environment.contentArtifactId, matchedDataTarget.target.contentArtifactId]
                            : [environment.contentArtifactId];
                        const [artifact, targetLinkArtifact] = await readAccountArtifactContents(account, artifactIds, { signal: options.signal });
                        if (matchedDataTarget) {
                            selectedDataTargetBatch = { targetLinkId: matchedDataTarget.target.id, artifact: targetLinkArtifact };
                        }
                        if (query.database !== undefined) {
                            const opened = readDeploymentEnvironmentArtifactV1(environment, artifact?.status === 'fulfilled' ? artifact.value : null);
                            if (!opened.ok) return failure(opened.error);
                            selectedContent = opened;
                        }
                        page = { items: [{ environment }], nextCursor: null };
                        byId = new Map([[environment.contentArtifactId, artifact]]);
                    }
                }
            } else {
                const parsed = DeploymentDataPageResultV1Schema.safeParse(await execute('deployments.data.page',
                    { ...home, projectSourceId: scope.projectSourceId, ...pageQuery }, { signal: options.signal }));
                if (!parsed.success) return failure('invalid_response');
                if (!parsed.data.ok) return failure(parsed.data.error);
                page = parsed.data;
                if (!page.items.every(({ environment }) => (scope.projectSourceId === undefined || environment.projectSourceId === scope.projectSourceId)
                    && areServerProfileIdentifiersEquivalent(environment.serverId, scope.serverId))) return failure('invalid_response');
                if (page.runtimeTargetLinks?.length) {
                    const environmentsById = new Map(page.items.map(({ environment }) => [environment.id, environment]));
                    if (page.runtimeTargetLinks.some(link => environmentsById.get(link.environmentId)?.runtimeTargetLinkId !== link.id)) {
                        return failure('invalid_response');
                    }
                }
                const opened = await account.openArtifactContents(parsed.data.artifacts, { signal: options.signal });
                byId = new Map(parsed.data.artifacts.map((artifact, index) => [artifact.id, opened[index]]));
            }
            let coverage = page.coverage;
            const sourceNames = new Map(page.projectSources?.map(source => [source.id, source.name]));
            const previousById = new Map(options.previousItems?.map(item => [item.environment.id, item]));
            const rows = page.items.flatMap<DeploymentDataServiceReadItemV1>(({ environment }) => {
                if (environment.contentRedacted === true || environment.contentArtifactId === null) {
                    return [{ environment, title: SHARED_ENVIRONMENT_FALLBACK_TITLE, content: null, projectSourceName: null }];
                }
                const artifact = environment.contentArtifactId === null ? undefined : byId.get(environment.contentArtifactId);
                const row = selectedContent ?? readDeploymentEnvironmentArtifactV1(environment,
                    artifact?.status === 'fulfilled' ? artifact.value : null);
                if (!row.ok) { coverage = 'partial'; return []; }
                return [{ environment, title: row.title, content: row.content,
                    projectSourceName: sourceNames.get(environment.projectSourceId) ?? null }];
            });
            if (operationalFacts === false) return { ok: true, value: { items: rows, nextCursor: page.nextCursor, coverage } };
            if (options.onAdmittedPage && query.environmentId === undefined) {
                if (!lifetime.isCurrent()) return failure('action_account_scope_changed');
                account.assertCurrent();
                options.signal.throwIfAborted();
                options.onAdmittedPage({ items: rows, nextCursor: page.nextCursor, coverage });
            }
            const databaseEnvironmentIds = rows.flatMap(({ environment, content }) => content?.template?.data?.length
                ? [environment.id] : []);
            const hasPageRuntimeLinks = page.runtimeTargetLinks !== undefined;
            const pageMetadata = selectedMetadata === undefined && !hasPageRuntimeLinks && databaseEnvironmentIds.length > 0
                ? await readEnvironmentPageMetadata(scope, { environmentIds: databaseEnvironmentIds }, options) : undefined;
            const metadataEnvironments = new Map(pageMetadata?.ok
                ? pageMetadata.value.items.map(environment => [environment.id, environment])
                : hasPageRuntimeLinks ? page.items.map(({ environment }) => [environment.id, environment]) : []);
            const runtimeByEnvironment = new Map(hasPageRuntimeLinks
                ? page.runtimeTargetLinks?.map(link => [link.environmentId, link])
                : pageMetadata?.ok ? pageMetadata.value.runtimeTargetLinks?.map(link => [link.environmentId, link]) : []);
            const measuredRows = await Promise.all(rows.map(async (item): Promise<DeploymentDataServiceReadItemV1 | Extract<DeploymentReadResultV1<never>, { ok: false }>> => {
                const { environment, content } = item;
                const previous = previousById.get(environment.id);
                const templateData = content?.template?.data ?? [];
                const data = query.database === undefined ? templateData : templateData.filter(service => service.service === query.database);
                const runtimeLink = runtimeByEnvironment.get(environment.id);
                const runtimeEnvironment = selectedMetadata?.environment ?? metadataEnvironments.get(environment.id);
                const runtimeTargetLink = runtimeEnvironment ? selectDeploymentRuntimeTargetLinkV1({
                    environment: runtimeEnvironment,
                    targetLinks: (selectedMetadata?.targetLinks ?? (runtimeLink ? [runtimeLink] : [])).map(targetLink => ({ targetLink })),
                }) : null;
                const redactedOwnServerNative = content === null
                    && runtimeTargetLink?.targetKind === 'ownServer'
                    && Boolean(runtimeTargetLink.activeDeploymentId);
                let selected: DeploymentDataServiceReadItemV1['selected'];
                if (selectedMetadata && query.database !== undefined) {
                    const declared = data[0];
                    let neverDeployed = false;
                    if (declared && !runtimeTargetLink?.activeDeploymentId) {
                        // The active pointer can be cleared after a deployment. Only an authoritative empty history
                        // proves that an authored service has never been deployed.
                        const history = await readReceiptHeaders(environment.id, { limit: 1 }, options);
                        if (history.ok && history.value.items.length === 0 && history.value.nextCursor === null) neverDeployed = true;
                    }
                    const result = await readSelectedDatabase(account, options.signal, query.database, declared,
                        selectedMetadata.targetLinks, selectedDataTargetBatch);
                    if (!result.ok) return result;
                    const address = result.value && result.value.kind === 'selfHosted' && neverDeployed
                        ? { ...result.value, neverDeployed: true as const } : result.value;
                    const selectedLink = address && address.kind !== 'selfHosted' ? address.link : null;
                    const detail: NonNullable<DeploymentDataServiceReadItemV1['selected']>['detail'] = {
                        environment, content, runtimeTargetLink,
                        targetLinks: selectedMetadata.targetLinks.map(targetLink =>
                            selectedLink?.targetLink === targetLink ? selectedLink : { targetLink }),
                        ...(selectedMetadata.savedSecretRevisions === undefined ? {} : { savedSecretRevisions: selectedMetadata.savedSecretRevisions }),
                        ...(selectedMetadata.secretScope === undefined ? {} : { secretScope: selectedMetadata.secretScope }),
                        ...(selectedMetadata.controller ? { controller: selectedMetadata.controller } : {}),
                    };
                    selected = { detail, address };
                    if ((!address && !redactedOwnServerNative) || address?.kind === 'detached'
                        || (address?.kind === 'selfHosted' && address.neverDeployed)) {
                        return { ...item, selected };
                    }
                }
                const databaseSubjects = new Map<string, AutomationDatabaseSubjectReadV1>();
                const projectDeclaredDatabaseSubjects = (bindings: NonNullable<DeploymentEnvironmentDetailV1['content']>['bindings'],
                    deployedServices?: readonly string[]) => {
                    const declaredServices = content?.template?.services;
                    for (const service of data) {
                        if (service.engine !== 'postgres' && service.engine !== 'mysql') continue;
                        if (!declaredServices?.includes(service.service) || data.filter(other => other.service === service.service).length !== 1) continue;
                        if (deployedServices && !deployedServices.includes(service.service)) continue;
                        if (readDeploymentDatabaseRuntimeNameV1(service, bindings) === null) continue;
                        const parsed = AutomationDatabaseSubjectV1Schema.safeParse({ kind: 'database', serverId: environment.serverId,
                            target: { kind: 'environment', environmentId: environment.id, service: service.service } });
                        if (parsed.success) databaseSubjects.set(service.service, { ok: true, subject: parsed.data });
                    }
                };
                // Before the first deploy the authored declaration owns native identity.
                if (selectedMetadata && content && !runtimeTargetLink?.activeDeploymentId) projectDeclaredDatabaseSubjects(content.bindings);
                const address = selected?.address;
                const hasManagedData = address ? address.kind === 'managed'
                    : selectedMetadata !== undefined && hasDeploymentManagedDataLink(selectedMetadata.targetLinks);
                const selection = address?.kind === 'selfHosted' ? { kind: 'native_service' as const, service: address.data.service }
                    : address?.kind === 'managed' ? { kind: 'managed_link' as const, targetLinkId: address.link.targetLink.id }
                    : redactedOwnServerNative && query.database !== undefined ? { kind: 'native_service' as const, service: query.database } : undefined;
                // Size and Workbench discovery both consume the already admitted target.
                const readTargets = async (): Promise<{
                    targets?: DatabaseTargetsListResultV1;
                    issue?: Extract<DeploymentWorkbenchTargetReadV1, { ok: false }>['failure'];
                }> => {
                    const readNative = runtimeTargetLink?.activeDeploymentId && (selection === undefined || selection.kind === 'native_service');
                    if (!selectedMetadata || (!hasManagedData && !readNative)) return {};
                    if (!environment.controllerMachineId) return { issue: failure('machine_unavailable').failure };
                    try {
                        const targets = await readDeploymentDatabaseTargets(lifetime, environment.controllerMachineId, {
                            scope: { kind: 'environment', environment: { serverId: environment.serverId,
                                projectSourceId: environment.projectSourceId, environmentId: environment.id },
                                ...(selection ? { selection } : {}) },
                        }, options.signal);
                        return { targets };
                    } catch (error) {
                        options.signal.throwIfAborted();
                        return { issue: { ...failureFromError(error).failure,
                            ...(error instanceof HappyError ? { details: error.details, failureCause: error.failureCause,
                                effectAttempted: error.effectAttempted } : {}) } };
                    }
                };
                const readSizes = () => {
                    const nativeTarget = deploymentDataTargetOperands({ environment, runtimeTargetLink });
                    const deploymentId = runtimeTargetLink?.activeDeploymentId;
                    return Promise.all(data.map(async (service): Promise<DeploymentDatabaseSizeV1> => {
                        const unavailable = (reason: string): DeploymentDatabaseSizeV1 => ({ service: service.service,
                            size: { status: 'unavailable', reason }, growth: { status: 'unavailable', reason } });
                        if (service.engine !== 'postgres' && service.engine !== 'mysql') {
                            return unavailable('unsupported_engine');
                        }
                        if (!nativeTarget || !deploymentId) {
                            return unavailable(pageMetadata && !pageMetadata.ok ? pageMetadata.failure.code : 'active_deployment_required');
                        }
                        const dedupeKey = `${nativeTarget.machineId}\0${nativeTarget.installationId}\0${nativeTarget.environmentId}\0${nativeTarget.targetLinkId}\0${deploymentId}\0${nativeTarget.expectedRevision}\0${service.service}`;
                        try {
                            return await readDeduplicatedDataSize(dedupeKey, async sharedSignal => {
                                try {
                                    const measured = DeploymentDataSizeResultV1Schema.safeParse(await execute(DEPLOYMENT_DATA_SIZE_ACTION_ID_V1,
                                        { ...home, ...nativeTarget, deploymentId, service: service.service,
                                            previous: previous?.databaseSizes?.find(size => size.service === service.service) },
                                        { signal: sharedSignal, externalActionTarget: { kind: 'machine', machineId: nativeTarget.machineId } }));
                                    if (measured.success) {
                                        return measured.data.ok ? measured.data.size : unavailable(measured.data.error);
                                    }
                                    return unavailable('invalid_response');
                                } catch (error) {
                                    sharedSignal.throwIfAborted();
                                    // Size telemetry can fail independently of the admitted Database subject.
                                    return unavailable(failureFromError(error).failure.code);
                                }
                            }, options.signal);
                        } catch (error) {
                            options.signal.throwIfAborted();
                            // Size telemetry can fail independently of the admitted Database subject.
                            return unavailable(failureFromError(error).failure.code);
                        }
                    }));
                };
                if (options.onAdmittedPage && selected && query.database !== undefined) {
                    if (!lifetime.isCurrent()) return failure('action_account_scope_changed');
                    account.assertCurrent();
                    options.signal.throwIfAborted();
                    options.onAdmittedPage({
                        items: [{ ...item, selected }],
                        nextCursor: page.nextCursor,
                        ...(coverage === undefined ? {} : { coverage }),
                    });
                }
                const [databaseSizes, { targets: databaseTargets, issue }] = await Promise.all([readSizes(), readTargets()]);
                let databaseSubjectFailure = issue;
                const descriptor = databaseTargets?.completeness.complete && databaseTargets.targets.length === 1
                    ? databaseTargets.targets[0] : undefined;
                if (redactedOwnServerNative && selected && !selected.address && descriptor?.target.kind === 'deployment_service'
                    && descriptor.target.targetLinkId === runtimeTargetLink?.id && descriptor.target.serviceId === query.database) {
                    const data = DeploymentTemplateDataV1Schema.safeParse({
                        service: descriptor.target.serviceId,
                        engine: descriptor.engine === 'postgresql' ? 'postgres' : descriptor.engine,
                    });
                    if (data.success) {
                        selected = { ...selected, address: { kind: 'selfHosted', data: data.data } };
                    }
                }
                const workbenchTarget: DeploymentWorkbenchTargetReadV1 | undefined = selection === undefined ? undefined
                    : descriptor ? { ok: true, value: descriptor }
                        : { ok: false, failure: databaseSubjectFailure ?? failure('database_target_unavailable').failure };
                // The controller can be unavailable while the saved serving receipt still identifies the native Database.
                const selectedNative = selection?.kind === 'native_service' ? selection.service : undefined;
                if ((databaseSubjectFailure || selectedNative && !descriptor)
                    && runtimeTargetLink?.targetKind === 'ownServer' && runtimeTargetLink.activeDeploymentId
                    && data.some(service => service.engine === 'postgres' || service.engine === 'mysql')) {
                    const serving = await readReceipt(scope, environment.id, runtimeTargetLink.activeDeploymentId, options);
                    const openedServing = serving.ok && serving.value.content !== null ? serving.value : null;
                    const roster = readDeploymentNativeServiceRoster(environment.id, runtimeTargetLink, openedServing);
                    if (openedServing?.deployment.targetLinkId === runtimeTargetLink.id) {
                        const basis = openedServing.content.ownServer?.approvedInputBasis;
                        if (basis?.environmentId === environment.id && basis.targetLinkId === runtimeTargetLink.id) {
                            projectDeclaredDatabaseSubjects(basis.bindings, basis.services);
                            if (!hasManagedData && data.every(service => (service.engine !== 'postgres' && service.engine !== 'mysql') || databaseSubjects.has(service.service))) databaseSubjectFailure = undefined;
                        }
                    }
                    if (selectedNative && selected && !descriptor && roster && !roster.includes(selectedNative)) {
                        return { ...item, selected: { ...selected, address: null } };
                    }
                }
                if (databaseSubjectFailure) coverage = 'partial';
                for (const descriptor of databaseTargets?.targets ?? []) {
                    const target = descriptor.target;
                    // Native deployment_service identity is fully determined by the target. Keep the section visible
                    // when an older daemon omits the optional projected subject; managed targets still require the
                    // producer's explicit read/refusal because their provider identity is not reconstructible here.
                    const automationSubject = descriptor.automationSubject
                        ?? (target.kind === 'deployment_service'
                            ? readAutomationDatabaseSubjectV1(target.environment.serverId, target)
                            : undefined);
                    if (!automationSubject) continue;
                    if (target.kind === 'deployment_service') databaseSubjects.set(target.serviceId, automationSubject);
                    if (target.kind === 'managed_deployment' && !automationSubject.ok) databaseSubjects.set(target.targetLinkId, automationSubject);
                }
                return { ...item, databaseSizes, databaseSubjects: Object.fromEntries(databaseSubjects),
                    ...(selected ? { selected } : {}),
                    ...(workbenchTarget ? { workbenchTarget } : {}),
                    ...(databaseTargets ? { databaseTargets: databaseTargets.targets } : {}),
                    ...(databaseSubjectFailure ? { databaseSubjectFailure } : {}) };
            }));
            const dataItems: DeploymentDataServiceReadItemV1[] = [];
            for (const item of measuredRows) {
                if ('ok' in item) return item;
                dataItems.push(item);
            }
            return { ok: true, value: { items: dataItems, nextCursor: page.nextCursor, ...(coverage === undefined ? {} : { coverage }) } };
        }),
        listPublicCollectorDomains: (scope, input, options) => scoped<PublicCollectorDomainPage>(scope, options, async account => {
            const { machineId, serverId, cursor } = input;
            let app = input.app;
            if (!app) {
                const rows = await readMachineRows({ machineIds: [machineId], request: account.request,
                    readTransport: account.readTransport, signal: options.signal });
                app = rows.get(machineId)?.deploymentApp ?? undefined;
                if (!app) return { ok: true, value: { app: null, items: [], nextCursor: null } };
            }
            const { environmentId, targetLinkId, deploymentId, controller } = app;
            const page = await readDomainHeaders(environmentId, cursor ? { cursor } : {}, options);
            if (!page.ok) return page;
            // The selector admits each private-origin pointer; coalesce admitted opens in one microtask
            // so the canonical Account reader fetches them in a single batch.
            type OpenedArtifactValue = Awaited<ReturnType<LazyActionAccountContext['readArtifactContent']>>;
            let queued: Array<{ artifactId: string; resolve: (value: OpenedArtifactValue) => void; reject: (reason: unknown) => void }> = [];
            let flushScheduled = false;
            const openAdmittedArtifact = (artifactId: string, signal?: AbortSignal) => {
                signal?.throwIfAborted();
                return new Promise<OpenedArtifactValue>((resolve, reject) => {
                    queued.push({ artifactId, resolve, reject });
                    if (flushScheduled) return;
                    flushScheduled = true;
                    queueMicrotask(() => {
                        flushScheduled = false;
                        const batch = queued;
                        queued = [];
                        void readArtifactsByRow(batch.map(entry => entry.artifactId),
                            ids => readAccountArtifactContents(account, ids, { signal: options.signal })).then(results => {
                            for (const [index, entry] of batch.entries()) {
                                const result = results[index];
                                if (result?.status === 'rejected') entry.reject(result.reason);
                                else entry.resolve(result?.value ?? null);
                            }
                        }, error => {
                            for (const entry of batch) entry.reject(error);
                        });
                    });
                });
            };
            const routes = await Promise.allSettled(page.value.domains.map(async domain => {
                const route = await selectPublicTelemetryCollectorDomainV1({
                    serverId, environmentId, targetLinkId, domainId: domain.id, domain,
                    collector: { machineId, deploymentId, controller },
                    open: openAdmittedArtifact,
                    signal: options.signal,
                });
                return route.kind === 'ready' ? { domainId: domain.id, endpoint: route.endpoint } : null;
            }));
            const items = [];
            for (const route of routes) {
                if (route.status === 'rejected') throw route.reason;
                if (route.value) items.push(route.value);
            }
            return { ok: true, value: { app, items, nextCursor: page.value.nextCursor } };
        }),
        listDomains: (scope, environmentId, query, options) => scoped(scope, options, async account => {
            const headers = await readDomainHeaders(environmentId, query, options);
            if (!headers.ok) return headers;
            const page = headers.value;
            const contents = await readArtifactsByRow(page.domains.map(domain => domain.contentArtifactId),
                ids => readAccountArtifactContents(account, ids, { signal: options.signal }));
            const items = [];
            let coverage: DeploymentEnvironmentCollectionV1['coverage'];
            for (const [index, domain] of page.domains.entries()) {
                const artifact = contents[index];
                if (!artifact || artifact.status === 'rejected') { coverage = 'partial'; continue; }
                const opened = readDeploymentDomainArtifactV1(domain, artifact.value);
                if (!opened.ok) { coverage = 'partial'; continue; }
                items.push({ domain, title: opened.title, content: opened.content });
            }
            return { ok: true, value: { items, nextCursor: page.nextCursor,
                ...(coverage === undefined ? {} : { coverage }) } };
        }),
        observeEnvironmentHealth: environmentHealthObserver(lifetime),
        observeEnvironmentCollectionHealth: environmentCollectionHealthObserver(lifetime),
        observeDomainHealth: domainHealthObserver(lifetime, (scope, environmentId, options) =>
            scopedMetadata(scope, options, () => readEnvironmentMetadata(scope, environmentId, options))),
        readActivity: (scope, options) => scopedMetadata(scope, options, async () => {
            const parsed = DeploymentEnvironmentListResultV1Schema.safeParse(await execute('deployments.environments.list',
                { ...home, projectSourceId: scope.projectSourceId, projection: 'activity' }, { signal: options.signal }));
            if (!parsed.success) return failure('invalid_response');
            if (!parsed.data.ok) return failure(parsed.data.error);
            return parsed.data.activity ? { ok: true, value: parsed.data.activity } : failure('deployment_unavailable');
        }),
        // [] is internal zero demand, never serialized as an omitted selector.
        // Public Actions require a nonempty exact vector; All omits it.
        listEnvironments: (scope, query, options): Promise<DeploymentReadResultV1<DeploymentEnvironmentCollectionV1>> => query.environmentIds?.length === 0 || query.previewPullRequestIds?.length === 0
            ? Promise.resolve({ ok: true, value: { items: [], nextCursor: null } })
            : scoped<DeploymentEnvironmentCollectionV1>(scope, options, async account => {
            const { includeDatabaseMoveCandidates, namesOnly, ...metadataQuery } = query;
            if (namesOnly) {
                const nameQuery = namesOnly === 'insights' ? { ...metadataQuery, projection: 'insights' as const } : metadataQuery;
                const windowKey = nameQuery.environmentIds !== undefined && nameQuery.cursor === undefined
                    ? JSON.stringify([scope.projectSourceId, nameQuery]) : undefined;
                const page = await readEnvironmentNamePage(scope, nameQuery, options, account, windowKey);
                if (!page.ok) return page;
                return { ok: true, value: { ...page.value,
                    items: page.value.items.map(({ name: title, insights, ...environment }) => ({
                        title, environment, ...(insights === undefined ? {} : { insights }),
                    })) } };
            }
            let artifacts: Parameters<DeploymentInventoryArtifactDelivery>[0] | undefined;
            const metadata = await readEnvironmentPageMetadata(scope,
                includeDatabaseMoveCandidates ? { ...metadataQuery, dataTargetLinks: true } : metadataQuery, options,
                admitted => { artifacts = admitted; });
            if (!metadata.ok) return metadata;
            if (!artifacts) return failure('invalid_response');
            const page = metadata.value;
            const environmentsById = new Map(page.items.map(row => [row.id, row]));
            const runtimeByEnvironment = new Map(page.runtimeTargetLinks?.map(link => [link.environmentId, link]));
            const managedDataEnvironments = new Map(page.dataTargetLinks?.filter(link => hasDeploymentManagedDataLink([link]))
                .map(link => [link.environmentId, link] as const));
            const sourceNames = new Map(page.projectSources?.map(source => [source.id, source.name]));
            const receipts = query.environmentIds === undefined
                ? (page.currentDeployments ?? []).filter(row => environmentsById.has(row.environmentId)) : [];
            const currentByEnvironment = new Map(receipts.map((receipt, index) => [receipt.environmentId, { receipt, index }]));
            const addressMetadata = query.environmentIds === undefined && page.servingDeployments !== undefined
                && page.liveAddressDomains !== undefined && page.runtimeTargetLinks !== undefined;
            const serving = addressMetadata ? page.servingDeployments ?? [] : [];
            if (serving.some(receipt => {
                const runtime = runtimeByEnvironment.get(receipt.environmentId);
                return runtime?.activeDeploymentId !== receipt.id
                    || (runtime.id !== receipt.targetLinkId && runtime.predecessorTargetLinkId === undefined);
            })) return failure('invalid_response');
            const servingById = new Map(serving.map((receipt, index) => [receipt.id, { receipt, index }]));
            const servingEnvironments = new Set(serving.map(receipt => receipt.environmentId));
            const domains = addressMetadata ? (page.liveAddressDomains ?? []).filter(domain => servingEnvironments.has(domain.environmentId)) : [];
            const servingOffset = page.items.length + receipts.length;
            const domainOffset = servingOffset + serving.length;
            const artifactsById = new Map(artifacts.map(artifact => [artifact.id, artifact]));
            const contents = await readArtifactsByRow([
                ...page.items.map(row => row.contentRedacted === true ? null : row.contentArtifactId),
                ...receipts.map(row => row.contentArtifactId), ...serving.map(row => row.contentArtifactId),
                ...domains.map(row => row.contentArtifactId)], async ids => {
                const selected = ids.flatMap(id => {
                    const artifact = artifactsById.get(id);
                    return artifact ? [artifact] : [];
                });
                const opened = await account.openArtifactContents(selected, { signal: options.signal });
                const byId = new Map(selected.map((artifact, index) => [artifact.id, normalizeSettledArtifact(opened[index])]));
                return ids.map(id => byId.get(id));
            });
            const items: DeploymentEnvironmentCollectionV1['items'][number][] = [];
            let coverage = page.coverage;
            const domainsByEnvironment = new Map<string, { items: Parameters<typeof resolveDeploymentLiveAddress>[1][number][]; complete: boolean }>();
            for (const [index, domain] of domains.entries()) {
                let group = domainsByEnvironment.get(domain.environmentId);
                if (!group) { group = { items: [], complete: true }; domainsByEnvironment.set(domain.environmentId, group); }
                const read = contents[domainOffset + index];
                const opened = readDeploymentDomainArtifactV1(domain, read?.status === 'fulfilled' ? read.value : null);
                if (opened.ok) group.items.push({ domain, content: opened.content });
                else { group.complete = false; coverage = 'partial'; }
            }
            const databaseMoveChecks: Array<{
                itemIndex: number;
                content: Parameters<typeof isDeploymentDatabaseMoveCandidateV1>[0];
                runtimeTargetLink: Parameters<typeof isDeploymentDatabaseMoveCandidateV1>[1];
            }> = [];
            for (const [index, environment] of page.items.entries()) {
                const isRedacted = environment.contentRedacted === true || environment.contentArtifactId === null;
                let opened: ReturnType<typeof readDeploymentEnvironmentArtifactV1> | undefined;
                let title: string;
                let projectSourceName: string | null;
                if (isRedacted) {
                    title = SHARED_ENVIRONMENT_FALLBACK_TITLE;
                    projectSourceName = null;
                } else {
                    const read = contents[index];
                    if (!read || read.status !== 'fulfilled') { coverage = 'partial'; continue; }
                    const artifact = read.value;
                    const presentation = readEnvironmentPresentation(environment, artifact, sourceNames);
                    if (!presentation.label.ok) { coverage = 'partial'; continue; }
                    if (!presentation.opened.ok) coverage = 'partial';
                    opened = presentation.opened;
                    title = presentation.label.title;
                    projectSourceName = presentation.projectSourceName;
                }
                const current = currentByEnvironment.get(environment.id);
                let currentDeployment: DeploymentEnvironmentCollectionV1['items'][number]['currentDeployment'] = null;
                let currentReceiptContent: ReturnType<typeof readDeploymentReceiptArtifactV1> | undefined;
                if (current && hasDeploymentReceiptContentV1(current.receipt)) {
                    const receiptHeader = contents[page.items.length + current.index];
                    const artifact = receiptHeader?.status === 'fulfilled' ? receiptHeader.value : null;
                    const projection = readDeploymentReceiptArtifactHeaderV1(current.receipt, artifact);
                    if (projection.ok) {
                        currentReceiptContent = readDeploymentReceiptArtifactV1(current.receipt, artifact);
                        currentDeployment = projectCollectionReceipt(current.receipt, projection,
                            currentReceiptContent.ok ? currentReceiptContent.content : undefined);
                        if (!currentReceiptContent.ok) coverage = 'partial';
                    } else coverage = 'partial';
                } else if (current) currentDeployment = current.receipt;
                const runtimeTargetLink = runtimeByEnvironment.get(environment.id) ?? null;
                const managedDataTargetLink = managedDataEnvironments.get(environment.id);
                let liveAddress: string | null | undefined;
                if (addressMetadata && (runtimeTargetLink || environment.runtimeTargetLinkId === undefined)) {
                    if (!runtimeTargetLink?.activeDeploymentId) liveAddress = null;
                    else {
                        const active = servingById.get(runtimeTargetLink.activeDeploymentId);
                        if (active && hasDeploymentReceiptContentV1(active.receipt)) {
                            const read = contents[servingOffset + active.index];
                            const sameReceipt = current?.receipt.id === active.receipt.id
                                && current.receipt.contentArtifactId === active.receipt.contentArtifactId
                                && current.receipt.contentHeaderVersion === active.receipt.contentHeaderVersion
                                && current.receipt.contentBodyVersion === active.receipt.contentBodyVersion;
                            const opened = (sameReceipt ? currentReceiptContent : undefined)
                                ?? readDeploymentReceiptArtifactV1(active.receipt, read?.status === 'fulfilled' ? read.value : null);
                            if (opened.ok) {
                                const domains = domainsByEnvironment.get(environment.id);
                                const complete = page.coverage !== 'partial' && domains?.complete !== false;
                                if (query.previewPullRequestIds !== undefined && isOwnServerPreviewTargetV1(runtimeTargetLink)) {
                                    // The PR detail's ready Domain can be picked from this same admitted Artifact batch.
                                    for (const { domain, content } of domains?.items ?? []) {
                                        if (!isReadyDeploymentPreviewDomainV1(domain, runtimeTargetLink)) continue;
                                        const url = readDeploymentDomainServingUrlV1(content);
                                        if (url !== null) { liveAddress = url; break; }
                                    }
                                    if (liveAddress === undefined && complete) liveAddress = null;
                                } else {
                                    const receipt = { deployment: active.receipt, content: opened.content,
                                        facts: projectDeploymentReceiptUrlFactsV1(opened.content) };
                                    const resolved = resolveDeploymentLiveAddress(receipt, domains?.items ?? [], true);
                                    if (resolved) liveAddress = resolved.url;
                                    else if (!deploymentLiveAddressDemand(receipt, true) || complete) liveAddress = null;
                                }
                            } else coverage = 'partial';
                        }
                    }
                }
                let databaseMoveCandidate: boolean | undefined;
                if (opened?.ok && includeDatabaseMoveCandidates) {
                    if (managedDataTargetLink !== undefined) databaseMoveCandidate = true;
                    else if (selectDeploymentSingleDataMachineV1(runtimeTargetLink) !== null
                        && opened.content.definition.kind === 'stored'
                        && opened.content.template?.data?.length === 1
                        && opened.content.template.data[0]?.engine === 'postgres') {
                        databaseMoveCandidate = false;
                        databaseMoveChecks.push({ itemIndex: items.length, content: opened.content, runtimeTargetLink });
                    } else {
                        databaseMoveCandidate = false;
                    }
                }
                const databaseExports = opened?.ok ? projectDatabaseExports(opened.content) : undefined;
                items.push({ environment, title, projectSourceName,
                    ...(databaseExports?.length ? { databaseExports } : {}),
                    ...(opened?.ok && !environment.runtimeTargetLinkId && !runtimeTargetLink && opened.content.intendedPlatform
                        ? { intendedPlatform: opened.content.intendedPlatform } : {}),
                    ...(opened?.ok ? { backupConfigured: opened.content.backup !== undefined
                        && !('notNeeded' in opened.content.backup),
                        ...(includeDatabaseMoveCandidates
                            ? { databaseMoveCandidate: databaseMoveCandidate ?? false,
                                ...(managedDataTargetLink ? { managedDataTargetLink } : {}) } : {}),
                        previewTemplateConfigured: opened.content.previewTemplate !== undefined,
                        ...(opened.content.definition.kind === 'repository' && opened.content.definition.railpack
                            ? { railpack: true as const } : {}),
                        ...(opened.content.template ? { catalogTemplate: opened.content.template.templateRef } : {}) } : {}),
                    liveVersionTitle: currentDeployment && runtimeTargetLink?.activeDeploymentId === currentDeployment.id
                        ? currentDeployment.title ?? null : null,
                    ...(liveAddress === undefined ? {} : { liveAddress }),
                    ...(page.runtimeTargetLinks === undefined ? {} : { runtimeTargetLink }),
                    currentDeployment });
            }
            if (databaseMoveChecks.length > 0) {
                const candidates = await Promise.all(databaseMoveChecks.map(check =>
                    isDeploymentDatabaseMoveCandidateV1(check.content, check.runtimeTargetLink)));
                for (let index = 0; index < databaseMoveChecks.length; index += 1) {
                    const check = databaseMoveChecks[index]!;
                    items[check.itemIndex] = { ...items[check.itemIndex]!, databaseMoveCandidate: candidates[index]! };
                }
            }
            return { ok: true, value: { items, nextCursor: page.nextCursor,
                ...(page.totalCount === undefined ? {} : { totalCount: page.totalCount }),
                ...(page.nativePreviewAvailable === true ? { nativePreviewAvailable: true as const } : {}),
                ...(page.nativePreviews === undefined ? {} : { nativePreviews: page.nativePreviews }),
                ...(coverage === undefined ? {} : { coverage }) } };
        }),
        readEnvironment: (scope, environmentId, options) => scoped<DeploymentEnvironmentDetailV1>(scope, options, async account => {
            let inlineArtifacts: Parameters<DeploymentInventoryArtifactDelivery>[0] | undefined;
            const metadata = await readEnvironmentMetadata(scope, environmentId, options, admitted => { inlineArtifacts = admitted; });
            if (!metadata.ok) return metadata;
            const detail = metadata.value;
            if (detail.environment.contentArtifactId === null) {
                return { ok: true, value: { environment: detail.environment, content: null,
                    targetLinks: detail.targetLinks.map(targetLink => ({ targetLink })),
                    ...(detail.controller ? { controller: detail.controller } : {}) } };
            }
            if (detail.environment.contentRedacted === true) {
                const openedLinks = await openTargetLinks(account, detail.targetLinks.filter(hasDeploymentArtifactContentV1), options.signal, inlineArtifacts);
                if (!openedLinks.ok) return openedLinks;
                const openedById = new Map(openedLinks.value.map(row => [row.targetLink.id, row]));
                const hydratedTargetLinks: DeploymentEnvironmentDetailV1['targetLinks'] = detail.targetLinks.map(targetLink => {
                    const opened = openedById.get(targetLink.id);
                    return opened ? { targetLink, content: opened.content } : { targetLink };
                });
                return { ok: true, value: { environment: detail.environment, content: null, targetLinks: hydratedTargetLinks,
                    ...(detail.controller ? { controller: detail.controller } : {}) } };
            }
            const targetLinks: DeploymentEnvironmentDetailV1['targetLinks'] = detail.targetLinks.map(targetLink => ({ targetLink }));
            const runtime = selectDeploymentRuntimeTargetLinkV1({ environment: detail.environment, targetLinks });
            const platformLink = runtime?.source.kind === 'plugin' && runtime.contentArtifactId !== null ? runtime : undefined;
            // Send consumes its selected platform's authored method. Open that
            // link in the Environment batch, leaving retained link bodies closed.
            const [artifact, linkArtifact] = await readArtifactsByRow([detail.environment.contentArtifactId, platformLink?.contentArtifactId ?? null],
                ids => openOrReadAccountArtifactContents(account, ids, inlineArtifacts, { signal: options.signal,
                    ...(detail.pendingDeploy ? { includeAssociatedContentOpener: true } : {}) }));
            if (!artifact || artifact.status === 'rejected') return failure('deployment_content_unavailable');
            const environment = readDeploymentEnvironmentArtifactV1(detail.environment, artifact.value);
            if (!environment.ok) return failure(environment.error);
            let pendingDeployment: DeploymentEnvironmentDetailV1['pendingDeployment'];
            if (detail.pendingDeploy) {
                try {
                    const opened = await artifact.value?.openAssociatedContent?.(detail.pendingDeploy);
                    const intent = DeploymentPendingDeployStoredIntentV1Schema.safeParse(opened);
                    if (!intent.success) pendingDeployment = { status: 'unavailable', reason: 'deployment_content_unavailable' };
                    else if (!detail.pendingAdmission) pendingDeployment = { status: 'unavailable', reason: 'operation_unavailable' };
                    else if (intent.data.actionOperationId !== detail.pendingAdmission.actionOperationId
                        || intent.data.requestKey !== detail.pendingAdmission.requestKey) {
                        pendingDeployment = { status: 'unavailable', reason: 'deployment_conflict' };
                    } else pendingDeployment = { status: 'ready', intent: intent.data, admission: detail.pendingAdmission };
                } catch {
                    pendingDeployment = { status: 'unavailable', reason: 'deployment_content_unavailable' };
                }
            }
            if (platformLink) {
                const opened = readDeploymentTargetLinkArtifactV1(platformLink,
                    linkArtifact?.status === 'fulfilled' ? linkArtifact.value : null);
                if (!opened.ok) return failure(opened.error);
                const row = targetLinks.find(row => row.targetLink.id === platformLink.id);
                if (row) row.content = opened.content;
            }
            return { ok: true, value: { environment: detail.environment, content: environment.content, targetLinks,
                ...(pendingDeployment === undefined ? {} : { pendingDeployment }),
                ...(detail.savedSecretRevisions === undefined ? {} : { savedSecretRevisions: detail.savedSecretRevisions }),
                ...(detail.secretScope === undefined ? {} : { secretScope: detail.secretScope }),
                ...(detail.runtimeReinstall === undefined ? {} : { runtimeReinstall: detail.runtimeReinstall }),
                ...(detail.controller ? { controller: detail.controller } : {}) } };
        }),
        listHistory: (scope, environmentId, query, options) => scoped(scope, options, async account => {
            const result = await readReceiptHeaders(environmentId, query, options);
            if (!result.ok) return result;
            const page = result.value;
            // Visible attempts need their revision and recorded failure, which legacy headers do not carry.
            // Open this one page in a batch through the mode-aware Account owner, never one request per row.
            const contents = await readArtifactsByRow(page.items.map(row => row.contentArtifactId),
                ids => readAccountArtifactContents(account, ids, { signal: options.signal }));
            const documents = contents.map(read => read?.status === 'fulfilled' ? read.value : null);
            const value = projectDeploymentReceiptHistoryPageV1(page, documents);
            const opened = new Map(documents.flatMap(document => document ? [[document.artifactId, {
                artifactId: document.artifactId, header: document.header, body: document.body, revision: document.revision,
            }] as const] : []));
            latestHistory = opened.size ? {
                credentialKey: resolveAuthCredentialsScopeKey(account.credentials),
                accountMode: await account.resolveAccountMode(options.signal),
                documents: opened,
            } : undefined;
            return { ok: true, value };
        }),
        readReceipt,
    } satisfies DeploymentReadTransportV1 & Pick<UiDeploymentReadTransport, 'listPublicCollectorDomains'>;
    return { ...transport,
        listEnvironmentHeaders: (scope, query, options) => query.environmentIds?.length === 0 || query.previewPullRequestIds?.length === 0
            ? Promise.resolve({ ok: true, value: { items: [], nextCursor: null } })
            : scopedMetadata(scope, options, async () => {
                const metadata = await readEnvironmentPageMetadata(scope, query, options);
                if (!metadata.ok) return metadata;
                const page = metadata.value;
                return { ok: true, value: { items: page.items, nextCursor: page.nextCursor,
                    ...(page.currentDeployments === undefined ? {} : { currentDeployments: page.currentDeployments }),
                    ...(page.coverage === undefined ? {} : { coverage: page.coverage }) } };
            }),
        listReceiptHeadersBatch: (scope, query, options) => query.environmentIds.length === 0
            ? Promise.resolve({ ok: true, value: [] })
            : scoped(scope, options, async account => {
                const batch = await readDeploymentReceiptsBatch({ ...query, account, signal: options.signal });
                if (!batch.ok) return failure(batch.error);
                return { ok: true, value: batch.results };
            }),
        openReceiptHeaders: (scope, receipts, options) => receipts.length === 0
            ? Promise.resolve({ ok: true, value: { ok: true, items: [], nextCursor: null } })
            : scoped(scope, options, async account => {
                const contents = await readArtifactsByRow(receipts.map(row => row.contentArtifactId),
                    ids => readAccountArtifactContents(account, ids, { signal: options.signal }));
                const documents = contents.map(read => read?.status === 'fulfilled' ? read.value : null);
                return { ok: true, value: projectDeploymentReceiptHistoryPageV1({ items: receipts, nextCursor: null }, documents) };
            }),
        readEnvironmentTargetIdentity: (scope, environmentId, targetLinkId, options) => scoped(scope, options, async account => {
            const metadata = await readEnvironmentMetadata(scope, environmentId, options);
            if (!metadata.ok) return metadata;
            const { environment, targetLinks } = metadata.value;
            const link = targetLinks.find(candidate => candidate.id === targetLinkId);
            const source = link?.source;
            const declarations = readPluginAccountAvailability(account.accountLifetime.scope);
            const [[header], [artifact], manifest] = await Promise.all([
                environment.contentArtifactId === null ? [] : account.readArtifactHeaders([environment.contentArtifactId], { signal: options.signal }),
                link?.contentArtifactId != null ? readAccountArtifactContents(account, [link.contentArtifactId], { signal: options.signal }) : [],
                source?.kind === 'plugin' ? declarations.ensureAccountTargetDeclarations(source.contribution.pluginId)
                    .then(() => declarations.readCurrentAccountExecutionDeclarations()
                        .find(entry => entry.manifest.id === source.contribution.pluginId), () => undefined) : undefined,
            ]);
            const label = readEnvironmentName(environment, header);
            const platform = source && manifest
                ? createDeploymentTargetCatalogV1(listDeploymentTargetsFromManifestsV1([manifest])).read(source) : null;
            const openedLink = link && readDeploymentTargetLinkArtifactV1(link,
                artifact?.status === 'fulfilled' ? artifact.value : null);
            return { ok: true, value: {
                projectSourceId: environment.projectSourceId,
                ...(label.ok ? { name: label.title } : {}),
                ...(openedLink?.ok ? { targetName: readPlatformResourceName(openedLink.content)
                    ?? openedLink.content.nativeOrigin?.projectName ?? openedLink.title } : {}),
                // Only a platform's own name: a raw target kind ("ownServer") is never a name to show.
                ...(platform ? { platform: readDeploymentTargetDisplayNameV1(platform) } : {}),
            } };
        }),
        readEnvironmentNames: (scope, query, options) => scoped(scope, options, account =>
            readEnvironmentNamePage(scope, query.environmentId === undefined ? query
                : { environmentIds: [query.environmentId] }, options, account)),
        readTargetLinks: (scope, targetLinks, options) => scoped(scope, options, account =>
            openTargetLinks(account, targetLinks, options.signal)),
        async listEnvironments(scope, query, options) {
        const { allPages, findPreview, ...pageQuery } = query;
        if (!allPages) return transport.listEnvironments(scope, { ...pageQuery, findPreview }, options);
        const items: DeploymentEnvironmentCollectionV1['items'][number][] = [];
        let coverage: DeploymentEnvironmentCollectionV1['coverage'] = 'complete';
        let totalCount: number | undefined;
        let nativePreviewAvailable: true | undefined;
        let nativePreviews: DeploymentEnvironmentCollectionV1['nativePreviews'];
        let nativeLookup = findPreview;
        let cursor = pageQuery.cursor;
        do {
            const page = await transport.listEnvironments(scope, { ...pageQuery, cursor, findPreview: nativeLookup }, options);
            nativeLookup = undefined;
            if (!page.ok) return page;
            if (totalCount === undefined) totalCount = page.value.totalCount;
            items.push(...page.value.items);
            if (coverage !== 'partial' && page.value.coverage !== 'complete') coverage = page.value.coverage;
            nativePreviewAvailable ??= page.value.nativePreviewAvailable;
            nativePreviews ??= page.value.nativePreviews;
            cursor = page.value.nextCursor ?? undefined;
        } while (cursor !== undefined);
        return { ok: true, value: { items, nextCursor: null, ...(totalCount === undefined ? {} : { totalCount }),
            ...(coverage === undefined ? {} : { coverage }), ...(nativePreviewAvailable ? { nativePreviewAvailable } : {}),
            ...(nativePreviews === undefined ? {} : { nativePreviews }) } };
    } };
}
