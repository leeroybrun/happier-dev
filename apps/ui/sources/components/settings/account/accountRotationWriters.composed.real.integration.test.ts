import { randomBytes, randomUUID } from 'node:crypto';
import React from 'react';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { parseSavedSecretCatalogReferenceV1, SavedSecretResourceOwedEnvelopeCensusResponseV1Schema } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { CLAUDE_SESSION_RETENTION_SETTING_ID } from '@happier-dev/protocol/agents/claude/session-retention';
import { parseRecoveryKey, formatRecoveryKey } from '@happier-dev/protocol/auth/recoveryKey';
import { sealProviderAccountUsageSnapshot } from '@happier-dev/protocol/connect/accountUsage';
import { sealConnectedServiceCredentialCiphertext } from '@happier-dev/protocol/connect/connectedServiceCipher';
import { buildQualifiedProviderAccountUsageHistoryPathV4, ConnectedServiceQuotaGetResultV1Schema } from '@happier-dev/protocol/connect/providerAccountUsageHistory';
import { ProviderAccountUsagePageProjectionReadV1Schema } from '@happier-dev/protocol/connect/providerAccountUsagePageProjection';
import { QualifiedConnectedAccountCredentialMutationSuccessV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { AccountPqEnrollmentMutationResponseV1Schema, enrollAccountFromRecoverySecretV1 } from '@happier-dev/protocol/crypto/accountPqEnrollment';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { ACCOUNT_SCOPED_BLOB_V2_PREFIX, readAccountScopedCiphertextKindByte } from '@happier-dev/protocol/crypto/accountScopedCipherEnvelope';
import { ENCRYPTED_DATA_KEY_OTHER_TAG, ENCRYPTED_DATA_KEY_SELF_TAG, readEncryptedDataKeyEnvelopeV1Base64Tag } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { deriveHomeQrRendezvousVerifierV2, verifyHomeQrRequesterProofV2 } from '@happier-dev/protocol/crypto/qrProvisioningV2';
import { normalizePluginAccountCollectionContractsV1 } from '@happier-dev/protocol/plugins/data/collectionsV1';
import {
    createReviewCommentPublicationSettlementRequestV1, ReviewCommentActionOutputSchemasV1,
    type ReviewCommentClaimPublicationDispatchRequestV1, type ReviewCommentCreateResponseV1,
} from '@happier-dev/protocol/reviews/comments/actions';
import { PluginManifestV2Schema } from '@happier-dev/protocol';
import { projectSessionDisplayV1, sealSessionOwnerDisplayEnvelopeV1, sealSessionSharedDisplayEnvelopeV1Sync } from '@happier-dev/protocol/sessions/metadata/sessionDisplayEnvelopesV1';
import { encodeSessionOwnerMetadataEnvelopeV1, sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { resolveHomeEnrollmentTransport } from '@/auth/enrollment/homeEnrollmentTransport';
import { authGetTokenAtEndpoint } from '@/auth/flows/getToken';
import { completeTrustedHomeQrPairingRequest } from '@/auth/pairing/completeTrustedHomeQrPairingRequest';
import { createEncryptionFromAuthCredentials } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { readOriginalRecoveryContentKey } from '@/auth/encryption/readOriginalRecoveryContentKey';
import { isLegacyAuthCredentials, TokenStorage, withAccountE2eeCustody, type AuthCredentials } from '@/auth/storage/tokenStorage';
import { installTokenStorageWebPlatformMocks } from '@/auth/storage/tokenStorage.testHelpers';
import { installLocalStorageMock, installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { renderHook, renderScreen } from '@/dev/testkit';
import { installRealActionExecutorModuleLoader } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { configureConnectedServerSocketBoundary, configureConnectedServerSocketBoundaryWithoutInitialCurrentness, installDisconnectedServerSocketBoundary, restoreServerAccountForTest, setSocketInitialCurrentnessBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { decodeBase64, encodeBase64 } from '@/encryption/base64';
import { useReversePairingSession, type ReversePairingPresentation } from '@/hooks/auth/useReversePairingSession';
import { fetchAccountEncryptionCurrentness } from '@/sync/api/account/apiAccountEncryptionMode';
import { executeSessionAccessHttpAction } from '@/sync/api/session/sessionAccessApi';
import { createSessionCreateOrLoad } from '@/sync/domains/session/hostedSystemSession';
import { kvGet } from '@/sync/api/account/apiKv';
import { pairingStart, pairingStatus } from '@/sync/api/account/apiPairingAuth';
import { parseTokenPayload } from '@/utils/auth/parseToken';
import { withProfileAccount } from '@/sync/api/account/apiProfileCatalog';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { readSavedSecretCatalogInContext, readSavedSecretReferenceInContext } from '@/sync/api/account/apiSavedSecretCatalog';
import { createDiscussionActionAdapter, executeDiscussionActionInAccountContext } from '@/sync/api/discussions/discussionActions';
import { createAccountPet, listAccountPets, readAccountPetSpritesheet } from '@/sync/api/pets/apiAccountPets';
import { createActivePluginCollectionClient } from '@/sync/api/plugins/data/activePluginCollectionClient';
import { createActivePluginAccountKvClient } from '@/sync/api/plugins/data/activePluginAccountKvClient';
import { resolveAccountScopedCryptoMaterialFromCredentials } from '@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials';
import { captureServerCredentialAccountScopeLifetime, resolveServerCredentialAccountScope } from '@/sync/domains/scope/serverCredentialAccountScope';
import { adoptHomeProfile, getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { createUiTaskResourceClient } from '@/sync/domains/todos/taskResourceTransport';
import { isTodoStoredContentUnavailableError } from '@/sync/domains/todos/todoStoredContent';
import { decodeBase64StoredJsonContentEnvelope } from '@/sync/encryption/base64StoredJsonContent';
import { resolveAccountStorageContext } from '@/sync/encryption/accountStorageContext';
import { createArtifactWithHeaderResultViaApi, fetchArtifactWithBodyFromApi, updateArtifactWithHeaderViaApi } from '@/sync/engine/artifacts/syncArtifacts';
import { PromptDocArtifactHeaderV1Schema, PromptDocBodyV1Schema } from '@happier-dev/protocol/prompts/library/promptDocV2';
import { refreshSavedSecretCatalog } from '@/sync/engine/settings/savedSecretCatalogEngine';
import { createServerFetchAtEndpoint } from '@/sync/http/client';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { executeInternalTaskHostAction } from '@/sync/ops/actions/internalTaskAction';
import { flushSessionDraft, getSessionDraftSnapshot, materializeExactSessionDraft, purgeSessionDraftPresentation, writeNewSessionDraft } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import { fetchAndApplySessionOrganizationSnapshot } from '@/sync/ops/sessionOrganization/fetchSessionOrganizationSnapshot';
import { upsertSessionFolder } from '@/sync/ops/sessionOrganization/upsertSessionFolder';
import { createSavedSecretResource, setSavedSecretResourceGrants, updateSavedSecretResource } from '@/sync/ops/settings/savedSecretResourceOperations';
import { createMachinePresetCollectionClient } from '@/sync/ops/machines/machinePresetCollectionClientImpl';
import { repairTeamResourceEnvelopes } from '@/sync/ops/teams/resourceEnvelopeRepairs';
import { TaskResourceV1Schema } from '@happier-dev/protocol/todos/taskResourceV1';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { AES256Encryption } from '@/sync/encryption/encryptor';
import { changesRoutes } from '../../../../../server/sources/app/api/routes/changes/changesRoutes';
import { registerSessionCreateOrLoadRoute } from '../../../../../server/sources/app/api/routes/session/registerSessionCreateOrLoadRoute';
import { registerSessionAccessGrantRoutes } from '../../../../../server/sources/app/api/routes/session/registerSessionAccessGrantRoutes';
import { registerSessionPatchRoute } from '../../../../../server/sources/app/api/routes/session/registerSessionPatchRoute';
import { registerSessionDataKeyEnvelopeRoutes } from '../../../../../server/sources/app/api/routes/session/registerSessionDataKeyEnvelopeRoutes';
import { openEncryptedDataKeyEnvelopeV1, sealOwnResourceDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { markSessionSurfaceHidden, markSessionSurfaceVisible } from '@/sync/domains/session/sessionSurfaceVisibility';
import { getSyncSingleton } from '@/sync/runtime/getSyncSingleton';
import { resolveSavedSecretReference } from '@/sync/store/settings/savedSecretCatalogSnapshot';
import { PLUGIN_COLLECTION_SHARING_HTTP_PATHS_V1, PluginCollectionSharingCensusResponseV1Schema } from '@happier-dev/protocol/plugins/data/collectionSharingV1';
import { resetRuntimeFetch, setRuntimeFetch } from '@/utils/system/runtimeFetch';

import { accountRoutes } from '../../../../../server/sources/app/api/routes/account/accountRoutes';
import { artifactsRoutes } from '../../../../../server/sources/app/api/routes/artifacts/artifactsRoutes';
import { authRoutes } from '../../../../../server/sources/app/api/routes/auth/authRoutes';
import { createProviderAccountUsageRecordKey, createUsageSnapshot } from '../../../../../server/sources/app/api/routes/connect/providerAccountUsageTestkit';
import { registerQualifiedConnectedAccountCredentialRoutesV4 } from '../../../../../server/sources/app/api/routes/connect/qualifiedConnectedAccounts/registerQualifiedConnectedAccountCredentialRoutesV4';
import { registerMachinePresetRoutes } from '../../../../../server/sources/app/api/routes/machines/managed/registerMachinePresetRoutes';
import { readStoredOpaquePresetLaunch } from '../../../../../server/sources/app/machines/managed/managedMachineProjection';
import { registerDiscussionRoutes } from '../../../../../server/sources/app/api/routes/discussions/registerDiscussionRoutes';
import { featuresRoutes } from '../../../../../server/sources/app/api/routes/features/featuresRoutes';
import { kvRoutes } from '../../../../../server/sources/app/api/routes/kv/kvRoutes';
import { pluginDataRoutes } from '../../../../../server/sources/app/api/routes/plugins/data/pluginDataRoutes';
import { registerSessionOrganizationRoutes } from '../../../../../server/sources/app/api/routes/session/registerSessionOrganizationRoutes';
import { registerSessionListingRoutes } from '../../../../../server/sources/app/api/routes/session/registerSessionListingRoutes';
import { registerSessionReadBatchRoute } from '../../../../../server/sources/app/api/routes/session/registerSessionReadBatchRoute';
import { taskRoutes } from '../../../../../server/sources/app/api/routes/todos/taskRoutes';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import { writeAccountNotice } from '../../../../../server/sources/app/activity/writeAccountNotice';
import { createPluginAvailabilityOperations } from '../../../../../server/sources/app/plugins/availability/operations';
import { registerPluginAvailabilityRoutes } from '../../../../../server/sources/app/plugins/availability/routes';
import { registerReviewCommentRoutes } from '../../../../../server/sources/app/reviews/comments/routes';
import { makeShareEligibleForTest } from '../../../../../server/sources/testkit/shareEligibility.testkit';
import { auth as homeAuth } from '../../../../../server/sources/app/auth/auth';
import { db } from '../../../../../server/sources/storage/db';
import { createLightSqliteHarness, type LightSqliteHarness } from '../../../../../server/sources/testkit/lightSqliteHarness';
import { createMinimalCodexPetPackage, readMinimalAccountPetCreatePayload } from '../../../../../../packages/tests/src/testkit/pets/petPackageFixture';
import { prepareAccountRecoveryKeyRotation } from './prepareAccountRecoveryKeyRotation';
import { withLocalHomeRecoveryKey } from './useRecoveryKeyDisclosure';

// Exercise the real Account rotation route before its rollout switch is removed.
// Node lacks the browser image decoder. Decode the same atlas with the Home's image adapter.
vi.mock('@/sync/domains/pets/inspectPetAtlasImage', async () => ({
    inspectPetAtlasImage: (await import('../../../../../server/sources/app/pets/accountPetLibraryValidation')).inspectPetAtlasWithSharp,
}));

installTokenStorageWebPlatformMocks();
installDisconnectedServerSocketBoundary();

const homeId = 'srv_pqc_activation_writers';
const homeUrl = 'https://pqc-activation-writers.test';
const collectionManifest = PluginManifestV2Schema.parse({ schemaVersion: 2, id: 'example.rotation-writers',
    version: '1.0.0', displayName: 'Rotation writers fixture', engines: { happier: '^1.0.0' }, runtime: { apiVersion: 1 },
    contributes: { accountCollections: [{ id: 'rows', schemaVersion: 1, rowIdField: 'id',
        schema: { type: 'object', properties: { id: { type: 'string', maxLength: 256 }, title: { type: 'string', maxLength: 256 },
            privateNote: { type: 'string', maxLength: 256 } }, required: ['id', 'title', 'privateNote'], additionalProperties: false },
        serverReadable: ['title'], indexes: [{ id: 'by-title', fields: [{ field: 'title', direction: 'asc' }] }],
    }] },
});
const [collectionContract] = normalizePluginAccountCollectionContractsV1({ pluginId: collectionManifest.id,
    contributions: collectionManifest.contributes?.accountCollections ?? [] });
let database: LightSqliteHarness;
let app: ReturnType<typeof createAuthenticatedTestApp>;
let cleanupPlatform: (() => void) | undefined;

beforeAll(async () => {
    database = await createLightSqliteHarness({ tempDirPrefix: 'pqc-activation-writers-', initAuth: true, initEncrypt: true, initFiles: true,
        env: {
            AUTH_REQUIRED_LOGIN_PROVIDERS: '',
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
            HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'e2ee',
            HAPPIER_FEATURE_PETS_SYNC__ENABLED: '1',
            HAPPIER_FEATURE_SESSIONS__ENABLED: '1',
            HAPPIER_FEATURE_SHARING_SESSION__ENABLED: '1',
            HAPPIER_FEATURE_SESSIONS_CONVERSATIONS__ENABLED: '1',
            HAPPIER_FEATURE_SESSIONS_DRAFTS__ENABLED: '1',
            HAPPIER_PUBLIC_SERVER_URL: homeUrl,
            HAPPIER_SERVER_IDENTITY_ID: homeId,
        } });
    app = createAuthenticatedTestApp({ authentication: 'real' });
    authRoutes(app);
    accountRoutes(app);
    artifactsRoutes(app);
    registerDiscussionRoutes(app);
    registerMachinePresetRoutes(app);
    featuresRoutes(app);
    kvRoutes(app);
    pluginDataRoutes(app);
    registerPluginAvailabilityRoutes(app);
    registerQualifiedConnectedAccountCredentialRoutesV4(app);
    registerReviewCommentRoutes(app);
    registerSessionOrganizationRoutes(app);
    registerSessionDataKeyEnvelopeRoutes(app);
    changesRoutes(app);
    registerSessionCreateOrLoadRoute(app);
    registerSessionAccessGrantRoutes(app);
    registerSessionPatchRoute(app);
    registerSessionListingRoutes(app);
    registerSessionReadBatchRoute(app);
    taskRoutes(app);
    await app.ready();
});

const requestRealHome: NonNullable<Parameters<typeof setRuntimeFetch>[0]> = async (input, init) => {
    init?.signal?.throwIfAborted();
    const url = new URL(String(input));
    if (url.origin !== homeUrl) throw new Error('Unexpected Home');
    const result = await app.inject({
        method: (init?.method ?? 'GET') as 'GET' | 'HEAD' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
        url: url.pathname + url.search,
        headers: Object.fromEntries(new Headers(init?.headers)),
        ...(init?.body ? { payload: String(init.body) } : {}),
    });
    init?.signal?.throwIfAborted();
    const headers = new Headers();
    for (const [name, value] of Object.entries(result.headers)) {
        for (const field of Array.isArray(value) ? value : [value]) {
            if (field !== undefined) headers.append(name, String(field));
        }
    }
    return new Response(result.rawPayload.length > 0 ? new Uint8Array(result.rawPayload) : null, { status: result.statusCode, headers });
};

beforeEach(async () => {
    // The integration lane resets the browser and persisted UI state before each case.
    vi.stubGlobal('window', { location: { origin: 'https://pqc-writers-ui.test', hostname: 'pqc-writers-ui.test' } });
    const storage = installLocalStorageMock();
    const locks = installWebLockManagerMock();
    cleanupPlatform = () => { locks.restore(); storage.restore(); vi.unstubAllGlobals(); };
    const bridge = await loadSyncSingletonForTests();
    const disposeExecutor = await installRealActionExecutorModuleLoader();
    const disposePlatform = cleanupPlatform;
    cleanupPlatform = () => { disposeExecutor(); bridge.dispose(); disposePlatform(); };
    const home = await adoptHomeProfile({ descriptor: { v: 1, homeServerIdentityId: homeId, canonicalServerUrl: homeUrl,
        revision: 1, endpoints: [{ kind: 'https', url: homeUrl }] }, source: 'manual', descriptorAuthority: 'current_connection_observation' });
    expect(home.serverIdentityId).toBe(homeId);
    expect(getServerProfileById(homeId)?.serverUrl).toBe(homeUrl);
    // Vitest resets the transport after each case. Keep requests on the real Home routes.
    setRuntimeFetch(requestRealHome);
});

afterAll(async () => {
    cleanupPlatform?.();
    resetRuntimeFetch();
    await app?.close();
    await database?.close();
});

function requestFor(credentials: AuthCredentials) {
    return createServerFetchAtEndpoint({ endpointUrl: homeUrl, serverId: homeId, credentials });
}

async function newAccount() {
    const home = getServerProfileById(homeId);
    if (!home || home.serverIdentityId !== homeId || home.serverUrl !== homeUrl) {
        throw new Error('Expected the adopted test Home profile');
    }
    const secret = randomBytes(32);
    const bearer = await authGetTokenAtEndpoint({
        endpointUrl: home.serverUrl, serverId: home.id, serverIdentityId: home.serverIdentityId,
        secret,
    });
    const credentials = withAccountE2eeCustody({ ...bearer, secret: encodeBase64(secret, 'base64url') }, 'active');
    const admission = await homeAuth.verifyToken(credentials.token);
    if (!admission) throw new Error('Expected authenticated Account');
    const request = requestFor(credentials);
    const accountId = admission.userId;
    await enrollAccountFromRecoverySecretV1({
        homeId, accountId, recoverySecret: secret, randomBytes,
        credentialIsCurrent: async () => true,
        mutate: async body => {
            const response = await request('/v1/account/encryption', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            });
            expect(response.status, 'signed Account enrollment').toBe(200);
            return AccountPqEnrollmentMutationResponseV1Schema.parse(await response.json());
        },
    });
    const backup = formatRecoveryKey(secret);
    secret.fill(0);
    return { accountId, credentials, backup };
}

/** The desktop App's own disclosure of the backup a replaced device holds only as stored credential fields. */
async function readDeviceHeldBackup(credentials: AuthCredentials): Promise<string> {
    if (!isLegacyAuthCredentials(credentials)) throw new Error('Expected device-held recovery key');
    let backup: string | undefined;
    expect(await withLocalHomeRecoveryKey(credentials, key => { backup = key; }, () => true, new AbortController().signal)).toBe(true);
    if (!backup) throw new Error('Expected disclosed recovery key');
    return backup;
}

/** Without `backup`, the second replacement reads it from this device like the App's Security screen. */
async function rotate(account: Readonly<{ accountId: string; credentials: AuthCredentials; backup?: string }>) {
    const prepared = await prepareAccountRecoveryKeyRotation({
        request: requestFor(account.credentials), accountId: account.accountId, homeId, homeOrigin: homeUrl,
        currentBackup: account.backup ?? await readDeviceHeldBackup(account.credentials), password: null,
    });
    expect(await prepared.commit()).toBe(true);
    expect(await homeAuth.verifyToken(account.credentials.token)).toBeNull();
    return await signInWithBackup(account.accountId, prepared.backup);
}

async function signInWithBackup(accountId: string, backup: string) {
    const recovery = parseRecoveryKey(backup);
    if (!recovery.ok || !recovery.locator) throw new Error('Expected tagged recovery key');
    const { bytes, locator } = recovery;
    const credentials = await (async () => {
        try {
            const bearer = await authGetTokenAtEndpoint({
                endpointUrl: homeUrl, serverId: homeId, serverIdentityId: homeId,
                expectedAccountId: accountId, requireExistingAccount: true,
                secret: bytes, locator,
            });
            const legacyContentKey = await readOriginalRecoveryContentKey({
                request: requestFor(bearer), homeId, accountId, locator, secret: bytes,
                assertCurrent: () => {},
            });
            return withAccountE2eeCustody({ ...bearer, secret: encodeBase64(bytes, 'base64url'),
                recoveryLocator: encodeBase64(locator, 'base64url'), legacyContentKey }, 'active');
        } finally {
            bytes.fill(0);
        }
    })();
    expect(await homeAuth.verifyToken(credentials.token)).toMatchObject({ userId: accountId });
    expect(await fetchAccountEncryptionCurrentness(credentials, { request: requestFor(credentials) })).toMatchObject({
        accountScopedWriteV2At: expect.any(Number), rotatedContentKeyFingerprint: expect.any(String),
    });
    return credentials;
}

type SignedInAccount = Readonly<{ accountId: string; credentials: AuthCredentials }>;
type UsageObservation = Awaited<ReturnType<typeof seedUsageObservation>>;
type BeforeRotation = Readonly<{
    artifactId?: string;
    folderId?: string;
    pet?: Readonly<{ id: string; manifestId: string; atlas: string }>;
    pluginKvKey?: string;
    retainedUsage?: UsageObservation;
}>;

async function seedUsageObservation(credentials: AuthCredentials) {
    const request = requestFor(credentials);
    const account = await resolveAccountStorageContext(credentials, { request, usage: 'fresh-authority', acceptsRotatedContentRoot: true });
    const { mode, accountScopedWriteV2At } = account;
    if (mode !== 'e2ee' || typeof accountScopedWriteV2At !== 'number') throw new Error('Usage fixture requires admitted PQC2 writes');
    const writePolicy = admitAccountWritePolicy({ mode, accountScopedWriteV2At });
    const material = account.rotatedAccountMaterial ?? resolveAccountScopedCryptoMaterialFromCredentials(credentials, true, true);
    const accountId = randomUUID();
    const ref = { service: { pluginId: 'example.connected-accounts', localId: 'novel-service' }, accountId };
    const source = { ref, bindingKind: 'account' as const };
    const now = Date.now();
    const snapshot = createUsageSnapshot({ fetchedAt: now - 20, recordKey: createProviderAccountUsageRecordKey({ accountSubjectId: accountId }) });
    const post = (path: string, value: unknown) => request(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
    });
    const credential = await post('/v4/connect/qualified/credential', {
        ref, authenticationModeId: 'api-key', expectedCredentialRevision: null,
        content: { t: 'encrypted', c: sealConnectedServiceCredentialCiphertext({ writePolicy, material, randomBytes,
            payload: { token: 'usage fixture' } }) },
        metadata: { scopes: [], providerIdentity: { accountId } },
    });
    expect(credential.status, await credential.clone().text()).toBe(200);
    const { credentialRevision } = QualifiedConnectedAccountCredentialMutationSuccessV4Schema.parse(await credential.json());
    const sealedPayload = sealProviderAccountUsageSnapshot({ snapshot, material, randomBytes, writePolicy });
    expect(sealedPayload.ciphertext.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)).toBe(true);
    const written = await post('/v4/connect/qualified/provider-account-usage', {
        source, expectedCredentialRevision: credentialRevision, expectedConfigurationRevision: null,
        recordId: snapshot.recordId, recordKey: snapshot.recordKey, payloadMode: 'sealed_account_scoped_v1', status: 'ok',
        sealedPayload,
        fetchedAt: snapshot.fetchedAtMs, staleAfterMs: snapshot.staleAfterMs,
    });
    expect(written.status, await written.text()).toBe(200);
    return { source, snapshot, projection: { range: { startAtMs: now - 25, endAtMs: now }, resolution: 'accepted_observations' as const } };
}

/** Header and body of a Document as the Library stores one. */
const documentHeader = (title: string) => PromptDocArtifactHeaderV1Schema.parse({ v: 1, kind: 'prompt_doc.v2', title, origin: 'user', locked: false });
const documentBody = (markdown: string) => JSON.stringify(PromptDocBodyV1Schema.parse({ v: 1, markdown, createdAtMs: 1, updatedAtMs: 1 }));

/** Share as the person does in the App. Their own record of whom they chose is written with the grant and decides who gets the key. */
async function shareAsPerson(accountId: string, actionId: 'artifact.access.grants.set' | 'discussion.access.grants.set' | 'tasks.internal.share',
    input: Readonly<Record<string, unknown>>): Promise<unknown> {
    const shared = await createFrontDoorActionExecute().confirmed(actionId, input,
        { surface: 'ui', serverId: homeId, expectedAccountId: accountId });
    if (!shared.ok) throw new Error(`${actionId}: ${shared.errorCode}`);
    return shared.result;
}

async function exerciseWriters(accountId: string, credentials: AuthCredentials,
    viewer: SignedInAccount, beforeRotation?: BeforeRotation) {
    const request = requestFor(credentials);
    const currentness = await fetchAccountEncryptionCurrentness(credentials, { request });
    expect(currentness).toMatchObject({ mode: 'e2ee', accountScopedWriteV2At: expect.any(Number) });

    const mountedSync = getSyncSingleton();
    const encryption = mountedSync.encryption;
    expect(mountedSync.getCredentials()?.token === credentials.token, 'mounted writer Account').toBe(true);
    if (!encryption) throw new Error('Expected mounted Account encryption');
    const viewerRequest = requestFor(viewer.credentials);
    const viewerEncryption = await createEncryptionFromAuthCredentials(viewer.credentials);
    const scope = { accountId, serverId: homeId };
    const assertCurrent = () => {};
    const results: Record<string, string> = {};
    async function check(name: string, run: () => Promise<void>) {
        try {
            await run();
            results[name] = 'opened';
        } catch (error) {
            results[name] = error instanceof Error
                ? [error.name, 'code' in error ? String(error.code) : undefined,
                    'status' in error ? String(error.status) : undefined, error.message.split('\n')[0]].filter(Boolean).join(': ')
                : String(error);
            if (isTodoStoredContentUnavailableError(error)) {
                const cause = error.cause;
                const causeCode = cause instanceof Error && 'code' in cause ? String(cause.code) : 'unclassified';
                const causeReason = cause instanceof Error && 'reason' in cause ? String(cause.reason) : 'unclassified';
                const frame = await kvGet(credentials, error.key, { request, retry: 'none' }).then(row => {
                    if (!row?.value) return 'absent';
                    const envelope = decodeBase64StoredJsonContentEnvelope(row.value);
                    if (envelope?.t === 'plain') return 'plain';
                    const ciphertext = envelope?.c ?? row.value;
                    const prefix = envelope ? 'wrapped' : 'raw';
                    const kind = readAccountScopedCiphertextKindByte(ciphertext, 'canonical');
                    if (ciphertext.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)) return `${prefix}/pqc2/kind=${kind ?? 'invalid'}`;
                    return kind === null ? `${prefix}/untagged` : `${prefix}/a1/kind=${kind}`;
                }, () => 'unavailable');
                results[name] += ` [reason=${error.reason}, cause=${causeCode}/${causeReason}, indexFrame=${frame}]`;
            }
        }
    }

    const artifactOwner = { credentials, request, serverId: homeId, encryption };
    let artifactId: string | undefined;
    await check('Artifact create and fresh open', async () => {
        const resolved = await resolveServerCredentialAccountScope(homeId);
        if (resolved.kind !== 'bound') throw new Error(`Artifact credential scope: ${resolved.kind}`);
        const lifetime = captureServerCredentialAccountScopeLifetime(resolved);
        expect(lifetime.scope.accountId).toBe(accountId);
        expect(lifetime.isCurrent()).toBe(true);
        const { artifact } = await createArtifactWithHeaderResultViaApi({ ...artifactOwner,
            header: documentHeader('After enrollment'), body: documentBody('Artifact content'),
            artifactDataKeys: new Map(), addArtifact: () => {},
        });
        artifactId = artifact.id;
        const reopened = await fetchArtifactWithBodyFromApi({ ...artifactOwner, artifactId,
            artifactDataKeys: new Map(), fresh: true, prepareRecipientKeys: false });
        expect(reopened).toMatchObject({ title: 'After enrollment', body: documentBody('Artifact content') });
    });
    await check('Artifact Account grant and recipient open', async () => {
        const id = artifactId;
        if (!id) throw new Error('Blocked by Artifact create');
        const granted = await shareAsPerson(accountId, 'artifact.access.grants.set', {
            artifactId: id, principal: { kind: 'account', accountId: viewer.accountId }, accessLevel: 'view',
        });
        expect(granted).toMatchObject({ changed: true });
        expect(granted, 'the key reached the person').not.toHaveProperty('preparation');
        const reopened = await fetchArtifactWithBodyFromApi({ credentials: viewer.credentials, request: viewerRequest,
            serverId: homeId, encryption: viewerEncryption, artifactId: id,
            artifactDataKeys: new Map(), fresh: true, prepareRecipientKeys: false });
        expect(reopened?.body).toBe(documentBody('Artifact content'));
    });
    if (beforeRotation) {
        await check('Pre-rotation Artifact grant reopens for rotated recipient after owner reconciliation', async () => {
            const priorArtifactId = beforeRotation.artifactId;
            if (!priorArtifactId) throw new Error('Artifact was not created before rotation');
            // Opening as owner prepares owed recipient keys using the current grant census.
            const owner = await fetchArtifactWithBodyFromApi({ ...artifactOwner, artifactId: priorArtifactId,
                artifactDataKeys: new Map(), fresh: true });
            expect(owner?.body, 'owner opens retained Artifact').toBe(documentBody('Artifact content'));
            const reopened = await fetchArtifactWithBodyFromApi({ credentials: viewer.credentials, request: viewerRequest,
                serverId: homeId, encryption: viewerEncryption, artifactId: priorArtifactId,
                artifactDataKeys: new Map(), fresh: true, prepareRecipientKeys: false });
            expect(reopened?.body, 'rotated recipient opens reconciled Artifact grant').toBe(documentBody('Artifact content'));
        });
    }

    const adapter = async (args: Parameters<typeof executeDiscussionActionInAccountContext>[2]) => {
        const captured = await captureLazyActionAccountContext(homeId, undefined, undefined, scope);
        try {
            expect(captured.serverIdentityId).toBe(homeId);
            return await executeDiscussionActionInAccountContext(captured, 'available', args);
        } finally {
            captured.dispose();
        }
    };
    const context = { surface: 'ui' as const, serverId: homeId };
    let discussionId: string | undefined;
    await check('Discussion create and fresh open', async () => {
        const created = await adapter({ actionId: 'discussion.create', context, input: {
            creationLocalId: randomUUID(), title: 'After enrollment', firstMessage: { localId: randomUUID(),
                content: { v: 1, parts: [{ t: 'text', text: 'Discussion content' }] } },
        } });
        if (typeof created === 'object' && created && 'errorCode' in created) throw new Error(JSON.stringify(created));
        expect(created).toMatchObject({ discussion: { title: 'After enrollment' } });
        discussionId = (created as { discussion: { id: string } }).discussion.id;
        const reopened = await adapter({ actionId: 'discussion.get', context, input: { discussionId } });
        expect(reopened).toMatchObject({ discussion: { id: discussionId, title: 'After enrollment' } });
    });
    await check('Discussion Account grant and recipient open', async () => {
        if (!discussionId) throw new Error('Blocked by Discussion create');
        const granted = await shareAsPerson(accountId, 'discussion.access.grants.set', {
            discussionId, principal: { kind: 'account', accountId: viewer.accountId }, accessLevel: 'view',
        });
        expect(granted).toMatchObject({ changed: true });
        const viewerAdapter = createDiscussionActionAdapter({ scope: { accountId: viewer.accountId, serverId: homeId },
            serverIdentityId: homeId, request: viewerRequest, accountMode: 'e2ee', encryption: viewerEncryption, availability: 'available' });
        expect(await viewerAdapter({ actionId: 'discussion.get', context, input: { discussionId } }))
            .toMatchObject({ discussion: { id: discussionId, title: 'After enrollment' } });
    });
    const taskTitle = 'Private task';
    const createTaskClient = (actorId: string, actorCredentials: AuthCredentials) => createUiTaskResourceClient({
        credentials: actorCredentials, accountId: actorId, serverId: homeId, request: requestFor(actorCredentials),
        requireCurrent: () => {},
        // The mounted Account owns rotated private Task custody. The detached viewer opens only the shared data key.
        ...(actorId === accountId ? {} : { resolveEncryption: async () => viewerEncryption }),
    });
    let taskId: string | undefined;
    await check('Task private write and fresh open', async () => {
        const created = await executeInternalTaskHostAction({ actionId: 'tasks.internal.create', input: { fields: { title: taskTitle } } });
        if (created.status !== 'applied' || !('todo' in created) || !created.todo) throw new Error(JSON.stringify(created));
        taskId = created.todo.id;
        const reopened = await createTaskClient(accountId, credentials).read({ ownerAccountId: accountId, taskId });
        expect(reopened.todo).toMatchObject({ id: taskId, title: taskTitle });
    });
    await check('Task Account grant and recipient open', async () => {
        if (!taskId) throw new Error('Blocked by Task private write');
        const address = { ownerAccountId: accountId, taskId };
        expect(await shareAsPerson(accountId, 'tasks.internal.share', { scope, ...address,
            principal: { kind: 'account', accountId: viewer.accountId }, accessLevel: 'view' })).toMatchObject({ status: 'applied' });
        const reopened = await createTaskClient(viewer.accountId, viewer.credentials).read(address);
        expect(reopened.todo).toMatchObject({ id: taskId, title: taskTitle });
    });

    await check('Account Settings update and fresh open', async () => {
        const writer = await captureLazyActionAccountContext(homeId);
        const update = async () => {
            const previous = await writer.readRawSettingsSnapshot();
            const hideInactiveSessions = previous.raw.hideInactiveSessions !== true;
            expect(await writer.mutateRawSettings(raw => ({ ...raw, hideInactiveSessions }))).toMatchObject({ status: 'applied' });
            return { previous, hideInactiveSessions };
        };
        const { previous, hideInactiveSessions } = await update().finally(() => writer.dispose());
        const reader = await captureLazyActionAccountContext(homeId);
        try {
            const reopened = await reader.readRawSettingsSnapshot();
            expect(reopened.version).toBeGreaterThan(previous.version);
            expect(reopened.raw).toMatchObject({ hideInactiveSessions });
        } finally { reader.dispose(); }
    });
    let savedSecret: { resourceId: string; resourceRef: string; revision: number } | undefined;
    await check('Saved Secret create and fresh open', async () => {
        const created = await createSavedSecretResource({ scope, name: 'Rotation fixture', kind: 'token', value: 'Saved Secret content',
            accountGrants: [], teamGrants: [], groupGrants: [] });
        if (!created.ok) throw new Error(created.reason);
        const ref = parseSavedSecretCatalogReferenceV1(created.resourceRef);
        if (ref?.kind !== 'shared_resource') throw new Error('Expected resource reference');
        savedSecret = { resourceId: ref.id, resourceRef: created.resourceRef, revision: created.revision };
        const reopened = await withProfileAccount(scope, undefined, context =>
            readSavedSecretReferenceInContext(context, created.resourceRef));
        if (!reopened.ok) {
            const code = reopened.diagnosticCode ?? reopened.failure?.code ?? reopened.failure?.kind ?? 'no-diagnostic';
            throw new Error(`Owner Saved Secret read: ${reopened.reason}/${code}`);
        }
        expect(reopened).toMatchObject({ ok: true, value: 'Saved Secret content', revision: created.revision });
    });
    await check('Saved Secret Account grant and recipient open', async () => {
        if (!savedSecret) throw new Error('Blocked by Saved Secret create');
        const granted = await setSavedSecretResourceGrants({ scope, resourceId: savedSecret.resourceId,
            encryptionMode: 'e2ee', expectedRevision: savedSecret.revision, accountGrants: [viewer.accountId], teamGrants: [], groupGrants: [] });
        if (!granted.ok) {
            const materialStatus = granted.failure?.context?.materialStatus;
            const diagnostic = [granted.failure?.code, typeof materialStatus === 'string' ? materialStatus : undefined]
                .filter(Boolean).join('/');
            throw new Error(`Saved Secret grant: ${granted.reason}/${diagnostic || 'no-diagnostic'}`);
        }
        const reopened = await readSavedSecretReferenceInContext({ accountId: viewer.accountId, serverId: homeId,
            credentials: viewer.credentials, request: viewerRequest, assertCurrent }, savedSecret.resourceRef);
        if (!reopened.ok) {
            const code = reopened.diagnosticCode ?? reopened.failure?.code ?? reopened.failure?.kind ?? 'no-diagnostic';
            throw new Error(`Recipient Saved Secret read: ${reopened.reason}/${code}`);
        }
        expect(reopened).toMatchObject({ ok: true, value: 'Saved Secret content' });
    });

    const rowId = randomUUID();
    const collectionValue = { id: rowId, title: 'Rotation row', privateNote: 'Collection content' };
    let collectionRevision: number | undefined;
    const withCollection = async (run: (client: ReturnType<typeof createActivePluginCollectionClient>) => Promise<void>) => {
        if (!collectionContract) throw new Error('Expected normalized Collection contract');
        const capture = await captureLazyActionAccountContext(homeId);
        try {
            await run(createActivePluginCollectionClient({ contract: collectionContract, accountLifetime: capture.accountLifetime }));
        } finally { capture.dispose(); }
    };
    await check('Collection private write and fresh open', async () => {
        await withCollection(async client => {
            const written = await client.mutate([{ kind: 'put', value: collectionValue, expectedRevision: 'absent' }]);
            if (written.status !== 'updated') throw new Error(JSON.stringify(written));
            collectionRevision = written.results[0]?.revision;
        });
        await withCollection(async client => {
            expect(await client.get(rowId)).toMatchObject({ status: 'ready', row: { value: collectionValue } });
        });
    });
    await check('Collection Account grant', async () => {
        const expectedRevision = collectionRevision;
        if (expectedRevision === undefined) throw new Error('Blocked by Collection private write');
        await withCollection(async client => {
            expect(await client.sharing.setGrant(rowId, { principal: { kind: 'account', accountId: viewer.accountId },
                accessLevel: 'view', expectedRevision })).toMatchObject({ changed: true });
        });
    });
    await check('Server Account Notice write and fresh open', async () => {
        const signInId = (await homeAuth.verifyToken(credentials.token))?.signIn?.id;
        if (!signInId) throw new Error('Expected a current Account sign-in');
        const artifactId = await writeAccountNotice({
            accountId, title: 'Activation test sign-in', logModule: 'account-notice',
            body: { v: 1, source: { kind: 'host', topic: 'account_sign_in' }, type: 'update', resolved: false, signInId },
        });
        if (!artifactId) throw new Error('Notice writer returned no persisted Artifact');
        const reopened = await fetchArtifactWithBodyFromApi({ credentials, request, serverId: homeId, encryption, artifactId,
            artifactDataKeys: new Map(), fresh: true, prepareRecipientKeys: false });
        expect(reopened).toMatchObject({ title: 'Activation test sign-in', isDecrypted: true });
        expect(JSON.parse(String(reopened?.body))).toMatchObject({ signInId });
    });

    await check('New Session draft write and fetch from Home', async () => {
        const address = { kind: 'newSession' as const, draftId: randomUUID() };
        const text = 'Draft before starting a new Session';
        writeNewSessionDraft({ scope, draftId: address.draftId, materializationIntent: 'userEdit', patch: { text } });
        const flushed = await flushSessionDraft({ scope, address });
        expect(flushed, 'persist draft on Home').toEqual({ status: 'clean' });
        await purgeSessionDraftPresentation({ scope, address });
        expect(getSessionDraftSnapshot(scope, address)).toBeNull();
        await materializeExactSessionDraft(scope, address);
        expect(getSessionDraftSnapshot(scope, address)?.document).toMatchObject({ composer: { text: { value: text } } });
    });

    const reviewBody = 'Review comment about the source file';
    let reviewComment: ReviewCommentCreateResponseV1['comment'] | undefined;
    await check('Review comment write and fresh open', async () => {
        const { createReviewCommentExecutor } = await import('@/sync/domains/reviews/comments/reviewRunComments');
        const execute = createReviewCommentExecutor(scope);
        const created = await execute('reviews.comments.create', {
            projectId: randomUUID(),
            anchor: { kind: 'file', filePath: 'src/a.ts' },
            snapshot: { kind: 'too_large', filePath: 'src/a.ts', sizeBytes: 2, capBytes: 1, capturedAt: 1 },
            body: reviewBody, authorIntent: 'open', clientMutationId: randomUUID(),
        });
        const { comment } = ReviewCommentActionOutputSchemasV1['reviews.comments.create'].parse(created);
        reviewComment = comment;
        expect(await execute('reviews.comments.get', { commentId: comment.id })).toMatchObject({ comment: { body: reviewBody } });
    });

    await check('Review publication claim and private settlement reopen', async () => {
        if (!reviewComment) throw new Error('Review comment was not stored');
        const execute = createFrontDoorActionExecute();
        const context = { surface: 'ui' as const, serverId: homeId, expectedAccountId: accountId };
        const claimPublication = async (input: ReviewCommentClaimPublicationDispatchRequestV1) => {
            const actionId = 'reviews.comments.claimPublicationDispatch';
            const response = await execute.confirmed(actionId, input, context);
            if (!response.ok) throw new Error(response.errorCode);
            return ReviewCommentActionOutputSchemasV1[actionId].parse(response.result);
        };
        const plan = {
            target: { providerId: 'github', configuredAccountId: 'publication-fixture', subtarget: null,
                entryRef: { sourceId: 'github', kindId: 'pull-request', collisionScope: 'github:fixture', entryId: randomUUID() } },
            baseRevision: 'base-1', headRevision: 'head-1', verdict: null,
            entries: [{ happierCommentId: reviewComment.id, expectedServerRevision: reviewComment.serverRevision,
                anchor: reviewComment.anchor, snapshot: reviewComment.snapshot, body: reviewBody }],
        };
        const claim = await claimPublication(plan);
        expect(claim).toMatchObject({ disposition: 'dispatch', instructions: { entries: ['dispatch'] }, priorResult: null });
        // The provider receipt is the external boundary. Home claims and settles the real authenticated operation.
        const providerResult = { publicationPlanId: claim.publicationPlanId,
            entries: claim.entries.map(entry => ({ ...entry, outcome: { kind: 'published' as const, externalRef: 'fixture-native-comment' } })),
            verdict: { kind: 'notRequested' as const } };
        await claimPublication(createReviewCommentPublicationSettlementRequestV1(plan, claim, providerResult));
        expect(await claimPublication(plan)).toMatchObject({ disposition: 'reconcile', publicationPlanId: claim.publicationPlanId,
            priorResult: providerResult });
    });

    await check('Plugin Account Settings write and fresh open', async () => {
        const execute = createFrontDoorActionExecute();
        const address = { pluginId: 'happier.agent.claude', scope: { kind: 'account' as const }, target: { kind: 'account' as const },
            localId: CLAUDE_SESSION_RETENTION_SETTING_ID };
        const context = { surface: 'ui' as const, serverId: homeId, expectedAccountId: accountId };
        const value = { mode: 'days', days: beforeRotation ? 366 : 365 };
        const { PluginSettingsAdministrationActionOutputV1Schema } = await import('@happier-dev/protocol/plugins/settingsAdministration');
        const previous = await execute('plugins.settings.get', address, context);
        if (!previous.ok) throw new Error(`read Account plugin settings: ${previous.errorCode}`);
        const receipt = PluginSettingsAdministrationActionOutputV1Schema.parse(previous.result);
        if (!receipt.ok || receipt.kind !== 'plugins.settings.get') throw new Error(`read Account plugin settings: ${JSON.stringify(receipt)}`);
        if (beforeRotation) expect(receipt.data.value).toEqual({ mode: 'days', days: 365 });
        expect(await execute('plugins.settings.set', { ...address, value, expectedRevision: receipt.data.revision }, context))
            .toMatchObject({ ok: true, result: { ok: true } });
        expect(await execute('plugins.settings.get', address, context)).toMatchObject({ ok: true, result: { ok: true, data: { value } } });
    });

    let folderId: string | undefined;
    await check('Session organization folder write and fresh open', async () => {
        const params = { credentials, serverId: homeId, serverUrl: homeUrl, requestAtEndpoint: request };
        const name = 'Private folder';
        const created = await upsertSessionFolder({ ...params, request: {
            folderKey: randomUUID(), parentFolderId: null, parentFolderKey: null, sortKey: null, display: { t: 'plain', v: { name } },
        } });
        folderId = created.folderId;
        const snapshot = await fetchAndApplySessionOrganizationSnapshot({ ...params, request: { includeFolders: true } });
        const reopened = snapshot?.folders.find(folder => folder.folderId === folderId);
        expect(reopened?.displayState).toEqual({ status: 'available', value: { name } });
        expect(reopened?.display?.t === 'encrypted' && reopened.display.c.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)).toBe(true);
        if (beforeRotation) expect(snapshot?.folders.find(folder => folder.folderId === beforeRotation.folderId)?.displayState)
            .toEqual({ status: 'available', value: { name } });
    });

    let pluginKvKey: string | undefined;
    await check('Plugin Account KV write and fresh open', async () => {
        const capture = await captureLazyActionAccountContext(homeId);
        try {
            const pluginId = collectionManifest.id;
            const [{ sync }, { readPluginAccountAvailability }] = await Promise.all([
                import('@/sync/sync'), import('@/sync/domains/plugins/availability/projection'),
            ]);
            await sync.ensureNamedPluginAccountAvailability(capture.accountLifetime, pluginId);
            const createClient = () => createActivePluginAccountKvClient({ pluginId, accountLifetime: capture.accountLifetime,
                readAvailability: () => readPluginAccountAvailability(scope) });
            const key = `private/${randomUUID()}`;
            const value = { note: 'Private plugin data' };
            await createClient().set(key, value, { expectedVersion: 'absent' });
            pluginKvKey = key;
            expect(await createClient().get(key, { fresh: true })).toMatchObject({ value });
            if (beforeRotation) {
                if (!beforeRotation.pluginKvKey) throw new Error('Plugin Account KV key was not stored before rotation');
                expect(await createClient().get(beforeRotation.pluginKvKey, { fresh: true })).toMatchObject({ value });
            }
        } finally { capture.dispose(); }
    });

    let pet: BeforeRotation['pet'];
    await check('Account pet manifest and atlas write and fresh open', async () => {
        const petId = `rotation-${randomUUID()}`;
        const packageFixture = await createMinimalCodexPetPackage({ rootDir: join(database.baseDir, 'pet-fixtures'), petId });
        const payload = await readMinimalAccountPetCreatePayload(packageFixture);
        const created = await createAccountPet(credentials, payload, { request });
        if (!created.ok || created.reused) throw new Error(`create Account pet: ${JSON.stringify(created)}`);
        pet = { id: created.pet.accountPetId, manifestId: petId, atlas: payload.spritesheet.data };
        const reopened = await listAccountPets(credentials, { request });
        if (!reopened.ok) throw new Error(`list Account pets: ${JSON.stringify(reopened)}`);
        const expectOpenedPet = async (fixture: NonNullable<BeforeRotation['pet']>) => {
            const entry = reopened.pets.find(candidate => candidate.accountPetId === fixture.id);
            if (!entry) throw new Error('Persisted pet could not be opened');
            expect(entry.manifest.id).toBe(fixture.manifestId);
            const atlas = await readAccountPetSpritesheet(credentials, fixture.id, { request, expected: entry.spritesheetAssetRef });
            if (!atlas.ok) throw new Error(`open Account pet atlas: ${atlas.errorCode}`);
            expect(Buffer.from(atlas.bytes).toString('base64')).toBe(fixture.atlas);
        };
        await expectOpenedPet(pet);
        if (beforeRotation) {
            if (!beforeRotation.pet) throw new Error('Account pet was not stored before rotation');
            await expectOpenedPet(beforeRotation.pet);
        }
    });

    let retainedUsage: UsageObservation | undefined;
    await check('Provider usage page projection write and fresh open', async () => {
        // Leave an untouched source for the rotated client to backfill from real retained observations.
        if (!beforeRotation) retainedUsage = await seedUsageObservation(credentials);
        const observation = beforeRotation ? beforeRotation.retainedUsage : await seedUsageObservation(credentials);
        if (!observation) throw new Error('Usage observation was not stored before rotation');
        const { source, snapshot, projection } = observation;
        const execute = createFrontDoorActionExecute(undefined, { connectedServiceQuotaReadOptions: { includePendingWork: false } });
        const read = async () => {
            const result = await execute('connectedServices.quota.get', { source, projection },
                { surface: 'ui', serverId: homeId, expectedAccountId: accountId });
            if (!result.ok) throw new Error(result.errorCode);
            return ConnectedServiceQuotaGetResultV1Schema.parse(result.result);
        };
        expect((await read()).pageFacts?.resetWitness?.observedAtMs).toBe(snapshot.observedAtMs);
        const response = await request(buildQualifiedProviderAccountUsageHistoryPathV4({ recordId: snapshot.recordId, projection }));
        expect(response.status).toBe(200);
        const persisted = ProviderAccountUsagePageProjectionReadV1Schema.parse(await response.json());
        expect(persisted).toMatchObject({ complete: true, projection: { recordId: snapshot.recordId, content: { t: 'encrypted' } } });
        const content = persisted.projection?.content;
        expect(content?.t === 'encrypted' && content.c.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)).toBe(true);
        expect((await read()).pageFacts?.resetWitness?.observedAtMs).toBe(snapshot.observedAtMs);
    });

    return { results, artifactId, folderId, pet, pluginKvKey, retainedUsage, collection: { rowId, value: collectionValue } };
}

