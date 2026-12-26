import { isDemoRuntimeInstalled } from '@/sync/domains/state/demoRuntimeInstallation';
import { createNotAuthenticatedError } from '@/sync/runtime/connectivity/authErrors';
import { isResourceDataKeyAuthoredByAccount } from '@/sync/encryption/resourceDataKey';
import type { ApprovalProfileRulesChangeV1 } from '@happier-dev/protocol/artifacts/artifactMutationHttpV1';
import { demoUnavailableError } from '@/sync/runtime/demoUnavailable';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { pick } from 'zod/mini';
import type { CoordinationMessageRefV1 } from '@happier-dev/protocol/discussions/messageRefs';
import type { AccountEncryptionIdentity } from '@happier-dev/sync-client';
import { TokenStorage, areCredentialsEqual, isSignInHeldForNewKey, isTokenOnlyAuthCredentials, withAccountE2eeCustody, type AuthCredentials } from '@/auth/storage/tokenStorage';
import { AccountKeyAddedInAnotherTabError } from '@/sync/encryption/accountEncryptionMaterialUnavailable';
import { approvalArtifactBodyMatchesHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import type { ApprovalRequest } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { SettingsDeclarationActionOutputSchemasV1 } from '@happier-dev/protocol/actions/settingsDeclarationActionFamily';
import { ArtifactEncryption } from '@/sync/encryption/artifactEncryption';
import { computeCanonicalDomainSeparatedDigest, computeCanonicalDomainSeparatedKeyedDigest } from '@happier-dev/protocol/crypto/canonicalDigest';
import type { ArtifactIdScopeV1 } from '@happier-dev/protocol';
import type { ProjectSourceArtifactReadOptionsV1 } from '@happier-dev/protocol/projects/sources/projectSourceAttachmentAdmissionV1';
import { readCredentialAuthorityKind } from '@/auth/context/credentialAuthority';
import { admitHomeCredential, publishRecoveredHomeCredential, readHomeAccountDepartures, retainsHomeAccountCredential, retainsObservedHomeCredential, subscribeHomeCredentialChange, type HomeCredentialMutationEvent } from '@/sync/runtime/orchestration/homeAccountChange';
import { ArtifactHttpReadV1Schema, type ArtifactAccessGrantMutationResponseV1, type ArtifactAccessGrantsListResponseV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { completeArtifactAccessMutationPreparationV1 } from '@happier-dev/protocol/artifacts/artifactRecipientKeyPreparationV1';
import { admitItemRecipientsV1, type ItemSharesV1 } from '@happier-dev/protocol/teams/itemShareRecordV1';
import type { ReadArtifactShareAdmissions } from '@/sync/engine/artifacts/syncArtifacts';
import { readArtifactPublicLinksV1, type ArtifactPublicLinkReadProjectionV1 } from '@happier-dev/protocol/actions/executor/artifactPublicLinkActions';
import { createArtifactPublicLinkRequest } from '@/sync/api/artifacts/artifactPublicLinkRequest';
import { artifactKindRequiresSharedAudienceV1, readArtifactAudienceFactsV1, workflowDefinitionArtifactSharingAdapterV1 } from '@happier-dev/protocol/artifacts/artifactSharingV1';
import { loadAiLaunchProfileArtifacts, readAiLaunchProfileCollection } from '@happier-dev/protocol/profiles/read';
import type { ArtifactAccessActionTransportV1 } from '@happier-dev/protocol/actions/executor/artifactAccessActions';
import type { ArtifactActionInputV1, StorageInventoryInputV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import type { ArtifactOwnerV1 } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import { artifactHtmlBundleFromBodyV1, type ArtifactHtmlBundleV1 } from '@happier-dev/protocol/artifacts/artifactHtmlV1';
import type { ArtifactBlobReferenceV1, ArtifactSavedByV1, ArtifactWorkspaceSourceV1 } from '@happier-dev/protocol/artifacts/artifactBinaryV1';
import type { ArtifactPublicLinkKeyholdingResourceV1, WorkflowDefinitionArtifactOperations } from '@happier-dev/protocol/actions';
import type { RoleArtifactStoreV1 } from '@happier-dev/protocol/prompts/roles/accountRoleActions';
import type { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import type { HomeHubArtifactTransportV1 } from '@happier-dev/protocol/home';
import { REVIEW_ARTIFACT_KIND_V1, isArtifactAuthoredByOwnKeyCopyV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import type { ReviewHumanResourceV1 } from '@happier-dev/protocol/reviews/reviewHumanTransportV1';
import { bindReviewWorkflowLinkArtifactMutationV1, readReviewWorkflowLinkArtifactResultV1 } from '@happier-dev/protocol/artifacts/artifactMutationHttpV1';
import type { ReviewArtifactTransportV1, ReviewMetadataWriteV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { createEncryptionFromAuthCredentials } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { resolveScopedAccountEncryption } from '@/sync/encryption/scopedAccountEncryption';
import { fetchAccountEncryptionMode, fetchBorrowedAccountEncryptionCurrentness } from '@/sync/api/account/apiAccountEncryptionMode';
import { areServerProfileIdentifiersEquivalent, buildHomeConnectionDescriptorForProfile, getSavedHomeConnectionSnapshot, getServerProfileById, readActiveHomeTransport, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { canonicalizeServerUrl } from '@/sync/domains/server/url/serverUrlCanonical';
import { areAccountSettingsScopesEqual, type AccountSettingsScope } from '@/sync/domains/settings/scope/accountSettingsScope';
import { isFocusedAccountStoreScope } from '@/sync/domains/state/focusedAccountStoreScope';
import { storage } from '@/sync/domains/state/storageStore';
import { readHeldAccountSettings } from '@/sync/domains/settings/actionsSettings';
import { readAccountSettingsBaseline } from '@/sync/engine/settings/accountSettingsBaseline';
import { readObservedAccountSettingsRawSnapshot } from '@/sync/engine/settings/accountSettingsRawSnapshot';
import { createAccountSettingsMutation, type RawSettingsMutationOptions } from './accountSettingsMutation';
export type { RawSettingsMutationOptions } from './accountSettingsMutation';
import { settingsParse, type Settings } from '@/sync/domains/settings/settings';
import { createServerFetchAtEndpoint, StaleServerGenerationError, type ServerFetch, type ServerFetchOptions } from '@/sync/http/client';
import { bindCurrentAccountEncryptionObservation, captureAccountEncryptionObservationForHome, lendAccountEncryptionObservation, readAccountEncryptionObservationBinding, type AccountEncryptionObservationBinding } from '@/sync/http/accountEncryptionObservationBinding';
import { resolveServerScopedTransport } from '@/sync/runtime/orchestration/serverScopedRpc/resolveServerScopedTransport';
import { isHomeKnownUnreachable, throwIfHomeKnownUnreachable } from '@/sync/runtime/orchestration/serverScopedRpc/resolveServerAccountRequestContext';
import { createCapturedServerReadTransport } from '@/sync/runtime/orchestration/serverScopedRpc/capturedServerReadTransport';
import { createScopedResolutionSingleFlight } from '@/sync/runtime/orchestration/serverScopedRpc/scopedResolutionSingleFlight';
import { waitForServerReachable } from '@/sync/runtime/connectivity/serverReachabilitySupervisorPool';
import { readServerUnreachableFetchCode } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { mergeAbortSignals, throwIfAborted } from '@/utils/runtime/abortSignals';
import { parseToken } from '@/utils/auth/parseToken';
import { prepareArtifactHeaderForRevisionV1 } from '@happier-dev/protocol/artifacts/artifactHeaderRestorationV1';
import { createArtifactWithHeaderViaApi, artifactCatalogKeyOpening, decryptArtifactListItems, fetchArtifactDetailFromApi, openArtifactForCarriedAskFromApi, fetchArtifactDetailsFromApi, fetchArtifactsWithBodiesFromApi, openArtifactsWithBodiesFromApi, resolveArtifactDataKey, updateArtifactWithHeaderViaApi,
    fetchArtifactBodyRevisionsFromApi, fetchArtifactBinaryFromApi, lacksArtifactName, prepareOpenedArtifactViewFromApi, restoreArtifactBodyRevisionViaApi, retainOpenedArtifactBinaryRead, selectOpenedArtifactBodyRevision, type ArtifactBinaryReadContinuation, type ArtifactDataKeyCache, type ArtifactViewRead, type OpenedArtifactDetail } from '@/sync/engine/artifacts/syncArtifacts';
import { listArtifactHeadersV1, type ArtifactListPageOptionsV1 } from '@happier-dev/protocol/artifacts/artifactListSelectionV1';
import { createArtifactAccessApi, deleteArtifact as deleteArtifactApi, fetchArtifactListPage, fetchArtifactReadBatch, fetchArtifactRevisionHeaders, fetchStorageInventory, trimArtifactRevisions, encodeArtifactListCursor } from '@/sync/api/artifacts/apiArtifacts';
import { HappyError } from '@/utils/errors/errors';
import { projectArtifactOwnerFacts, readArtifactOwnerKey } from '@/sync/domains/artifacts/artifactOwnerAccess';
import type { Artifact, ArtifactBodyInput, ArtifactHeader, ArtifactLockedListItem, DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import { isEmbedWindowContext } from '@/embed/isEmbedWindowContext';
import { resolveHomeTarget as resolveCapturedHomeTarget, resolveHomeTargetFromDescriptor } from '@happier-dev/cli-common/homeTarget';
import { isActionEffectResult as isEffectResult } from '@/sync/domains/scope/actionAccountScopeError';
import { publishArtifactDeletion } from './artifactDeletionPublication';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { ScheduledMediaWorkerRecipientSchema } from '@happier-dev/protocol/artifacts/scheduledMediaKeyHandoff';
import { recoverBrowserApprovalClaim, retainBrowserApprovalClaim, type BrowserApprovalClaim } from './browserApprovalClaim';
import { readAccountResourceSealRecipient } from '@/sync/api/account/readAccountResourceSealRecipient';
import { prepareScopedAutomationArmingGrant, type ScopedAutomationArmingGrantInput } from './actionAccountAutomationArming';

import { prepareCrewArtifactUpdateV1 } from '@happier-dev/protocol/sessions/crews/crewArtifactV1';

// Share only title projections from live, exact Account reads. The full read keeps
// its own cancellation and codec. No title survives that read in this table.
const pendingArtifactTitles = new Map<string, Promise<string | null | undefined>>();

function waitForArtifactTitle(result: Promise<string | null | undefined>, signal?: AbortSignal) {
    if (!signal) return result;
    signal.throwIfAborted();
    return new Promise<string | null | undefined>((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        void result.then(title => {
            signal.removeEventListener('abort', abort);
            resolve(title);
        });
    });
}

function rethrowActionRequestError(error: unknown): never {
    if (error instanceof StaleServerGenerationError) {
        throw new HappyError('Action Account scope changed', false, { code: 'action_account_scope_changed' });
    }
    throw error;
}

/** Content this Account can't open. A locked Artifact keeps the row that says why, for `readLockedArtifact`. */
export function artifactContentUnavailable(artifact?: DecryptedArtifact | null): Error & Readonly<{ code: 'content_unavailable' }> {
    return artifact?.isDecrypted === false ? new LockedArtifactError(artifact) : Object.assign(new Error('Artifact content is unavailable'), { code: 'content_unavailable' as const });
}

/** The locked Artifact a refused open belongs to, so its page can say what the person is waiting for. */
export function readLockedArtifact(error: unknown): Extract<DecryptedArtifact, { isDecrypted: false }> | undefined {
    return error instanceof LockedArtifactError ? error.artifact : undefined;
}

class LockedArtifactError extends Error {
    readonly code = 'content_unavailable' as const;
    constructor(readonly artifact: Extract<DecryptedArtifact, { isDecrypted: false }>) { super('Artifact content is unavailable'); }
}

function readableArtifactHeader(artifact: DecryptedArtifact | null): ArtifactHeader {
    if (!artifact?.isDecrypted || !artifact.header) throw artifactContentUnavailable();
    return artifact.header;
}

function readableRawArtifactHeader(artifact: DecryptedArtifact | null): Readonly<Record<string, unknown>> {
    if (!artifact?.isDecrypted || !artifact.rawHeader) throw artifactContentUnavailable();
    return artifact.rawHeader;
}

const artifactAccessProjectionSchema = pick(ArtifactHttpReadV1Schema, { ownerAccountId: true, owner: true, access: true, canManageGrants: true, canDelete: true });
type ArtifactCreateOperation = Readonly<{ artifactId?: string; idScope?: ArtifactIdScopeV1; owner?: ArtifactOwnerV1; header: Readonly<Record<string, unknown>>; body: ArtifactBodyInput; savedBy?: ArtifactSavedByV1 | null; source?: ArtifactWorkspaceSourceV1; memoryDecisionSource?: CoordinationMessageRefV1; reviewMetadata?: ReviewMetadataWriteV1; signal?: AbortSignal }>;
type ArtifactUpdateOperation = Omit<Parameters<WorkflowDefinitionArtifactOperations['update']>[0], 'body' | 'savedBy'> & Readonly<{
    body?: ArtifactBodyInput;
    savedBy?: ArtifactSavedByV1 | null;
    reviewMetadata?: ReviewMetadataWriteV1;
    authorityCeiling?: Parameters<typeof updateArtifactWithHeaderViaApi>[0]['authorityCeiling'];
    submitUpdate?: Parameters<typeof updateArtifactWithHeaderViaApi>[0]['submitUpdate'];
    approvalProfileRulesChange?: ApprovalProfileRulesChangeV1;
    crewMutation?: true;
}>;
type ArtifactContentReadOptions = NonNullable<Parameters<WorkflowDefinitionArtifactOperations['read']>[1]> & ProjectSourceArtifactReadOptionsV1
    & Readonly<{ includeGrants?: boolean; includeAssociatedContentOpener?: boolean; revision?: ArtifactReadOptions['revision']; prepareRecipientKeys?: boolean }>;
export type ArtifactContentRead = NonNullable<Awaited<ReturnType<WorkflowDefinitionArtifactOperations['read']>>> & Readonly<{
    /** The exact opened row, retained by readers that also need its authenticated access metadata. */
    artifact: DecryptedArtifact;
    /** Local capability bound to this admitted resource's exact mode/key; never serialized. */
    openAssociatedContent?: (content: Readonly<{ t: 'plain'; v: unknown } | { t: 'encrypted'; c: string }>) => Promise<unknown>;
    sealAssociatedContent?: (value: unknown) => Promise<Readonly<{ t: 'plain'; v: unknown } | { t: 'encrypted'; c: string }>>;
    sealArtifactJsonBody?: (body: string) => Promise<string>;
    associatedContentCommitment?: (domain: string, components: readonly string[]) => string;
    storageMode: 'plain' | 'e2ee';
    ownerDisplayName?: DecryptedArtifact['ownerDisplayName'];
    publicAudience?: DecryptedArtifact['publicAudience'];
    grants?: ArtifactAccessGrantsListResponseV1['grants'] | null;
}>;
type ArtifactPublicLinkReadOptions = Readonly<{ prepareRecipientKeys?: boolean; projection?: ArtifactPublicLinkReadProjectionV1 }>;
type ArtifactHtmlBundleRead = Readonly<{ bundle: ArtifactHtmlBundleV1; revision: Readonly<{ headerVersion: number; bodyVersion: number }> }>;
type ArtifactReadOptions = ProjectSourceArtifactReadOptionsV1 & Readonly<{ prepareRecipientKeys?: boolean; fresh?: boolean; ownerOnly?: boolean; readShareAdmissions?: ReadArtifactShareAdmissions;
    revision?: ArtifactActionInputV1<'artifact.get'>['revision'] }>;
type ActionEffectClass = ReturnType<typeof getActionSpec>['sideEffectClass'];

function requireArtifactAccessProjection(artifact: DecryptedArtifact) {
    const projection = artifactAccessProjectionSchema.safeParse({ ...projectArtifactOwnerFacts(artifact), access: artifact.access });
    if (!projection.success || readArtifactOwnerKey(artifact) === undefined) throw artifactContentUnavailable();
    return projection.data;
}

/**
 * Bind a shared Action invocation to the requested Home and Account, without reading the Account's
 * encryption mode. The mode (`Account.encryptionMode`, the authority) is resolved once, on first use,
 * by `resolveAccountMode()`. `resolveAccountEncryption()` additionally resolves its keys: every operation here that depends on
 * them (settings baseline, artifacts) awaits it first, so a failed mode read fails that operation
 * closed. Actions that never touch encrypted content (Account Security, Machine Pools) skip the extra
 * round-trip and key derivation.
 */
export type ActionAccountRequestAuthorization = (request: Readonly<{
    path: string; method: string; headers: Headers; signal?: AbortSignal;
}>) => Promise<Readonly<Record<string, string>> | undefined>;

export async function captureLazyActionAccountContext(serverIdRaw: string, signal?: AbortSignal,
    requestAuthorization?: ActionAccountRequestAuthorization, expectedScope?: AccountSettingsScope | null) {
    const captured = await captureActionAccountPorts(serverIdRaw, signal, requestAuthorization, expectedScope, 'full');
    if (captured.kind === 'full') return captured.context;
    throw new Error('Expected full Action Account context');
}

/** Acquire an independently scoped Home request without constructing private content ports. */
export async function captureActionAccountTransport(expectedScope: AccountSettingsScope, signal?: AbortSignal) {
    const captured = await captureActionAccountPorts(expectedScope.serverId, signal, undefined, expectedScope, 'transport');
    if (captured.kind === 'transport') return captured.context;
    throw new Error('Expected Action Account request transport');
}

async function captureActionAccountPorts(serverIdRaw: string, signal: AbortSignal | undefined,
    requestAuthorization: ActionAccountRequestAuthorization | undefined, expectedScope: AccountSettingsScope | null | undefined,
    kind: 'full' | 'transport') {
    if (isDemoRuntimeInstalled()) throw demoUnavailableError('Account context');
    if (expectedScope === null) throw new HappyError('Action Account scope changed', false, { code: 'action_account_scope_changed' });
    const captured = await createLazyActionAccountContext(serverIdRaw, signal, requestAuthorization, kind);
    const { context } = captured;
    if (expectedScope !== undefined && !areAccountSettingsScopesEqual(context.accountLifetime.scope, expectedScope)) {
        context.dispose();
        throw new HappyError('Action Account scope changed', false, { code: 'action_account_scope_changed' });
    }
    return captured;
}

/** A signal that follows `source` until `release()`, then stays unaborted (`mergeAbortSignals` may return `source` itself). */
function followUntilIssued(source: AbortSignal): Readonly<{ signal: AbortSignal; release: () => void }> {
    const followed = new AbortController();
    if (source.aborted) followed.abort(source.reason);
    const follow = () => followed.abort(source.reason);
    source.addEventListener('abort', follow, { once: true });
    return { signal: followed.signal, release: () => source.removeEventListener('abort', follow) };
}

async function createLazyActionAccountContext(serverIdRaw: string, signal: AbortSignal | undefined,
    requestAuthorization: ActionAccountRequestAuthorization | undefined, kind: 'full' | 'transport') {
    const embed = isEmbedWindowContext() ? (await import('@/sync/sync')).sync.getEmbedSessionRequestContext() : null;
    if (embed) {
        if (serverIdRaw !== embed.serverId) throw new Error('action_home_not_found');
        const assertAccountCurrent = () => {
            if (!embed.isCurrent()) throw Object.assign(new Error('action_account_scope_changed'), { code: 'action_account_scope_changed' });
        };
        const assertCurrent = () => {
            throwIfAborted(signal);
            assertAccountCurrent();
        };
        const assertResultCurrent = (effectClass?: ActionEffectClass, invocationSignal = signal) => {
            if (!isEffectResult(effectClass)) { throwIfAborted(invocationSignal); assertAccountCurrent(); }
        };
        const embedAccountLifetime: ServerAccountScopeLifetime = {
            scope: { serverId: embed.serverId, accountId: embed.accountId }, isCurrent: embed.isCurrent, onRetire: embed.onRetire,
        };
        if (kind === 'transport') return { kind, context: { accountLifetime: embedAccountLifetime, serverIdentityId: undefined, credentials: embed.credentials,
            request: embed.request, dispose: () => {} } };
        const unavailable = async (): Promise<never> => { throw new Error('Account content is unavailable in an embed Session'); };
        const artifactUnavailable = async (): Promise<never> => { assertCurrent(); throw artifactContentUnavailable(); };
        const workflowArtifacts = {
            read: artifactUnavailable, readMany: artifactUnavailable, list: artifactUnavailable, create: artifactUnavailable,
            update: artifactUnavailable, delete: artifactUnavailable,
        } satisfies WorkflowDefinitionArtifactOperations & Required<Pick<WorkflowDefinitionArtifactOperations, 'readMany'>>;
        const artifactAccessGrants: ArtifactAccessActionTransportV1 = {
            list: artifactUnavailable, set: artifactUnavailable, remove: artifactUnavailable,
        };
        return { kind, context: {
            // The embed producer publishes its captured scope.endpointUrl as serverId.
            serverId: embed.serverId, endpointUrl: embed.serverId, serverIdentityId: undefined, accountId: embed.accountId,
            resolveHomeTarget: unavailable, shareableServerUrl: null,
            accountLifetime: embedAccountLifetime,
            accountOnlyLifetime: { scope: { serverId: embed.serverId, accountId: embed.accountId }, isCurrent: embed.isCurrent, onRetire: embed.onRetire },
            readBorrowedAccountEncryptionCurrentness: (operationSignal?: AbortSignal) =>
                fetchBorrowedAccountEncryptionCurrentness(embed.credentials, { request: embed.request, signal: operationSignal }),
            credentials: embed.credentials, credentialAuthorityKind: 'api_token' as const, invocationSignal: signal,
            request: embed.request, requestEffectReceipt: unavailable, requestHomeAction: undefined, readTransport: undefined, prepareRequest: undefined,
            assertCurrent, assertAccountCurrent, assertResultCurrent, dispose: () => {},
            resolveAccountMode: unavailable, resolveAccountEncryption: unavailable, withAccountEncryptionReadRequest: unavailable,
            withReconnectableReadRequest: unavailable,
            prepareAutomationArmingGrant: async (_input: ScopedAutomationArmingGrantInput, _signal?: AbortSignal) => null,
            readSettings: unavailable, readRawSettings: unavailable,
            readRawSettingsSnapshot: unavailable,
            readLaunchProfiles: unavailable, readLaunchProfileSnapshot: unavailable,
            mutateRawSettings: async (_mutate: (raw: Readonly<Record<string, unknown>>) => Record<string, unknown> | Promise<Record<string, unknown>>,
                options?: RawSettingsMutationOptions) => {
                    assertCurrent();
                    throwIfAborted(options?.signal);
                    return unavailable();
                }, readLiveSettings: () => null,
            runPrepared: async <T>(run: () => Promise<T>, effectClass?: ActionEffectClass): Promise<T> => {
                assertCurrent(); const result = await run(); assertResultCurrent(effectClass); return result;
            },
            fetchArtifact: async (_artifactId: string, _options?: ArtifactReadOptions) => unavailable(),
            readArtifact: async (_artifactId: string, _options?: ArtifactReadOptions): Promise<DecryptedArtifact | null> => artifactUnavailable(),
            prepareArtifactView: async (_artifact: DecryptedArtifact, _signal?: AbortSignal): Promise<ArtifactViewRead> => artifactUnavailable(),
            readArtifactHeader: async (_artifactId: string, _options?: Pick<ArtifactReadOptions, 'signal' | 'fresh'>): Promise<DecryptedArtifact | null> => artifactUnavailable(),
            openArtifactHeader: async (_artifact: Artifact, operationSignal?: AbortSignal): Promise<Readonly<Record<string, unknown>> | null> => {
                assertCurrent();
                throwIfAborted(operationSignal);
                const error = artifactContentUnavailable();
                throw createActionExecuteFailureError({ ok: false, errorCode: error.code, error: error.message });
            },
            readArtifactHeaders: async (_artifactIds: readonly string[], _options?: Pick<ArtifactReadOptions, 'signal' | 'fresh'>): Promise<PromiseSettledResult<DecryptedArtifact | null>[]> => artifactUnavailable(),
            readArtifactTitles: async (_artifactIds: readonly string[], _signal?: AbortSignal,
                _onReadyTitles?: (titles: ReadonlyMap<string, string | null>) => void): Promise<ReadonlyMap<string, string | null>> => artifactUnavailable(),
            resolveReviewResourceContext: async (_reviewId: string, _signal?: AbortSignal): Promise<ReviewHumanResourceV1 & Readonly<{
                associatedContentCommitment: (domain: string, components: readonly string[]) => string;
            }>> => artifactUnavailable(),
            readArtifactContent: async (_artifactId: string, _options?: ArtifactContentReadOptions): Promise<ArtifactContentRead | null> => artifactUnavailable(),
            readArtifactExposure: async (_artifactId: string, _signal?: AbortSignal): Promise<{
                grants: ArtifactAccessGrantsListResponseV1;
                publicShares: Awaited<ReturnType<typeof readArtifactPublicLinksV1>> | null;
            }> => artifactUnavailable(),
            openArtifactContents: async (_artifacts: Parameters<typeof openArtifactsWithBodiesFromApi>[0]['artifacts'], _options?: ArtifactContentReadOptions):
                Promise<PromiseSettledResult<ArtifactContentRead | null>[]> => artifactUnavailable(),
            readArtifactContents: async (_ids: readonly string[], _options?: ArtifactContentReadOptions):
                Promise<PromiseSettledResult<ArtifactContentRead | null>[]> => artifactUnavailable(),
            openArtifactForCarriedAsk: async (_artifactId: string, _signal?: AbortSignal): Promise<Awaited<ReturnType<typeof openArtifactForCarriedAskFromApi>> | null> => artifactUnavailable(),
            createArtifact: async (_header: Readonly<Record<string, unknown>>, _body: string) => unavailable(),
            createArtifactDocument: async (_input: ArtifactCreateOperation) => artifactUnavailable(),
            updateArtifactDocument: async (_input: ArtifactUpdateOperation) => artifactUnavailable(),
            updateArtifact: async (_artifactId: string, _header: ArtifactHeader, _body: string, _basis?: DecryptedArtifact, _onIssued?: () => void, _options?: Readonly<{ savedBy?: ArtifactSavedByV1 | null }>): Promise<DecryptedArtifact | null> => unavailable(),
            retainApprovalClaim: async (_artifactId: string): Promise<BrowserApprovalClaim['header'] | undefined> => undefined,
            clearApprovalClaim: (_artifactId: string) => {},
            workflowArtifacts, artifactAccessGrants, nameArtifact: async (_artifactId: string, _signal?: AbortSignal): Promise<void> => artifactUnavailable(), encodeArtifactListCursor,
            homeHubArtifactTransport: { read: artifactUnavailable, create: artifactUnavailable, update: artifactUnavailable } satisfies HomeHubArtifactTransportV1,
            listArtifacts: async (_options: Parameters<WorkflowDefinitionArtifactOperations['list']>[0]) => artifactUnavailable(),
            listArtifactRevisions: async (_input: ArtifactActionInputV1<'artifact.revisions.list'>, _signal?: AbortSignal) => artifactUnavailable(),
            trimArtifactRevisions: async (_artifactId: string, _signal?: AbortSignal) => artifactUnavailable(),
            restoreArtifactRevision: async (_input: ArtifactActionInputV1<'artifact.revisions.restore'>, _signal?: AbortSignal, _savedBy?: ArtifactSavedByV1) => artifactUnavailable(),
            readStorageInventory: async (_input: StorageInventoryInputV1,
                _signal?: AbortSignal) => artifactUnavailable(),
            readArtifactPublicLinkResource: async (_artifactId: string, _signal?: AbortSignal,
                _options?: ArtifactPublicLinkReadOptions): Promise<ArtifactPublicLinkKeyholdingResourceV1 | null> => artifactUnavailable(),
            readScheduledMediaRecipient: async (_signal?: AbortSignal): Promise<Readonly<{
                workerIdentity: string; recipientKeyId: string; publicKey: string;
            }>> => artifactUnavailable(),
            readArtifactHtmlBundle: async (_artifactId: string, _signal?: AbortSignal): Promise<ArtifactHtmlBundleRead> => artifactUnavailable(),
            retainArtifactBinaryRead: (_artifact: DecryptedArtifact) => undefined,
            readCapturedArtifactBinary: async (_read: ArtifactBinaryReadContinuation, _signal?: AbortSignal): Promise<Uint8Array> => artifactUnavailable(),
            readArtifactBinary: async (_artifactId: string, _reference: ArtifactBlobReferenceV1, _signal?: AbortSignal,
                _artifact?: DecryptedArtifact): Promise<Uint8Array> => artifactUnavailable(),
        } };
    }
    if (isEmbedWindowContext()) {
        const { AccountStorageCurrentnessUnavailableError } = await import('@/sync/encryption/accountStorageContext');
        throw new AccountStorageCurrentnessUnavailableError(undefined, 'unauthorized', 'action_home_signed_out');
    }
    const serverId = resolveServerProfileScopeIdForIdentifier(serverIdRaw);
    const profile = getServerProfileById(serverId);
    if (!profile) throw new Error('action_home_not_found');
    const capturedProfile = profile;
    const endpointUrl = profile.serverUrl;
    const shareableServerUrl = profile.shareableServerUrl ?? null;
    // Resolve only when a Home task needs it, using the Profile captured before
    // credential admission. A later focused Home cannot replace this target.
    const resolveHomeTarget = async () => {
        const descriptor = buildHomeConnectionDescriptorForProfile(profile);
        const savedProfile = { id: profile.id, serverUrl: profile.canonicalServerUrl ?? profile.serverUrl,
            webappUrl: profile.serverUrl };
        return descriptor
            ? resolveHomeTargetFromDescriptor({ descriptor, authority: 'current_connection', profile: savedProfile })
            : resolveCapturedHomeTarget({ input: { kind: 'saved_profile', profileRef: profile.id },
                readSavedProfile: async () => savedProfile });
    };
    const serverIdentityId = profile.serverIdentityId?.trim() || undefined;
    const controller = new AbortController();
    const abort = () => controller.abort();
    let admittedCredentials: AuthCredentials | null = null;
    let observeRetainedCredential: ((event: HomeCredentialMutationEvent) => void) | undefined;
    let liveWatches = 0;
    const watch = () => {
        // Actions retain their explicit Home/Account, including while focused
        // Sync reauthenticates. Transport availability is not Account retirement.
        // Before admission any write to this Home aborts. After it, only an Account leaving that is not
        // the admitted one does: admission itself may report the Home's previous Account leaving.
        const unsubscribe = subscribeHomeCredentialChange((event, { accountLeft }) => {
            if (!areServerProfileIdentifiersEquivalent(event.serverId, serverId)) return;
            if (!admittedCredentials || (accountLeft && !retainsHomeAccountCredential(admittedCredentials, event.credentials))) {
                abort();
            } else if (!accountLeft && !controller.signal.aborted) {
                observeRetainedCredential?.(event);
            }
        });
        liveWatches++;
        let stopped = false;
        return () => {
            if (stopped) return;
            stopped = true;
            liveWatches--;
            unsubscribe();
        };
    };
    const unsubscribe = watch();
    let browserApprovalClaims: Map<string, BrowserApprovalClaim> | undefined;
    const dispose = () => {
        if (browserApprovalClaims) {
            for (const claim of browserApprovalClaims.values()) claim.release();
            browserApprovalClaims.clear();
        }
        unsubscribe();
    };
    // A finished context holds no watch: an Account departure on its Home since admission retires it.
    let admittedDepartures: number | null = null;
    // The Home refused this sign-in: its Account left for that reason, not because the person changed Account.
    let signInRefused = false;
    const onAuthenticationRefusal = async (): Promise<void> => { signInRefused = true; };
    const assertAccountCurrent = () => {
        if (admittedDepartures !== null && readHomeAccountDepartures(serverId) !== admittedDepartures) abort();
        if (controller.signal.aborted) {
            if (signInRefused) throw createNotAuthenticatedError(401);
            throw Object.assign(new Error('action_account_scope_changed'), { code: 'action_account_scope_changed' });
        }
    };
    const assertCurrent = () => {
        throwIfAborted(signal);
        assertAccountCurrent();
    };
    // Disclose read content only in its current scope; an effect receipt stays true for its invoker.
    const assertResultCurrent = (effectClass?: ActionEffectClass, invocationSignal = signal) => {
        if (!isEffectResult(effectClass)) { throwIfAborted(invocationSignal); assertAccountCurrent(); }
    };
    try {
        throwIfAborted(signal);
        const storedCredentials = await TokenStorage.getCredentialsForServerUrl(profile.serverUrl, {
            serverId, storageReadFailure: 'surface',
        });
        assertCurrent();
        throwIfAborted(signal);
        if (!storedCredentials) {
            const { AccountStorageCurrentnessUnavailableError } = await import('@/sync/encryption/accountStorageContext');
            throw new AccountStorageCurrentnessUnavailableError(undefined, 'unauthorized', 'action_home_signed_out');
        }
        const credentials: AuthCredentials = storedCredentials;
        let currentCredentials = credentials;
        admittedCredentials = credentials;
        admitHomeCredential(serverId, credentials);
        const capturedDepartures = readHomeAccountDepartures(serverId);
        admittedDepartures = capturedDepartures;
        const credentialAuthorityKind = readCredentialAuthorityKind(credentials.token);
        const accountId = parseToken(credentials.token);
        const scope = { serverId, accountId };
        const accountLifetime: ServerAccountScopeLifetime = {
            scope,
            isCurrent: () => {
                try { assertCurrent(); return true; } catch { return false; }
            },
            // A finished invocation holds no credential watch, so it cannot keep shared answers.
            isReleased: () => liveWatches === 0,
            onRetire: (cancel: () => void) => {
                if (controller.signal.aborted || signal?.aborted) { cancel(); return { dispose: () => {} }; }
                controller.signal.addEventListener('abort', cancel, { once: true });
                signal?.addEventListener('abort', cancel, { once: true });
                return { dispose: () => {
                    controller.signal.removeEventListener('abort', cancel);
                    signal?.removeEventListener('abort', cancel);
                } };
            },
        };
        // Capability cleanup can outlive user cancellation, but can never
        // borrow a replacement Account. Reuse the original credential watch.
        const accountOnlyLifetime = {
            scope,
            isCurrent: () => { try { assertAccountCurrent(); return true; } catch { return false; } },
            onRetire: (cancel: () => void) => {
                if (controller.signal.aborted) { cancel(); return { dispose: () => {} }; }
                controller.signal.addEventListener('abort', cancel, { once: true });
                return { dispose: () => controller.signal.removeEventListener('abort', cancel) };
            },
        };
        const captureAccountEncryptionObservation = () => credentialAuthorityKind === 'api_token' ? undefined
            : captureAccountEncryptionObservationForHome({
                serverId, endpointUrl: profile.canonicalServerUrl ?? profile.serverUrl, credentials: currentCredentials,
                isCurrent: accountLifetime.isCurrent, signals: [controller.signal, signal],
            });
        // A context captured while the socket is down adopts the reconnect's observation as soon
        // as a verified Home carrier resolves, rather than making HTTP reads for the rest of its lifetime.
        let accountEncryptionObservation = captureAccountEncryptionObservation();
        let admittedRequestObservation: AccountEncryptionObservationBinding | null = null;
        const refreshAccountEncryptionObservation = () => {
            if (!accountEncryptionObservation?.isCurrent()) {
                accountEncryptionObservation = captureAccountEncryptionObservation();
            }
            return accountEncryptionObservation;
        };
        const adoptRequestObservation = (
            endpointRequest: ServerFetch,
            currentObservation: AccountEncryptionObservationBinding | undefined,
        ) => {
            admittedRequestObservation = currentObservation
                ? readAccountEncryptionObservationBinding(endpointRequest, currentCredentials)
                : null;
        };
        // A direct-HTTPS Home context can borrow its already-admitted live socket observation
        // before its first HTTP request runs; non-HTTPS carriers (e.g. relay/bridge) wait for
        // resolveServerScopedTransport to admit the carrier endpoint via adoptRequestObservation.
        const resolveCurrentRequestObservation = (): AccountEncryptionObservationBinding | null => {
            if (!accountLifetime.isCurrent() || credentialAuthorityKind === 'api_token') return null;
            if (admittedRequestObservation?.isCurrent()) return admittedRequestObservation;
            const requestProfile = kind === 'transport' ? getServerProfileById(serverId) : capturedProfile;
            if (!requestProfile || requestProfile.id !== capturedProfile.id
                || requestProfile.serverIdentityId !== capturedProfile.serverIdentityId
                || requestProfile.serverUrl !== capturedProfile.serverUrl
                || requestProfile.canonicalServerUrl !== capturedProfile.canonicalServerUrl
                || requestProfile.homeConnectionDescriptor?.revision !== capturedProfile.homeConnectionDescriptor?.revision) {
                return null;
            }
            const directEndpointUrl = canonicalizeServerUrl(requestProfile.canonicalServerUrl ?? requestProfile.serverUrl);
            if (!directEndpointUrl) return null;
            const descriptor = requestProfile.homeConnectionDescriptor
                ?? getSavedHomeConnectionSnapshot({ canonicalServerUrl: directEndpointUrl, serverIdentityId: requestProfile.serverIdentityId })?.homeConnectionDescriptor;
            let expectedRuntimeOrigin = directEndpointUrl;
            if (descriptor) {
                const focused = readActiveHomeTransport({
                    serverIdentityId: descriptor.homeServerIdentityId,
                    canonicalServerUrl: directEndpointUrl,
                });
                if (focused?.carrier === 'https' && focused.runtimeOrigin) {
                    expectedRuntimeOrigin = canonicalizeServerUrl(focused.runtimeOrigin);
                } else {
                    const onlyDirectHttps = descriptor.endpoints.length > 0
                        && descriptor.endpoints.every(endpoint => endpoint.kind === 'https'
                            && canonicalizeServerUrl(endpoint.url) === directEndpointUrl);
                    if (!onlyDirectHttps) return null;
                }
            }
            const current = refreshAccountEncryptionObservation();
            if (!current?.isCurrent() || current.homeCarrierEndpointId !== null) return null;
            if (!expectedRuntimeOrigin
                || canonicalizeServerUrl(current.endpointUrl) !== directEndpointUrl
                || canonicalizeServerUrl(current.runtimeOrigin) !== expectedRuntimeOrigin) {
                return null;
            }
            return current;
        };
        // Restricted reads retain their invocation's Action authorization; a
        // neutral Account transport cannot borrow mutation/claim admission.
        const prepareRequest = async (path: string, init: RequestInit | undefined): Promise<RequestInit | undefined> => {
            if (!requestAuthorization) return init;
            assertCurrent();
            const headers = new Headers(init?.headers);
            const authorization = await requestAuthorization({ path, method: (init?.method ?? 'GET').toUpperCase(),
                headers, signal: init?.signal ?? signal });
            for (const [key, value] of Object.entries(authorization ?? {})) headers.set(key, value);
            return authorization ? { ...init, headers } : init;
        };
        // Every Action owns an explicit Home target. Resolve it through the
        // canonical scoped carrier so a staged focus change cannot retarget an
        // Action through the ambient focused request path.
        const isCurrentHomeTransport = (requestProfile: typeof capturedProfile) => {
            const current = getServerProfileById(serverId);
            return current?.id === requestProfile.id
                && current.serverIdentityId === requestProfile.serverIdentityId
                && current.serverUrl === requestProfile.serverUrl
                && current.canonicalServerUrl === requestProfile.canonicalServerUrl
                && current.homeConnectionDescriptor?.revision === requestProfile.homeConnectionDescriptor?.revision;
        };
        const inheritedCredentialToken = credentials.token;
        const credentialBinding = {
            inheritedCredentialToken,
            readCurrentCredentials: () => {
                assertAccountCurrent();
                return currentCredentials;
            },
        };
        const bindReadTransport = () => kind === 'transport' || credentialAuthorityKind === 'api_token' ? undefined
            : createCapturedServerReadTransport({ serverId, profile, credentials: currentCredentials, accountEncryptionObservation,
                inheritedCredentialToken, onAuthenticationRefusal, ...(requestAuthorization ? { prepareRequest } : {}) });
        let readTransport = bindReadTransport();
        const updateCurrentCredentials = (next: AuthCredentials): void => {
            if (areCredentialsEqual(currentCredentials, next)) return;
            currentCredentials = next;
            readTransport = bindReadTransport();
        };
        observeRetainedCredential = (event) => {
            if (event.kind === 'credentials_set' && event.credentials && event.previousCredentials
                && areCredentialsEqual(currentCredentials, event.previousCredentials)
                && retainsObservedHomeCredential(currentCredentials, event)) {
                updateCurrentCredentials(event.credentials);
            }
        };
        const adoptCurrentCredentials = (recovered: AuthCredentials, previousToken: string): boolean => {
            if (areCredentialsEqual(currentCredentials, recovered)) return true;
            if (currentCredentials.token !== previousToken
                || !publishRecoveredHomeCredential(serverId, currentCredentials, recovered, capturedDepartures)) return false;
            updateCurrentCredentials(recovered);
            return true;
        };
        const adoptRecoveredCredentials = (recovered: AuthCredentials, issuedToken: string, requestProfile: typeof capturedProfile,
            requestSignal?: AbortSignal): boolean =>
            !requestSignal?.aborted && accountLifetime.isCurrent() && isCurrentHomeTransport(requestProfile)
            && adoptCurrentCredentials(recovered, issuedToken);
        // An answer that arrives after the offline verdict disproves it for this invocation: what the Home just did
        // must still be recorded there, and nothing else asks for that write again.
        let answeredWhileUnreachable = false;
        const noteHomeAnswer = <T>(answer: T): T => {
            answeredWhileUnreachable ||= isHomeKnownUnreachable(serverId);
            return answer;
        };
        const assertHomeMayAnswer = () => { if (!answeredWhileUnreachable) throwIfHomeKnownUnreachable(serverId); };
        type ActionAccountFetchOptions = ServerFetchOptions & Readonly<{ retainCapturedCredential?: true }>;
        function requestAtHome(path: string, init?: RequestInit, options?: ServerFetchOptions): Promise<Response>;
        function requestAtHome<T>(path: string, init: RequestInit | undefined, options: ActionAccountFetchOptions | undefined,
            consumeReceipt: (response: Response) => Promise<T>): Promise<T>;
        async function requestAtHome<T>(path: string, init?: RequestInit, options?: ActionAccountFetchOptions,
            consumeReceipt?: (response: Response) => Promise<T>): Promise<Response | T> {
            assertCurrent();
            const method = (init?.method ?? 'GET').toUpperCase();
            const mutation = method !== 'GET' && method !== 'HEAD' && !options?.recoveryRead;
            const effectReceipt = mutation && consumeReceipt !== undefined;
            // Account retirement withdraws future requests and active reads;
            // an admitted mutation retains its acknowledgement and caller cancellation.
            const cancellation = mergeAbortSignals([!mutation || consumeReceipt ? controller.signal : undefined, signal, init?.signal ?? undefined]);
            // A Home Action write keeps its issued answer through an Account departure: a self-deletion's
            // answer arrives after the Home signed that Account out. Its reads are recovery reads, not mutations.
            const issuedAnswer = effectReceipt && options?.retainCapturedCredential === true && cancellation.signal
                ? followUntilIssued(cancellation.signal) : null;
            try {
                throwIfAborted(cancellation.signal);
                const requestInit = await prepareRequest(path, { ...init, signal: issuedAnswer?.signal ?? cancellation.signal });
                // The retained index owns credentials for this Account, but routing belongs to
                // the saved Home profile at the time of each request.
                const requestProfile = kind === 'transport' ? getServerProfileById(serverId) : capturedProfile;
                if (!requestProfile || requestProfile.id !== capturedProfile.id
                    || (serverIdentityId && requestProfile.serverIdentityId !== serverIdentityId)) {
                    throw new HappyError('Action Account scope changed', false, { code: 'action_account_scope_changed' });
                }
                const isTransportCurrent = kind === 'transport' ? () => isCurrentHomeTransport(requestProfile) : undefined;
                const requestCredentials = options?.retainCapturedCredential ? credentials : currentCredentials;
                assertHomeMayAnswer();
                const transport = await resolveServerScopedTransport({ profile: requestProfile, credentials: requestCredentials, isCurrent: isTransportCurrent });
                try {
                    assertCurrent();
                    throwIfAborted(cancellation.signal);
                    const currentObservation = refreshAccountEncryptionObservation();
                    const endpointRequest = createServerFetchAtEndpoint({
                        ...transport,
                        endpointUrl: transport.canonicalServerUrl,
                        serverId,
                        credentials: requestCredentials,
                        ...(!options?.retainCapturedCredential ? credentialBinding : {}),
                        accountEncryptionObservation: currentObservation,
                        recoverStoredCredentials: !options?.retainCapturedCredential,
                        onAuthenticationRefusal,
                        onRecoveredCredentials: options?.retainCapturedCredential ? undefined
                            : (recovered, issuedToken) => adoptRecoveredCredentials(recovered, issuedToken, requestProfile, cancellation.signal),
                        signal: issuedAnswer?.signal ?? (effectReceipt ? controller.signal : cancellation.signal),
                        isCurrent: isTransportCurrent,
                    });
                    adoptRequestObservation(endpointRequest, currentObservation);
                    if (effectReceipt && consumeReceipt) {
                        return noteHomeAnswer(await endpointRequest(path, requestInit, { ...options, onIssued: () => {
                            // Only the Account signal stays attached while the issued receipt is read,
                            // and none for a Home Action's answer.
                            throwIfAborted(cancellation.signal);
                            issuedAnswer?.release();
                            cancellation.dispose();
                            options?.onIssued?.();
                        } }, consumeReceipt));
                    }
                    const response = noteHomeAnswer(consumeReceipt
                        ? await endpointRequest(path, requestInit, options, consumeReceipt)
                        : await endpointRequest(path, requestInit, options));
                    if (!mutation) assertCurrent();
                    return response;
                } finally {
                    try { await transport.release(); }
                    finally { if (!mutation) assertCurrent(); }
                }
            } catch (error) {
                return rethrowActionRequestError(error);
            } finally {
                issuedAnswer?.release();
                cancellation.dispose();
            }
        }
        const request: ServerFetch = bindCurrentAccountEncryptionObservation(requestAtHome, () => resolveCurrentRequestObservation());
        if (kind === 'transport') return { kind, context: {
            accountLifetime, serverIdentityId, get credentials() { return currentCredentials; }, request, dispose,
        } };
        const requestEffectReceipt = <T>(path: string, init: RequestInit, options: ServerFetchOptions,
            consumeReceipt: (response: Response) => Promise<T>) => requestAtHome(path, init, options, consumeReceipt);
        const requestHomeAction = <T>(path: string, init: RequestInit, options: ServerFetchOptions,
            consumeResponse: (response: Response) => Promise<T>) =>
            requestAtHome(path, init, { ...options, retainCapturedCredential: true }, consumeResponse);
        const withAccountScopedReadRequest = async <TResult>(operationSignal: AbortSignal | undefined,
            reachability: 'direct' | 'supervised' | 'reconnect', read: (request: ServerFetch, signal: AbortSignal,
                transport: Awaited<ReturnType<typeof resolveServerScopedTransport>>) => Promise<TResult>) => {
            if (reachability !== 'reconnect') assertHomeMayAnswer();
            const requestCredentials = currentCredentials;
            const transport = await resolveServerScopedTransport({ profile, credentials: requestCredentials });
            const cancellation = mergeAbortSignals([controller.signal, signal, operationSignal]);
            try {
                assertCurrent();
                throwIfAborted(cancellation.signal);
                const currentObservation = refreshAccountEncryptionObservation();
                const endpointRequest = createServerFetchAtEndpoint({
                    ...transport,
                    endpointUrl: transport.canonicalServerUrl,
                    serverId,
                    credentials: requestCredentials,
                    ...credentialBinding,
                    accountEncryptionObservation: currentObservation,
                    recoverStoredCredentials: true,
                    onRecoveredCredentials: (recovered, issuedToken) => adoptRecoveredCredentials(recovered, issuedToken, profile, cancellation.signal),
                    onAuthenticationRefusal,
                    // Mounted readiness retries this read until it succeeds. While the
                    // Home is unreachable it waits on the canonical reachability owner
                    // instead of re-requesting at the retry cadence.
                    superviseReachability: reachability === 'supervised',
                    isCurrent: accountLifetime.isCurrent,
                });
                adoptRequestObservation(endpointRequest, currentObservation);
                const scopedRequest: ServerFetch = lendAccountEncryptionObservation(
                    (path: string, init?: RequestInit, options?: ServerFetchOptions) => {
                        const requestInit = { ...init, signal: cancellation.signal };
                        if (reachability === 'reconnect' && requestAuthorization) {
                            return prepareRequest(path, requestInit).then(prepared => endpointRequest(path, prepared, options));
                        }
                        return endpointRequest(path, requestInit, options);
                    },
                    endpointRequest);
                const result = await read(scopedRequest, cancellation.signal, transport);
                assertCurrent();
                return result;
            } catch (error) {
                return rethrowActionRequestError(error);
            } finally {
                try { await transport.release(); }
                finally { cancellation.dispose(); }
                assertCurrent();
            }
        };
        const withAccountEncryptionReadRequest = <T>(operationSignal: AbortSignal | undefined,
            read: (request: ServerFetch, signal: AbortSignal) => Promise<T>) =>
            withAccountScopedReadRequest(operationSignal, 'direct', read);
        const waitForReadReconnect = async (transport: Awaited<ReturnType<typeof resolveServerScopedTransport>>,
            readSignal: AbortSignal) => {
            throwIfAborted(readSignal);
            const token = currentCredentials.token;
            await waitForServerReachable({ ...transport, serverUrl: transport.canonicalServerUrl, token,
                homeCarrier: transport.homeCarrier, ...(serverIdentityId ? { homeIdentityId: serverIdentityId } : {}),
                signal: readSignal, acceptAuthFailed: true, recheckAfterFailure: true });
        };
        const withReconnectableReadRequest = <T>(operationSignal: AbortSignal | undefined,
            read: (request: ServerFetch, signal: AbortSignal) => Promise<T>) =>
            withAccountScopedReadRequest(operationSignal, 'reconnect', async (scopedRequest, readSignal, transport) => {
                for (;;) {
                    try { return await read(scopedRequest, readSignal); }
                    catch (error) {
                        if (!readServerUnreachableFetchCode(error)) throw error;
                        await waitForReadReconnect(transport, readSignal);
                    }
                }
            });
        const loadAccountMode = (operationSignal?: AbortSignal) => withAccountScopedReadRequest(operationSignal, 'supervised',
            async (modeRequest, modeSignal, transport) => {
                const readMode = () => fetchAccountEncryptionMode(currentCredentials,
                    { request: modeRequest, readTransport, signal: modeSignal, usage: 'identity', includeIdentity: true });
                try { return await readMode(); }
                catch (error) {
                    if (!readTransport || !readServerUnreachableFetchCode(error)) throw error;
                    // The shared currentness attempt settles before this Action waits for its Home.
                    await waitForReadReconnect(transport, modeSignal);
                    return await readMode();
                }
            });
        const readBorrowedAccountEncryptionCurrentness = (operationSignal?: AbortSignal) =>
            requestAuthorization
                ? fetchBorrowedAccountEncryptionCurrentness(currentCredentials, { request, signal: operationSignal })
                : withAccountScopedReadRequest(operationSignal, 'direct', (projectionRequest, projectionSignal) =>
                    fetchBorrowedAccountEncryptionCurrentness(currentCredentials,
                        { request: projectionRequest, readTransport, signal: projectionSignal }));
        type CapturedAccountMode = Awaited<ReturnType<typeof loadAccountMode>>;
        let accountMode: CapturedAccountMode | null = null;
        const accountModeReads = createScopedResolutionSingleFlight<CapturedAccountMode>();
        const resolveAccountModeWitness = (operationSignal?: AbortSignal) => {
            assertCurrent();
            throwIfAborted(operationSignal);
            if (accountMode !== null) return Promise.resolve(accountMode);
            return accountModeReads.run('mode', loadAccountMode, {
                signal: operationSignal,
                onResolved: (mode, live) => { if (live) accountMode = mode; },
            });
        };
        const resolveAccountMode = async (operationSignal?: AbortSignal) => (await resolveAccountModeWitness(operationSignal)).mode;
        const loadAccountEncryption = async (operationSignal?: AbortSignal, admittedIdentity?: AccountEncryptionIdentity) => {
            const { mode: accountMode, pqEnrollmentAvailable, identity } = admittedIdentity
                ? { mode: admittedIdentity.mode, pqEnrollmentAvailable: admittedIdentity.pqEnrollmentAvailable, identity: admittedIdentity }
                : await resolveAccountModeWitness(operationSignal);
            if (accountMode !== 'plain' && isTokenOnlyAuthCredentials(credentials)) {
                const current = await TokenStorage.getCredentialsForServerUrl(endpointUrl, { serverId });
                if (current && isSignInHeldForNewKey(current)) throw new AccountKeyAddedInAnotherTabError();
            }
            const encryption = accountMode === 'plain' ? null : identity?.rotatedContentKeyFingerprint
                ? await resolveScopedAccountEncryption({ serverId, serverUrl: endpointUrl, credentials, observedIdentity: identity })
                : await createEncryptionFromAuthCredentials(credentials);
            assertCurrent();
            return { accountMode, encryption, ...(identity ? { identity } : {}),
                ...(pqEnrollmentAvailable ? { pqEnrollmentAvailable } : {}) };
        };
        type CapturedAccountEncryption = Awaited<ReturnType<typeof loadAccountEncryption>>;
        let accountEncryption: CapturedAccountEncryption | null = null;
        const accountEncryptionReads = createScopedResolutionSingleFlight<CapturedAccountEncryption>();
        const resolveAccountEncryption = (operationSignal?: AbortSignal, admittedIdentity?: AccountEncryptionIdentity) => {
            assertCurrent();
            throwIfAborted(operationSignal);
            if (admittedIdentity) return loadAccountEncryption(operationSignal, admittedIdentity);
            if (accountEncryption !== null) return Promise.resolve(accountEncryption);
            return accountEncryptionReads.run('encryption', signal => loadAccountEncryption(signal), {
                signal: operationSignal,
                onResolved: (value, live) => { if (live) accountEncryption = value; },
            });
        };
        // The existing artifact codec requires an invocation-local key map. Never reuse the
        // focused sync singleton's Account-owned keys or publish a background Home into it.
        const artifactDataKeys: ArtifactDataKeyCache = new Map();
        const canPublish = () => {
            return accountLifetime.isCurrent() && isFocusedAccountStoreScope(scope);
        };
        const artifactParams = async () => {
            assertCurrent();
            const { accountMode, encryption } = await resolveAccountEncryption();
            assertCurrent();
            return { request, readTransport, serverId, accountId, homeId: serverIdentityId, isCurrent: accountLifetime.isCurrent, credentials, accountMode, encryption, artifactDataKeys,
                // Only this focused Account's admitted rows can seed a list or
                // exact-header read. Background Homes retain invocation-local custody.
                previousArtifacts: canPublish() ? storage.getState().artifacts : undefined };
        };
        const withArtifactReadSignal = async <T>(operationSignal: AbortSignal | undefined,
            operation: (borrowerSignal: AbortSignal | undefined) => Promise<T>): Promise<T> => {
            assertCurrent();
            try {
                const result = await withActionAccountRequestSignal({ accountLifetime, invocationSignal: signal }, operationSignal, operation);
                assertCurrent();
                return result;
            } catch (error) {
                assertCurrent();
                throw error;
            }
        };
        const artifactTitleReadKey = (artifactId: string) => {
            const transport = readTransport;
            // A restricted Action transport never lends to a neutral signed-in list.
            return transport?.sharedReadKey ? JSON.stringify([transport.key, accountId, artifactId]) : undefined;
        };
        /** A delivery inside a share follows the record as that share leaves it; every other read follows the saved one. */
        const readSharesOf = ({ shares }: Readonly<{ shares?: ItemSharesV1 }> = {}): Readonly<{ readShareAdmissions?: ReadArtifactShareAdmissions }> =>
            shares ? { readShareAdmissions: async () => census => admitItemRecipientsV1(shares, census.artifactId) } : {};
        const readArtifactDetail = async (artifactId: string, options?: ArtifactReadOptions): Promise<OpenedArtifactDetail | null> => {
            return withArtifactReadSignal(options?.signal, async borrowerSignal => {
                const params = { ...await artifactParams(), artifactId, signal: borrowerSignal,
                    projectSourceId: options?.projectSourceId,
                    projectSourcePatch: options?.projectSourcePatch, attaching: options?.attaching,
                    prepareRecipientKeys: options?.prepareRecipientKeys, fresh: options?.fresh, ownerOnly: options?.ownerOnly,
                    readShareAdmissions: options?.readShareAdmissions, ...readSharesOf(options) };
                const reading = fetchArtifactDetailFromApi(params);
                const key = !options?.fresh && !options?.revision && !options?.ownerOnly
                    && !options?.projectSourceId && !options?.projectSourcePatch ? artifactTitleReadKey(artifactId) : undefined;
                if (key && !pendingArtifactTitles.has(key)) {
                    const title = reading.then(detail => {
                        assertCurrent();
                        return detail?.artifact.isDecrypted ? detail.artifact.title ?? null : undefined;
                    }).catch(() => undefined);
                    pendingArtifactTitles.set(key, title);
                    void title.then(() => pendingArtifactTitles.delete(key));
                }
                const detail = await reading;
                if (!detail || !options?.revision) return detail;
                const artifact = await selectOpenedArtifactBodyRevision(params, detail.artifact, options.revision);
                return artifact ? { ...detail, artifact } : null;
            });
        };
        const fetchArtifactDetail = async (artifactId: string, options?: ArtifactReadOptions): Promise<OpenedArtifactDetail | null> => {
            const detail = await readArtifactDetail(artifactId, options);
            const artifact = detail?.artifact;
            if (artifact?.rawHeader?.approvalStatus === 'executing') {
                const recovered = await recoverBrowserApprovalClaim({
                    scope, artifact, write: (basis, header, body) => updateArtifact(artifactId, header, body, basis, undefined, { savedBy: null }),
                });
                assertCurrent();
                if (recovered) {
                    publishHomeAccountChange(serverId, [artifactId], { changeKinds: ['artifact'] });
                    return { artifact: recovered };
                }
            }
            if (canPublish()) {
                // One read publishes one row, without claiming inventory readiness.
                if (artifact) storage.getState().updateArtifact(artifact);
                else storage.getState().deleteArtifact(artifactId, 'unavailable');
            }
            return detail;
        };
        const readArtifact = async (artifactId: string, options?: ArtifactReadOptions) =>
            (await readArtifactDetail(artifactId, options))?.artifact ?? null;
        const fetchArtifact = async (artifactId: string, options?: ArtifactReadOptions) =>
            (await fetchArtifactDetail(artifactId, options))?.artifact ?? null;
        // `basis` is the exact read a caller validated its change against; its
        // versions become the CAS expectation. Without one, the latest row is.
        const updateArtifact = async (artifactId: string, header: ArtifactHeader, body: string, basis?: DecryptedArtifact, onIssued?: () => void, options?: Readonly<{ savedBy?: ArtifactSavedByV1 | null }>): Promise<DecryptedArtifact | null> => {
            const current = basis ?? await fetchArtifact(artifactId, { fresh: true });
            const artifactOptions = await artifactParams();
            let committed: DecryptedArtifact | null = null;
            await updateArtifactWithHeaderViaApi({
                ...artifactOptions, artifactId, header, body,
                ...(options?.savedBy !== undefined ? { savedBy: options.savedBy } : {}),
                expectedRevision: current?.bodyVersion === undefined ? undefined
                    : { headerVersion: current.headerVersion, bodyVersion: current.bodyVersion },
                ...(onIssued ? { request: ((path, init, reqOptions) => artifactOptions.request(path, init, {
                    ...reqOptions,
                    ...(init?.method === 'POST' ? { onIssued: () => { onIssued(); reqOptions?.onIssued?.(); } } : {}),
                })) satisfies ServerFetch } : {}),
                basis: current,
                getArtifact: (id) => canPublish() ? storage.getState().artifacts[id] : undefined,
                updateArtifact: (artifact: DecryptedArtifact) => {
                    committed = artifact;
                    if (canPublish()) storage.getState().updateArtifact(artifact);
                },
            });
            assertCurrent();
            return committed;
        };
        const readArtifactHeaders = async (artifactIds: readonly string[], options?: Pick<ArtifactReadOptions, 'signal' | 'fresh'>): Promise<PromiseSettledResult<DecryptedArtifact | null>[]> =>
            withArtifactReadSignal(options?.signal, async borrowerSignal => {
                assertCurrent();
                if (artifactIds.length === 0) return [];
                const params = await artifactParams();
                const results = await fetchArtifactReadBatch(credentials, artifactIds, {
                    request, readTransport, signal: borrowerSignal, fresh: options?.fresh, projection: 'headers',
                });
                assertCurrent();
                const opened = await decryptArtifactListItems({ ...params,
                    artifacts: results.flatMap(result => result.ok ? [result.artifact] : []),
                    includeBody: false });
                assertCurrent();
                const byId = new Map(opened.flatMap(artifact => artifact ? [[artifact.id, artifact] as const] : []));
                return Promise.allSettled(results.map(async result => {
                    if (!result.ok) {
                        if (result.error === 'artifact_not_found') return null;
                        throw new HappyError(result.error, result.retryable, { code: result.error, status: result.status });
                    }
                    const artifact = byId.get(result.artifactId);
                    if (!artifact) throw artifactContentUnavailable();
                    return artifact;
                }));
            });
        const readArtifactTitles = (artifactIds: readonly string[], signal?: AbortSignal,
            onReadyTitles?: (titles: ReadonlyMap<string, string | null>) => void): Promise<ReadonlyMap<string, string | null>> =>
            withArtifactReadSignal(signal, async borrowerSignal => {
                const titles = new Map<string, string | null>();
                const unread: string[] = [];
                const reading: Promise<readonly [string, string | null | undefined]>[] = [];
                const readHeaders = async (ids: readonly string[]) => {
                    if (ids.length === 0) return;
                    const headers = await readArtifactHeaders(ids, { signal: borrowerSignal });
                    ids.forEach((id, index) => {
                        const result = headers[index];
                        const row = result?.status === 'fulfilled' ? result.value : null;
                        titles.set(id, row?.isDecrypted ? row.title ?? null : null);
                    });
                };
                for (const id of artifactIds) {
                    const key = artifactTitleReadKey(id);
                    const pending = key ? pendingArtifactTitles.get(key) : undefined;
                    if (!pending) unread.push(id);
                    else reading.push(waitForArtifactTitle(pending, borrowerSignal).then(title =>
                        [id, key === artifactTitleReadKey(id) ? title : undefined] as const));
                }
                const [, borrowed] = await Promise.all([
                    readHeaders(unread).then(() => {
                        if (onReadyTitles && reading.length) {
                            assertCurrent();
                            borrowerSignal?.throwIfAborted();
                            onReadyTitles(new Map(titles));
                        }
                    }),
                    Promise.all(reading),
                ]);
                const fallback: string[] = [];
                for (const [id, title] of borrowed) {
                    if (title === undefined) fallback.push(id);
                    else titles.set(id, title);
                }
                // A body can be unavailable even when this Account can open its header.
                await readHeaders(fallback);
                return titles;
            });
        const readArtifactHeader = async (artifactId: string, options?: Pick<ArtifactReadOptions, 'signal' | 'fresh'>): Promise<DecryptedArtifact | null> => {
            const [result] = await readArtifactHeaders([artifactId], options);
            if (!result) throw artifactContentUnavailable();
            if (result.status === 'rejected') throw result.reason;
            return result.value;
        };
        const accessApi = createArtifactAccessApi(credentials, { request, readTransport, serverId });
        const requestPublicLink = createArtifactPublicLinkRequest({ credentials, request, assertCurrent });
        /** A header made before items named themselves gets its name through an ordinary save, with the version it then has where its kind states one. Answers whether it saved. */
        const saveArtifactName = async (artifact: DecryptedArtifact, operationSignal?: AbortSignal): Promise<boolean> => {
            if (!artifact.rawHeader || artifact.bodyVersion === undefined || !await lacksArtifactName(artifact, artifactDataKeys)) return false;
            const expectedRevision = { headerVersion: artifact.headerVersion, bodyVersion: artifact.bodyVersion };
            const header = prepareArtifactHeaderForRevisionV1({ artifactId: artifact.id, header: artifact.rawHeader, body: artifact.body ?? null, expectedRevision,
                nextRevision: { ...expectedRevision, headerVersion: expectedRevision.headerVersion + 1 } });
            const saved = await updateArtifactDocument({ artifactId: artifact.id, header, signal: operationSignal, expectedRevision }, artifact);
            if (!saved.ok) throw createActionExecuteFailureError({ ok: false, errorCode: 'artifact_encryption_material_unavailable', error: 'artifact_encryption_material_unavailable' });
            return true;
        };
        const nameArtifact = async (artifactId: string, operationSignal?: AbortSignal): Promise<void> => {
            const artifact = await fetchArtifact(artifactId, { signal: operationSignal, fresh: true, prepareRecipientKeys: false });
            if (artifact) await saveArtifactName(artifact, operationSignal);
        };
        const prepareArtifact = async (artifactId: string, onKeyRefusal: 'fail' | 'keep_receipt', operationSignal?: AbortSignal, shares?: ItemSharesV1) => {
            // A held pre-operation census cannot witness the resulting audience.
            const read = () => fetchArtifact(artifactId, { signal: operationSignal, fresh: true,
                ...(shares ? { shares } : {}) });
            let artifact = await read();
            // An item without its name was sealed for nobody. A share gives it the name and delivers then.
            if (artifact && onKeyRefusal === 'fail' && await saveArtifactName(artifact, operationSignal)) artifact = await read();
            if (!artifact) throw Object.assign(new Error('artifact_not_found'), { code: 'artifact_not_found' });
            // The key this device has to pass on can't be opened, so the recipient got none.
            if (artifact.availability?.kind === 'locked') {
                throw createActionExecuteFailureError({ ok: false, errorCode: 'artifact_encryption_material_unavailable', error: 'artifact_encryption_material_unavailable' });
            }
            readableArtifactHeader(artifact);
            assertCurrent();
        };
        const withArtifactPreparation = async (onKeyRefusal: 'fail' | 'keep_receipt', artifactId: string, mutate: () => Promise<ArtifactAccessGrantMutationResponseV1>, operationSignal?: AbortSignal, shares?: ItemSharesV1) => {
            assertCurrent();
            throwIfAborted(operationSignal);
            const result = await mutate();
            // A committed self-revocation has no readable audience for this caller.
            // Preserve the mutation result rather than reopening the inaccessible Artifact.
            if (result.access === null) {
                artifactDataKeys.delete(artifactId);
                if (canPublish()) storage.getState().deleteArtifact(artifactId, 'unavailable');
                return result;
            }
            return completeArtifactAccessMutationPreparationV1({ result, onKeyRefusal, prepare: () => prepareArtifact(artifactId, onKeyRefusal, operationSignal, shares) });
        };
        const artifactAccessGrants: ArtifactAccessActionTransportV1 = {
            list: async (input, operationSignal) => {
                assertCurrent();
                throwIfAborted(operationSignal);
                const result = await accessApi.list(input, operationSignal);
                // Reading the roster has no content/key-preparation demand.
                assertCurrent();
                return result;
            },
            set: (input, operationSignal, shares) => withArtifactPreparation('fail', input.artifactId, () => accessApi.set(input, operationSignal), operationSignal, shares),
            remove: (input, operationSignal, shares) => withArtifactPreparation('keep_receipt', input.artifactId, () => accessApi.remove(input, operationSignal), operationSignal, shares),
        };
        const projectArtifactListItem = (artifact: Pick<Artifact, 'id' | 'kindHint' | 'bodyVersion' | 'headerVersion' | 'seq' | 'createdAt' | 'updatedAt' | 'owner' | 'ownerAccountId' | 'canManageGrants' | 'canDelete' | 'ownerDisplayName' | 'access' | 'sharedTeamIds' | 'sharedWithTeamScope' | 'publicAudience' | 'storedSizeBytes' | 'hasBinaryBody'>,
            opened: DecryptedArtifact | null | undefined, includeBody?: boolean, availability?: ArtifactLockedListItem['availability']) => ({
                artifactId: artifact.id, header: opened?.isDecrypted && opened.rawHeader ? opened.rawHeader : {},
                ...(availability ? { availability, kindHint: artifact.kindHint } : {}),
                ...(artifact.storedSizeBytes === undefined ? {} : { storedSizeBytes: artifact.storedSizeBytes }),
                ...(opened?.isDecrypted && artifact.hasBinaryBody ? { hasBinaryBody: true as const } : {}),
                ...(artifact.bodyVersion !== undefined ? { bodyVersion: artifact.bodyVersion } : {}),
                ...(opened?.isDecrypted ? { provenance: opened.provenance } : {}),
                ...(includeBody && opened?.isDecrypted ? { body: opened.body, bodyVersion: opened.bodyVersion } : {}),
                headerVersion: artifact.headerVersion, seq: artifact.seq, createdAt: artifact.createdAt, updatedAt: artifact.updatedAt,
                ...projectArtifactOwnerFacts(artifact), access: artifact.access,
                ...(artifact.ownerDisplayName === undefined ? {} : { ownerDisplayName: artifact.ownerDisplayName }),
                ...(artifact.sharedTeamIds === undefined ? {} : { sharedTeamIds: artifact.sharedTeamIds }),
                ...(artifact.sharedWithTeamScope === undefined ? {} : { sharedWithTeamScope: artifact.sharedWithTeamScope }),
                publicAudience: availability ? artifact.publicAudience : opened?.publicAudience,
            });
        const listArtifacts = async (options: ArtifactListPageOptionsV1) => {
                // Explicit Account Actions own their capture; Session bootstrap cannot hold their reads.
                assertCurrent();
                const skillInventoryReadStartedWith = options.coarseKind === 'skill' && canPublish()
                    ? storage.getState().artifacts : undefined;
                const page = await withArtifactReadSignal(options.signal, async borrowerSignal => {
                    // This finite Action reports failure to its presenter, which owns visible Retry.
                    const readOptions = { request, readTransport, ...options, serverId, signal: borrowerSignal, retry: 'none' as const };
                    if (options.sharedFolderId !== undefined) {
                        return fetchArtifactListPage(credentials, { ...readOptions, sharedFolderId: options.sharedFolderId });
                    }
                    return options.sharedWithTeamId === undefined ? fetchArtifactListPage(credentials, readOptions)
                        : fetchArtifactListPage(credentials, { ...readOptions, sharedWithTeamId: options.sharedWithTeamId });
                });
                const artifacts = page.items;
                assertCurrent();
                const readable = artifacts.filter((artifact): artifact is Artifact => !('availability' in artifact));
                // Demanded Skills, prompt bundle and saved Workflow headers consume private
                // maker attribution (a Workflow library row's `savedBy`, also on its exact read).
                // Other inventories retain their existing content-only discovery cost.
                const openedArtifacts = readable.length === 0 ? [] : await decryptArtifactListItems({ ...await artifactParams(), artifacts: readable,
                    ...artifactCatalogKeyOpening, includeBody: options.includeBody, includeProvenance: options.includeBody === true || options.coarseKind === 'skill'
                        || options.kinds?.includes('prompt_bundle.v2') === true
                        || options.kinds?.includes(workflowDefinitionArtifactSharingAdapterV1.kind) === true });
                assertCurrent();
                if (skillInventoryReadStartedWith && openedArtifacts.length > 0 && canPublish()) {
                    throwIfAborted(options.signal);
                    // The focused Account's partial Skill page supplies addressable rows for
                    // later revisions and deletes, without resolving inventory membership.
                    storage.getState().applyArtifacts(openedArtifacts, skillInventoryReadStartedWith, undefined, 'partial');
                }
                const items = [];
                let coverage: 'complete' | 'partial' = page.skippedRows ? 'partial' : 'complete';
                let openedIndex = 0;
                for (const artifact of artifacts) {
                    if ('availability' in artifact) {
                        coverage = 'partial';
                        items.push(projectArtifactListItem(artifact, null, false, artifact.availability));
                        continue;
                    }
                    const opened = openedArtifacts[openedIndex++] ?? null;
                    // Unopened headers cannot be classified; body failures keep
                    // their readable header for the owning document's typed result.
                    if (!opened?.isDecrypted || !opened.rawHeader) {
                        coverage = 'partial';
                        // A failed header remains a structural row in ordinary
                        // lists, but cannot supply a classification repair.
                        if (options.unclassified) continue;
                    }
                    items.push(projectArtifactListItem(artifact, opened, options.includeBody));
                }
                return { items, coverage, ...(page.kindCoverage ? { kindCoverage: page.kindCoverage } : {}),
                    ...(page.hasUnclassified === undefined ? {} : { hasUnclassified: page.hasUnclassified }),
                    ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) };
        };
        const createArtifactDocument = async ({ artifactId, idScope, owner, header, body, savedBy, source, memoryDecisionSource, reviewMetadata, signal: operationSignal }: ArtifactCreateOperation) => {
            assertCurrent();
            const publication: { artifact?: DecryptedArtifact } = {};
            await createArtifactWithHeaderViaApi({ ...await artifactParams(), artifactId, idScope, owner, signal: operationSignal ?? signal,
                header, body, source, memoryDecisionSource, reviewMetadata, savedBy: savedBy === undefined ? { kind: 'person', accountId } : savedBy,
                addArtifact: (artifact) => {
                    publication.artifact = artifact;
                    if (canPublish()) storage.getState().addArtifact(artifact);
                },
            });
            const created = publication.artifact;
            if (!created?.isDecrypted || created.bodyVersion === undefined) throw artifactContentUnavailable();
            return { artifactId: created.id, artifact: created, revision: { headerVersion: created.headerVersion, bodyVersion: created.bodyVersion } };
        };
        const updateArtifactDocument = async ({ artifactId, expectedRevision, header, body, savedBy, memoryDecisionSource, reviewMetadata, authorityCeiling, approvalProfileRulesChange, submitUpdate, crewMutation, signal: operationSignal }: ArtifactUpdateOperation,
            admittedArtifact?: DecryptedArtifact) => {
                // The caller validated its change against an exact read, which published this row. While
                // the scoped store still holds that revision it is the write's basis; the CAS fences it.
                const held = admittedArtifact ?? (expectedRevision && canPublish() ? storage.getState().artifacts[artifactId] : undefined);
                const current = expectedRevision && held && held.isDecrypted !== false && held.body !== undefined
                    && held.headerVersion === expectedRevision.headerVersion && held.bodyVersion === expectedRevision.bodyVersion
                    ? held : await fetchArtifact(artifactId, { signal: operationSignal, fresh: true });
                if (!current) return crewMutation
                    ? { ok: false as const, errorCode: 'crew_not_found', error: 'crew_not_found' }
                    : { ok: false as const, errorCode: 'not_found', error: 'Artifact not found' };
                readableArtifactHeader(current);
                const prepared = crewMutation ? prepareCrewArtifactUpdateV1({
                    current: readableRawArtifactHeader(current), authored: header,
                }) : { ok: true as const, header };
                if (!prepared.ok) return prepared;
                const publication: { artifact?: DecryptedArtifact; approvalProfileConnectionsNeedUpdate?: boolean } = {};
                try {
                    await updateArtifactWithHeaderViaApi({ ...await artifactParams(), artifactId, expectedRevision, signal: operationSignal ?? signal,
                        header: prepared.header, body, memoryDecisionSource, reviewMetadata, authorityCeiling, approvalProfileRulesChange, submitUpdate, savedBy: savedBy === undefined ? { kind: 'person', accountId } : savedBy, basis: current,
                        getArtifact: (id) => canPublish() ? storage.getState().artifacts[id] : undefined,
                        updateArtifact: (artifact, acknowledgement) => {
                            publication.artifact = artifact;
                            publication.approvalProfileConnectionsNeedUpdate = acknowledgement.approvalProfileConnectionsNeedUpdate;
                            if (canPublish()) storage.getState().updateArtifact(artifact);
                        },
                    });
                    const updated = publication.artifact;
                    if (!updated || updated.bodyVersion === undefined) throw artifactContentUnavailable();
                    return { ok: true as const, revision: { headerVersion: updated.headerVersion, bodyVersion: updated.bodyVersion },
                        approvalProfileConnectionsNeedUpdate: publication.approvalProfileConnectionsNeedUpdate };
                } catch (error) {
                    if (error instanceof Error && 'code' in error && error.code === 'version_mismatch') {
                        return { ok: false as const, errorCode: 'version_mismatch', error: error.message };
                    }
                    // Removed after the validated read: the same answer the fresh read gave.
                    if (current === held && error instanceof HappyError && error.status === 404) {
                        return { ok: false as const, errorCode: 'not_found', error: error.message };
                    }
                    throw error;
                }
        };
        // Document bodies and Review-associated prose share this exact admitted codec.
        const associatedContentCodec = (artifactId: string, storageMode: 'plain' | 'e2ee', associatedDataKey: Uint8Array | undefined,
            operationSignal?: AbortSignal, assertAssociatedContentCurrent = assertCurrent) => ({
            openAssociatedContent: async (content: Readonly<
                { t: 'plain'; v: unknown } | { t: 'encrypted'; c: string }>): Promise<unknown> => {
                assertAssociatedContentCurrent(); throwIfAborted(operationSignal);
                if (content.t === 'plain') {
                    if (storageMode !== 'plain') throw artifactContentUnavailable();
                    return content.v;
                }
                if (storageMode !== 'e2ee' || !associatedDataKey) throw artifactContentUnavailable();
                const opened = await new ArtifactEncryption(associatedDataKey).decryptHeaderRaw(content.c);
                assertAssociatedContentCurrent(); throwIfAborted(operationSignal);
                if (opened === null) throw artifactContentUnavailable();
                return opened;
            }, sealAssociatedContent: async (value: unknown) => {
                assertAssociatedContentCurrent(); throwIfAborted(operationSignal);
                if (storageMode === 'plain') return { t: 'plain' as const, v: value };
                if (!associatedDataKey) throw artifactContentUnavailable();
                if (!value || typeof value !== 'object' || Array.isArray(value)) throw artifactContentUnavailable();
                const c = await new ArtifactEncryption(associatedDataKey).encryptHeader(value as Record<string, unknown>);
                assertAssociatedContentCurrent(); throwIfAborted(operationSignal);
                return { t: 'encrypted' as const, c };
            }, sealArtifactJsonBody: async (body: string) => {
                assertAssociatedContentCurrent(); throwIfAborted(operationSignal);
                if (storageMode !== 'e2ee' || !associatedDataKey) throw artifactContentUnavailable();
                const sealed = await new ArtifactEncryption(associatedDataKey).encryptBody({ body });
                assertAssociatedContentCurrent(); throwIfAborted(operationSignal);
                return sealed;
            }, associatedContentCommitment: (domain: string, components: readonly string[]) => {
                assertAssociatedContentCurrent(); throwIfAborted(operationSignal);
                if (storageMode === 'plain') return computeCanonicalDomainSeparatedDigest(domain, [artifactId, ...components]);
                if (!associatedDataKey) throw artifactContentUnavailable();
                return computeCanonicalDomainSeparatedKeyedDigest(associatedDataKey, domain, [artifactId, ...components]);
            }
        });
        const resolveReviewResourceContext = async (reviewId: string, operationSignal?: AbortSignal): Promise<ReviewHumanResourceV1 & Readonly<{
            associatedContentCommitment: (domain: string, components: readonly string[]) => string;
        }>> => {
            // The Review owner's persisted mode can differ from the answering Account's.
            const artifact = await readArtifactHeader(reviewId, { signal: operationSignal });
            if (!artifact) throw createActionExecuteFailureError({
                ok: false, errorCode: 'artifact_not_found', error: 'Artifact not found', details: { httpStatus: 404 },
            });
            if (!artifact.isDecrypted) throw new LockedArtifactError(artifact);
            const mode = artifact.storageMode;
            const dataKey = artifactDataKeys.get(reviewId)?.dataKey;
            if (!mode || (mode === 'e2ee' && !dataKey)) throw artifactContentUnavailable();
            const codec = associatedContentCodec(reviewId, mode, dataKey, operationSignal);
            return { mode, open: codec.openAssociatedContent, seal: codec.sealAssociatedContent,
                associatedContentCommitment: codec.associatedContentCommitment };
        };
        const projectArtifactDocument = async (detail: OpenedArtifactDetail | null,
            options?: ArtifactContentReadOptions, assertAssociatedContentCurrent = assertCurrent): Promise<ArtifactContentRead | null> => {
                if (!detail) return null;
                const { artifact } = detail;
                const artifactId = artifact.id;
                if (!artifact.isDecrypted) throw new LockedArtifactError(artifact);
                const header = readableRawArtifactHeader(artifact);
                const storageMode = artifact.storageMode;
                if (!storageMode || artifact.bodyVersion === undefined || (artifact.body !== null && typeof artifact.body !== 'string')) throw artifactContentUnavailable();
                const access = requireArtifactAccessProjection(artifact);
                // Older and unclassified reads can still require a separately addressed roster.
                // A caller asking to display the roster uses that same promise.
                let grantsRead: Promise<ArtifactAccessGrantsListResponseV1> | undefined;
                const readGrants = () => grantsRead ??= accessApi.list({ artifactId }, options?.signal);
                const sharing = artifactKindRequiresSharedAudienceV1(header.kind)
                    ? detail.audience ?? await readArtifactAudienceFactsV1({ current: { artifactId, header, ...access,
                        publicAudience: artifact.publicAudience }, signal: options?.signal,
                        readGrants }) : {};
                // Optional presentation never weakens the authoritative shared-input check above.
                const audience = options?.includeGrants ? await readGrants().catch(() => null) : null;
                const contentKey = artifactDataKeys.get(artifactId);
                const authored = contentKey !== undefined && contentKey.envelope === artifact.storageIdentity?.contentKeyEnvelope
                    && isResourceDataKeyAuthoredByAccount(contentKey.envelope) && isArtifactAuthoredByOwnKeyCopyV1(contentKey.purpose, header);
                const readerAccountMode = storageMode === 'plain' && artifact.bodyWrittenBy !== undefined
                    ? await resolveAccountMode(options?.signal) : undefined;
                assertCurrent();
                throwIfAborted(options?.signal);
                return { artifact, artifactId: artifact.id, header, body: artifact.body, storageMode,
                    ...(options?.includeAssociatedContentOpener ? associatedContentCodec(artifactId, storageMode,
                        artifactDataKeys.get(artifactId)?.dataKey, options.signal, assertAssociatedContentCurrent) : {}),
                    ...(artifact.ownerDisplayName === undefined ? {} : { ownerDisplayName: artifact.ownerDisplayName }),
                    ...(artifact.sharedTeamIds === undefined ? {} : { sharedTeamIds: artifact.sharedTeamIds }),
                    provenance: artifact.provenance, updatedAt: artifact.updatedAt,
                    ...(readerAccountMode ? { readerAccountMode } : {}),
                    ...(authored ? { authoredBy: 'account' as const } : {}),
                    ...(artifact.bodyWrittenBy === undefined ? {} : { bodyWrittenBy: artifact.bodyWrittenBy }),
                    ...access, ...sharing,
                    ...(options?.includeGrants ? { grants: audience?.artifactId === artifactId
                        && audience.ownerAccountId === access.ownerAccountId ? audience.grants : null } : {}),
                    publicAudience: artifact.publicAudience,
                    revision: { headerVersion: artifact.headerVersion, bodyVersion: artifact.bodyVersion } };
        };
        const readArtifactDocument = async (publish: boolean, artifactId: string, options?: ArtifactContentReadOptions) =>
            projectArtifactDocument(await (publish ? fetchArtifactDetail : readArtifactDetail)(artifactId, options), options);
        const readArtifactContents = async (artifactIds: readonly string[], options?: ArtifactContentReadOptions) => {
            assertCurrent(); throwIfAborted(options?.signal);
            const results = await withArtifactReadSignal(options?.signal, async borrowerSignal =>
                fetchArtifactDetailsFromApi({ ...await artifactParams(), artifactIds, fresh: options?.fresh, signal: borrowerSignal, ...readSharesOf(options) }));
            assertCurrent(); throwIfAborted(options?.signal);
            return Promise.allSettled(results.map(async result => {
                if (result.status === 'rejected') throw result.reason;
                return projectArtifactDocument(result.value, options);
            }));
        };
        const openArtifactContents = async (artifacts: Parameters<typeof openArtifactsWithBodiesFromApi>[0]['artifacts'],
            options?: ArtifactContentReadOptions) => {
            assertCurrent(); throwIfAborted(options?.signal);
            const results = await withArtifactReadSignal(options?.signal, async borrowerSignal =>
                openArtifactsWithBodiesFromApi({ ...await artifactParams(), artifacts, signal: borrowerSignal }));
            assertCurrent(); throwIfAborted(options?.signal);
            return Promise.allSettled(results.map(async result => {
                if (result.status === 'rejected') throw result.reason;
                return projectArtifactDocument(result.value, options);
            }));
        };
        const workflowArtifacts = {
            read: async (artifactId: string, options?: ArtifactContentReadOptions) => {
                const content = await readArtifactDocument(true, artifactId, options);
                if (!content) return null;
                const { artifact: _artifact, ...document } = content;
                return document;
            },
            readMany: async (artifactIds, options?) => (await readArtifactContents(artifactIds, options)).map(result => {
                if (result.status === 'rejected') return result;
                if (!result.value) return { status: 'fulfilled' as const, value: null };
                const { artifact: _artifact, ...document } = result.value;
                return { status: 'fulfilled' as const, value: document };
            }),
            list: async options => {
                let bodyCoveragePartial = false;
                const page = await listArtifactHeadersV1({ options,
                    readPage: pageOptions => listArtifacts(pageOptions ?? {}), encodeCursor: encodeArtifactListCursor,
                    // Exact-kind selection opens only matching headers. Ordinary structural
                    // lists retain their existing page/body coverage contract.
                    ...((options.kind || options.kinds || options.headerFilter) && options.includeBody ? { readBodies: async (items: readonly ReturnType<typeof projectArtifactListItem>[]) => {
                        // The Home refuses the body of a row whose key hasn't arrived; one such row must not refuse the others.
                        const openable = items.filter(item => !('availability' in item));
                        if (openable.length < items.length) bodyCoveragePartial = true;
                        if (openable.length === 0) return [];
                        const results = await withArtifactReadSignal(options.signal, async borrowerSignal =>
                            fetchArtifactsWithBodiesFromApi({ ...await artifactParams(), ...artifactCatalogKeyOpening,
                                artifactIds: openable.map(item => item.artifactId), signal: borrowerSignal }));
                        assertCurrent();
                        return results.flatMap(result => {
                            if (result.status === 'rejected') throw result.reason;
                            const artifact = result.value;
                            if (!artifact) return [];
                            if (!artifact.isDecrypted || !artifact.rawHeader) bodyCoveragePartial = true;
                            return [projectArtifactListItem({ ...artifact, ...requireArtifactAccessProjection(artifact) }, artifact, true)];
                        });
                    } } : {}),
                });
                return bodyCoveragePartial ? { ...page, coverage: 'partial' as const } : page;
            },
            create: async (input: Parameters<RoleArtifactStoreV1['create']>[0]) => {
                const { artifactId, revision, artifact } = await createArtifactDocument(input);
                const acknowledged = input.includeAcknowledgedContent
                    ? await projectArtifactDocument({ artifact }, { signal: input.signal })
                    : null;
                return { artifactId, revision, ...(acknowledged ? { acknowledged } : {}) };
            },
            update: updateArtifactDocument,
            delete: async (artifactId, options) => {
                assertCurrent();
                // A socket removal may precede the HTTP acknowledgement; retain this publication's name/surface.
                const deletedArtifact = canPublish() ? storage.getState().artifacts[artifactId] : undefined;
                try {
                    await deleteArtifactApi(credentials, artifactId, { request, readTransport, serverId, ...options });
                    assertCurrent();
                    artifactDataKeys.delete(artifactId);
                    if (canPublish()) publishArtifactDeletion(artifactId, deletedArtifact);
                    return { ok: true };
                } catch (error) {
                    assertCurrent();
                    if (error instanceof HappyError && error.status === 409 && options?.expectedRevision) {
                        return { ok: false, errorCode: 'version_mismatch', error: error.message };
                    }
                    if (error instanceof HappyError && error.status === 404) {
                        return { ok: false, errorCode: 'not_found', error: error.message };
                    }
                    throw error;
                }
            },
        } satisfies WorkflowDefinitionArtifactOperations & Required<Pick<WorkflowDefinitionArtifactOperations, 'readMany'>>;
        const homeHubArtifactTransport = {
            read: workflowArtifacts.read,
            list: workflowArtifacts.list,
            delete: workflowArtifacts.delete,
            create: async input => {
                const receipt = await createArtifactDocument(input);
                const artifact = receipt.artifact;
                if (artifact.body !== null && typeof artifact.body !== 'string') throw artifactContentUnavailable();
                const acknowledged = await projectArtifactDocument({ artifact }, { signal: input.signal });
                if (!acknowledged) throw artifactContentUnavailable();
                return { ...acknowledged, update: (operation: ArtifactUpdateOperation) => updateArtifactDocument(operation, artifact) };
            },
            update: updateArtifactDocument,
            linkWorkflowRun: async input => {
                const { path, body } = bindReviewWorkflowLinkArtifactMutationV1(input);
                return requestEffectReceipt(path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body), signal: input.signal }, {},
                    async response => readReviewWorkflowLinkArtifactResultV1(response.status, await response.json().catch(() => undefined)));
            },
        } satisfies HomeHubArtifactTransportV1 & Pick<ReviewArtifactTransportV1, 'linkWorkflowRun'> & Pick<WorkflowDefinitionArtifactOperations, 'list' | 'delete'>;
        const readLaunchProfileSnapshot = async (rawProfiles: unknown) => {
            const artifactsById = await loadAiLaunchProfileArtifacts(rawProfiles, workflowArtifacts, signal);
            assertCurrent();
            return readAiLaunchProfileCollection(rawProfiles, { artifactsById, includeShared: true });
        };
        const readRawSettingsSnapshot = async () => {
            assertCurrent();
            const observed = readObservedAccountSettingsRawSnapshot(scope, { request, credentials: currentCredentials });
            if (observed) return { raw: observed.raw, version: observed.version };
            const { accountMode, encryption } = await resolveAccountEncryption();
            const baseline = await readAccountSettingsBaseline({ request, credentials: currentCredentials, encryption, accountMode });
            assertCurrent();
            if (baseline.raw === null && baseline.content !== null) throw artifactContentUnavailable();
            return { raw: baseline.raw ?? {}, version: baseline.version };
        };
        return { kind, context: {
            serverId, endpointUrl, serverIdentityId, accountId, credentialAuthorityKind, invocationSignal: signal,
            get credentials() { return currentCredentials; },
            get readTransport() { return readTransport; },
            prepareRequest: requestAuthorization ? prepareRequest : undefined,
            resolveHomeTarget, shareableServerUrl,
            request, requestEffectReceipt, requestHomeAction, assertCurrent, assertAccountCurrent, assertResultCurrent, dispose, accountLifetime, accountOnlyLifetime,
            resolveAccountMode, resolveAccountEncryption, readBorrowedAccountEncryptionCurrentness, withAccountEncryptionReadRequest,
            withReconnectableReadRequest,
            prepareAutomationArmingGrant: (input: ScopedAutomationArmingGrantInput, operationSignal?: AbortSignal) =>
                withActionAccountRequestSignal({ accountLifetime, invocationSignal: signal }, operationSignal, ownedSignal =>
                    prepareScopedAutomationArmingGrant({
                        homeId: serverIdentityId, accountId, credentials,
                        isCurrent: () => accountLifetime.isCurrent() && ownedSignal?.aborted !== true,
                    }, input, {
                        readOwnRecipient: () => readAccountResourceSealRecipient({
                            request, homeId: serverIdentityId, accountId, signal: ownedSignal, assertCurrent,
                            readLocalXWingPublicKey: async () => (await resolveAccountEncryption(ownedSignal)).encryption?.readOwnAccountXWingPublicKey(),
                        }),
                        transport: { resolveHomeTarget, assertCurrent, signal: ownedSignal },
                    })),
            readLaunchProfileSnapshot,
            readLaunchProfiles: async (rawProfiles: unknown) => {
                return (await readLaunchProfileSnapshot(rawProfiles)).entries
                    .flatMap((entry) => entry.kind === 'opaque' ? [] : [entry.profile]);
            },
            readRawSettingsSnapshot,
            readRawSettings: async () => (await readRawSettingsSnapshot()).raw,
            mutateRawSettings: createAccountSettingsMutation({ scope, credentials, endpointUrl: profile.serverUrl,
                request, signal, scopeSignal: controller.signal, assertCurrent, resolveAccountEncryption }),
            readSettings: async (onRawBaseline?: (snapshot: Awaited<ReturnType<typeof readRawSettingsSnapshot>>) => void): Promise<Settings> => {
                const held = readHeldAccountSettings(scope);
                if (held) return held;
                const { accountMode, encryption } = await resolveAccountEncryption();
                const baseline = await readAccountSettingsBaseline({ request, credentials: currentCredentials, encryption, accountMode });
                assertCurrent();
                if (baseline.raw !== null || baseline.content === null) {
                    onRawBaseline?.({ raw: baseline.raw ?? {}, version: baseline.version });
                }
                return settingsParse(baseline.raw);
            },
            readLiveSettings: () => isFocusedAccountStoreScope(scope)
                ? storage.getState().settings : null,
            // A prepared invocation retains its original admitted input, not listeners or
            // an idle transport. Recheck its captured credential before that input runs.
            runPrepared: async <T>(run: () => Promise<T>, effectClass?: ActionEffectClass): Promise<T> => {
                const stopWatching = watch();
                try {
                    assertCurrent();
                    const previousToken = currentCredentials.token;
                    const current = await TokenStorage.getCredentialsForServerUrl(profile.serverUrl, { serverId });
                    throwIfAborted(signal);
                    if (!current || !adoptCurrentCredentials(current, previousToken)) abort();
                    assertAccountCurrent();
                    const result = await run();
                    assertResultCurrent(effectClass);
                    return result;
                } finally { stopWatching(); }
            },
            fetchArtifact,
            readArtifact,
            /** This Account's own encrypted Ask, exactly as stored, to carry its one content key to another person's Machine. */
            openArtifactForCarriedAsk: (artifactId: string, operationSignal?: AbortSignal) =>
                withArtifactReadSignal(operationSignal, async borrowerSignal => {
                    const params = await artifactParams();
                    if (params.accountMode !== 'e2ee') return null;
                    const opened = await openArtifactForCarriedAskFromApi({ ...params, artifactId, signal: borrowerSignal });
                    assertCurrent();
                    return opened;
                }),
            prepareArtifactView: (artifact: DecryptedArtifact, operationSignal?: AbortSignal): Promise<ArtifactViewRead> =>
                withArtifactReadSignal(operationSignal, async borrowerSignal => {
                    const params = await artifactParams();
                    const view = await prepareOpenedArtifactViewFromApi({
                        ...params, artifactId: artifact.id, artifact, signal: borrowerSignal,
                    });
                    if (artifact.rawHeader?.kind !== REVIEW_ARTIFACT_KIND_V1 || typeof artifact.body !== 'string') return view;
                    const dataEncryptionKey = artifact.storageIdentity?.contentKeyEnvelope;
                    if (artifact.storageMode === 'e2ee' && dataEncryptionKey) {
                        await resolveArtifactDataKey({ ...params, workClass: 'interactive',
                            artifact: { id: artifact.id, kindHint: artifact.kindHint, dataEncryptionKey } });
                    }
                    throwIfAborted(borrowerSignal);
                    // The next reader owns cancellation after this admitted view has settled.
                    const content = await projectArtifactDocument({ artifact }, { includeAssociatedContentOpener: true }, assertAccountCurrent);
                    return { ...view, openedReviewContent: { scope, artifactId: artifact.id, read: async (signal) => {
                        signal?.throwIfAborted();
                        assertAccountCurrent();
                        return content;
                    } } };
                }),
            resolveReviewResourceContext,
            readArtifactHeader,
            // Finite content observations use the same codec and authority without
            // invalidating the list that is currently reading them.
            readArtifactHeaders,
            readArtifactTitles,
            openArtifactHeader: (artifact: Artifact, operationSignal?: AbortSignal) =>
                withArtifactReadSignal(operationSignal, async signal => {
                    signal?.throwIfAborted();
                    const [opened] = await decryptArtifactListItems({ ...await artifactParams(), artifacts: [artifact], includeBody: false });
                    assertCurrent();
                    signal?.throwIfAborted();
                    return opened?.isDecrypted ? opened.rawHeader ?? null : null;
                }),
            readArtifactContent: (artifactId: string, options?: ArtifactContentReadOptions): Promise<ArtifactContentRead | null> => readArtifactDocument(false, artifactId, options),
            // Exposure admission consumes only fresh grants/publications. Opening or
            // publishing the body here would invalidate the display observing it.
            readArtifactExposure: (artifactId: string, operationSignal?: AbortSignal) =>
                withArtifactReadSignal(operationSignal, async borrowerSignal => {
                    const grants = await accessApi.list({ artifactId }, borrowerSignal);
                    assertCurrent(); throwIfAborted(borrowerSignal);
                    const publicShares = grants.access === 'owner'
                        ? await readArtifactPublicLinksV1({ artifactId, signal: borrowerSignal, request: requestPublicLink }) : null;
                    assertCurrent(); throwIfAborted(borrowerSignal);
                    return { grants, publicShares };
                }),
            retainArtifactBinaryRead: (artifact: DecryptedArtifact) => {
                assertCurrent();
                return retainOpenedArtifactBinaryRead(artifact, artifactDataKeys);
            },
            readCapturedArtifactBinary: (read: ArtifactBinaryReadContinuation, operationSignal?: AbortSignal) =>
                withArtifactReadSignal(operationSignal, async signal => read({ ...await artifactParams(), signal })),
            readArtifactBinary: (artifactId: string, reference: ArtifactBlobReferenceV1, operationSignal?: AbortSignal,
                artifact?: DecryptedArtifact): Promise<Uint8Array> => withArtifactReadSignal(operationSignal, async borrowerSignal => {
                    const bytes = await fetchArtifactBinaryFromApi({ ...await artifactParams(), artifactId, reference,
                        artifact, signal: borrowerSignal });
                    assertCurrent();
                    return bytes;
                }),
            readArtifactContents,
            openArtifactContents,
            createArtifactDocument,
            updateArtifactDocument,
            readArtifactHtmlBundle: async (artifactId: string, operationSignal?: AbortSignal): Promise<ArtifactHtmlBundleRead> => {
                const artifact = await fetchArtifact(artifactId, { signal: operationSignal });
                const header = readableRawArtifactHeader(artifact);
                if (!artifact || header.kind !== 'html' || artifact.body == null || artifact.bodyVersion === undefined) throw artifactContentUnavailable();
                const body = typeof artifact.body === 'string' ? artifact.body
                    : await fetchArtifactBinaryFromApi({ ...await artifactParams(), artifactId, reference: artifact.body, artifact, signal: operationSignal ?? signal });
                assertCurrent();
                throwIfAborted(operationSignal);
                const mime = typeof artifact.body === 'string' ? typeof header.mime === 'string' ? header.mime : undefined : artifact.body.mime;
                return { bundle: artifactHtmlBundleFromBodyV1(body, mime, 'stored'), revision: { headerVersion: artifact.headerVersion, bodyVersion: artifact.bodyVersion } };
            },
            readArtifactPublicLinkResource: async (artifactId: string, operationSignal?: AbortSignal,
                options?: ArtifactPublicLinkReadOptions): Promise<ArtifactPublicLinkKeyholdingResourceV1 | null> => {
                const artifact = options?.projection === 'headers'
                    ? await readArtifactHeader(artifactId, { signal: operationSignal })
                    : await fetchArtifact(artifactId, { signal: operationSignal, prepareRecipientKeys: options?.prepareRecipientKeys });
                if (!artifact) return null;
                const header = readableRawArtifactHeader(artifact);
                // A shared resource retains its owner's admitted mode, not this reader's Account mode.
                const mode = artifact.storageMode;
                if (mode !== 'plain' && mode !== 'e2ee') throw artifactContentUnavailable();
                assertCurrent();
                return { artifactId: artifact.id, header, body: artifact.body,
                    ...requireArtifactAccessProjection(artifact), encryptionMode: mode,
                    dataKey: mode === 'plain' ? null : artifactDataKeys.get(artifactId)?.dataKey ?? null,
                    ...(artifact.bodyVersion === undefined ? {} : { revision: { headerVersion: artifact.headerVersion, bodyVersion: artifact.bodyVersion } }) };
            },
            readScheduledMediaRecipient: async (operationSignal?: AbortSignal): Promise<Readonly<{
                workerIdentity: string; recipientKeyId: string; publicKey: string;
            }>> => {
                const response = await request('/v1/artifacts/scheduled-media/recipient', { method: 'GET', signal: operationSignal ?? signal });
                assertCurrent();
                if (!response.ok) throw Object.assign(new Error('growth_worker_recipient_unavailable'), { code: 'growth_worker_recipient_unavailable' });
                const parsed = ScheduledMediaWorkerRecipientSchema.safeParse(await response.json());
                if (!parsed.success) throw Object.assign(new Error('growth_worker_recipient_unavailable'), { code: 'growth_worker_recipient_unavailable' });
                return parsed.data;
            },
            workflowArtifacts, homeHubArtifactTransport, artifactAccessGrants, nameArtifact, encodeArtifactListCursor, listArtifacts,
            listArtifactRevisions: async (input: ArtifactActionInputV1<'artifact.revisions.list'>, operationSignal?: AbortSignal,
                retained?: NonNullable<import('@happier-dev/protocol/actions/executor/types').ActionExecutorContext['artifactBinaryTransfer']>['retained']) => {
                assertCurrent();
                const { artifactId } = input;
                if (input.projection === 'headers') {
                    const result = await fetchArtifactRevisionHeaders(credentials, artifactId, { request, signal: operationSignal ?? signal });
                    assertCurrent();
                    return { artifactId, ...result };
                }
                const result = await fetchArtifactBodyRevisionsFromApi({ ...await artifactParams(), artifactId, signal: operationSignal ?? signal, retained });
                assertCurrent();
                return result;
            },
            trimArtifactRevisions: async (artifactId: string, operationSignal?: AbortSignal) => {
                assertCurrent();
                const result = await trimArtifactRevisions(credentials, artifactId, { request, signal: operationSignal ?? signal });
                assertCurrent();
                return result;
            },
            restoreArtifactRevision: async (input: ArtifactActionInputV1<'artifact.revisions.restore'>, operationSignal?: AbortSignal, savedBy?: ArtifactSavedByV1) => {
                assertCurrent();
                const result = await restoreArtifactBodyRevisionViaApi({ ...await artifactParams(), ...input, signal: operationSignal ?? signal,
                    savedBy: savedBy ?? { kind: 'person', accountId },
                    updateArtifact: (artifact) => { if (canPublish()) storage.getState().updateArtifact(artifact); },
                });
                assertCurrent();
                return result;
            },
            readStorageInventory: async (input: StorageInventoryInputV1,
                operationSignal?: AbortSignal) => {
                assertCurrent();
                const result = await fetchStorageInventory(credentials, { input, request, signal: operationSignal ?? signal });
                assertCurrent();
                return result;
            },
            createArtifact: async (header: Readonly<Record<string, unknown>>, body: string) => (await createArtifactDocument({ header, body })).artifactId,
            updateArtifact,
            retainApprovalClaim: async (artifactId: string) => {
                const claim = await retainBrowserApprovalClaim(scope, artifactId);
                if (claim) (browserApprovalClaims ??= new Map()).set(artifactId, claim);
                return claim?.header;
            },
            clearApprovalClaim: (artifactId: string) => {
                browserApprovalClaims?.get(artifactId)?.settled();
                browserApprovalClaims?.delete(artifactId);
            },
        } };
    } catch (error) {
        dispose();
        throw error;
    }
}

export type LazyActionAccountContext = Awaited<ReturnType<typeof captureLazyActionAccountContext>>;

/** One RPC observation borrows its Action's caller and Account cancellation owners. */
export async function withActionAccountRequestSignal<TResult>(
    account: Readonly<{ accountLifetime?: ServerAccountScopeLifetime; invocationSignal?: AbortSignal }> | undefined,
    signal: AbortSignal | undefined,
    operation: (signal: AbortSignal | undefined) => Promise<TResult>,
): Promise<TResult> {
    if (!account?.accountLifetime) return await operation(signal ?? account?.invocationSignal);
    const cancellation = new AbortController();
    const retirement = account.accountLifetime.onRetire(() => cancellation.abort());
    const merged = mergeAbortSignals([cancellation.signal, signal ?? account.invocationSignal]);
    try { return await operation(merged.signal); }
    finally { merged.dispose(); retirement.dispose(); }
}

function isCompletedHomeOpenApproval(request: ApprovalRequest, writeBasis: DecryptedArtifact | null): boolean {
    const continuationCompleted = request.actionId === 'account.home_continuation.invoke' && request.status === 'executed'
        && request.execution?.ok === true && typeof request.execution.result === 'object' && request.execution.result !== null
        && 'status' in request.execution.result && request.execution.result.status === 'completed';
    // The terminal projection discards its operands. The acknowledged execution claim retains the admitted operation.
    const claim = continuationCompleted && writeBasis?.header && typeof writeBasis.body === 'string'
        ? approvalArtifactBodyMatchesHeaderV1(writeBasis.header, writeBasis.body) : null;
    const claimedInput = claim?.family === 'built_in' && claim.request.status === 'executing'
        && claim.request.actionId === request.actionId ? claim.request.actionArgs : null;
    return typeof claimedInput === 'object' && claimedInput !== null
        && 'operation' in claimedInput && claimedInput.operation === 'open';
}

/** Only the Home-open ACK, or a decided terminal outcome whose invoking intent ended, may outlive its invocation signal/lifetime. */
export async function captureApprovalSettlementAccount(
    original: LazyActionAccountContext, request: ApprovalRequest, writeBasis: DecryptedArtifact | null,
    trigger: 'before_write' | 'after_scope_refusal' = 'before_write',
) {
    if (request.v !== 2 || request.executionOriginV1.accountId !== original.accountId
        || !areServerProfileIdentifiersEquivalent(request.executionOriginV1.serverId, original.serverId)) return null;
    // The invoking intent (for example a Settings write cancelled by a
    // declaration change) may end after the approval was decided. The decided
    // terminal outcome still belongs to the live Account, so only that intent's
    // signal is released from the final Artifact CAS.
    const intentEnded = original.accountOnlyLifetime.isCurrent() && original.invocationSignal?.aborted === true
        && (request.status === 'executed' || request.status === 'failed' || request.status === 'outcome_unknown');
    // The transport can refuse a stale generation before the local lifetime observes it.
    const afterScopeRefusal = trigger === 'after_scope_refusal';
    const homeOpenAck = (afterScopeRefusal || !original.accountLifetime.isCurrent())
        && isCompletedHomeOpenApproval(request, writeBasis);
    if (afterScopeRefusal && !homeOpenAck) return null;
    // The original context keeps the encryption it was captured with; the Account and this request are Plain now.
    // A decided request no longer holds its input, so its result says what happened.
    const settingsOutcome = request.actionId === 'settings.invoke' && request.status === 'executed' && request.execution?.ok === true
        ? SettingsDeclarationActionOutputSchemasV1['settings.invoke'].safeParse(request.execution.result).data : undefined;
    const encryptionTurnedOff = settingsOutcome?.anchor === 'account.encryptionMode' && settingsOutcome.status === 'completed'
        && typeof settingsOutcome.value === 'object' && settingsOutcome.value !== null && 'mode' in settingsOutcome.value
        && settingsOutcome.value.mode === 'plain';
    if (!intentEnded && !homeOpenAck && !encryptionTurnedOff) return null;
    const settlement = await captureLazyActionAccountContext(
        original.serverId, intentEnded ? undefined : original.invocationSignal, undefined, original.accountLifetime.scope,
    );
    // The successful Home-open receipt belongs to the admitted Home and Account across bearer rotation.
    // Other settlements still require continuity of the captured credential material.
    const retainsSettlementCredential = homeOpenAck
        || retainsHomeAccountCredential(original.credentials, settlement.credentials)
        // Turning encryption off keeps the bearer and key bytes and only marks the keys historical.
        || encryptionTurnedOff && !isTokenOnlyAuthCredentials(original.credentials)
            && retainsHomeAccountCredential(withAccountE2eeCustody(original.credentials, 'historical'), settlement.credentials);
    if (settlement.endpointUrl !== original.endpointUrl || settlement.serverIdentityId !== original.serverIdentityId
        || !retainsSettlementCredential) {
        settlement.dispose();
        throw Object.assign(new Error('action_account_scope_changed'), { code: 'action_account_scope_changed' });
    }
    return settlement;
}

/**
 * Bind a shared Action invocation to the requested Home and resolve its encryption mode and keys
 * before returning, for callers that read `accountMode` / `encryption` directly.
 */
export async function captureActionAccountContext(serverIdRaw: string, signal?: AbortSignal) {
    const context = await captureLazyActionAccountContext(serverIdRaw, signal);
    try {
        const { accountMode, encryption } = await context.resolveAccountEncryption();
        return Object.assign(context, { accountMode, encryption });
    } catch (error) {
        context.dispose();
        throw error;
    }
}

export type ActionAccountContext = Awaited<ReturnType<typeof captureActionAccountContext>>;