async function exerciseMountedWriters(
    accountId: string,
    credentials: AuthCredentials,
    viewer: SignedInAccount,
    beforeRotation?: BeforeRotation,
) {
    const resealStatus: number[] = [];
    // A Home sends the Account's currentness on every Account socket connect; that push wakes the re-seal.
    const connectCurrentness = await fetchAccountEncryptionCurrentness(credentials, { request: requestFor(credentials) });
    setSocketInitialCurrentnessBoundary((_url, token) => token === credentials.token ? connectCurrentness : undefined);
    const mounted = await restoreServerAccountForTest({
        serverUrl: homeUrl,
        serverIdentityId: homeId,
        credentials,
        configureSocket: configureConnectedServerSocketBoundary,
        async request(input, init) {
            const response = await requestRealHome(input, init);
            if (new URL(String(input)).pathname === '/v1/account/encryption/reseal/complete' && init?.method === 'POST') {
                resealStatus.push(response.status);
            }
            return response;
        },
    });
    const result = await (async () => {
        if (beforeRotation) {
            await vi.waitFor(() => {
                expect(resealStatus, 'mounted Home re-seal completion').toContain(200);
            }, { timeout: 15_000 });
            const currentness = await fetchAccountEncryptionCurrentness(credentials, { request: requestFor(credentials) });
            expect(currentness.accountScopedResealComplete).toBe(true);
        }
        return await exerciseWriters(accountId, credentials, viewer, beforeRotation);
    })().finally(async () => {
        await mounted.dispose();
        setRuntimeFetch(requestRealHome);
    });

    // Install the viewer through the real Account lifecycle after the owner has
    // finished. Changing device credentials retires the captured Account cipher.
    const mountedViewer = await restoreServerAccountForTest({
        serverUrl: homeUrl, serverIdentityId: homeId, credentials: viewer.credentials,
        configureSocket: configureConnectedServerSocketBoundaryWithoutInitialCurrentness, request: requestRealHome,
    });
    try {
        if (!collectionContract) throw new Error('Expected normalized Collection contract');
        const capture = await captureLazyActionAccountContext(homeId);
        try {
            const client = createActivePluginCollectionClient({ contract: collectionContract, accountLifetime: capture.accountLifetime });
            expect(await client.sharing.get({ ownerAccountId: accountId, rowId: result.collection.rowId }), 'Collection recipient opens granted row')
                .toMatchObject({ value: result.collection.value });
        } finally { capture.dispose(); }
    } finally {
        await mountedViewer.dispose();
        setRuntimeFetch(requestRealHome);
    }
    return result;
}

it('makes a mounted Home Saved Secret selectable at its published revision', async () => {
    const { accountId, credentials } = await newAccount();
    const scope = { accountId, serverId: homeId };
    const mounted = await restoreServerAccountForTest({
        serverUrl: homeUrl, serverIdentityId: homeId, credentials,
        configureSocket: configureConnectedServerSocketBoundaryWithoutInitialCurrentness, request: requestRealHome,
    });
    try {
        const value = 'synthetic-picker-value';
        const created = await createSavedSecretResource({
            scope, name: 'Picker fixture', kind: 'token', value,
            accountGrants: [], teamGrants: [], groupGrants: [],
        });
        expect(created.ok, 'mounted Home accepted the Saved Secret').toBe(true);
        if (!created.ok) return;
        const exact = await withProfileAccount(scope, undefined, context =>
            readSavedSecretReferenceInContext(context, created.resourceRef));
        expect(exact).toMatchObject({ ok: true, revision: created.revision, value });

        await refreshSavedSecretCatalog(scope);
        expect(resolveSavedSecretReference(scope, [], created.resourceRef)).toMatchObject({
            kind: 'shared_resource', status: 'ready', errorCause: null, revision: created.revision,
            secret: { id: created.resourceRef, updatedAt: created.revision, encryptedValue: { value } },
        });
    } finally {
        await mounted.dispose();
        setRuntimeFetch(requestRealHome);
    }
});

it('opens newly written content after rotating an Account', async () => {
    const account = await newAccount();
    const viewer = await newAccount();
    await makeShareEligibleForTest(account.accountId, viewer.accountId);
    await createPluginAvailabilityOperations().claimCollectionWriters({ accountId: account.accountId, input: { manifest: collectionManifest } });
    const expected = {
        'Artifact create and fresh open': 'opened',
        'Artifact Account grant and recipient open': 'opened',
        'Discussion create and fresh open': 'opened',
        'Discussion Account grant and recipient open': 'opened',
        'Task private write and fresh open': 'opened',
        'Task Account grant and recipient open': 'opened',
        'Account Settings update and fresh open': 'opened',
        'Saved Secret create and fresh open': 'opened',
        'Saved Secret Account grant and recipient open': 'opened',
        'Collection private write and fresh open': 'opened',
        'Collection Account grant': 'opened',
        'Server Account Notice write and fresh open': 'opened',
        'New Session draft write and fetch from Home': 'opened',
        'Review comment write and fresh open': 'opened',
        'Review publication claim and private settlement reopen': 'opened',
        'Plugin Account Settings write and fresh open': 'opened',
        'Session organization folder write and fresh open': 'opened',
        'Plugin Account KV write and fresh open': 'opened',
        'Account pet manifest and atlas write and fresh open': 'opened',
        'Provider usage page projection write and fresh open': 'opened',
    };
    const before = await exerciseMountedWriters(account.accountId, account.credentials, viewer);
    expect.soft(before.results, 'before-rotation control').toEqual(expected);
    expect(before.artifactId).toBeDefined();
    const credentials = await rotate(account);
    const viewerCredentials = await rotate(viewer);
    const after = await exerciseMountedWriters(account.accountId, credentials, { ...viewer, credentials: viewerCredentials }, before);
    expect(after.results, 'after rotation').toEqual({ ...expected,
        'Pre-rotation Artifact grant reopens for rotated recipient after owner reconciliation': 'opened' });
});

it('replaces the recovery key at a Home without an address, but not when its challenge hides one', async () => {
    database.resetEnv({ HAPPIER_PUBLIC_SERVER_URL: '' });
    try {
        const account = await newAccount();
        const send = requestFor(account.credentials);
        await expect(prepareAccountRecoveryKeyRotation({
            // This Home reports an address while its challenge names none.
            request: async (path, init, options) => {
                const response = await send(path, init, options);
                if (path !== '/v1/features') return response;
                const description = await response.json() as { capabilities: object };
                return Response.json({ ...description, capabilities: { ...description.capabilities, server: { canonicalServerUrl: homeUrl } } });
            },
            accountId: account.accountId, homeId, homeOrigin: homeUrl, currentBackup: account.backup, password: null,
        })).rejects.toMatchObject({ code: 'key-sign-in-unavailable' });
        await rotate(account);
    } finally {
        database.resetEnv();
    }
});

it('edits an older Artifact and Discussion after the owner replaced their recovery key, and a new person reads both', async () => {
    const owner = await newAccount();
    const newcomer = await newAccount();
    await makeShareEligibleForTest(owner.accountId, newcomer.accountId);
    const text = (value: string) => ({ v: 1 as const, parts: [{ t: 'text' as const, text: value }] });
    const context = { surface: 'ui' as const, serverId: homeId };
    const grant = { principal: { kind: 'account' as const, accountId: newcomer.accountId }, accessLevel: 'view' as const };
    const discuss = async (args: Omit<Parameters<typeof executeDiscussionActionInAccountContext>[2], 'context'>) => {
        const captured = await captureLazyActionAccountContext(homeId, undefined, undefined, { accountId: owner.accountId, serverId: homeId });
        try { return await executeDiscussionActionInAccountContext(captured, 'available', { ...args, context }); }
        finally { captured.dispose(); }
    };
    // Direct Artifact writes read the resolved Account scope, as the App does before its first request.
    const resolveScope = async () => {
        const resolved = await resolveServerCredentialAccountScope(homeId);
        if (resolved.kind !== 'bound') throw new Error(`Account scope: ${resolved.kind}`);
        expect(captureServerCredentialAccountScopeLifetime(resolved).isCurrent()).toBe(true);
    };
    let artifactId = '', discussionId = '';
    await withMountedAccount(owner.credentials, async () => {
        await resolveScope();
        const { artifact } = await createArtifactWithHeaderResultViaApi({ credentials: owner.credentials, request: requestFor(owner.credentials),
            serverId: homeId, encryption: getSyncSingleton().encryption, header: documentHeader('Older'), body: documentBody('Older content'),
            artifactDataKeys: new Map(), addArtifact: () => {} });
        artifactId = artifact.id;
        const created = await discuss({ actionId: 'discussion.create', input: { creationLocalId: randomUUID(), title: 'Older',
            firstMessage: { localId: randomUUID(), content: text('Older message') } } });
        discussionId = (created as { discussion: { id: string } }).discussion.id;
    });
    const credentials = await rotate(owner);
    await withMountedAccount(credentials, async () => {
        await resolveScope();
        const actor = { credentials, request: requestFor(credentials), serverId: homeId, encryption: getSyncSingleton().encryption };
        const artifactDataKeys = new Map();
        const opened = await fetchArtifactWithBodyFromApi({ ...actor, artifactId, artifactDataKeys, fresh: true });
        if (!opened?.rawHeader || opened.bodyVersion === undefined) throw new Error('The owner could not open the older Artifact');
        expect(opened.body).toBe(documentBody('Older content'));
        await updateArtifactWithHeaderViaApi({ ...actor, artifactId, artifactDataKeys, header: opened.rawHeader, body: documentBody('Edited content'),
            expectedRevision: { headerVersion: opened.headerVersion, bodyVersion: opened.bodyVersion }, getArtifact: () => opened, updateArtifact: () => {} });
        expect(await shareAsPerson(owner.accountId, 'artifact.access.grants.set', { artifactId, ...grant })).not.toHaveProperty('preparation');
        expect(await discuss({ actionId: 'discussion.post', input: { discussionId, localId: randomUUID(), content: text('Later message') } }))
            .toMatchObject({ message: { content: text('Later message') } });
        expect(await shareAsPerson(owner.accountId, 'discussion.access.grants.set', { discussionId, ...grant })).toMatchObject({ changed: true });
    });
    const request = requestFor(newcomer.credentials);
    const encryption = await createEncryptionFromAuthCredentials(newcomer.credentials);
    expect((await fetchArtifactWithBodyFromApi({ credentials: newcomer.credentials, request, serverId: homeId, encryption, artifactId,
        artifactDataKeys: new Map(), fresh: true, prepareRecipientKeys: false }))?.body).toBe(documentBody('Edited content'));
    const read = await createDiscussionActionAdapter({ scope: { accountId: newcomer.accountId, serverId: homeId }, serverIdentityId: homeId, request,
        accountMode: 'e2ee', encryption, availability: 'available' })({ actionId: 'discussion.read', context, input: { discussionId } });
    expect((read as { messages: { content: unknown }[] }).messages.map(message => message.content)).toEqual(
        expect.arrayContaining([text('Older message'), text('Later message')]));
});

it.each(['private update', 'shared conversion'] as const)('reopens a current Saved Secret after %s', async operation => {
    const owner = await newAccount();
    const scope = { accountId: owner.accountId, serverId: homeId };
    const viewer = operation === 'shared conversion' ? await newAccount() : null;
    if (viewer) await makeShareEligibleForTest(owner.accountId, viewer.accountId);
    const mounted = await restoreServerAccountForTest({
        serverUrl: homeUrl, serverIdentityId: homeId, credentials: owner.credentials,
        configureSocket: configureConnectedServerSocketBoundaryWithoutInitialCurrentness,
        request: requestRealHome,
    });
    try {
        if (viewer) {
            const writer = await captureLazyActionAccountContext(homeId);
            try {
                expect(await writer.mutateRawSettings(raw => ({
                    ...raw,
                    actionsSettingsV1: ActionsSettingsV1Schema.parse({
                        v: 1, approvalWaivedSurfaces: { 'secrets.shared.update': ['ui'] },
                    }),
                }))).toMatchObject({ status: 'applied' });
            } finally { writer.dispose(); }
        }
        const created = await createSavedSecretResource({ scope, name: 'Update fixture', kind: 'token',
            value: 'disposable-initial-value', accountGrants: viewer ? [viewer.accountId] : [], teamGrants: [], groupGrants: [] });
        if (!created.ok) throw new Error(created.reason);
        const ref = parseSavedSecretCatalogReferenceV1(created.resourceRef);
        if (ref?.kind !== 'shared_resource') throw new Error('Expected resource reference');
        const open = () => withProfileAccount(scope, undefined, context =>
            readSavedSecretReferenceInContext(context, created.resourceRef));
        expect(await open()).toMatchObject({ ok: true, value: 'disposable-initial-value', revision: created.revision });

        const readMaterial = () => withProfileAccount(scope, undefined, context =>
            readSavedSecretCatalogInContext(context, undefined, { resourceId: ref.id }));
        expect(await readMaterial()).toMatchObject({ ok: true, resources: [{ resourceId: ref.id, encryptionMode: 'e2ee' }] });
        const nextValue = operation === 'private update' ? 'disposable-replacement-value' : 'disposable-initial-value';
        const expectedRevision = created.revision + 1;
        if (operation === 'private update') {
            const execute = createFrontDoorActionExecute();
            const updated = await execute.confirmed('secrets.update',
                { secretId: ref.id, expectedUpdatedAt: created.revision, value: nextValue },
                { surface: 'ui', serverId: homeId, expectedAccountId: owner.accountId });
            expect(updated, updated.ok ? undefined : `private Action refused: ${updated.errorCode}`)
                .toMatchObject({ ok: true, result: { secretId: ref.id, updatedAt: expectedRevision } });
        } else {
            const updated = await updateSavedSecretResource({
                scope, resourceId: ref.id, expectedRevision: created.revision, toMode: 'plain',
            });
            expect(updated).toEqual({ ok: true });
            expect(await readMaterial()).toMatchObject({ ok: true, resources: [{ resourceId: ref.id, encryptionMode: 'plain',
                entry: { revision: expectedRevision } }] });
        }
        expect(await open()).toMatchObject({ ok: true, value: nextValue, revision: expectedRevision });
    } finally {
        await mounted.dispose();
        setRuntimeFetch(requestRealHome);
    }
});

it.each(['Artifact', 'Task', 'Discussion'] as const)('delivers an owed %s key only to the named Account when the App returns', async resource => {
    const owner = await newAccount();
    const named = await newAccount();
    const unnamed = await newAccount();
    await makeShareEligibleForTest(owner.accountId, named.accountId);
    const scope = { accountId: owner.accountId, serverId: homeId };
    const grant = { principal: { kind: 'account', accountId: named.accountId }, accessLevel: 'view' };
    const context = { surface: 'ui' as const, serverId: homeId };
    const title = 'Shared before the App returned';
    const discussion = async (account: SignedInAccount) => createDiscussionActionAdapter({
        scope: { accountId: account.accountId, serverId: homeId }, serverIdentityId: homeId,
        request: requestFor(account.credentials), accountMode: 'e2ee',
        encryption: await createEncryptionFromAuthCredentials(account.credentials), availability: 'available',
    });
    const captureOwner = () => captureLazyActionAccountContext(homeId, undefined, undefined, scope);
    const id = await withMountedAccount(owner.credentials, async () => {
        if (resource === 'Artifact') {
            const resolved = await resolveServerCredentialAccountScope(homeId);
            if (resolved.kind !== 'bound') throw new Error('Expected the mounted owner scope');
            const lifetime = captureServerCredentialAccountScopeLifetime(resolved);
            const { artifact } = await createArtifactWithHeaderResultViaApi({
                credentials: owner.credentials, request: requestFor(owner.credentials), serverId: homeId,
                accountId: owner.accountId, homeId, isCurrent: lifetime.isCurrent,
                encryption: getSyncSingleton().encryption, header: documentHeader(title), body: documentBody(title),
                artifactDataKeys: new Map(), addArtifact: () => {},
            });
            expect(await shareAsPerson(owner.accountId, 'artifact.access.grants.set', { artifactId: artifact.id, ...grant }))
                .toMatchObject({ changed: true });
            return artifact.id;
        }
        if (resource === 'Task') {
            const created = await executeInternalTaskHostAction({ actionId: 'tasks.internal.create', input: { fields: { title } } });
            if (created.status !== 'applied' || !('todo' in created) || !created.todo) throw new Error('Task creation did not apply');
            expect(await shareAsPerson(owner.accountId, 'tasks.internal.share', {
                scope, ownerAccountId: owner.accountId, taskId: created.todo.id, ...grant,
            })).toMatchObject({ status: 'applied' });
            return created.todo.id;
        }
        const captured = await captureOwner();
        const created = await executeDiscussionActionInAccountContext(captured, 'available', {
            actionId: 'discussion.create', context, input: {
                creationLocalId: randomUUID(), title, firstMessage: { localId: randomUUID(),
                    content: { v: 1, parts: [{ t: 'text', text: title }] } },
            },
        }).finally(() => captured.dispose());
        expect(created).toMatchObject({ discussion: { title } });
        const { discussion: { id: discussionId } } = created as { discussion: { id: string } };
        expect(await shareAsPerson(owner.accountId, 'discussion.access.grants.set', { discussionId, ...grant }))
            .toMatchObject({ changed: true });
        return discussionId;
    });
    const task = resource === 'Task' ? await db.userKVStore.findUniqueOrThrow({
        where: { accountId_key: { accountId: owner.accountId, key: `todo.${id}` } }, select: { id: true },
    }) : null;
    const readEnvelopes = async () => {
        const select = { recipientAccountId: true, recipientContentPublicKeyFingerprint: true };
        if (task) return db.taskKeyEnvelope.findMany({ where: { taskId: task.id }, select });
        if (resource === 'Artifact') return db.artifactKeyEnvelope.findMany({ where: { artifactId: id }, select });
        return db.discussionKeyEnvelope.findMany({ where: { discussionId: id }, select });
    };
    const before = (await readEnvelopes()).find(row => row.recipientAccountId === named.accountId);
    if (!before) throw new Error('Expected the initial named delivery');
    const credentials = await rotate(named);

    await withMountedAccount(owner.credentials, async () => {
        if (resource === 'Discussion') {
            const captured = await captureOwner();
            try {
                expect(await executeDiscussionActionInAccountContext(captured, 'available', {
                    actionId: 'discussion.get', context, input: { discussionId: id },
                })).toMatchObject({ discussion: { id, title } });
                await vi.waitFor(async () => expect((await readEnvelopes()).find(row => row.recipientAccountId === named.accountId))
                    .not.toEqual(before));
            } finally { captured.dispose(); }
            return;
        }
        const encryption = getSyncSingleton().encryption;
        if (!encryption) throw new Error('Expected mounted owner encryption');
        await repairTeamResourceEnvelopes({
            scope, credentials: owner.credentials, encryption, isCurrent: () => true, artifactDataKeys: new Map(),
            candidates: { artifacts: resource === 'Artifact', tasks: resource === 'Task', savedSecrets: false, machinePresets: false },
        });
    });
    const delivered = await readEnvelopes();
    // An Artifact or Discussion keeps the owner's key on its own row.
    const expectedRecipients = resource === 'Task' ? [owner.accountId, named.accountId] : [named.accountId];
    expect(delivered.map(row => row.recipientAccountId).sort()).toEqual(expectedRecipients.sort());
    expect(delivered.find(row => row.recipientAccountId === named.accountId)).not.toEqual(before);

    if (resource === 'Artifact') {
        const open = async (credentials: AuthCredentials) => fetchArtifactWithBodyFromApi({ credentials,
            request: requestFor(credentials), serverId: homeId, encryption: await createEncryptionFromAuthCredentials(credentials),
            artifactId: id, artifactDataKeys: new Map(), fresh: true, prepareRecipientKeys: false,
        });
        expect(await open(credentials)).toMatchObject({ body: documentBody(title) });
        expect(await open(unnamed.credentials)).toBeNull();
    } else if (resource === 'Task') {
        const open = async (accountId: string, credentials: AuthCredentials) => createUiTaskResourceClient({
            credentials, accountId, serverId: homeId, request: requestFor(credentials), requireCurrent: () => {},
            resolveEncryption: () => createEncryptionFromAuthCredentials(credentials),
        }).read({ ownerAccountId: owner.accountId, taskId: id });
        await expect(open(named.accountId, credentials)).resolves.toMatchObject({ todo: { title } });
        await expect(open(unnamed.accountId, unnamed.credentials)).rejects.toMatchObject({ code: 'task_not_found' });
    } else {
        const read = { actionId: 'discussion.get', context, input: { discussionId: id } } as const;
        expect(await (await discussion({ accountId: named.accountId, credentials }))(read)).toMatchObject({ discussion: { id, title } });
        expect(await (await discussion(unnamed))(read)).toMatchObject({ ok: false, errorCode: 'discussion_not_found' });
    }
});

it('delivers an owed Preset key only to the named Team member when the App returns', async () => {
    const owner = await newAccount();
    const named = await newAccount();
    const unnamed = await newAccount();
    const teamId = randomUUID();
    await db.team.create({ data: { id: teamId, name: 'Preset Team' } });
    await db.teamMembership.createMany({ data: [
        { teamId, accountId: owner.accountId, role: 'owner' },
        { teamId, accountId: named.accountId, role: 'member' },
    ] });
    const id = randomUUID();
    const scope = { serverId: homeId, accountId: owner.accountId };
    const name = 'Shared Team Preset';
    await withMountedAccount(owner.credentials, async () => {
        const saved = await createMachinePresetCollectionClient(scope, homeId).execute('machines.presets.create', {
            id, homeId, owner: { kind: 'team', teamId }, privateContent: { v: 1, name, setup: { scripts: [{ body: 'echo ready' }] } },
        });
        expect(saved).toMatchObject({ kind: 'succeeded', value: { preset: { id, name } } });
    });
    const recipients = async () => readStoredOpaquePresetLaunch((await db.managedMachinePreset.findUniqueOrThrow({
        where: { id }, select: { launch: true },
    })).launch).recipients;
    const before = (await recipients()).find(row => row.accountId === named.accountId);
    if (!before) throw new Error('Expected the initial named delivery');
    const credentials = await rotate(named);
    await withMountedAccount(owner.credentials, async () => {
        const encryption = getSyncSingleton().encryption;
        if (!encryption) throw new Error('Expected mounted owner encryption');
        await repairTeamResourceEnvelopes({
            scope, credentials: owner.credentials, encryption, isCurrent: () => true, artifactDataKeys: new Map(),
            candidates: { artifacts: false, tasks: false, savedSecrets: false, machinePresets: true },
        });
    });
    const delivered = await recipients();
    expect(delivered.map(row => row.accountId).sort()).toEqual([owner.accountId, named.accountId].sort());
    expect(delivered.find(row => row.accountId === named.accountId)).not.toEqual(before);
    const open = (accountId: string, credentials: AuthCredentials) => withMountedAccount(credentials, () =>
        createMachinePresetCollectionClient({ serverId: homeId, accountId }, homeId).read('machines.presets.get', { homeId, id }));
    expect(await open(named.accountId, credentials)).toMatchObject({ kind: 'succeeded', value: { preset: { id, name } } });
    expect(await open(unnamed.accountId, unnamed.credentials)).toMatchObject({
        kind: 'succeeded', value: { kind: 'refused', code: 'preset_not_found' },
    });
});

it('reopens a shared Saved Secret after the custodian sweep repairs a rotated recipient', async () => {
    const owner = await newAccount();
    const viewer = await newAccount();
    const unnamed = await newAccount();
    const scope = { accountId: owner.accountId, serverId: homeId };
    const value = 'disposable shared repair value';
    await makeShareEligibleForTest(owner.accountId, viewer.accountId);
    const created = await withMountedAccount(owner.credentials, () => createSavedSecretResource({
        scope, name: 'Repair fixture', kind: 'token', value, accountGrants: [viewer.accountId], teamGrants: [], groupGrants: [],
    }));
    if (!created.ok) throw new Error(created.reason);
    const ref = parseSavedSecretCatalogReferenceV1(created.resourceRef);
    if (ref?.kind !== 'shared_resource') throw new Error('Expected resource reference');
    await withMountedAccount(owner.credentials, async () => {
        const material = await withProfileAccount(scope, undefined, context =>
            readSavedSecretCatalogInContext(context, undefined, { resourceId: ref.id }));
        if (!material.ok) throw new Error('Expected owner material');
        const ownerRow = material.resources.find(resource => 'resourceId' in resource && resource.resourceId === ref.id);
        const ownerEnvelope = ownerRow && 'recipientEnvelope' in ownerRow ? ownerRow.recipientEnvelope : null;
        expect(readEncryptedDataKeyEnvelopeV1Base64Tag(ownerEnvelope?.encryptedDataKey ?? '')).toBe(ENCRYPTED_DATA_KEY_OTHER_TAG);
    });

    const open = (credentials: AuthCredentials, accountId = viewer.accountId) => readSavedSecretReferenceInContext({
        accountId, serverId: homeId, credentials, request: requestFor(credentials), assertCurrent: () => {},
    }, created.resourceRef);
    expect(await open(viewer.credentials)).toMatchObject({ ok: true, value, revision: created.revision });
    const rotatedViewer = await rotate(viewer);
    expect(await open(rotatedViewer)).toMatchObject({ ok: false });
    const ownerRequest = requestFor(owner.credentials);
    const readOwed = async () => {
        const response = await ownerRequest('/v1/account/saved-secrets/resources/envelope-census/owed', { method: 'GET' });
        expect(response.status).toBe(200);
        return SavedSecretResourceOwedEnvelopeCensusResponseV1Schema.parse(await response.json());
    };
    expect(await readOwed()).toMatchObject({ resources: [{ resourceId: ref.id, revision: created.revision,
        recipients: [{ account: { accountId: viewer.accountId } }] }] });

    await withMountedAccount(owner.credentials, async () => {
        const encryption = getSyncSingleton().encryption;
        if (!encryption) throw new Error('Expected mounted custodian encryption');
        await repairTeamResourceEnvelopes({
            scope, credentials: owner.credentials, encryption, isCurrent: () => true, artifactDataKeys: new Map(),
            candidates: { savedSecrets: true, tasks: false, artifacts: false, machinePresets: false },
        });
    });

    expect(await open(rotatedViewer), 'rotated recipient opens repaired envelope')
        .toMatchObject({ ok: true, value, revision: created.revision });
    expect(await readOwed()).toEqual({ resources: [] });
    expect(await open(unnamed.credentials, unnamed.accountId)).toMatchObject({ ok: false, reason: 'unavailable' });
    const delivered = await db.savedSecretResourceKeyEnvelope.findMany({
        where: { resourceId: ref.id }, select: { recipientAccountId: true },
    });
    expect(delivered.map(row => row.recipientAccountId).sort()).toEqual([owner.accountId, viewer.accountId].sort());
});

it('reopens the owner\'s own Saved Secret after each recovery-key replacement', async () => {
    const materialsPath = '/v1/account/saved-secrets/resources/materials';
    // The wire value is written out, so this also runs against a Home and App without the preference.
    const headerName = 'x-happier-saved-secret-predecessor';
    let owner: Parameters<typeof rotate>[0] = await newAccount();
    const viewer = await newAccount();
    await makeShareEligibleForTest(owner.accountId, viewer.accountId);
    const scope = { accountId: owner.accountId, serverId: homeId };
    const value = 'disposable retained owner value';
    const created = await withMountedAccount(owner.credentials, () => createSavedSecretResource({ scope, name: 'Retained fixture',
        kind: 'token', value, accountGrants: [viewer.accountId], teamGrants: [], groupGrants: [] }));
    if (!created.ok) throw new Error(created.reason);
    const readMaterials = async (credentials: AuthCredentials, headers?: Record<string, string>) => {
        const response = await requestFor(credentials)(materialsPath, { method: 'GET', headers });
        expect(response.status).toBe(200);
        return await response.json();
    };
    const withheld = { resources: [{ recipientEnvelope: null, entry: { materialStatus: 'preparing_encrypted_access' } }] };
    const open = () => withProfileAccount(scope, undefined, context => readSavedSecretReferenceInContext(context, created.resourceRef));
    const repair = async (credentials: AuthCredentials) => {
        const encryption = getSyncSingleton().encryption;
        if (!encryption) throw new Error('Expected mounted owner encryption');
        await repairTeamResourceEnvelopes({
            scope, credentials, encryption, isCurrent: () => true, artifactDataKeys: new Map(),
            candidates: { savedSecrets: true, tasks: false, artifacts: false, machinePresets: false },
        });
    };

    for (const replacement of ['first', 'second']) {
        owner = { accountId: owner.accountId, credentials: await rotate(owner) };
        expect(await readMaterials(owner.credentials), `${replacement}: ordinary read withholds the retained envelope`).toMatchObject(withheld);

        // A Home that predates the preference answers current-only: the sweep skips the Secret and stops.
        let materialReads = 0;
        const earlierHome = await restoreServerAccountForTest({ serverUrl: homeUrl, serverIdentityId: homeId, credentials: owner.credentials,
            configureSocket: configureConnectedServerSocketBoundaryWithoutInitialCurrentness,
            async request(input, init) {
                if (new URL(String(input)).pathname !== materialsPath) return requestRealHome(input, init);
                const headers = new Headers(init?.headers);
                if (headers.has(headerName)) materialReads++;
                headers.delete(headerName);
                return requestRealHome(input, { ...init, headers });
            } });
        try {
            await repair(owner.credentials);
            expect.soft(materialReads, `${replacement}: one retained read on an earlier Home`).toBe(1);
        } finally {
            await earlierHome.dispose();
            setRuntimeFetch(requestRealHome);
        }
        expect(await readMaterials(owner.credentials), `${replacement}: an earlier Home leaves it unchanged`).toMatchObject(withheld);

        await withMountedAccount(owner.credentials, async () => {
            await repair(owner.credentials);
            expect(await open(), `${replacement}: owner opens the repaired envelope`).toMatchObject({ ok: true, value, revision: created.revision });
        });
        // A cold App needs no repair: the ordinary read now carries the current envelope.
        await withMountedAccount(owner.credentials, async () => {
            expect(await open(), `${replacement}: cold reopen`).toMatchObject({ ok: true, value, revision: created.revision });
        });
        expect(await readMaterials(owner.credentials)).toMatchObject({ resources: [{ entry: { materialStatus: 'ready' },
            recipientEnvelope: { encryptedDataKey: expect.any(String) } }] });
        const owed = await requestFor(owner.credentials)('/v1/account/saved-secrets/resources/envelope-census/owed', { method: 'GET' });
        expect(SavedSecretResourceOwedEnvelopeCensusResponseV1Schema.parse(await owed.json())).toEqual({ resources: [] });
    }

    // The preference never hands a recipient their retained envelope.
    const rotatedViewer = await rotate(viewer);
    expect(await readMaterials(rotatedViewer, { [headerName]: 'read' })).toMatchObject(withheld);
});

it('never seals another Secret\'s key that the Home put in a Saved Secret\'s envelope', async () => {
    const owner = await newAccount();
    const viewer = await newAccount();
    await makeShareEligibleForTest(owner.accountId, viewer.accountId);
    const scope = { accountId: owner.accountId, serverId: homeId };
    const create = async (name: string) => {
        const created = await createSavedSecretResource({ scope, name, kind: 'token',
            value: `disposable ${name}`, accountGrants: [viewer.accountId], teamGrants: [], groupGrants: [] });
        const ref = created.ok ? parseSavedSecretCatalogReferenceV1(created.resourceRef) : null;
        if (ref?.kind !== 'shared_resource') throw new Error('Expected a created Saved Secret');
        return ref.id;
    };
    const [swapped, intact] = await withMountedAccount(owner.credentials, async () => [await create('swapped'), await create('intact')] as const);
    const row = (resourceId: string, recipientAccountId: string) => ({ resourceId_recipientAccountId: { resourceId, recipientAccountId } });
    const stored = async (resourceId: string, recipientAccountId: string) =>
        Buffer.from((await db.savedSecretResourceKeyEnvelope.findUniqueOrThrow({ where: row(resourceId, recipientAccountId) })).encryptedDataKey).toString('base64');
    await db.savedSecretResourceKeyEnvelope.update({ where: row(swapped, owner.accountId),
        data: { encryptedDataKey: Buffer.from(await stored(intact, owner.accountId), 'base64') } });
    const expectOnlyIntactRepaired = async (credentials: AuthCredentials, recipientAccountId: string) => {
        const before = [await stored(swapped, recipientAccountId), await stored(intact, recipientAccountId)];
        await withMountedAccount(credentials, async () => {
            const encryption = getSyncSingleton().encryption;
            if (!encryption) throw new Error('Expected mounted owner encryption');
            await repairTeamResourceEnvelopes({ scope, credentials, encryption, isCurrent: () => true, artifactDataKeys: new Map(),
                candidates: { savedSecrets: true, tasks: false, artifacts: false, machinePresets: false } });
        });
        expect.soft(await stored(swapped, recipientAccountId), 'the swapped key is not sealed on').toBe(before[0]);
        expect(await stored(intact, recipientAccountId), 'the other Secret is repaired').not.toBe(before[1]);
    };
    await rotate(viewer);
    await expectOnlyIntactRepaired(owner.credentials, viewer.accountId);
    await expectOnlyIntactRepaired(await rotate(owner), owner.accountId);
});

it('still repairs a shared Saved Secret after a browser refuses the owner\'s retained read', async () => {
    const materialsPath = '/v1/account/saved-secrets/resources/materials';
    const owner = await newAccount();
    const viewer = await newAccount();
    await makeShareEligibleForTest(owner.accountId, viewer.accountId);
    const scope = { accountId: owner.accountId, serverId: homeId };
    const create = async (name: string) => {
        const created = await createSavedSecretResource({ scope, name, kind: 'token',
            value: `disposable ${name}`, accountGrants: [viewer.accountId], teamGrants: [], groupGrants: [] });
        if (!created.ok) throw new Error(created.reason);
        return created.resourceRef;
    };
    const retained = await withMountedAccount(owner.credentials, () => create('retained'));
    const credentials = await rotate(owner);
    // This browser refuses the header for as long as the App is open, so no earlier pass can repair the owner's copy.
    let refused = 0;
    const mounted = await restoreServerAccountForTest({ serverUrl: homeUrl, serverIdentityId: homeId, credentials,
        configureSocket: configureConnectedServerSocketBoundaryWithoutInitialCurrentness,
        async request(input, init) {
            if (new URL(String(input)).pathname === materialsPath && new Headers(init?.headers).has('x-happier-saved-secret-predecessor')) {
                refused++;
                throw new TypeError('Failed to fetch');
            }
            return requestRealHome(input, init);
        } });
    try {
        const current = await create('current');
        const rotatedViewer = await rotate(viewer);
        const openAsViewer = (ref: string) => readSavedSecretReferenceInContext({ accountId: viewer.accountId, serverId: homeId,
            credentials: rotatedViewer, request: requestFor(rotatedViewer), assertCurrent: () => {} }, ref);
        expect(await openAsViewer(current)).toMatchObject({ ok: false });
        const encryption = getSyncSingleton().encryption;
        if (!encryption) throw new Error('Expected mounted owner encryption');
        refused = 0;
        await repairTeamResourceEnvelopes({
            scope, credentials, encryption, isCurrent: () => true, artifactDataKeys: new Map(),
            candidates: { savedSecrets: true, tasks: false, artifacts: false, machinePresets: false },
        });
        expect.soft(refused, 'the refused preference is sent once').toBe(1);
        expect(await openAsViewer(current), 'the other person is repaired').toMatchObject({ ok: true, value: 'disposable current' });
        expect(await withProfileAccount(scope, undefined, context => readSavedSecretReferenceInContext(context, retained)),
            'the owner\'s own Secret waits').toMatchObject({ ok: false });
    } finally {
        await mounted.dispose();
        setRuntimeFetch(requestRealHome);
    }
});

it.each(['App repair', 'next edit'] as const)('keeps an owner\'s shared Task writable and shareable after key replacement through the %s', async route => {
    const owner = await newAccount();
    const [viewer, later] = [await newAccount(), await newAccount()];
    await makeShareEligibleForTest(owner.accountId, viewer.accountId);
    await makeShareEligibleForTest(owner.accountId, later.accountId);
    const scope = { accountId: owner.accountId, serverId: homeId };
    const shareTask = async (task: Readonly<{ ownerAccountId: string; taskId: string }>, accountId: string) =>
        expect(await shareAsPerson(owner.accountId, 'tasks.internal.share', { scope, ...task, principal: { kind: 'account', accountId }, accessLevel: 'view' }))
            .toMatchObject({ status: 'applied' });
    const taskClient = async (accountId: string, credentials: AuthCredentials) => {
        const encryption = accountId === owner.accountId ? undefined : await createEncryptionFromAuthCredentials(credentials);
        return createUiTaskResourceClient({ credentials, accountId, serverId: homeId, request: requestFor(credentials),
            requireCurrent: () => {}, ...(encryption ? { resolveEncryption: async () => encryption } : {}) });
    };
    const address = await withMountedAccount(owner.credentials, async () => {
        const created = await executeInternalTaskHostAction({ actionId: 'tasks.internal.create', input: { fields: { title: 'Shared before' } } });
        if (created.status !== 'applied' || !('todo' in created) || !created.todo) throw new Error('Task creation did not apply');
        const task = { ownerAccountId: owner.accountId, taskId: created.todo.id };
        await shareTask(task, viewer.accountId);
        return task;
    });
    const readEnvelope = async (credentials: AuthCredentials) => {
        const response = await requestFor(credentials)(`/v1/tasks/${address.ownerAccountId}/${address.taskId}`, { method: 'GET' });
        expect(response.status).toBe(200);
        return TaskResourceV1Schema.parse(await response.json()).encryptedDataKey;
    };
    const credentials = await rotate(owner);
    const retained = await readEnvelope(credentials);
    await withMountedAccount(credentials, async () => {
        const client = await taskClient(owner.accountId, credentials);
        if (route === 'App repair') {
            const encryption = getSyncSingleton().encryption;
            if (!encryption) throw new Error('Expected mounted owner encryption');
            await repairTeamResourceEnvelopes({ scope, credentials, encryption, isCurrent: () => true, artifactDataKeys: new Map(),
                candidates: { savedSecrets: false, tasks: true, artifacts: false, machinePresets: false } });
            expect(await readEnvelope(credentials) === retained, 'the owner copy is sealed to the current key').toBe(false);
        }
        const current = await client.read(address);
        await client.save(current, { ...current.todo, title: 'Edited after' });
        expect(await readEnvelope(credentials) === retained).toBe(false);
        await shareTask(address, later.accountId);
    });
    for (const recipient of [viewer, later]) {
        expect((await (await taskClient(recipient.accountId, recipient.credentials)).read(address)).todo, 'recipient opens the edit')
            .toMatchObject({ title: 'Edited after' });
    }
});

it.each(['shared edit', 'ordinary write', 'first share'] as const)('keeps an owner\'s shared Collection row writable and shareable after key replacement through the %s', async route => {
    const owner = await newAccount();
    const [viewer, later] = [await newAccount(), await newAccount()];
    await makeShareEligibleForTest(owner.accountId, viewer.accountId);
    await makeShareEligibleForTest(owner.accountId, later.accountId);
    await createPluginAvailabilityOperations().claimCollectionWriters({ accountId: owner.accountId, input: { manifest: collectionManifest } });
    if (!collectionContract) throw new Error('Expected normalized Collection contract');
    const contract = collectionContract;
    const as = <T,>(credentials: AuthCredentials, run: (client: ReturnType<typeof createActivePluginCollectionClient>) => Promise<T>) =>
        withMountedAccount(credentials, async () => {
            const capture = await captureLazyActionAccountContext(homeId);
            try { return await run(createActivePluginCollectionClient({ contract, accountLifetime: capture.accountLifetime })); }
            finally { capture.dispose(); }
        });
    const person = (accountId: string) => ({ kind: 'account', accountId }) as const;
    const rowId = randomUUID();
    const address = { ownerAccountId: owner.accountId, rowId };
    const value = { id: rowId, title: 'Shared before', privateNote: 'before' };
    const next = { ...value, privateNote: 'edited after' };
    await as(owner.credentials, async client => {
        const written = await client.mutate([{ kind: 'put', value, expectedRevision: 'absent' }]);
        if (written.status !== 'updated') throw new Error(JSON.stringify(written));
        await client.sharing.setGrant(rowId, { principal: person(viewer.accountId), accessLevel: 'edit', expectedRevision: written.results[0]!.revision });
    });
    const paths = PLUGIN_COLLECTION_SHARING_HTTP_PATHS_V1;
    const identity = { ...address, pluginId: contract.pluginId, collectionId: contract.collectionId };
    const post = async (actor: AuthCredentials, path: string, body: object) => await requestFor(actor)(path, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...identity, ...body }) });
    const readOwnerWrap = async (actor: AuthCredentials) => {
        const census = PluginCollectionSharingCensusResponseV1Schema.parse(await (await post(actor, paths.census, {})).json());
        const row = census.recipients.find(entry => entry.recipientAccountId === owner.accountId);
        return { stored: census.dataEncryptionKey, own: census.callerDataEncryptionKey, currentFingerprint: row?.contentPublicKeyFingerprint };
    };
    const credentials = await rotate(owner);
    const retained = await readOwnerWrap(viewer.credentials);
    const revision = await as(credentials, async client => {
        const current = await client.sharing.get(address);
        expect(current.value).toMatchObject(value);
        const edit = async (expectedRevision: number) => {
            if (route !== 'ordinary write') return (await client.sharing.put({ ownerAccountId: owner.accountId, value: next, expectedRevision })).revision;
            const written = await client.mutate([{ kind: 'put', value: next, expectedRevision }]);
            if (written.status !== 'updated') throw new Error(JSON.stringify(written));
            return written.results[0]!.revision;
        };
        const share = (expectedRevision: number) => client.sharing.setGrant(rowId, { principal: person(later.accountId), accessLevel: 'view', expectedRevision });
        if (route === 'first share') await share(current.revision);
        const edited = await edit(route === 'first share' ? (await client.sharing.get(address)).revision : current.revision);
        if (route !== 'first share') await share(edited);
        return (await client.sharing.get(address)).revision;
    });
    const refreshed = await readOwnerWrap(credentials);
    expect(refreshed.stored !== retained.stored, 'the owner copy is sealed to the current key').toBe(true);
    await as(credentials, async client => {
        expect(await client.sharing.get(address), 'cold owner reopen').toMatchObject({ revision, value: next });
    });
    for (const recipient of [viewer, later]) await as(recipient.credentials, async client => {
        expect(await client.sharing.get(address), 'recipient opens the edit').toMatchObject({ value: next });
    });
});

it('reopens retained Session owner metadata and display after Account rotation', async () => {
    const account = await newAccount();
    const material = resolveAccountScopedCryptoMaterialFromCredentials(account.credentials, true, true);
    if (!material) throw new Error('Expected predecessor Account key material');
    const currentness = await fetchAccountEncryptionCurrentness(account.credentials, { request: requestFor(account.credentials) });
    const title = 'Retained private Session';
    const path = '/workspace/retained';
    const ownerMetadata = { v: 1 as const, workspace: { name: title, path } };
    const sharedMetadata = { v: 1 as const, summary: { text: 'Shared Session title', updatedAt: 1 } };
    const display = projectSessionDisplayV1({ ownerMetadata, sharedMetadata });
    const writePolicy = admitAccountWritePolicy({ mode: currentness.mode, accountScopedWriteV2At: currentness.accountScopedWriteV2At ?? null });
    const shared = sealSessionSharedDisplayEnvelopeV1Sync({ sessionMode: 'plain', display: display.shared });
    const owner = sealSessionOwnerDisplayEnvelopeV1({ accountMode: 'e2ee', display: display.owner!, material, writePolicy, randomBytes });
    if (!shared.ok || !owner.ok) throw new Error('Expected retained Session display envelopes');
    const storedOwnerMetadata = encodeSessionOwnerMetadataEnvelopeV1(sealSessionOwnerMetadataEnvelopeV1({ ownerMetadata, material, writePolicy, randomBytes }));
    const storedDisplay = JSON.stringify({ v: 1, metadataLayoutVersion: 1, sourceMetadataVersion: 1,
        shared: shared.envelope, owner: owner.envelope });
    const { id } = await db.session.create({ data: { accountId: account.accountId, tag: randomUUID(), encryptionMode: 'plain',
        metadata: JSON.stringify(sharedMetadata), metadataVersion: 1, metadataLayoutVersion: 1,
        ownerMetadata: storedOwnerMetadata, displayProjectionV1: storedDisplay } });

    const credentials = await rotate(account);
    const mounted = await restoreServerAccountForTest({ serverUrl: homeUrl, serverIdentityId: homeId, credentials,
        configureSocket: configureConnectedServerSocketBoundaryWithoutInitialCurrentness, request: requestRealHome });
    try {
        const { storage } = await import('@/sync/domains/state/storage');
        const sync = getSyncSingleton();
        await sync.refreshSessions({ awaitSessionListHydration: true });
        const { retainVisibleSessionListSurfaces } = await import('@/sync/domains/session/sessionSurfaceVisibility');
        const visible = [{ serverId: homeId, sessionId: id }];
        const release = retainVisibleSessionListSurfaces(visible);
        try {
            await sync.hydrateSessionListRows(visible, { contentDemand: 'list-display' });
            expect.soft(storage.getState().sessionListRowsByServerId[homeId]?.[id]?.metadata?.name, 'retained Session list title').toBe(title);
        } finally {
            release();
        }
        await sync.ensureSessionVisibleForMessageRoute(id, { serverId: homeId, forceRefresh: true, hydrateMessages: false });
        expect.soft(storage.getState().sessions[id]?.ownerMetadataView, 'retained Session detail owner metadata').toMatchObject({ name: title, path });
        expect(await db.session.findUnique({ where: { id }, select: { ownerMetadata: true, displayProjectionV1: true } }))
            .toEqual({ ownerMetadata: storedOwnerMetadata, displayProjectionV1: storedDisplay });
    } finally {
        await mounted.dispose();
        setRuntimeFetch(requestRealHome);
    }
});

it('refreshes an older Session owner copy on opening after two recovery-key replacements', async () => {
    const owner = await newAccount();
    const guest = await newAccount();
    await makeShareEligibleForTest(owner.accountId, guest.accountId);
    if (!('secret' in owner.credentials)) throw new Error('Expected predecessor Account key material');
    const root = deriveAccountContentRootV2(decodeBase64(owner.credentials.secret, 'base64url'));
    const key = new Uint8Array(randomBytes(32));
    const [metadata] = await new AES256Encryption(key).encrypt([{ v: 1, summary: { text: 'Before replacement', updatedAt: 1 } }]);
    const material = resolveAccountScopedCryptoMaterialFromCredentials(owner.credentials, true, true);
    if (!material) throw new Error('Expected predecessor Account key material');
    const currentness = await fetchAccountEncryptionCurrentness(owner.credentials, { request: requestFor(owner.credentials) });
    const writePolicy = admitAccountWritePolicy({ mode: currentness.mode, accountScopedWriteV2At: currentness.accountScopedWriteV2At ?? null });
    const ownerMetadata = encodeSessionOwnerMetadataEnvelopeV1(sealSessionOwnerMetadataEnvelopeV1({
        ownerMetadata: { v: 1, workspace: { name: 'Retained Session', path: '/workspace/retained' } }, material, writePolicy, randomBytes,
    }));
    const { id } = await db.session.create({ data: {
        accountId: owner.accountId, tag: randomUUID(), encryptionMode: 'e2ee',
        metadata: encodeBase64(metadata!, 'base64'), metadataVersion: 1, metadataLayoutVersion: 1, ownerMetadata,
    } });
    const envelope = Buffer.from(sealOwnResourceDataKeyEnvelopeV1({ purpose: 'session', dataKey: key, contentRoot: root, randomBytes }));
    await db.sessionDataKeyEnvelope.create({ data: { sessionId: id, recipientAccountId: owner.accountId, encryptedDataKey: envelope } });
    const first = await rotate(owner);
    const credentials = await rotate({ accountId: owner.accountId, credentials: first });
    if (!('secret' in credentials)) throw new Error('Expected the replaced recovery key');
    const currentRoot = deriveAccountContentRootV2(decodeBase64(credentials.secret, 'base64url'));
    await withMountedAccount(credentials, async () => {
        const { storage } = await import('@/sync/domains/state/storage');
        const sync = getSyncSingleton();
        await sync.refreshSessions({ awaitSessionListHydration: true });
        const demand = new AbortController();
        markSessionSurfaceVisible(id, homeId);
        try {
            expect(await sync.ensureSessionVisibleForMessageRoute(id, { serverId: homeId, forceRefresh: true, hydrateMessages: false }))
                .toMatchObject({ kind: 'available' });
            expect(storage.getState().sessions[id]?.encryptedContentAvailability).toBe('ready');
            expect(storage.getState().sessions[id]?.historicalContentReadOnly, 'the owner can edit the open Session').toBeUndefined();
            sync.onSessionVisible(id, demand.signal);
            const reader = sync.encryption?.getSessionEncryption(id);
            if (!reader) throw new Error('Expected the open Session reader');
            await sync.patchSessionMetadataWithRetry(id, metadata => ({
                ...metadata, summary: { text: 'After both replacements', updatedAt: 2 },
            }), { serverId: homeId });
            await vi.waitFor(async () => {
                const refreshed = await db.sessionDataKeyEnvelope.findUniqueOrThrow({
                    where: { sessionId_recipientAccountId: { sessionId: id, recipientAccountId: owner.accountId } },
                });
                const opened = openEncryptedDataKeyEnvelopeV1({ envelope: refreshed.encryptedDataKey, contentRoot: currentRoot, purpose: 'session' });
                expect(opened !== null && Buffer.from(opened).equals(key), 'the current recovery key opens the owner copy').toBe(true);
                // The owner wrote this Session, and their refreshed copy still shows it.
                expect(readEncryptedDataKeyEnvelopeV1Base64Tag(encodeBase64(refreshed.encryptedDataKey, 'base64'))).toBe(ENCRYPTED_DATA_KEY_SELF_TAG);
            });
            const { executeSessionAccessHttpAction } = await import('@/sync/api/session/sessionAccessApi');
            await expect(executeSessionAccessHttpAction({
                scope: { serverId: homeId, accountId: owner.accountId },
                availability: 'available',
                actionId: 'session.access.grant.set',
                input: { sessionId: id, subject: { kind: 'account', accountId: guest.accountId }, accessLevel: 'view', canApprovePermissions: false },
            })).resolves.toMatchObject({ changed: true });
        } finally {
            demand.abort();
            markSessionSurfaceHidden(id, homeId);
        }
    });
    await withMountedAccount(guest.credentials, async () => {
        const { storage } = await import('@/sync/domains/state/storage');
        await expect(getSyncSingleton().ensureSessionVisibleForMessageRoute(id, {
            serverId: homeId, forceRefresh: true, hydrateMessages: false,
        })).resolves.toMatchObject({ kind: 'available' });
        const opened = storage.getState().sessions[id];
        expect(opened?.ownerMetadataView ?? null).toBeNull();
        expect(opened?.encryptedContentAvailability).toBe('ready');
        expect(opened?.metadata?.summary?.text).toBe('After both replacements');
    });
});

it('delivers an owed Session key on return only for the share that remains', async () => {
    const owner = await newAccount();
    const named = await newAccount();
    const unnamed = await newAccount();
    await makeShareEligibleForTest(owner.accountId, named.accountId);
    const scope = { accountId: owner.accountId, serverId: homeId };
    const request = requestFor(owner.credentials);
    const material = resolveAccountScopedCryptoMaterialFromCredentials(owner.credentials, true, true);
    if (!material) throw new Error('Expected owner Account key material');
    const currentness = await fetchAccountEncryptionCurrentness(owner.credentials, { request });
    const writePolicy = admitAccountWritePolicy({ mode: currentness.mode, accountScopedWriteV2At: currentness.accountScopedWriteV2At ?? null });
    const title = 'Shared before reconnect';
    const subject = { kind: 'account' as const, accountId: named.accountId };
    const change = (actionId: 'session.access.grant.set' | 'session.access.grant.remove', sessionId: string) =>
        executeSessionAccessHttpAction({ scope, availability: 'available', actionId,
            input: { sessionId, subject, ...(actionId === 'session.access.grant.set' ? { accessLevel: 'view', canApprovePermissions: false } : {}) },
        });
    const [kept, withdrawn] = await withMountedAccount(owner.credentials, async () => {
        const ids: string[] = [];
        for (const summary of [title, 'Taken back before reconnect']) {
            const created = await createSessionCreateOrLoad({
                credentials: owner.credentials, accountMode: 'e2ee', encryption: getSyncSingleton().encryption,
                ownDevicesOnly: true, accountOwnerContent: { material, writePolicy }, tag: randomUUID(),
                metadata: { summary: { text: summary, updatedAt: 1 } }, randomBytes, request, assertCurrent: () => {},
            });
            const { id } = created.session;
            expect(await change('session.access.grant.set', id)).toMatchObject({ changed: true });
            ids.push(id);
        }
        const [kept, withdrawn] = ids;
        if (!kept || !withdrawn) throw new Error('Expected two Sessions');
        expect(await change('session.access.grant.remove', withdrawn)).toMatchObject({ changed: true });
        return [kept, withdrawn] as const;
    });
    const envelopes = (sessionId: string) => db.sessionDataKeyEnvelope.findMany({
        where: { sessionId }, orderBy: { recipientAccountId: 'asc' },
        select: { recipientAccountId: true, recipientContentPublicKeyFingerprint: true },
    });
    const before = (await envelopes(kept)).find(row => row.recipientAccountId === named.accountId);
    if (!before) throw new Error('Expected the named recipient’s initial key');
    const withdrawnBefore = await envelopes(withdrawn);
    const credentials = await rotate(named);

    await withMountedAccount(owner.credentials, async () => {
        await getSyncSingleton().resumeSync('socket-reconnect');
        await vi.waitFor(async () => {
            const current = (await envelopes(kept)).find(row => row.recipientAccountId === named.accountId);
            expect(current).toBeDefined();
            expect(current).not.toEqual(before);
        });
    });
    expect((await envelopes(kept)).map(row => row.recipientAccountId).sort()).toEqual([owner.accountId, named.accountId].sort());
    expect(await envelopes(withdrawn)).toEqual(withdrawnBefore);

    const open = (id: string) => getSyncSingleton().ensureSessionVisibleForMessageRoute(id, {
        serverId: homeId, forceRefresh: true, hydrateMessages: false,
    });
    await withMountedAccount(credentials, async () => {
        const { storage } = await import('@/sync/domains/state/storage');
        await expect(open(kept)).resolves.toMatchObject({ kind: 'available' });
        expect(storage.getState().sessions[kept]?.metadata?.summary?.text).toBe(title);
        await expect(open(withdrawn)).resolves.toMatchObject({ kind: 'missing', cause: 'not_found' });
    });
    await withMountedAccount(unnamed.credentials, async () => {
        await expect(open(kept)).resolves.toMatchObject({ kind: 'missing', cause: 'not_found' });
    });
});

async function withMountedAccount<T>(credentials: AuthCredentials, run: (resealStatus: readonly number[]) => Promise<T>,
    source?: 'storage'): Promise<T> {
    const resealStatus: number[] = [];
    const mounted = await restoreServerAccountForTest({ serverUrl: homeUrl, serverIdentityId: homeId, credentials,
        ...(source === 'storage' ? { credentialsFromStorage: true as const } : {}),
        configureSocket: configureConnectedServerSocketBoundaryWithoutInitialCurrentness,
        async request(input, init) {
            const response = await requestRealHome(input, init);
            if (new URL(String(input)).pathname === '/v1/account/encryption/reseal/complete' && init?.method === 'POST') {
                resealStatus.push(response.status);
            }
            return response;
        } });
    try {
        return await run(resealStatus);
    } finally {
        await mounted.dispose();
        setRuntimeFetch(requestRealHome);
    }
}

async function withPluginAccountKv<T>(accountId: string,
    run: (client: ReturnType<typeof createActivePluginAccountKvClient>) => Promise<T>): Promise<T> {
    const capture = await captureLazyActionAccountContext(homeId);
    try {
        const pluginId = collectionManifest.id;
        const [{ sync }, { readPluginAccountAvailability }] = await Promise.all([
            import('@/sync/sync'), import('@/sync/domains/plugins/availability/projection'),
        ]);
        await sync.ensureNamedPluginAccountAvailability(capture.accountLifetime, pluginId);
        return await run(createActivePluginAccountKvClient({ pluginId, accountLifetime: capture.accountLifetime,
            readAvailability: () => readPluginAccountAvailability({ accountId, serverId: homeId }) }));
    } finally { capture.dispose(); }
}

type DisplayedInvite = Extract<ReversePairingPresentation, { phase: 'ready' }>;
type ReversePairingHook = Readonly<{ getCurrent: () => ReturnType<typeof useReversePairingSession> }>;

async function readDisplayedInvite(hook: ReversePairingHook): Promise<DisplayedInvite> {
    await vi.waitFor(() => expect(hook.getCurrent().presentation.phase).toBe('ready'), { timeout: 30_000, interval: 50 });
    const ready = hook.getCurrent().presentation;
    if (ready.phase !== 'ready' || ready.invite.direction !== 'requester_displays') throw new Error('Expected a requester-displayed invite');
    return ready;
}

/** The trusted device scans the displayed invite and completes it through the real approver. */
async function approveDisplayedInvite(displayed: DisplayedInvite, approver: AuthCredentials) {
    // One process hosts both devices and they share one Home credential slot. The approver's
    // sign-in occupies it only while approving; the requester's adoption then replaces it.
    expect(await TokenStorage.setCredentialsForServerUrl(homeUrl, { serverId: homeId }, approver), 'approver sign-in stored').toBe(true);
    const transport = await resolveHomeEnrollmentTransport(displayed.descriptor);
    if (!transport.ok) throw new Error(`Approver Home transport: ${transport.reason}`);
    const target = { ...transport.transport, serverId: homeId };
    try {
        const { invite, descriptor } = displayed;
        const qrSecret = decodeBase64(invite.qrSecretBase64Url, 'base64url');
        const started = await pairingStart({
            direction: 'requester_displays', pairId: invite.pairId, expiresAtMs: invite.expiresAtMs,
            secretHash: encodeBase64(deriveHomeQrRendezvousVerifierV2(qrSecret), 'base64url'),
        }, target);
        if (!started.ok) return { refusedAt: 'start', reason: started.reason, status: started.status } as const;
        const status = await vi.waitFor(async () => {
            const polled = await pairingStatus({ pairId: invite.pairId }, target);
            if (!polled.ok || polled.data.state !== 'requested') {
                throw new Error(`Pairing status: ${polled.ok ? polled.data.state : polled.reason}`);
            }
            return polled.data;
        }, { timeout: 30_000, interval: 100 });
        const requesterPublicKey = verifyHomeQrRequesterProofV2({
            direction: invite.direction, qrSecret, pairId: invite.pairId, homeServerIdentityId: descriptor.homeServerIdentityId,
            expiresAtMs: invite.expiresAtMs, issuedAtMs: invite.issuedAtMs, nowMs: Date.now(), status,
        });
        if (!requesterPublicKey) throw new Error('The Home-admitted requester key did not match the displayed invite');
        return await completeTrustedHomeQrPairingRequest({
            context: { direction: invite.direction, pairId: invite.pairId, homeServerIdentityId: descriptor.homeServerIdentityId,
                qrSecret, issuedAtMs: invite.issuedAtMs, expiresAtMs: invite.expiresAtMs, target },
            requesterPublicKey,
        });
    } finally {
        await target.close();
    }
}

async function readStoredHomeCredentials() {
    return await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: homeId });
}

/** A new device displays the Home QR; the approving device scans and completes it. */
async function linkDeviceByHomeQr(approver: AuthCredentials): Promise<AuthCredentials> {
    const requester = await renderHook(() => useReversePairingSession({ enabled: true, targetProfileId: homeId }));
    try {
        const displayed = await readDisplayedInvite(requester);
        await expect(approveDisplayedInvite(displayed, approver), 'approver completes the Home QR').resolves.toBe('completed');
        await vi.waitFor(() => expect(requester.getCurrent().presentation.phase).toBe('succeeded'), { timeout: 30_000, interval: 50 });
    } finally {
        await requester.unmount();
    }
    const linked = await readStoredHomeCredentials();
    if (!linked) throw new Error('Expected the linked device credential');
    expect(linked.token === approver.token, 'linked device has its own sign-in').toBe(false);
    return linked;
}

it('links a new device by Home QR from a device signed in after the recovery key was replaced', async () => {
    const account = await newAccount();
    await createPluginAvailabilityOperations().claimCollectionWriters({ accountId: account.accountId, input: { manifest: collectionManifest } });
    const earlierKey = `private/${randomUUID()}`;
    const earlierValue = { note: 'Written before the recovery key was replaced' };
    const laterKey = `private/${randomUUID()}`;
    const laterValue = { note: 'Written after the recovery key was replaced' };

    // Before the replacement: Account content exists and one device was linked by Home QR.
    await withMountedAccount(account.credentials, async () => {
        await withPluginAccountKv(account.accountId, async client => {
            await client.set(earlierKey, earlierValue, { expectedVersion: 'absent' });
        });
    });
    const earlierDevice = await linkDeviceByHomeQr(account.credentials);

    const approver = await rotate(account);
    await withMountedAccount(approver, async resealStatus => {
        await vi.waitFor(() => expect(resealStatus, 'mounted Home re-seal completion').toContain(200), { timeout: 15_000 });
        await withPluginAccountKv(account.accountId, async client => {
            await client.set(laterKey, laterValue, { expectedVersion: 'absent' });
        });
    });
    const reopenAllContent = async () => await withPluginAccountKv(account.accountId, async client => {
        expect(await client.get(earlierKey, { fresh: true }), 'content from before the replacement').toMatchObject({ value: earlierValue });
        expect(await client.get(laterKey, { fresh: true }), 'content from after the replacement').toMatchObject({ value: laterValue });
    });

    // The replacement signed the earlier device out: the Home refuses it before any pairing starts.
    const late = await renderHook(() => useReversePairingSession({ enabled: true, targetProfileId: homeId }));
    try {
        const displayed = await readDisplayedInvite(late);
        await expect(approveDisplayedInvite(displayed, earlierDevice), 'retained pre-replacement device approves')
            .resolves.toEqual({ refusedAt: 'start', reason: 'http_error', status: 401 });
        expect(late.getCurrent().presentation.phase, 'no device was linked').toBe('ready');
    } finally {
        await late.unmount();
    }
    expect(await readStoredHomeCredentials(), 'nothing was stored for the requester').toEqual(earlierDevice);

    // A device linked after the replacement holds content access only, never the recovery key.
    const linked = await linkDeviceByHomeQr(approver);
    expect(Object.keys(linked).sort()).toEqual(['encryptionOffAtMs', 'rotatedContent', 'token']);
    expect(linked).toMatchObject({ encryptionOffAtMs: expect.any(Number) });
    // It starts as the App does: boot reads the record the link stored, and the connection claims its own sign-in.
    const [{ resolveBootCredentials }, { AuthProvider, getCurrentAuth }, { act }] = await Promise.all([
        import('@/boot/resolveBootCredentials'), import('@/auth/context/AuthContext'), import('react-test-renderer')]);
    const startFromStorage = async <T>(run: (booted: AuthCredentials) => Promise<T>): Promise<T> => {
        const booted = await resolveBootCredentials('web');
        if (!booted) throw new Error('Expected the stored device credential at boot');
        return await withMountedAccount(booted, async () => await run(booted), 'storage');
    };
    const claimed = await startFromStorage(async booted => {
        expect(booted, 'boot reads the adopted record').toEqual(linked);
        await vi.waitFor(async () => expect(Object.keys(await readStoredHomeCredentials() ?? {}).sort(), 'claimed on startup')
            .toEqual(['encryptionOffAtMs', 'refreshCredential', 'rotatedContent', 'token']), { timeout: 15_000, interval: 50 });
        await reopenAllContent();
        return (await readStoredHomeCredentials())!;
    });
    expect(claimed.rotatedContent).toEqual(linked.rotatedContent);

    // After its sign-in expires, the App renews it and a cold start keeps the content access.
    const { exp } = parseTokenPayload(claimed.token);
    if (typeof exp !== 'number') throw new Error('Expected an expiring device sign-in');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
        vi.setSystemTime(new Date((exp + 60) * 1000));
        const renewed = await startFromStorage(async booted => {
            expect(booted, 'boot reads the claimed record').toEqual(claimed);
            const screen = await renderScreen(React.createElement(AuthProvider, { initialCredentials: booted }));
            try {
                await act(async () => { await getCurrentAuth()?.refreshFromActiveServer(); });
                const current = await readStoredHomeCredentials();
                if (!current) throw new Error('Expected the renewed device credential');
                expect(current.token === claimed.token, 'renewed after expiry').toBe(false);
                expect(getCurrentAuth()?.credentials).toEqual(current);
                expect(current).toEqual({ ...claimed, token: current.token, refreshCredential: current.refreshCredential });
                return current;
            } finally {
                await screen.unmount();
            }
        });
        await startFromStorage(async booted => {
            expect(booted, 'cold start reads the renewed record').toEqual(renewed);
            await reopenAllContent();
        });
    } finally {
        vi.useRealTimers();
    }
});

it('restores, edits and cold-reopens Account Settings after two recovery-key replacements on this device', async () => {
    const account = await newAccount();
    const withMounted = async <T,>(credentials: AuthCredentials, run: () => Promise<T>) => {
        const mounted = await restoreServerAccountForTest({ serverUrl: homeUrl, serverIdentityId: homeId, credentials,
            configureSocket: configureConnectedServerSocketBoundaryWithoutInitialCurrentness, request: requestRealHome });
        try { return await run(); } finally {
            await mounted.dispose();
            setRuntimeFetch(requestRealHome);
        }
    };
    const readSettings = async () => {
        const reader = await captureLazyActionAccountContext(homeId);
        try { return await reader.readRawSettingsSnapshot(); } finally { reader.dispose(); }
    };
    const edit = async (hideInactiveSessions: boolean) => {
        const writer = await captureLazyActionAccountContext(homeId);
        try {
            expect(await writer.mutateRawSettings(raw => ({ ...raw, hideInactiveSessions }))).toMatchObject({ status: 'applied' });
        } finally { writer.dispose(); }
        return (await readSettings()).version;
    };

    const restorable = await withMounted(account.credentials, async () => {
        const version = await edit(true);
        await edit(false);
        return version;
    });
    const first = await rotate(account);
    // The second replacement has only the first replacement's stored backup on this device.
    const second = await rotate({ accountId: account.accountId, credentials: first });

    await withMounted(second, async () => {
        // Read at once: these Settings are still sealed to the first key, before the App has re-sealed them.
        const { version: expectedSettingsVersion } = await readSettings();
        const restored = await createFrontDoorActionExecute().confirmed('settings.invoke', {
            anchor: 'account.settingsHistory',
            input: { kind: 'account_settings_history_restore', historyVersion: restorable, expectedSettingsVersion },
        }, { surface: 'ui', serverId: homeId, expectedAccountId: account.accountId });
        expect(restored, 'restore the earlier Settings revision').toMatchObject({ ok: true, result: { status: 'completed' } });
        expect((await readSettings()).raw, 'restored private Settings reopen').toMatchObject({ hideInactiveSessions: true });
        await edit(false);
    });

    // A peer signs in cold with the same device-held key and reopens the next edit.
    const peer = await signInWithBackup(account.accountId, await readDeviceHeldBackup(second));
    await withMounted(peer, async () => {
        expect((await readSettings()).raw, 'peer cold reopen').toMatchObject({ hideInactiveSessions: false });
    });
});
