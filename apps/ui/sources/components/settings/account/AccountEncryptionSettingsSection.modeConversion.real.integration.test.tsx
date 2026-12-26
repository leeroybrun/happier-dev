import 'fake-indexeddb/auto';
import { readAccountEncryptionOffAtMsV1 } from '@happier-dev/protocol/account/encryptionOffStatementV1';
import React from 'react';
import { act } from 'react-test-renderer';
import { afterAll, beforeAll, expect, it, vi, type MockInstance } from 'vitest';
import nacl from 'tweetnacl';
import { CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1, ConnectedAccountCatalogRowReadResponseV1Schema, CONNECTED_PURPOSE_ACCOUNT_CIPHER_KIND_V1 } from '@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { ENCRYPTED_DATA_KEY_SELF_TAG } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { WORKFLOW_DEFINITION_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { admitAccountWritePolicy, openAccountScopedBlobCiphertext } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { projectVerifiedOtherResourceRecipientV1, readResourceBirthRecipientStateV1, resolveResourceBirthEnvelopeV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { V2SessionByIdResponseSchema } from '@happier-dev/protocol/sessions/control/contract';
import { openSessionOwnerMetadataV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { decryptSecretValueForAccount, SecretStringV1Schema } from '@happier-dev/protocol/crypto/settingsSecretStringsV1';
import { ACCOUNT_SCOPED_BLOB_V2_PREFIX } from '@happier-dev/protocol/crypto/accountScopedCipherEnvelope';
import { ACP_CATALOG_ROWS_ROUTE_V1, AcpCatalogRecordV1Schema, ACP_CATALOG_ACCOUNT_CIPHER_KIND_V1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { MCP_SERVER_CATALOG_ROWS_ROUTE_V1, McpServerCatalogV1Schema, MCP_SERVER_CATALOG_ACCOUNT_CIPHER_KIND_V1 } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, PROVIDER_CONNECTIONS_ROWS_ROUTE_V1, PROVIDER_CONNECTIONS_ACCOUNT_CIPHER_KIND_V1, ProviderConnectionsCatalogV1Schema } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { NOTIFICATION_CHANNELS_ROUTE_V1, NotificationChannelCatalogRecordV1Schema, NOTIFICATION_CHANNELS_CIPHER_KIND_V1 } from '@happier-dev/protocol/account/settings/notificationChannelRecordV1';
import { deriveSavedSecretImportResourceIdV1 } from '@happier-dev/protocol/account/settings/savedSecretMutationOwner';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { ListSessionFollowRulesResponseV1Schema, SESSION_FOLLOW_RULES_ROUTE_V1, SESSION_FOLLOW_RULE_CIPHER_KIND_V1 } from '@happier-dev/protocol/sessions/follow/sessionFollowRuleV1';
import { AUTHORING_MEMORY_ROUTE_V1 } from '@happier-dev/protocol/account/authoringMemory';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { WORKSPACE_EXECUTION_CONFIG_ROUTE_V1 } from '@happier-dev/protocol/workspaces/workspaceExecutionConfigRowV1';
import { normalizeSessionListFilterV1 } from '@happier-dev/protocol/sessions/listFilter/sessionListFilterV1';
import { formatRecoveryKey, parseRecoveryKey } from '@happier-dev/protocol/auth/recoveryKey';
import { normalizeVerifiedEmail } from '@happier-dev/protocol/auth/verifiedEmail';
import { sealAutomationStoredActionDefinitionTemplateV1 } from '@happier-dev/protocol/automations/automationRunExecutionRecipeV1';
import { resolveValidatedAutomationAccountEncryptionV1 } from '@happier-dev/protocol/automations/automationAccountCurrentnessV1';
import { AUTOMATION_PRIVATE_DISPLAY_PLACEHOLDER_V1 } from '@happier-dev/protocol/automations/automationApiV3';
import { AutomationRunCauseSchema } from '@happier-dev/protocol/automations/run-cause';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { AutomationSourceSelectorIdV1Schema, buildAutomationPluginEventOccurrenceEvidenceV1,
    deriveAutomationOccurrenceKeyV1 } from '@happier-dev/protocol/automations/automationOccurrenceV1';
import { sealAutomationTriggerDefinitionStoredEnvelopeV1 } from '@happier-dev/protocol/automations/automationTriggerDefinitionStoredContent';
import { MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { createAccountScopedCryptoMaterialSnapshotV1, sealAccountScopedBlobCiphertext } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { sealWorkflowCheckpointStoredEnvelopeV1, sealWorkflowProgressStoredEnvelopeV1, sealWorkflowRunAcceptedEnvelopesV1,
    serializeWorkflowStoredContentEnvelopeV1 } from '@happier-dev/protocol/workflows';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { randomUUID } from 'node:crypto';
import { createActionExecutor, RPC_METHODS } from '@happier-dev/protocol';
import * as cryptoRandom from '@/platform/cryptoRandom';
import { parseTokenPayload } from '@/utils/auth/parseToken';
import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { installTokenStorageWebPlatformMocks } from '@/auth/storage/tokenStorage.testHelpers';
import { installPasswordKdfWorkerBoundary } from '@/dev/testkit/mocks/passwordKdfWorker';
import { getAccountSettingsRouteRouterMockRef, installAccountSettingsRouteModuleMocks } from '@/__tests__/routes/(app)/settings/accountSettingsRouteTestHelpers';
import { createResourceDataKey } from '../../../../../cli/src/api/encryption/resourceDataKey';
import { createClientActionReverseDispatcher } from '../../../../../cli/src/session/actions/clientActionReverseDispatch';
import { buildSessionMetadataEnvelopeCreateFields } from '../../../../../cli/src/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { createLightSqliteHarness, type LightSqliteHarness } from '../../../../../server/sources/testkit/lightSqliteHarness';
import { authRoutes } from '../../../../../server/sources/app/api/routes/auth/authRoutes';
import { accountRoutes } from '../../../../../server/sources/app/api/routes/account/accountRoutes';
import { automationRoutes } from '../../../../../server/sources/app/api/routes/automations/automationRoutes';
import { connectRoutes } from '../../../../../server/sources/app/api/routes/connect/connectRoutes';
import { artifactsRoutes } from '../../../../../server/sources/app/api/routes/artifacts/artifactsRoutes';
import { changesRoutes } from '../../../../../server/sources/app/api/routes/changes/changesRoutes';
import { featuresRoutes } from '../../../../../server/sources/app/api/routes/features/featuresRoutes';
import { kvRoutes } from '../../../../../server/sources/app/api/routes/kv/kvRoutes';
import { machinesRoutes } from '../../../../../server/sources/app/api/routes/machines/machinesRoutes';
import { sessionRoutes } from '../../../../../server/sources/app/api/routes/session/sessionRoutes';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import { auth as serverAuth } from '../../../../../server/sources/app/auth/auth';
import { upsertVerifiedMailboxEvidenceInTx } from '../../../../../server/sources/app/auth/verifiedMailboxEvidence';
import { inTx } from '../../../../../server/sources/storage/inTx';
import { admitAutomationRunTx } from '../../../../../server/sources/app/automations/automationRunAdmissionService';
import { createAutomationWorkflowRecipeFixture } from '../../../../../server/sources/testkit/automationWorkflowRecipe';
import { materializeWorkflowAcceptedSnapshotFixture } from '../../../../../server/sources/testkit/workflowAcceptedSnapshot';
import { encodeAutomationRunCause } from '../../../../../server/sources/app/automations/automationRunCauseCodec';
import { claimAutomationRun } from '../../../../../server/sources/app/automations/automationClaimService';
import { runAutomationScheduleWorkerPass } from '../../../../../server/sources/app/automations/automationScheduleWorker';
import { issueHostedPresetControllerJobCapabilityInTx } from '../../../../../server/sources/app/machines/managed/hostedPresetController';
import { runAutomationNow } from '../../../../../server/sources/app/automations/automationCrudService';
import { encodeStoredText } from '../../../../../server/sources/storage/storedContent';
import { encryptLegacy } from '../../../../../cli/src/api/encryption';
import { db } from '../../../../../server/sources/storage/db';
import { createSignedAccountContentBinding } from '../../../../../server/sources/testkit/accountEncryption';
import { createRotatedE2eeAccount } from '../../../../../server/sources/testkit/rotatedAccount';

installTokenStorageWebPlatformMocks();
installAccountSettingsRouteModuleMocks();
const browser = await (await import('@/dev/testkit/harness/browserRuntimeHarness')).installBrowserRuntimeForTests({
    url: 'https://encryption-settings.test', onNavigate: () => {},
});
await (await import('@/dev/testkit/harness/authRouteRuntimeHarness')).initializeAuthRouteRuntimeForTests();
const { configureConnectedServerSocketBoundaryWithoutInitialCurrentness, installDisconnectedServerSocketBoundary, restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
installDisconnectedServerSocketBoundary();
const { installRealActionExecutorModuleLoader } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
const { authGetTokenAtEndpoint } = await import('@/auth/flows/getToken');
const { enrollCreatedAccountPq } = await import('@/auth/flows/enrollCreatedAccountPq');
const { AuthProvider, getCurrentAuth, setCurrentAuth } = await import('@/auth/context/AuthContext');
const { deriveRecoveryContentKey, isDataKeyAuthCredentials, isLegacyAuthCredentials, readAccountE2eeCustody, TokenStorage, withAccountE2eeCustody } = await import('@/auth/storage/tokenStorage');
const { refreshStoredCredentialsForServer } = await import('@/auth/storage/refreshStoredCredentials');
const {
    ACCOUNT_REFRESH_BOOTSTRAP_HTTP_PATH_V1, ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1,
} = await import('@happier-dev/protocol/auth/refreshCredential');
const { resolveAuthCredentialsScopeKey } = await import('@/auth/storage/resolveAuthCredentialsScopeKey');
const { readOriginalRecoveryContentKey } = await import('@/auth/encryption/readOriginalRecoveryContentKey');
const { prepareAccountRecoveryKeyRotation } = await import('./prepareAccountRecoveryKeyRotation');
const { createServerFetchAtEndpoint } = await import('@/sync/http/client');
const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
const { fetchAccountEncryptionCurrentness } = await import('@/sync/api/account/apiAccountEncryptionMode');
const { readConnectedAccountCatalog, writeConnectedAccountCatalogRecord } = await import('@/sync/api/account/apiConnectedAccountCatalog');
const { writeAcpCatalogRecord } = await import('@/sync/api/account/apiAcpCatalog');
const { writeMcpServerCatalog } = await import('@/sync/api/account/apiMcpServerCatalog');
const { writeProviderCatalog } = await import('@/sync/api/account/apiProviderCatalog');
const { writeNotificationChannelCatalogInContext } = await import('@/sync/api/account/apiNotificationChannelCatalog');
const { readSavedSecretReferenceInContext } = await import('@/sync/api/account/apiSavedSecretCatalog');
const { executeSessionFollowAction } = await import('@/sync/api/session/sessionFollowApi');
const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
const { AccountEncryptionSettingsSection } = await import('./AccountEncryptionSettingsSection');
const { renderSettingsView } = await import('@/dev/testkit');
const { holdNativeConfirmation } = await import('@/dev/testkit/harness/nativeConfirmation');
const { Modal, ModalProvider } = await import('@/modal');
const { storage } = await import('@/sync/domains/state/storage');
const { updateEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
const { disconnectActiveServerConnection } = await import('@/sync/runtime/orchestration/connectionManager');
const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
const { finishLaunchCurtain } = await import('@/boot/launchCurtain');
const { resolveAccountScopedStorageContext } = await import('@/sync/encryption/accountStorageContext');
const { convertAccountEncryptionMode } = await import('@/sync/ops/account/convertAccountEncryptionMode');
const { enrollAccountPassword, prepareE2eeAccountPasswordEnroll, preparePlainAccountPasswordEnroll } = await import('@/sync/api/auth/accountSecurity');
const { resolveHomeKeyChallengeExpectedAudience } = await import('@/auth/flows/resolveHomeAuthenticationTarget');
const { loginEmailPassword } = await import('@/auth/password/loginEmailPassword');
const { createAutomationDefinition, getAutomationDefinition } = await import('@/sync/api/automations/apiAutomations');
const { createUiConnectedAccountContent } = await import('@/sync/ops/connectedAccounts/connectedAccountContent');
const { getQualifiedConnectedAccountCredentialV4 } = await import('@/sync/api/account/apiQualifiedConnectedAccountsV4');
const { sync } = await import('@/sync/sync');
const { sessionDraftPhysicalKey } = await import('../../../../../server/sources/app/account/sessionDrafts/sessionDraftPhysicalKey');
const { decodeSessionDraftContentFromKv } = await import('../../../../../server/sources/app/account/sessionDrafts/sessionDraftService');
const { AES256Encryption } = await import('@/sync/encryption/encryptor');
const { EncryptionCache } = await import('@/sync/encryption/encryptionCache');
const { SessionEncryption } = await import('@/sync/encryption/sessionEncryption');
const { listAccountDraftsForEncryptionConversion } = await import('@/sync/api/account/apiSessionDrafts');
const { createSessionDraftCipher } = await import('@/sync/encryption/sessionDraftEncryption');
const { createSessionDraftRepository, ensureSessionDraftRepositoryHydrated, flushSessionDraft, getSessionDraftSnapshot,
    writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
const { fetchAndApplyProfile } = await import('@/sync/engine/account/syncAccount');
const { createUiClientActionReverseHandler } = await import('@/sync/ops/actions/clientActionReverseDispatch');
const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
const { ROTATED_E2EE_REENABLE_UNAVAILABLE } = await import('@happier-dev/protocol/crypto/accountPqEnrollment');
const { deleteServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
const { createVoiceToolHandlers } = await import('@/voice/tools/handlers');
const { createVoiceSpokenDecisionLedger } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');
const { t } = await import('@/text');
const { createSavedSecretResource } = await import('@/sync/ops/settings/savedSecretResourceOperations');
const { readHostedWorkerSecretChoices } = await import('@/sync/api/account/apiSavedSecretCatalog');
const { parseSavedSecretRefV1 } = await import('@happier-dev/protocol/account/settings/savedSecretReferenceV1');
const { resetVoiceSessionStoreForTests, setVoiceSessionSnapshot } = await import('@/voice/session/voiceSessionStore');

const homeUrl = 'https://encryption-settings.test';
const homeId = 'srv_encryption_settings_conversion';
let database: LightSqliteHarness;
let app: ReturnType<typeof createAuthenticatedTestApp>;
let restoreExecutor: (() => void) | undefined;
const migrations: number[] = [];
const homeRequests: string[] = [];
const migrationRootExposure: boolean[] = [];
let sourceRoot: Uint8Array | undefined;
/** The Home answers this path with a refusal while it is set. */
let refusedPath: string | undefined;

beforeAll(async () => {
    restoreExecutor = await installRealActionExecutorModuleLoader();
    finishLaunchCurtain();
    database = await createLightSqliteHarness({ tempDirPrefix: 'happier-encryption-settings-', initAuth: true, initEncrypt: true, initFiles: true,
        env: { AUTH_REQUIRED_LOGIN_PROVIDERS: '',
            HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1', HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1',
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__ALLOW_ACCOUNT_OPTOUT: '1',
            HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'e2ee', HAPPIER_PUBLIC_SERVER_URL: homeUrl, HAPPIER_SERVER_IDENTITY_ID: homeId } });
    app = createAuthenticatedTestApp({ authentication: 'real' });
    authRoutes(app);
    featuresRoutes(app);
    accountRoutes(app);
    automationRoutes(app);
    connectRoutes(app);
    artifactsRoutes(app);
    changesRoutes(app);
    kvRoutes(app);
    machinesRoutes(app);
    sessionRoutes(app);
    await app.ready();
});
afterAll(async () => { restoreExecutor?.(); await app?.close(); await database?.close(); browser.restore(); });

async function homeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET') as 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    if (url.pathname === refusedPath) return new Response(JSON.stringify({ code: 'credential_unavailable' }), { status: 409, headers: { 'Content-Type': 'application/json' } });
    const result = await app.inject({ method, url: url.pathname + url.search, headers: Object.fromEntries(new Headers(init?.headers)),
        ...(init?.body ? { payload: String(init.body) } : {}) });
    homeRequests.push(`${method} ${url.pathname} ${result.statusCode}`);
    if (method === 'POST' && url.pathname === '/v1/account/encryption/migrate') {
        migrations.push(result.statusCode);
        if (sourceRoot) {
            const body = String(init?.body);
            migrationRootExposure.push(body.includes(encodeBase64(sourceRoot, 'base64'))
                || body.includes(encodeBase64(sourceRoot, 'base64url'))
                || body.includes(JSON.stringify(Array.from(sourceRoot))));
        }
    }
    return new Response([204, 205, 304].includes(result.statusCode) ? null : result.body,
        { status: result.statusCode, headers: { 'Content-Type': 'application/json' } });
}

async function withCurrentAccount(run: (fixture: Readonly<{
    scope: { serverId: string; accountId: string };
    credentials: AuthCredentials;
    request: ReturnType<typeof createServerFetchAtEndpoint>;
}>) => Promise<void>, signIn: 'recovery' | 'rotated' | 'data-key' | 'linked-device' | 'plain-created' = 'recovery',
    beforeRotation?: (fixture: CurrentAccount) => Promise<void>, secret = nacl.randomBytes(32)) {
    browser.activate();
    setRuntimeFetch(homeFetch);
    migrations.length = 0;
    migrationRootExposure.length = 0;
    homeRequests.length = 0;
    refusedPath = undefined;
    // A Home whose default is Plain creates the Account through its ordinary sign-up with no PQ enrollment.
    const homeDefaultMode = process.env.HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE;
    if (signIn === 'plain-created') process.env.HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE = 'plain';
    let token: string;
    try {
        ({ token } = await authGetTokenAtEndpoint({ endpointUrl: homeUrl, serverId: homeId,
            serverIdentityId: homeId, secret }));
    } finally {
        if (homeDefaultMode === undefined) delete process.env.HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE;
        else process.env.HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE = homeDefaultMode;
    }
    const principal = await serverAuth.verifyToken(token);
    if (!principal) throw new Error('Home did not create an Account');
    const accountId = principal.userId;
    let credentials: AuthCredentials = signIn === 'plain-created'
        ? { token, secret: encodeBase64(secret, 'base64url'), custody: 'historical' }
        : { token, secret: encodeBase64(secret, 'base64url') };
    const restore = (credentials: AuthCredentials) => restoreServerAccountForTest({ serverUrl: homeUrl, serverIdentityId: homeId,
        accountId, credentials, request: homeFetch, configureSocket: configureConnectedServerSocketBoundaryWithoutInitialCurrentness });
    let account = await restore(credentials);
    const requestFor = (credentials: AuthCredentials) => createServerFetchAtEndpoint({ endpointUrl: homeUrl, serverId: account.serverId, credentials });
    try {
        storage.setState({ isDataReady: true });
        if (signIn !== 'plain-created') {
            expect(await enrollCreatedAccountPq({ endpointUrl: homeUrl, canonicalServerUrl: homeUrl,
                serverId: account.serverId, serverIdentityId: homeId }, token)).toBe(true);
        }
        if (signIn === 'data-key' || signIn === 'linked-device') {
            const scope = { serverId: account.serverId, accountId };
            expect(await readConnectedAccountCatalog(scope, 'purposes')).toMatchObject({ status: 'ready' });
            const context = await captureLazyActionAccountContext(scope.serverId, undefined, undefined, scope);
            try { await context.mutateRawSettings(withFixtureSettingsSecret); } finally { context.dispose(); }
            await account.dispose();
            // A linked device receives the Account content root with its data key; the plain data-key fixture omits it.
            credentials = { token, encryption: { ...deriveRecoveryContentKey(secret),
                ...(signIn === 'linked-device' ? { contentRoot: encodeBase64(deriveAccountContentRootV2(secret)) } : {}) } };
            account = await restore(credentials);
        }
        if (signIn === 'rotated') {
            await beforeRotation?.({
                scope: { serverId: account.serverId, accountId }, credentials, request: requestFor(credentials),
            });
            const prepared = await prepareAccountRecoveryKeyRotation({ request: requestFor(credentials), accountId,
                homeId, homeOrigin: homeUrl, currentBackup: formatRecoveryKey(secret), password: null });
            expect(await prepared.commit()).toBe(true);
            const recovery = parseRecoveryKey(prepared.backup);
            if (!recovery.ok || !recovery.locator) throw new Error('Expected tagged recovery key');
            const { bytes, locator } = recovery;
            try {
                const bearer = await authGetTokenAtEndpoint({ endpointUrl: homeUrl, serverId: homeId, serverIdentityId: homeId,
                    secret: bytes, locator, expectedAccountId: accountId, requireExistingAccount: true });
                const legacyContentKey = await readOriginalRecoveryContentKey({ request: requestFor(bearer), homeId, accountId,
                    locator, secret: bytes, assertCurrent: () => {} });
                credentials = withAccountE2eeCustody({ ...bearer, secret: encodeBase64(bytes, 'base64url'),
                    recoveryLocator: encodeBase64(locator, 'base64url'), legacyContentKey }, 'active');
            } finally { bytes.fill(0); }
            await account.dispose();
            account = await restore(credentials);
        }
        storage.setState({ isDataReady: true });
        const request = requestFor(credentials);
        const currentness = await fetchAccountEncryptionCurrentness(credentials, { request });
        if (signIn === 'plain-created') {
            expect(currentness.mode).toBe('plain');
            await run({ scope: { serverId: account.serverId, accountId }, credentials, request });
            return;
        }
        expect(currentness).toMatchObject({ mode: 'e2ee', signedXWingRecipient: expect.any(Object), accountScopedWriteV2At: expect.any(Number) });
        if (signIn === 'rotated') expect(currentness.rotatedContentKeyFingerprint).toEqual(expect.any(String));
        await run({ scope: { serverId: account.serverId, accountId }, credentials, request });
    } finally {
        sourceRoot?.fill(0);
        sourceRoot = undefined;
        secret.fill(0);
        await account.dispose();
    }
}

it.each(['common alphabet', 'URL-specific alphabet after replacement'] as const)(
    'renews the same stored recovery sign-in with the %s',
    async input => {
        const originalSecret = new Uint8Array(32).fill(42);
        const replacementSecret = originalSecret.slice();
        replacementSecret[0] = 251;
        const rotated = input === 'URL-specific alphabet after replacement';
        const rotationRandom = vi.spyOn(cryptoRandom, 'getRandomBytes');
        try {
            await withCurrentAccount(async ({ scope }) => {
                const target = { serverUrl: homeUrl, serverId: scope.serverId, serverIdentityId: homeId };
                const stored = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: scope.serverId });
                if (!stored || !isLegacyAuthCredentials(stored)) throw new Error('Expected stored recovery credentials');
                expect(/[-_]/.test(stored.secret)).toBe(rotated);
                expect(Boolean(stored.recoveryLocator && /[-_]/.test(stored.recoveryLocator))).toBe(rotated);
                const authRequests = () => homeRequests.filter(line =>
                    line.startsWith('POST /v1/auth/challenge ') || line.startsWith('POST /v1/auth '));
                const redeemed = ['POST /v1/auth/challenge 200', 'POST /v1/auth 200'];

                homeRequests.length = 0;
                const control = await authGetTokenAtEndpoint({
                    endpointUrl: homeUrl, serverId: scope.serverId, serverIdentityId: homeId,
                    secret: decodeBase64(stored.secret, 'base64url'),
                    ...(stored.recoveryLocator ? { locator: decodeBase64(stored.recoveryLocator, 'base64url') } : {}),
                    expectedAccountId: scope.accountId, requireExistingAccount: true,
                    proofSuite: 'discover',
                });
                expect((await serverAuth.verifyToken(control.token))?.userId === scope.accountId).toBe(true);
                expect(authRequests()).toEqual(redeemed);

                homeRequests.length = 0;
                const renewal = await refreshStoredCredentialsForServer({ ...target, credentials: stored, force: true })
                    .then(credentials => ({ credentials, failure: undefined }), (error: unknown) => ({
                        credentials: null, failure: error instanceof Error ? error.name : 'unknown',
                    }));
                expect({ changed: Boolean(renewal.credentials && renewal.credentials.token !== stored.token),
                    failure: renewal.failure, requests: authRequests() }).toEqual({
                    changed: true, failure: undefined, requests: redeemed,
                });
                const renewed = renewal.credentials;
                if (!renewed) throw new Error('Expected a renewed sign-in');
                const reopened = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: scope.serverId });
                expect(reopened?.token === renewed.token).toBe(true);
                expect(Boolean(reopened && isLegacyAuthCredentials(reopened) && reopened.secret === stored.secret
                    && reopened.recoveryLocator === stored.recoveryLocator)).toBe(true);
                const signInId = parseTokenPayload(stored.token).sid;
                expect(typeof signInId).toBe('string');
                expect(parseTokenPayload(renewed.token).sid === signInId).toBe(true);
                expect((await serverAuth.verifyToken(renewed.token))?.userId === scope.accountId).toBe(true);
            }, rotated ? 'rotated' : 'recovery', rotated ? async () => {
                rotationRandom.mockReturnValueOnce(replacementSecret);
            } : undefined, rotated ? new Uint8Array(32).fill(43) : originalSecret);
        } finally {
            rotationRandom.mockRestore();
            replacementSecret.fill(0);
        }
    },
);

async function writePurposes(scope: Parameters<typeof readConnectedAccountCatalog>[0]) {
    const empty = await readConnectedAccountCatalog(scope, 'purposes');
    if (empty.status !== 'ready' || empty.revision !== 'absent') throw new Error('Expected no purposes row yet');
    expect(await writeConnectedAccountCatalogRecord(scope, { record: empty.record, expectedRevision: 'absent' })).toMatchObject({ status: 'updated' });
    return empty;
}

it.each([false, true])('converts an enrolled Account with a purposes row present: %s', async present => {
    await withCurrentAccount(async ({ scope, credentials, request }) => {
        if (present) {
            await writePurposes(scope);
        }
        for (const key of ['configurations', 'purposes'] as const) {
            const response = await request(`${CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1}/${key}`);
            expect(ConnectedAccountCatalogRowReadResponseV1Schema.parse(await response.json())).toMatchObject({
                status: present && key === 'purposes' ? 'present' : 'absent',
            });
        }
        const migration = convertAccountEncryptionMode({
            credentials, profile: { connectedServicesV2: [], connectedAccountsV4: [], linkedProviders: [] },
            settingsScope: scope, accountEncryptionMode: 'e2ee', toMode: 'plain', admitSettings: async () => {},
            persistCredentials: async next => {
                const written = await TokenStorage.setCredentialsForServerUrlWithRollback(homeUrl, { serverId: scope.serverId }, next);
                if (!written) throw new Error('Could not persist the fixture credentials');
                return { kind: 'completed' };
            },
        });
        await expect(migration).resolves.toEqual({ mode: 'plain' });
        expect(migrations).toEqual([200]);
    });
});

type CurrentAccount = Parameters<Parameters<typeof withCurrentAccount>[0]>[0];

async function withEncryptionSettings({ scope, credentials }: CurrentAccount,
    run: (toggle: (enable: boolean, options?: Readonly<{ approve?: boolean; inspectReview?: (summary: string | undefined, confirmLabel: unknown) => void; closeRecovery?: () => void; enterRecovery?: Uint8Array;
        /** The switch refuses before it asks anything. */ refusesFirst?: true;
        /** Takes the switch's own work and goes on while it runs. */ running?: (work: Promise<void>) => void }>) => Promise<void>,
        alert: MockInstance<typeof Modal.alertAsync>, screen: Awaited<ReturnType<typeof renderSettingsView>>) => Promise<void>) {
    storage.getState().applySettingsLocal({ experiments: true, featureToggles: { 'encryption.accountOptOut': true },
        clientEncryptionRequirementV1: 'follow_account', clientEncryptionRequirementLocalV1: 'follow_account' });
    await updateEffectiveHomeViewState(current => ({ ...current, activeTargetKind: 'server', activeTargetId: scope.serverId }), { scope: 'tab' });
    const confirm = vi.spyOn(Modal, 'confirm').mockResolvedValue(true);
    const alert = vi.spyOn(Modal, 'alertAsync').mockResolvedValue();
    const screen = await renderSettingsView(<AuthProvider initialCredentials={credentials}><ModalProvider><AccountEncryptionSettingsSection /></ModalProvider></AuthProvider>);
    try {
        const switchControl = () => screen.findAllByTestId('settings-account-encryption-mode-switch')
            .find(node => typeof node.props.onValueChange === 'function');
        await run(async (enable, options) => {
            await vi.waitFor(() => expect(switchControl()?.props).toMatchObject({ disabled: false, value: !enable }), { timeout: 5000 });
            const approval = holdNativeConfirmation();
            const show = vi.mocked(Modal.show);
            if (options?.enterRecovery) {
                const present = show.getMockImplementation();
                show.mockImplementation(config => {
                    const props = config.props;
                    if (props && typeof props === 'object' && 'onEntered' in props && typeof props.onEntered === 'function') {
                        const entered = props.onEntered;
                        queueMicrotask(() => entered({ secret: options.enterRecovery?.slice() }));
                        return 'recovery-entered';
                    }
                    return present?.(config) ?? 'confirmation';
                });
            }
            if (options?.closeRecovery) {
                const present = show.getMockImplementation();
                show.mockImplementation(config => {
                    if (config.props && typeof config.props === 'object' && 'onEntered' in config.props) {
                        options.closeRecovery?.();
                        const dismiss = config.onHostUnmount;
                        if (dismiss) queueMicrotask(dismiss);
                        return 'recovery-dismissed';
                    }
                    return present?.(config) ?? 'confirmation';
                });
            }
            let action: Promise<void> | undefined;
            await act(async () => { action = switchControl()?.props.onValueChange(enable); });
            try {
                if (!action) throw new Error('The encryption switch did not start a conversion');
                const outcome = await Promise.race([
                    action.then(() => 'settled'),
                    vi.waitFor(() => {
                        expect(approval.presented).toContain('review');
                        return 'reviewed';
                    }, { timeout: 15000 }),
                ]);
                expect(outcome, JSON.stringify({ migrations })).toBe(options?.refusesFirst ? 'settled' : 'reviewed');
                const review = show.mock.calls.filter(([config]) => config.chrome?.testID === 'actions.confirmation-review.modal').at(-1);
                const chrome = review?.[0].chrome;
                const subtitle = chrome?.kind === 'card' ? chrome.subtitle : undefined;
                if (options?.inspectReview) {
                    if (subtitle !== undefined && typeof subtitle !== 'string') throw new Error('Expected a text review subtitle');
                    options.inspectReview(subtitle, (review?.[0].props as { confirmLabel?: unknown } | undefined)?.confirmLabel);
                }
            } finally {
                await act(async () => { approval.settle(options?.approve ?? true); if (options?.running && action) options.running(action); else await action; });
            }
            expect(approval.presented).toEqual(options?.refusesFirst ? [] : ['review']);
        }, alert, screen);
    } finally {
        await screen.unmount();
        await disconnectActiveServerConnection();
        confirm.mockRestore();
        alert.mockRestore();
    }
}

it('turns encryption off from Settings for an enrolled Account with purposes', async () => {
    await withCurrentAccount(async fixture => {
        const { scope, request, credentials } = fixture;
        expect(await readConnectedAccountCatalog(scope, 'purposes')).toMatchObject({ status: 'ready' });
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            const catalogPaths = new Set([
                AUTHORING_MEMORY_ROUTE_V1,
                SESSION_FOLLOW_RULES_ROUTE_V1,
                `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`,
                WORKSPACE_EXECUTION_CONFIG_ROUTE_V1,
            ]);
            const observedPaths = new Set<string>();
            let inFlight = 0;
            let peakInFlight = 0;
            setRuntimeFetch(async (input, init) => {
                const path = new URL(String(input)).pathname;
                if (!catalogPaths.has(path)) return homeFetch(input, init);
                observedPaths.add(path);
                inFlight += 1;
                peakInFlight = Math.max(peakInFlight, inFlight);
                try {
                    return await homeFetch(input, init);
                } finally {
                    inFlight -= 1;
                }
            });
            try {
                await toggle(false);
            } finally {
                setRuntimeFetch(homeFetch);
            }
            expect(migrations, JSON.stringify({ alerts: alert.mock.calls, requests: homeRequests.slice(-30) })).toEqual([200]);
            const downgraded = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: scope.serverId });
            if (!downgraded) throw new Error('Conversion did not retain the device credential');
            expect(downgraded.token).toBe(credentials.token);
            await expect(fetchAccountEncryptionCurrentness(downgraded, { request })).resolves.toMatchObject({ mode: 'plain' });
            expect(observedPaths).toEqual(catalogPaths);
            expect(peakInFlight, 'the independent migration reads overlap at the Home transport').toBe(catalogPaths.size);
        });
    });
});

type PublishedAuth = NonNullable<ReturnType<typeof getCurrentAuth>>;

/** Renews the stored credential through the Home, then converts while the published Auth lags behind it. */
async function convertWithRenewedStoreAndLaggingAuth(afterCommit: (published: Readonly<{
    previous: PublishedAuth;
    renewed: AuthCredentials;
}>) => void | Promise<void>, prepare?: (scope: CurrentAccount['scope']) => Promise<void>, followsStatement?: true) {
    let observed: Readonly<{ alerts: unknown[]; renewed: boolean; custody: string; committedWithRenewedBearer: boolean }> | undefined;
    await withCurrentAccount(async fixture => {
        const { scope } = fixture;
        await prepare?.(scope);
        const refreshTarget = { serverUrl: homeUrl, serverId: scope.serverId, serverIdentityId: homeId };
        const requestRefresh = (path: string, init: RequestInit) => homeFetch(new URL(path, homeUrl), init);
        // A linked device claims its refresh credential once, then renews through the real Home and token store.
        const credentials = await refreshStoredCredentialsForServer({
            ...refreshTarget, credentials: fixture.credentials, bootstrap: true, request: requestRefresh,
        });
        if (!credentials?.refreshCredential) throw new Error('Expected the Home to bootstrap a refresh credential');
        expect(homeRequests).toContain(`POST ${ACCOUNT_REFRESH_BOOTSTRAP_HTTP_PATH_V1} 200`);
        await withEncryptionSettings({ ...fixture, credentials }, async (toggle, alert) => {
            const previous = getCurrentAuth();
            if (!previous?.credentials) throw new Error('Expected the mounted Account credential');
            expect(previous.credentials.token === credentials.token).toBe(true);
            const renewed = await refreshStoredCredentialsForServer({
                ...refreshTarget, credentials, force: true, request: requestRefresh,
            });
            if (!renewed) throw new Error('Expected the Home to renew the stored credential');
            expect(homeRequests).toContain(`POST ${ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1} 200`);
            expect(renewed.token === credentials.token).toBe(false);
            expect(resolveAuthCredentialsScopeKey(renewed) === resolveAuthCredentialsScopeKey(credentials)).toBe(true);
            let committedWithRenewedBearer = false;
            setRuntimeFetch(async (input, init) => {
                const response = await homeFetch(input, init);
                if (init?.method === 'POST' && new URL(String(input)).pathname === '/v1/account/encryption/migrate' && response.ok) {
                    committedWithRenewedBearer = new Headers(init.headers).get('authorization') === `Bearer ${renewed.token}`;
                    await afterCommit({ previous, renewed });
                }
                return response;
            });
            try {
                await toggle(false);
                expect(migrations, JSON.stringify({ alerts: alert.mock.calls, requests: homeRequests.slice(-30) })).toEqual([200]);
                const readStored = () => TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: scope.serverId });
                // Following the statement runs beside the conversion.
                if (followsStatement) await vi.waitFor(async () => {
                    const followed = await readStored();
                    expect(followed && readAccountE2eeCustody(followed)).toBe('historical');
                }, { timeout: 10_000 });
                const stored = await readStored();
                if (!stored) throw new Error('Expected the device to retain the credential');
                observed = { alerts: alert.mock.calls, renewed: stored.token === renewed.token,
                    custody: readAccountE2eeCustody(stored), committedWithRenewedBearer };
            } finally {
                setRuntimeFetch(homeFetch);
            }
        });
    }, 'linked-device');
    if (!observed) throw new Error('Expected the conversion to settle');
    return observed;
}

function withTokenClaims(token: string, claims: Record<string, unknown>): string {
    const [header, payload, signature] = token.split('.');
    if (!header || !payload || !signature) throw new Error('Expected a signed Home bearer');
    const current = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    return [header, Buffer.from(JSON.stringify({ ...current, ...claims })).toString('base64url'), signature].join('.');
}

it('retains the renewed credential as historical after conversion while Auth publication catches up', async () => {
    const observed = await convertWithRenewedStoreAndLaggingAuth(({ previous }) => {
        // The Account capture can see the renewed store before the Auth effect publishes it.
        setCurrentAuth(previous);
    });
    // The committed conversion is reported as completed, not as a failure.
    expect(observed).toEqual({ alerts: [], renewed: true, custody: 'historical', committedWithRenewedBearer: true });
});

it.each(['Account', 'sign-in', 'encryption material'] as const)(
    'reports it when the published Auth holds a different %s after the conversion commits, and the stored keys follow their own Account',
    async change => {
        let otherAccountToken: string | undefined;
        const observed = await convertWithRenewedStoreAndLaggingAuth(({ previous, renewed }) => {
            const credentials: AuthCredentials = change === 'Account'
                ? { ...renewed, token: otherAccountToken! }
                : change === 'sign-in'
                    ? { ...renewed, token: withTokenClaims(renewed.token, { sid: `${randomUUID()}` }) }
                    : { ...renewed, encryption: deriveRecoveryContentKey(nacl.randomBytes(32)) };
            expect(resolveAuthCredentialsScopeKey(credentials) === resolveAuthCredentialsScopeKey(renewed)).toBe(false);
            setCurrentAuth({ ...previous, credentials });
        }, async () => {
            if (change !== 'Account') return;
            const other = await authGetTokenAtEndpoint({ endpointUrl: homeUrl, serverId: homeId, serverIdentityId: homeId,
                secret: nacl.randomBytes(32) });
            otherAccountToken = other.token;
        }, true);
        // The other sign-in saves nothing here. The Account's own signed statement does.
        expect({ reported: observed.alerts.length > 0, renewed: observed.renewed, custody: observed.custody })
            .toEqual({ reported: true, renewed: true, custody: 'historical' });
    },
);

it('does not install custody after the conversion commits once this Home is no longer the applied runtime', async () => {
    const observed = await convertWithRenewedStoreAndLaggingAuth(async ({ previous }) => {
        setCurrentAuth(previous);
        await disconnectActiveServerConnection();
    });
    expect({ renewed: observed.renewed, custody: observed.custody }).toEqual({ renewed: true, custody: 'active' });
});

it('reports readers awaiting encryption setup after Settings commits an encrypted conversion', async () => {
    await withCurrentAccount(async fixture => {
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(false);
            expect(migrations).toEqual([200]);
            expect(alert).not.toHaveBeenCalled();
            const ready = await createRotatedE2eeAccount();
            const pending = await db.account.create({ data: {
                ...createSignedAccountContentBinding(), encryptionMode: 'e2ee',
            } });
            const { accountId } = fixture.scope;
            const discussion = await db.discussion.create({ data: {
                ownerAccountId: accountId, createdByAccountId: accountId,
                creationLocalId: randomUUID(), creationEqualityEvidenceV1: { kind: 'plainDigest', digest: 'A'.repeat(43) },
                encryptionMode: 'plain', dataEncryptionKey: Buffer.from(decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER)),
                titleContent: { t: 'plain', v: { v: 1, title: 'Mixed enrollment' } },
                lastMessageAt: new Date(),
                grants: { create: [ready.accountId, pending.id].map(reader => ({
                    principalKind: 'account', accountId: reader, accessLevel: 'view', createdByAccountId: accountId,
                })) },
            } });
            alert.mockClear();
            await toggle(true);
            expect(migrations, JSON.stringify({ alerts: alert.mock.calls, requests: homeRequests.slice(-30) })).toEqual([200, 200]);
            expect(await db.discussion.findUnique({ where: { id: discussion.id }, select: { encryptionMode: true } }))
                .toEqual({ encryptionMode: 'e2ee' });
            const readerEnvelopes = await db.discussionKeyEnvelope.findMany({
                where: { discussionId: discussion.id, recipientAccountId: { in: [ready.accountId, pending.id] } },
                select: { recipientAccountId: true },
            });
            expect(readerEnvelopes).toEqual([{ recipientAccountId: ready.accountId }]);
            expect(alert).toHaveBeenCalledTimes(1);
            expect(alert.mock.calls.flat().join(' ')).toMatch(/encryptionSetupRequired|encryption setup/i);
        });
    });
});

const settingsSecret = { _isSecretValue: true as const, value: 'original-settings-secret' };
const withFixtureSettingsSecret = (raw: Readonly<Record<string, unknown>>) => ({
    ...raw, secrets: [{ id: 'fixture-secret', name: 'Fixture secret', kind: 'apiKey',
        encryptedValue: settingsSecret, createdAt: 1, updatedAt: 1 }],
});
/** A mode change opens the Account anew, and that opening moves the older secret into its own row. */
async function expectMovedSecret(scope: CurrentAccount['scope']) {
    const source = { kind: 'personal-saved-secret' as const, secretId: 'fixture-secret' };
    const ref = formatSharedSavedSecretRefV1(deriveSavedSecretImportResourceIdV1({ accountId: scope.accountId, source }));
    await vi.waitFor(async () => {
        const context = await captureLazyActionAccountContext(scope.serverId, undefined, undefined, scope);
        try { expect(await readSavedSecretReferenceInContext(context, ref)).toMatchObject({ ok: true, value: settingsSecret.value }); }
        finally { context.dispose(); }
    }, { timeout: 10_000 });
}

async function writeMigrationFixtures({ scope, request }: CurrentAccount) {
    const { serverId, accountId } = scope;
    const acp = AcpCatalogRecordV1Schema.parse({ v: 1, definitions: [{ id: 'review', name: 'review', title: 'Review',
        launch: { kind: 'command' as const, command: 'review', args: [] }, createdAt: 1, updatedAt: 1 }] });
    const mcp = McpServerCatalogV1Schema.parse({ v: 1, servers: [{ id: 'server', name: 'lookup', transport: 'stdio' as const,
        stdio: { command: 'echo', args: [] }, env: {}, createdAt: 1, updatedAt: 1 }], bindings: [] });
    const provider = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [{ v: 1 as const, id: 'pc_named',
        source: { kind: 'contribution' as const, contributionKey: 'happier.provider.deepseek/deepseek' }, role: 'named' as const,
        displayName: 'Named connection', displayNameMode: 'custom' as const, revision: 1, createdAt: 1, updatedAt: 1 }] });
    const notifications = NotificationChannelCatalogRecordV1Schema.parse({ v: 1, channels: [{ v: 1, id: 'alerts', kind: 'webhook', enabled: true,
        topics: { ready: true, permissionRequest: false, userActionRequest: false, connectedServiceAccountSwitch: false,
            connectedServiceQuotaBlocked: false, connectedServiceQuotaRecovered: false, connectedServiceUsage: false, machines: false },
        readyIncludeMessageText: false, requestIncludeMessageText: false, url: 'https://hooks.example.test', signingSecretRef: null }] });
    const ruleDefinition = { v: 1 as const, enabled: true, filter: normalizeSessionListFilterV1({ scope: 'all_accessible' }) };
    const policy = { preset: 'important' as const };

    const latestSettingsVersion = async (): Promise<number> => {
        const response = await request('/v2/account/settings');
        expect(response.status).toBe(200);
        const { version } = await response.json();
        expect(typeof version).toBe('number');
        return version;
    };
    expect(await writeAcpCatalogRecord(scope, { record: acp, expectedRevision: 'absent', sourceSettingsVersion: await latestSettingsVersion() })).toMatchObject({ status: 'updated' });
    expect(await writeMcpServerCatalog(scope, { catalog: mcp, expectedRevision: 'absent', sourceSettingsVersion: await latestSettingsVersion() })).toMatchObject({ status: 'updated' });
    expect(await writeProviderCatalog(scope, { catalog: provider, expectedRevision: 'absent', sourceSettingsVersion: await latestSettingsVersion() })).toMatchObject({ status: 'updated' });
    const purposes = await writePurposes(scope);
    const context = await captureLazyActionAccountContext(serverId, undefined, undefined, scope);
    try {
        expect(await writeNotificationChannelCatalogInContext(context, { record: notifications, expectedRevision: 'absent', sourceSettingsVersion: await latestSettingsVersion() }))
            .toMatchObject({ status: 'updated' });
        await context.mutateRawSettings(withFixtureSettingsSecret);
    } finally { context.dispose(); }
    expect(await executeSessionFollowAction({ actionId: 'follow.set', serverId, expectedAccountId: accountId,
        input: { receiver: { kind: 'account' }, source: { kind: 'rule', ruleId: 'fixture-rule' },
            ruleDefinition, policy, expectedVersion: -1 } })).toMatchObject({ kind: 'ok' });

    const readFollowContent = async () => {
        const response = await request(SESSION_FOLLOW_RULES_ROUTE_V1);
        expect(response.status).toBe(200);
        return ListSessionFollowRulesResponseV1Schema.parse(await response.json()).rules.find(rule => rule.ruleId === 'fixture-rule')?.content;
    };
    const catalogs = [
        [ACP_CATALOG_ROWS_ROUTE_V1, acp, ACP_CATALOG_ACCOUNT_CIPHER_KIND_V1],
        [MCP_SERVER_CATALOG_ROWS_ROUTE_V1, mcp, MCP_SERVER_CATALOG_ACCOUNT_CIPHER_KIND_V1],
        [PROVIDER_CONNECTIONS_ROWS_ROUTE_V1, provider, PROVIDER_CONNECTIONS_ACCOUNT_CIPHER_KIND_V1],
        [`${CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1}/purposes`, purposes.record, CONNECTED_PURPOSE_ACCOUNT_CIPHER_KIND_V1],
        [NOTIFICATION_CHANNELS_ROUTE_V1, notifications, NOTIFICATION_CHANNELS_CIPHER_KIND_V1],
    ] as const;
    const readContent = async (path: string) => {
        const response = await request(path);
        expect(response.status).toBe(200);
        const row = await response.json();
        expect(row.status).toBe('present');
        return row.content;
    };
    const expectEncrypted = async (secret: 'in Settings' | 'moved') => {
        const credentials = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId });
        if (!credentials) throw new Error('Expected the mounted Account credential');
        const context = await captureLazyActionAccountContext(serverId, undefined, undefined, scope);
        try {
            const { encryption } = await context.resolveAccountEncryption();
            const admitted = await resolveAccountScopedStorageContext(credentials, { request, encryption, serverId, usage: 'fresh-authority' });
            if (admitted.mode !== 'e2ee' || !admitted.material.contentRoot) throw new Error('Expected the Account content root');
            const { material } = admitted;
            sourceRoot?.fill(0);
            sourceRoot = material.contentRoot?.slice();
            const open = (content: unknown, kind: Parameters<typeof openAccountScopedBlobCiphertext>[0]['kind']) => {
                const parsed = content as { t?: string; c?: string };
                expect(parsed.t).toBe('encrypted');
                expect(parsed.c?.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)).toBe(true);
                if (!parsed.c) throw new Error('Expected ciphertext');
                return openAccountScopedBlobCiphertext({ kind, ciphertext: parsed.c, material })?.value;
            };
            for (const [path, value, kind] of catalogs) expect(open(await readContent(path), kind), path).toEqual(value);
            expect(open(await readFollowContent(), SESSION_FOLLOW_RULE_CIPHER_KIND_V1)).toEqual({
                ruleId: 'fixture-rule', receiver: { kind: 'account' }, definition: { ...ruleDefinition, policy },
            });
            const response = await request('/v2/account/settings');
            const raw = open((await response.json()).content, 'account_settings') as { secrets: { encryptedValue: unknown }[] };
            if (secret === 'moved') return await expectMovedSecret(scope);
            const secretSlot = SecretStringV1Schema.parse(raw.secrets[0]?.encryptedValue);
            expect(secretSlot.encryptedValue?.t).toBe('enc-v2');
            expect(decryptSecretValueForAccount(secretSlot, material) === settingsSecret.value).toBe(true);
        } finally { context.dispose(); }
    };
    const expectPlain = async () => {
        for (const [path, value] of catalogs) expect(await readContent(path), path).toEqual({ t: 'plain', v: value });
        expect(await readFollowContent()).toEqual({ t: 'plain', v: { ...ruleDefinition, policy } });
        const response = await request('/v2/account/settings');
        expect(await response.json()).toMatchObject({ content: { t: 'plain' } });
        await expectMovedSecret(scope);
    };
    return { expectEncrypted, expectPlain };
}

it('turns encryption off and on again on this device while a new Session draft is synced', async () => {
    await withCurrentAccount(async fixture => {
        const { scope } = fixture;
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            const address = { kind: 'newSession', draftId: randomUUID() } as const;
            const write = async (text: string) => {
                writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text }, materializationIntent: 'userEdit' });
                await flushSessionDraft({ scope, address });
            };
            const stored = async () => (await db.userKVStore.findMany({ where: { accountId: scope.accountId, key: { contains: address.draftId } } }))
                .map(row => ({ revision: row.version, form: JSON.parse(Buffer.from(row.value ?? []).toString('utf8')).t }));
            const custody = async () => {
                const credentials = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: scope.serverId });
                return credentials && readAccountE2eeCustody(credentials);
            };
            sync.reconfigureSessionDraftRepositoryForAccountMode(fixture.credentials, 'e2ee');
            await ensureSessionDraftRepositoryHydrated(scope);
            await write('Look at the build');
            expect(await stored()).toEqual([{ revision: 0, form: 'encrypted' }]);

            await toggle(false);
            expect({ alerts: alert.mock.calls, migrations, custody: await custody(), stored: await stored() })
                .toEqual({ alerts: [], migrations: [200], custody: 'historical', stored: [{ revision: 1, form: 'plain' }] });
            await write('Look at the build and the tests');
            await vi.waitFor(async () => expect(await stored()).toEqual([{ revision: 2, form: 'plain' }]), { timeout: 10_000 });

            await toggle(true);
            expect({ alerts: alert.mock.calls, migrations, custody: await custody(), stored: await stored() })
                .toEqual({ alerts: [], migrations: [200, 200], custody: 'active', stored: [{ revision: 3, form: 'encrypted' }] });
            expect(getSessionDraftSnapshot(scope, address)?.document).toMatchObject({ composer: { text: { value: 'Look at the build and the tests' } } });

            // Straight off again: the conversion itself reads which revision the Home now has.
            await toggle(false);
            expect({ alerts: alert.mock.calls, migrations, custody: await custody(), stored: await stored() })
                .toEqual({ alerts: [], migrations: [200, 200, 200], custody: 'historical', stored: [{ revision: 4, form: 'plain' }] });
        });
    });
});

it.each(['1', '0'])('round trips every Account-owned draft with draft sync set to %s', async draftSync => {
    const featureKey = 'HAPPIER_FEATURE_SESSIONS_DRAFTS__ENABLED';
    const previous = process.env[featureKey];
    const runKey = new Uint8Array(32);
    process.env[featureKey] = draftSync;
    try {
        await withCurrentAccount(async fixture => {
            const { scope } = fixture;
            const newSession = { kind: 'newSession', draftId: randomUUID() } as const;
            const projectOpen = { kind: 'projectOpen', draftId: randomUUID() } as const;
            const discussion = { kind: 'discussion', discussionId: randomUUID() } as const;
            const session = await createLayoutOneSession(fixture, 'session-with-unsent-run-draft', key => runKey.set(key));
            const run = { kind: 'run', sessionId: session.id, runId: randomUUID() } as const;
            const runEncryption = new SessionEncryption(session.id, new AES256Encryption(runKey), new EncryptionCache());
            const newDiscussion = { kind: 'newDiscussion', draftId: randomUUID() } as const;
            const draftCipher = (credentials: AuthCredentials, request: CurrentAccount['request']) => createSessionDraftCipher({
                accountStorage: usage => resolveAccountScopedStorageContext(credentials, { request, serverId: scope.serverId, usage }),
                getSessionContext: sessionId => sessionId === session.id ? { mode: 'e2ee', encryption: runEncryption } : null,
                randomBytes: nacl.randomBytes,
            });
            const source = draftCipher(fixture.credentials, fixture.request);
            const memory = new Map<string, string>();
            const authoring = createSessionDraftRepository({
                storage: {
                    getString: key => memory.get(key),
                    getAllKeys: () => [...memory.keys()],
                    set: (key, value) => memory.set(key, value),
                    delete: key => memory.delete(key),
                },
                cipher: source,
                syncEnabled: false,
            });
            authoring.writeNewSessionDraft({ scope, draftId: newSession.draftId, patch: { text: 'An unsent Session message' }, materializationIntent: 'userEdit' });
            authoring.writeProjectOpenDraft({ scope, draftId: projectOpen.draftId, patch: {
                selection: { serverId: scope.serverId, editing: { branch: 'a-draft-branch' } },
            } });
            authoring.writeDiscussionSessionDraft({ scope, address: discussion, patch: { text: 'An unsent Discussion reply' } });
            authoring.writeDiscussionSessionDraft({ scope, address: newDiscussion, patch: { text: 'An unsent Document comment' } });

            authoring.writeExistingSessionDraft({ scope, sessionId: session.id, runId: run.runId, patch: {
                text: 'An unsent Run message',
                routing: { recipient: { mode: 'manual', recipient: { kind: 'execution_run', runId: run.runId } } },
            } });

            const drafts = [];
            for (const address of [newSession, projectOpen, discussion, newDiscussion, run]) {
                const document = authoring.getSessionDraftSnapshot(scope, address)?.document;
                if (!document) throw new Error('Expected the authored draft');
                const content = await source.seal(address, document);
                await db.userKVStore.create({
                    data: {
                        accountId: scope.accountId,
                        key: sessionDraftPhysicalKey(address)!,
                        value: Buffer.from(JSON.stringify(content), 'utf8'),
                        version: 0,
                    },
                });
                drafts.push({ address, document });
            }

            await withEncryptionSettings(fixture, async (toggle, alert) => {
                for (const [enable, revision] of [[false, 1], [true, 2]] as const) {
                    await toggle(enable);
                    expect({ alerts: alert.mock.calls, migrations }).toEqual({ alerts: [], migrations: Array(revision).fill(200) });
                    const credentials = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: scope.serverId });
                    if (!credentials) throw new Error('Expected credentials after conversion');
                    const request = createServerFetchAtEndpoint({ endpointUrl: homeUrl, serverId: scope.serverId, credentials });
                    const target = draftCipher(credentials, request);
                    const { items } = await listAccountDraftsForEncryptionConversion(request);
                    expect(items).toHaveLength(drafts.length - 1);
                    for (const { address, document } of drafts) {
                        if (address.kind === 'run') {
                            const row = await db.userKVStore.findUniqueOrThrow({ where: {
                                accountId_key: { accountId: scope.accountId, key: sessionDraftPhysicalKey(address)! },
                            } });
                            const content = decodeSessionDraftContentFromKv(row.value);
                            expect({ revision: row.version, kind: content?.t }).toEqual({ revision: 0, kind: 'encrypted' });
                            if (!content) throw new Error('Expected the saved Run draft');
                            expect(await target.open(address, content)).toEqual(document);
                            continue;
                        }
                        const record = items.find(item => sessionDraftPhysicalKey(item.address) === sessionDraftPhysicalKey(address));
                        expect(record).toMatchObject({ revision, content: { t: enable ? 'encrypted' : 'plain' } });
                        if (!record?.content) throw new Error('Expected saved draft content');
                        expect(await target.open(address, record.content)).toEqual(document);
                    }
                }

                const otherAddress = { ...newDiscussion, draftId: randomUUID() };
                const { items } = await listAccountDraftsForEncryptionConversion(fixture.request);
                const saved = items.find(item => sessionDraftPhysicalKey(item.address) === sessionDraftPhysicalKey(newDiscussion));
                if (!saved?.content) throw new Error('Expected the saved Document draft');
                await db.userKVStore.create({ data: {
                    accountId: scope.accountId, key: sessionDraftPhysicalKey(otherAddress)!,
                    value: Buffer.from(JSON.stringify(saved.content), 'utf8'), version: 0,
                } });
                await toggle(false);
                expect(migrations).toEqual([200, 200]);
                expect(alert.mock.calls.flat()).toContain(`Unable to open session draft new-discussion/${otherAddress.draftId}`);
            });
        });
    } finally {
        runKey.fill(0);
        if (previous === undefined) delete process.env[featureKey];
        else process.env[featureKey] = previous;
    }
});

it('preserves all six current catalogs and Settings secrets through a Settings round trip', async () => {
    await withCurrentAccount(async fixture => {
        const rows = await writeMigrationFixtures(fixture);
        await rows.expectEncrypted('in Settings');
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(false);
            expect(migrations, JSON.stringify(alert.mock.calls)).toEqual([200]);
            await rows.expectPlain();
            await toggle(true);
            expect(migrations, JSON.stringify(alert.mock.calls)).toEqual([200, 200]);
            await rows.expectEncrypted('moved');
            expect(migrationRootExposure).toEqual([false, false]);
        });
    });
});

it('gives the Home a statement of the person\'s choice that only the Account\'s keys can make, newer each time', async () => {
    const secret = nacl.randomBytes(32);
    await withCurrentAccount(async fixture => {
        const { serverId, accountId } = fixture.scope;
        const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
        const readStatement = async (keys = secret) => {
            const { encryptionOffStatement: ciphertext } = await db.account.findUniqueOrThrow({ where: { id: accountId } });
            return ciphertext && readAccountEncryptionOffAtMsV1({ ciphertext, accountId, homeId, material: { type: 'legacy', secret: keys, contentRoot: deriveAccountContentRootV2(keys) } });
        };
        const saved = async () => (await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId }))!;
        try {
            await withEncryptionSettings(fixture, async toggle => {
                await toggle(false);
                const first = await readStatement();
                expect(first).toEqual(expect.any(Number));
                expect(await readStatement(nacl.randomBytes(32))).toBeNull();
                expect(await saved()).toMatchObject({ custody: 'historical', encryptionOffAtMs: first });
                await toggle(true);
                expect(await readStatement()).toBeNull();
                expect(await saved()).toMatchObject({ encryptionOffAtMs: first });
                await toggle(false);
                // The clock stood still, and the second choice still counts as the newer one.
                expect(await readStatement()).toBe(Number(first) + 1);
            });
        } finally { clock.mockRestore(); }
    }, 'recovery', undefined, secret);
});

it('re-enables E2EE after recovery entry on a QR-linked data-key device', async () => {
    const secret = nacl.randomBytes(32);
    await withCurrentAccount(async fixture => {
        const linkedCredentials = fixture.credentials;
        if (!isDataKeyAuthCredentials(linkedCredentials)) throw new Error('Expected linked-device credentials');
        const expectDeviceCustody = async (custody: 'historical' | 'active') => {
            const credentials = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: fixture.scope.serverId });
            if (!credentials || !isDataKeyAuthCredentials(credentials) || isLegacyAuthCredentials(credentials)) {
                throw new Error('Expected retained device data-key custody');
            }
            expect(readAccountE2eeCustody(credentials)).toBe(custody);
            expect(credentials.encryption.publicKey === linkedCredentials.encryption.publicKey
                && credentials.encryption.machineKey === linkedCredentials.encryption.machineKey
                && credentials.encryption.contentRoot === linkedCredentials.encryption.contentRoot).toBe(true);
        };
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(false);
            expect(migrations, JSON.stringify(alert.mock.calls)).toEqual([200]);
            await expectDeviceCustody('historical');

            const beforeRecovery = homeRequests.length;
            await toggle(true, { enterRecovery: secret });
            expect(migrations, JSON.stringify({ alerts: alert.mock.calls, requests: homeRequests.slice(beforeRecovery) })).toEqual([200, 200]);
            await expectDeviceCustody('active');

            const response = await fixture.request('/v2/account/settings');
            expect(response.status).toBe(200);
            const { content } = await response.json();
            expect(content).toMatchObject({ t: 'encrypted' });
            const material = { type: 'legacy' as const, secret, contentRoot: deriveAccountContentRootV2(secret) };
            const opened = openAccountScopedBlobCiphertext({ kind: 'account_settings', material, ciphertext: content.c });
            expect(opened?.value).toBeDefined();
            await expectMovedSecret(fixture.scope);
        });
    }, 'linked-device', undefined, secret);
});

it('sends a sign-in without the Account key to the restore step before it asks anything', async () => {
    await withCurrentAccount(async fixture => {
        await withEncryptionSettings(fixture, async toggle => { await toggle(false); });
        // The same person signs in on another device, which a plain Account gives no key.
        const signedIn = { token: fixture.credentials.token };
        await TokenStorage.setCredentialsForServerUrlWithRollback(homeUrl, { serverId: fixture.scope.serverId }, signedIn);
        await withEncryptionSettings({ ...fixture, credentials: signedIn }, async (toggle, alert) => {
            const recoveryOpened = vi.fn();
            await toggle(true, { closeRecovery: recoveryOpened, refusesFirst: true });
            expect(recoveryOpened).not.toHaveBeenCalled();
            expect(alert).toHaveBeenCalledWith('settingsAccount.restoreRequiredTitle', 'settingsAccount.restoreRequiredBody', expect.anything());
            expect(migrations).toEqual([200]);
        });
    }, 'linked-device');
});

async function createLayoutOneSession({ credentials, request }: CurrentAccount, name: string, useDataKey?: (key: Uint8Array) => void) {
    if (!isLegacyAuthCredentials(credentials)) throw new Error('Session birth requires the fixture Recovery Key');
    const secret = decodeBase64(credentials.secret, 'base64url');
    const recoveryLocator = credentials.recoveryLocator ? decodeBase64(credentials.recoveryLocator, 'base64url') : undefined;
    const writerCredentials = { token: credentials.token, encryption: {
        type: 'legacy' as const, secret, ...(recoveryLocator ? { recoveryLocator } : {}),
    } };
    const currentness = await fetchAccountEncryptionCurrentness(credentials, { request });
    const writePolicy = admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: currentness.accountScopedWriteV2At ?? null });
    expect(writePolicy.writeRule).toBe('current');
    // An enrolled Account's owner-only Session birth uses the current Account root, before and after rotation.
    const birth = resolveResourceBirthEnvelopeV1({
        mode: 'e2ee', accountRecipient: readResourceBirthRecipientStateV1(currentness), custody: 'local-root',
    });
    if (birth.kind !== 'self') throw new Error('Expected an enrolled Account');
    const key = await createResourceDataKey({
        credentials: writerCredentials, mode: 'e2ee', suite: birth.kind, purpose: 'session',
    });
    if (key.mode !== 'e2ee') throw new Error('Expected the Session data key');
    try {
        const fields = buildSessionMetadataEnvelopeCreateFields({
            credentials: writerCredentials, accountEncryptionMode: 'e2ee', storedContentMode: 'e2ee', writePolicy,
            metadata: { name, path: `/workspace/${name}` }, agentState: null, encryptionKey: key.dataKey, encryptionVariant: 'dataKey',
        });
        const response = await request('/v1/sessions', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tag: name, encryptionMode: 'e2ee', dataEncryptionKey: key.dataEncryptionKey, ...fields }),
        });
        const body = await response.json();
        expect(response.status, JSON.stringify({ error: body.error, code: body.code })).toBe(200);
        const { session } = V2SessionByIdResponseSchema.parse(body);
        expect(session).toMatchObject({ metadataLayoutVersion: 1, encryptionMode: 'e2ee', ownerMetadata: { t: 'encrypted' } });
        if (session.ownerMetadata?.t !== 'encrypted') throw new Error('Expected encrypted Session owner metadata');
        expect(session.ownerMetadata.c.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)).toBe(true);
        useDataKey?.(key.dataKey);
        return { id: session.id, name, path: `/workspace/${name}`, ciphertext: session.ownerMetadata.c,
            sharedMetadata: session.metadata, dataEncryptionKey: session.dataEncryptionKey };
    } finally {
        key.dataKey.fill(0);
        secret.fill(0);
    }
}

async function createPreRotationAutomation(fixture: CurrentAccount) {
    const { credentials, request, scope } = fixture;
    const context = await captureLazyActionAccountContext(scope.serverId, undefined, undefined, scope);
    const template = { v: 1 as const, prompt: '', actionInput: { kind: 'literal' as const, value: { marker: 'retained-automation' } } };
    try {
        const { encryption } = await context.resolveAccountEncryption();
        const accountEncryption = await resolveValidatedAutomationAccountEncryptionV1({
            signal: new AbortController().signal,
            resolveAccountEncryptionCurrentness: () => fetchAccountEncryptionCurrentness(credentials, { request }),
            resolveAccountEncryptionMaterial: async () => {
                const admitted = await resolveAccountScopedStorageContext(credentials, { request, encryption, serverId: scope.serverId, usage: 'fresh-authority' });
                if (admitted.mode !== 'e2ee') return null;
                const { material } = admitted;
                return material.type === 'contentRoot'
                    ? createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material })
                    : createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material });
            },
        });
        if (accountEncryption.kind !== 'available' || accountEncryption.witness.mode !== 'e2ee') {
            throw new Error('Expected the pre-rotation Automation key');
        }
        const sealed = sealAutomationStoredActionDefinitionTemplateV1({ template, encryption: accountEncryption, randomBytes: nacl.randomBytes });
        expect(sealed).toMatchObject({ t: 'encrypted', c: expect.stringContaining(ACCOUNT_SCOPED_BLOB_V2_PREFIX) });
        const automation = await createAutomationDefinition(credentials, {
            automationId: randomUUID(), name: AUTOMATION_PRIVATE_DISPLAY_PLACEHOLDER_V1, enabled: false, triggers: [],
            executionRecipe: { v: 1, templateVersion: 1, template: sealed, triggerEvidence: null,
                target: { kind: 'contributedAction', action: { pluginId: 'example.automations', localId: 'retained-action' } } },
        }, { request, serverId: scope.serverId });
        expect(automation).toMatchObject({ executionRecipe: { template: sealed } });
        return { id: automation.id, template };
    } finally { context.dispose(); }
}

async function createPreRotationCredential({ credentials, request, scope }: CurrentAccount) {
    const ref = { service: { pluginId: 'example.connected-accounts', localId: 'test' }, accountId: 'connected-fixture' };
    const payload = { v: 1, values: { token: 'synthetic-retained-token' } };
    const context = await captureLazyActionAccountContext(scope.serverId, undefined, undefined, scope);
    try {
        const content = await createUiConnectedAccountContent(context).seal('credential', 'e2ee', payload);
        expect(content).toMatchObject({ t: 'encrypted', c: expect.stringContaining(ACCOUNT_SCOPED_BLOB_V2_PREFIX) });
        const response = await request('/v4/connect/qualified/credential', { method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ref, authenticationModeId: 'token', expectedCredentialRevision: null, content, metadata: { scopes: [] } }),
        });
        expect(response.status, JSON.stringify(await response.json())).toBe(200);
        const stored = await getQualifiedConnectedAccountCredentialV4(credentials, ref, { request });
        expect(stored.content).toEqual(content);
        return { ref, payload, revision: stored.credentialRevision };
    } finally { context.dispose(); }
}

it.each(['Automation', 'Connected Account', 'both'] as const)('preserves catalogs, Sessions, and retained content when switching a rotated Account to Plain (%s)', async retained => {
    let predecessor: Awaited<ReturnType<typeof createLayoutOneSession>> | undefined;
    let automation: Awaited<ReturnType<typeof createPreRotationAutomation>> | undefined;
    let credential: Awaited<ReturnType<typeof createPreRotationCredential>> | undefined;
    await withCurrentAccount(async fixture => {
        const { credentials, request, scope } = fixture;
        const current = await createLayoutOneSession(fixture, 'after-rotation');
        if (!predecessor) throw new Error('Expected a Session created before recovery rotation');
        if (credential) {
            // The App seals the credential again after the rotation. The Home pushes that change to a connected App;
            // this fixture's socket carries no pushes, so read the profile the push would refresh.
            await vi.waitFor(async () => expect(await fetchAccountEncryptionCurrentness(credentials, { request }))
                .toMatchObject({ accountScopedResealComplete: true }), { timeout: 5000 });
            await fetchAndApplyProfile({ credentials, request, applyProfile: storage.getState().applyProfile });
            const resealed = await getQualifiedConnectedAccountCredentialV4(credentials, credential.ref, { request });
            expect(resealed.credentialRevision).not.toBe(credential.revision);
            expect(storage.getState().profile.connectedAccountsV4).toContainEqual(expect.objectContaining({
                ref: credential.ref, credentialRevision: resealed.credentialRevision }));
        }
        const rows = await writeMigrationFixtures(fixture);
        await rows.expectEncrypted('in Settings');
        if (!sourceRoot) throw new Error('Expected the current Account content root');
        const material = { type: 'contentRoot' as const, contentRoot: sourceRoot };
        expect(openSessionOwnerMetadataV1({ material, ciphertext: predecessor.ciphertext })).toBeNull();
        expect(openSessionOwnerMetadataV1({ material, ciphertext: current.ciphertext }))
            .toMatchObject({ workspace: { name: current.name, path: current.path } });
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(false);
            expect(migrations, JSON.stringify({ alerts: alert.mock.calls, requests: homeRequests.slice(-30) })).toEqual([200]);
            await rows.expectPlain();
            expect(migrationRootExposure).toEqual([false]);
            if (automation) {
                const saved = await getAutomationDefinition(credentials, automation.id, { request, serverId: scope.serverId });
                expect(saved).toMatchObject({ executionRecipe: { templateVersion: 2, template: { t: 'plain', v: automation.template } } });
            }
            if (credential) {
                const saved = await getQualifiedConnectedAccountCredentialV4(credentials, credential.ref, { request });
                expect(saved.content).toEqual({ t: 'plain', v: credential.payload });
                expect(saved.credentialRevision).not.toBe(credential.revision);
            }
            for (const born of [predecessor, current]) {
                if (!born) throw new Error('Expected both Session births');
                const response = await fixture.request(`/v2/sessions/${born.id}`);
                expect(response.status).toBe(200);
                const { session } = V2SessionByIdResponseSchema.parse(await response.json());
                expect(session).toMatchObject({
                    metadataLayoutVersion: 1, encryptionMode: 'e2ee',
                    metadata: born.sharedMetadata, dataEncryptionKey: born.dataEncryptionKey,
                    ownerMetadata: { t: 'plain', v: { workspace: { name: born.name, path: born.path } } },
                    displayProjectionV1: { owner: { t: 'plain' } },
                });
            }
        });
    }, 'rotated', async fixture => {
        predecessor = await createLayoutOneSession(fixture, 'before-rotation');
        if (retained !== 'Connected Account') automation = await createPreRotationAutomation(fixture);
        if (retained !== 'Automation') credential = await createPreRotationCredential(fixture);
    });
});

async function setEncryptionReviewPreference(fixture: CurrentAccount, preference: 'default' | 'waived') {
    if (preference === 'default') return;
    const { scope } = fixture;
    const context = await captureLazyActionAccountContext(scope.serverId, undefined, undefined, scope);
    try {
        await context.mutateRawSettings(raw => ({
            ...raw,
            actionsSettingsV1: { v: 1, actions: {}, approvalWaivedSurfaces: { 'settings.invoke': ['ui'] } },
        }));
        expect((await context.readSettings()).actionsSettingsV1).toMatchObject({
            approvalWaivedSurfaces: { 'settings.invoke': ['ui'] },
        });
    } finally { context.dispose(); }
}

it.each(['default', 'waived'] as const)('discloses the rotated Account limitation in the Settings Action review with %s approval', async preference => {
    await withCurrentAccount(async fixture => {
        await setEncryptionReviewPreference(fixture, preference);
        await withEncryptionSettings(fixture, async toggle => {
            await toggle(false, { approve: false, inspectReview: summary => {
                expect(summary).toContain('settingsAccount.rotatedE2eeReenableUnavailable');
                expect(migrations).toEqual([]);
            } });
            expect(migrations).toEqual([]);
        });
    }, 'rotated');
});

it('turns encryption off with one Settings review when the action has waived approval', async () => {
    await withCurrentAccount(async fixture => {
        await setEncryptionReviewPreference(fixture, 'waived');
        await withEncryptionSettings(fixture, async toggle => {
            await toggle(false, { inspectReview: summary => {
                expect(summary).toContain('settingsAccount.rotatedE2eeReenableUnavailable');
                expect(migrations).toEqual([]);
            } });
            expect(migrations).toEqual([200]);
        });
    }, 'rotated');
});

it.each([
    ['agent', 'default'], ['agent', 'waived'], ['cli', 'default'], ['cli', 'waived'],
] as const)('shows the same Account encryption review when requested from %s with %s approval', async (surface, preference) => {
    await withCurrentAccount(async fixture => {
        await setEncryptionReviewPreference(fixture, preference);
        await withEncryptionSettings(fixture, async () => {
            const { scope } = fixture;
            const signal = new AbortController().signal;
            const receive = createUiClientActionReverseHandler({ ...scope, isCurrent: () => !signal.aborted });
            const reverse = createClientActionReverseDispatcher(() => ({
                hasConnectedClientRpcHandler: method => method === RPC_METHODS.UI_ACTION_EXECUTE,
                callConnectedClientRpc: async (_method, payload, options) => {
                    expect(options.principalAccountId).toBe(scope.accountId);
                    options.onIssued();
                    return { ok: true, result: await receive(JSON.parse(JSON.stringify(payload)), { signal }) };
                },
            }));
            const executor = createActionExecutor({ clientActionExecute: reverse });
            const approval = holdNativeConfirmation();
            const result = executor.execute('settings.invoke', { anchor: 'account.encryptionMode',
                input: { kind: 'account_encryption_mode_convert', toMode: 'plain' } },
            { surface, serverId: scope.serverId, runtimeAccountId: scope.accountId, actionRequestId: randomUUID(), signal,
                authority: surface === 'cli' ? 'present_user' : 'account_automation' });
            try {
                await expect(Promise.race([
                    result,
                    vi.waitFor(() => {
                        const review = vi.mocked(Modal.show).mock.calls.filter(([config]) => config.chrome?.testID === 'actions.confirmation-review.modal').at(-1);
                        expect(review?.[0].chrome?.subtitle).toContain('settingsAccount.rotatedE2eeReenableUnavailable');
                        return 'reviewed';
                    }, { timeout: 5000 }),
                ])).resolves.toBe('reviewed');
            } finally { approval.settle(false); }
            await expect(result).resolves.toMatchObject({ ok: false });
            expect(migrations).toEqual([]);
        });
    }, 'rotated');
});

it.each([
    ['ui', 'account_automation'], ['voice', 'account_automation'], ['rpc', 'account_automation'],
    ['ui', 'present_user'], ['voice', 'present_user'], ['rpc', 'present_user'],
    ['agent', 'present_user'], ['mcp', 'present_user'], ['cli', 'present_user'],
] as const)('enforces App review at the receiver for %s / %s', async (surface, authority) => {
    await withCurrentAccount(async fixture => {
        await withEncryptionSettings(fixture, async toggle => {
            const personAtCli = surface === 'cli';
            if (!personAtCli) await toggle(false);
            const expectedMigrations = personAtCli ? [] : [200];
            expect(migrations).toEqual(expectedMigrations);
            const { scope } = fixture;
            const credentials = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: scope.serverId });
            if (!credentials) throw new Error('Conversion did not retain the device credential');
            const readCurrentness = () => fetchAccountEncryptionCurrentness(credentials, { request: fixture.request });
            const before = await readCurrentness();
            expect(before.mode).toBe(personAtCli ? 'e2ee' : 'plain');
            const requestOffset = homeRequests.length;

            const signal = new AbortController().signal;
            const receive = createUiClientActionReverseHandler({ ...scope, isCurrent: () => !signal.aborted });
            const dispatch = createClientActionReverseDispatcher(() => ({
                hasConnectedClientRpcHandler: method => method === RPC_METHODS.UI_ACTION_EXECUTE,
                callConnectedClientRpc: async (_method, payload, options) => {
                    expect(options.principalAccountId).toBe(scope.accountId);
                    options.onIssued();
                    return { ok: true, result: await receive(JSON.parse(JSON.stringify(payload)), { signal }) };
                },
            }));
            const review = holdNativeConfirmation();
            review.settle(false);
            // The refusal cases select the current mode. The normal CLI control declines the real change.
            const outcome = await dispatch({
                actionId: 'settings.invoke',
                input: { anchor: 'account.encryptionMode', input: { kind: 'account_encryption_mode_convert', toMode: 'plain' } },
                context: { surface, authority, actionCaller: { kind: 'host' }, serverId: scope.serverId,
                    runtimeAccountId: scope.accountId, actionRequestId: randomUUID(), signal },
            });
            expect(migrations).toEqual(expectedMigrations);
            expect(homeRequests.slice(requestOffset).filter(row => row.startsWith('POST /v1/account/encryption/migrate ')
                || row.startsWith('PATCH /v1/account/encryption '))).toEqual([]);
            await expect(readCurrentness()).resolves.toEqual(before);
            expect(outcome).toMatchObject({ ok: false, errorCode: personAtCli ? 'approval_canceled' : 'admission_unavailable' });
            expect(review.presented).toEqual(personAtCli ? ['review'] : []);
        });
    });
});

it('settles an RPC proposal with one decision in the signed-in app', async () => {
    await withCurrentAccount(async fixture => {
        await withEncryptionSettings(fixture, async () => {
            const { scope } = fixture;
            const app = createDefaultActionExecutor();
            const proposal = await app.execute('approval.request.create', {
                actionId: 'settings.invoke',
                actionArgs: { anchor: 'account.encryptionMode', input: { kind: 'account_encryption_mode_convert', toMode: 'plain' } },
                summary: 'Review Account encryption mode',
                createdBy: { surface: 'system' },
            }, {
                surface: 'rpc', authority: 'account_automation', serverId: scope.serverId, actionRequestId: randomUUID(),
            });
            expect(proposal).toMatchObject({ ok: true, result: { artifactId: expect.any(String) } });
            const result = proposal.ok ? proposal.result : null;
            const artifactId = result && typeof result === 'object' && 'artifactId' in result ? result.artifactId : undefined;
            if (typeof artifactId !== 'string') throw new Error('The RPC proposal did not open a review');
            const inApp = { surface: 'ui', serverId: scope.serverId } as const;
            await expect(app.execute('approval.request.get', { artifactId }, inApp)).resolves.toMatchObject({
                ok: true, result: { request: { status: 'open', actionId: 'settings.invoke', requestedSurface: 'rpc' } },
            });
            expect(migrations).toEqual([]);

            const secondPrompt = holdNativeConfirmation();
            secondPrompt.settle(false);
            await expect(app.execute('approval.request.decide', { artifactId, decision: 'approve' }, inApp))
                .resolves.toMatchObject({ ok: true });
            expect(secondPrompt.presented).toEqual([]);
            expect(migrations).toEqual([200]);
            const credentials = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: scope.serverId });
            if (!credentials) throw new Error('Conversion did not retain the device credential');
            await expect(fetchAccountEncryptionCurrentness(credentials, { request: fixture.request }))
                .resolves.toMatchObject({ mode: 'plain' });
        });
    });
});

// Spoken answers are the product default: Voice confirms after its own read-back, without waiting for an answer.
it.each([
    ['spoken answers', { canApproveRequests: true }, []],
    ['a waived approval', { canApproveRequests: false }, ['voice']],
] as const)('only lets a press in the app turn encryption off when Voice has %s', async (_name, voice, waived) => {
    await withCurrentAccount(async fixture => {
        const { scope } = fixture;
        const context = await captureLazyActionAccountContext(scope.serverId, undefined, undefined, scope);
        try {
            await context.mutateRawSettings(raw => ({ ...raw, voiceSettingsV1: voice,
                ...(waived.length ? { actionsSettingsV1: { v: 1, actions: {}, approvalWaivedSurfaces: { 'settings.invoke': waived } } } : {}) }));
            expect((await context.readSettings()).voice).toMatchObject(voice);
        } finally { context.dispose(); }
        await withEncryptionSettings(fixture, async () => {
            setVoiceSessionSnapshot({ adapterId: 'local_conversation', sessionId: 'encryption-call',
                status: 'connected', mode: 'listening', canStop: true });
            const spoken: string[] = [];
            const decisionLedger = createVoiceSpokenDecisionLedger();
            const tools = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: scope.serverId, decisionLedger,
                playHostText: async ({ text }) => { spoken.push(text); return { status: 'completed' as const }; } });
            try {
                const response = JSON.parse(await tools.action_execute!({ actionId: 'settings.invoke', input: {
                    anchor: 'account.encryptionMode', input: { kind: 'account_encryption_mode_convert', toMode: 'plain' },
                } }, { serverId: scope.serverId, effectId: randomUUID(), turnOrigin: 'person', personTurnSeq: decisionLedger.beginPersonTurn() }));
                expect({ response, migrations }).toMatchObject({
                    response: { ok: true, result: { kind: 'approval_request_created', artifactId: expect.any(String) } }, migrations: [],
                });
                // The operation summary says nothing about the limitation, so Voice never reads it out as the question.
                expect(spoken.filter(text => text !== t('voiceSurface.approvalTapRequired'))).toEqual([]);
                const { artifactId } = response.result;
                const app = createDefaultActionExecutor();
                const inApp = { surface: 'ui', serverId: scope.serverId } as const;
                const decision = { artifactId, decision: 'approve' };
                // The person heard the whole question and says yes in their next turn. That is still not a press.
                decisionLedger.markReadoutBegun();
                const answer = JSON.parse(await tools.action_execute!({ actionId: 'approval.request.decide', input: decision },
                    { serverId: scope.serverId, effectId: randomUUID(), turnOrigin: 'person', personTurnSeq: decisionLedger.beginPersonTurn() }));
                expect({ answer, migrations }).toMatchObject({ answer: { ok: false, errorCode: 'present_user_required' }, migrations: [] });
                await expect(app.execute('approval.request.get', { artifactId }, inApp)).resolves.toMatchObject({ ok: true,
                    result: { request: { status: 'open', actionId: 'settings.invoke',
                        preview: { accountEncryptionNotice: ROTATED_E2EE_REENABLE_UNAVAILABLE } } } });

                for (const press of ['first', 'repeated']) {
                    expect({ press, outcome: await app.execute('approval.request.decide', decision, inApp), migrations })
                        .toMatchObject({ press, outcome: { ok: true }, migrations: [200] });
                }
            } finally { resetVoiceSessionStoreForTests(); }
        });
    }, 'rotated');
});

it('turns encryption on from Settings for an Account created Plain on a Home that defaults to Plain', async () => {
    await withCurrentAccount(async fixture => {
        await withEncryptionSettings(fixture, async toggle => {
            await toggle(true);
            expect(migrations).toEqual([200]);
            const converted = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: fixture.scope.serverId });
            if (!converted) throw new Error('Conversion did not retain the device credential');
            await expect(fetchAccountEncryptionCurrentness(converted, { request: fixture.request })).resolves.toMatchObject({
                mode: 'e2ee', signedXWingRecipient: expect.any(Object), accountScopedWriteV2At: expect.any(Number) });
        });
    }, 'plain-created');
});

it('turns encryption on, off and on again for an unencrypted Account with a saved Workflow of its own', async () => {
    await withCurrentAccount(async fixture => {
        const artifactId = randomUUID();
        const header = encodePlainArtifactStoredContent({ kind: WORKFLOW_DEFINITION_ARTIFACT_KIND_V1, title: 'Nightly check' });
        const body = encodePlainArtifactStoredContent({ body: '{}' });
        const created = await fixture.request('/v1/artifacts', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: artifactId, header, body, dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER }) });
        expect(created.status, await created.clone().text()).toBe(200);
        const readTag = async () => (await db.artifact.findUniqueOrThrow({ where: { id: artifactId }, select: { dataEncryptionKey: true } })).dataEncryptionKey[0];
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(true);
            expect(migrations, JSON.stringify(alert.mock.calls)).toEqual([200]);
            // The owner's own copy proves later that they saved this Workflow themselves.
            expect(await readTag()).toBe(ENCRYPTED_DATA_KEY_SELF_TAG);
            await toggle(false);
            expect(migrations, JSON.stringify(alert.mock.calls)).toEqual([200, 200]);
            const plain = await fixture.request(`/v1/artifacts/${artifactId}`);
            expect(await plain.json()).toMatchObject({ dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, header, body });
            await toggle(true);
            expect(migrations, JSON.stringify(alert.mock.calls)).toEqual([200, 200, 200]);
            expect(await readTag()).toBe(ENCRYPTED_DATA_KEY_SELF_TAG);
        });
    }, 'plain-created');
});

it('lets a Plain Account turn encryption on where turning it off is not allowed, says so first, and refuses the way back', async () => {
    const optOut = process.env.HAPPIER_FEATURE_ENCRYPTION__ALLOW_ACCOUNT_OPTOUT;
    process.env.HAPPIER_FEATURE_ENCRYPTION__ALLOW_ACCOUNT_OPTOUT = '0';
    deleteServerFeaturesSnapshot();
    try {
        await withCurrentAccount(async fixture => {
            const { accountId } = fixture.scope;
            const mode = async () => (await db.account.findUniqueOrThrow({ where: { id: accountId }, select: { encryptionMode: true } })).encryptionMode;
            await withEncryptionSettings(fixture, async (toggle, _alert, screen) => {
                await toggle(true, { inspectReview: summary => {
                    expect(summary).toContain('settingsAccount.encryptionStaysOnHere');
                    expect(migrations).toEqual([]);
                } });
                expect(migrations).toEqual([200]);
                expect(await mode()).toBe('e2ee');
                // The row says what happened until the person leaves; the next visit has no switch, as below.
                await vi.waitFor(() => expect(screen.findAllByTestId('settings-account-encryption-mode-switch')
                    .find(node => typeof node.props.onValueChange === 'function')?.props).toMatchObject({ value: true, disabled: true }));
                expect(screen.getTextContent()).toContain('settingsAccount.encryptionStaysOnHere');
            });
        }, 'plain-created');
        migrations.length = 0;
        await withCurrentAccount(async fixture => {
            const { accountId, serverId } = fixture.scope;
            await withEncryptionSettings(fixture, async (_toggle, _alert, screen) => {
                expect(screen.findAllByTestId('settings-account-encryption-mode-switch')).toHaveLength(0);
                const executor = createDefaultActionExecutor({ presentUserActionConfirmation: async () => true });
                expect(await executor.execute('settings.invoke', { anchor: 'account.encryptionMode',
                    input: { kind: 'account_encryption_mode_convert', toMode: 'plain' } },
                { serverId, surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } }))
                    .toMatchObject({ ok: true, result: { status: 'unavailable', reason: 'feature_disabled' } });
            });
            expect(migrations).toEqual([]);
            expect((await db.account.findUniqueOrThrow({ where: { id: accountId }, select: { encryptionMode: true } })).encryptionMode).toBe('e2ee');
        });
    } finally {
        if (optOut === undefined) delete process.env.HAPPIER_FEATURE_ENCRYPTION__ALLOW_ACCOUNT_OPTOUT;
        else process.env.HAPPIER_FEATURE_ENCRYPTION__ALLOW_ACCOUNT_OPTOUT = optOut;
        deleteServerFeaturesSnapshot();
    }
});

/** A readable Account and one computer its Home provides, with the page open. The Home's worker, which deletes it at the provider, is `settle`. */
async function withHomeComputer(run: (view: Readonly<{
    press: (question?: Readonly<{ approve?: boolean; inspectReview?: (summary: string | undefined, confirmLabel: unknown) => void }>) => Promise<{ work: Promise<void> }>;
    add: (name: string) => Promise<string>; turnOff: () => Promise<void>; screen: Awaited<ReturnType<typeof renderSettingsView>>;
    alert: MockInstance<typeof Modal.alertAsync>; confirm: MockInstance<typeof Modal.confirm>;
    row: (id?: string) => Promise<{ desired: string; allocation: string }>; settle: (ids?: readonly string[]) => Promise<void>; mode: () => Promise<string>;
}>) => Promise<void>) {
    await withCurrentAccount(async fixture => {
        const { accountId, serverId } = fixture.scope;
        const presetId = randomUUID();
        const provider = { pluginId: 'happier.machine.e2b', localId: 'e2b' };
        const chosen = { v: 1, name: 'Build box', funding: { kind: 'home', size: 'small' } };
        const stored = (v: object) => ({ contentEncryptionMode: 'plain', recipients: [], content: { t: 'plain', v } });
        // What the Home keeps of a computer it made: the provider it chose and the computer there.
        const launch = (name: string) => stored({ ...chosen, launch: { provider, schemaVersion: 1, name, choices: {} },
            nativeResult: { kind: 'bound', resource: { contributionRef: provider, schemaVersion: 1, value: { sandboxId: `sandbox-${name}` } } } });
        await db.managedMachinePreset.create({ data: { id: presetId, homeId, custodianAccountId: accountId, name: '', launch: stored(chosen) } });
        const add = async (name: string) => (await db.managedMachine.create({ data: { id: randomUUID(), homeId, custodianAccountId: accountId, presetId, presetRevision: 0, launch: launch(name),
            admittedActionRequestId: randomUUID(), admittedInput: { enrollmentAccountId: accountId }, allocation: 'bound', desired: 'start', desiredWhen: 'now',
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false } })).id;
        const first = await add('Build box');
        const row = (id = first) => db.managedMachine.findUniqueOrThrow({ where: { id }, select: { desired: true, allocation: true } });
        await withEncryptionSettings(fixture, (toggle, alert, screen) => run({ screen, alert, add,
            press: async question => {
                let work: Promise<void> | undefined;
                await toggle(true, { ...question, running: started => { work = started; } });
                return { work: work! };
            }, turnOff: () => toggle(false), confirm: vi.mocked(Modal.confirm), row,
            settle: async (ids = [first]) => {
                await db.managedMachine.updateMany({ where: { id: { in: [...ids] } }, data: { allocation: 'confirmed-absent' } });
                await act(async () => { publishHomeAccountChange(serverId, ids.map(id => `managed-machine:${id}`)); });
            },
            mode: async () => (await db.account.findUniqueOrThrow({ where: { id: accountId }, select: { encryptionMode: true } })).encryptionMode }));
    }, 'plain-created');
}

/** What was asked about computers beside the switch's own question. */
const askedAgain = (confirm: MockInstance<typeof Modal.confirm>) => confirm.mock.calls.filter(([title]) => title === 'settingsAccount.encryptionCloudDeleteTitle');

it('says in the one question which cloud computers go, and one yes deletes them and turns encryption on', async () => {
    await withHomeComputer(async ({ press, turnOff, screen, alert, confirm, row, settle, mode }) => {
        const { work } = await press({ inspectReview: (summary, confirmLabel) => {
            expect(summary).toContain('Build box');
            expect(summary).toContain('settingsAccount.encryptionCloudDeleteMessage');
            expect(confirmLabel).toBe('settingsAccount.encryptionCloudDeleteConfirm');
            expect(migrations).toEqual([]);
        } });
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('Build box'), { timeout: 15_000 });
        await vi.waitFor(async () => expect(await row()).toMatchObject({ desired: 'delete' }));
        expect(migrations).toEqual([400]);
        expect(await mode()).toBe('plain');
        await settle();
        await act(async () => { await work; });
        expect(migrations, JSON.stringify(alert.mock.calls)).toEqual([400, 200]);
        expect(await mode()).toBe('e2ee');
        expect(askedAgain(confirm)).toEqual([]);
        expect(screen.getTextContent()).not.toContain('Build box');
        // Back again: what this device sealed for itself opens again, and the computer that is gone is in nobody's way.
        await turnOff();
        expect(migrations, JSON.stringify(alert.mock.calls)).toEqual([400, 200, 200]);
        expect(await mode()).toBe('plain');
    });
});

const CLOUD_RUNS = { service: 'always_on', purpose: 'cloud_machine_wake' } as const;

/** A readable Account's own cloud presets, each with the key its "Allow cloud runs" names. */
async function addCloudPreset(accountId: string, name: string, resourceId: string) {
    const provider = { pluginId: 'happier.machine.e2b', localId: 'e2b' };
    const presetId = randomUUID();
    await db.managedMachinePreset.create({ data: { id: presetId, homeId, custodianAccountId: accountId, name: '',
        launch: { contentEncryptionMode: 'plain', recipients: [], content: { t: 'plain', v: { v: 1, name,
            hostedProviderSecretRef: { resourceId, resourceRevision: 1 }, launch: { provider, schemaVersion: 1, name, choices: {} } } } } } });
    return presetId;
}

it('says before turning encryption on that scheduled cloud runs stop, and afterwards which preset has to allow them again', async () => {
    await withCurrentAccount(async fixture => {
        const { scope } = fixture;
        const { accountId } = scope;
        const secret = await createSavedSecretResource({ scope, name: 'E2B key', kind: 'token', value: 'provider-key',
            accountGrants: [], teamGrants: [], groupGrants: [], hostedWorkerConsents: [CLOUD_RUNS] });
        const ref = secret.ok ? parseSavedSecretRefV1(secret.resourceRef) : null;
        if (ref?.kind !== 'shared_resource') throw new Error(`Key was not saved: ${JSON.stringify(secret)}`);
        const presetId = await addCloudPreset(accountId, 'Nightly box', ref.resourceId);
        await addCloudPreset(accountId, 'Forgotten box', randomUUID());
        const nextRunAt = new Date(Date.now() + 60 * 60_000);
        const automation = await db.automation.create({ data: { accountId, name: 'Nightly checks', enabled: true, targetType: null, templateVersion: 1,
            templateCiphertext: JSON.stringify({ ...createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Check' }),
                presetTarget: { homeId, presetId } }),
            triggers: { create: { kind: 'schedule', enabled: true, scheduleKind: 'interval', everyMs: 24 * 60 * 60_000, nextRunAt } } } });
        const mayStart = (requestId: string) => inTx(tx => issueHostedPresetControllerJobCapabilityInTx(tx, { homeId, presetId, requesterAccountId: accountId, requestId }));
        const allowed = async () => {
            const read = await readHostedWorkerSecretChoices(scope, CLOUD_RUNS);
            return read.ok ? read.choices.map(choice => choice.resourceId) : read;
        };
        await expect(mayStart(randomUUID())).resolves.toMatchObject({ presetId });
        expect(await allowed()).toEqual([ref.resourceId]);

        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(true, { inspectReview: summary => {
                expect(summary).toContain('settingsAccount.encryptionCloudRunsStop');
                expect(migrations).toEqual([]);
            } });
            expect(migrations, JSON.stringify(alert.mock.calls)).toEqual([200]);
            // What stopped: the Home can't read the key any more, and it refuses the schedule, which is still on.
            expect(await allowed()).toEqual([]);
            await runAutomationScheduleWorkerPass({ now: nextRunAt });
            expect(await db.automationTrigger.findFirstOrThrow({ where: { automationId: automation.id } })).toMatchObject({ enabled: true });
            const run = await db.automationRun.findFirstOrThrow({ where: { automationId: automation.id } });
            await expect(mayStart(run.id)).rejects.toMatchObject({ code: 'automation_rearm_required' });

            expect(alert).toHaveBeenCalledTimes(1);
            const [title, message, buttons] = alert.mock.calls[0]!;
            expect(title).toBe('common.success');
            expect(message).toBe(t('settingsAccount.encryptionCloudRunsStopped', { presets: 'Nightly box' }));
            const open = buttons?.find(button => button.text === 'machinePresets.openPreset');
            await act(async () => { open?.onPress?.(); });
            expect(getAccountSettingsRouteRouterMockRef().current.spies.push).toHaveBeenCalledWith(`/settings/machines/presets/${presetId}?serverId=${encodeURIComponent(scope.serverId)}`);
        });
    }, 'plain-created');
});

it('says nothing about cloud runs when no preset allows them now', async () => {
    await withCurrentAccount(async fixture => {
        await addCloudPreset(fixture.scope.accountId, 'Forgotten box', randomUUID());
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(true, { inspectReview: summary => { expect(summary).not.toContain('encryptionCloudRunsStop'); } });
            expect(migrations).toEqual([200]);
            expect(alert).not.toHaveBeenCalled();
        });
    }, 'plain-created');
});

it('leaves everything as it is when the person keeps their cloud computers', async () => {
    await withHomeComputer(async ({ press, confirm, row, mode }) => {
        const { work } = await press({ approve: false });
        await act(async () => { await work; });
        expect(askedAgain(confirm)).toEqual([]);
        expect(await row()).toMatchObject({ desired: 'start', allocation: 'bound' });
        expect(migrations).toEqual([]);
        expect(await mode()).toBe('plain');
    });
});

it('asks about a cloud computer that only appeared after the yes, and about no other', async () => {
    await withHomeComputer(async ({ press, add, confirm, row, settle, mode }) => {
        let late: Promise<string> | undefined;
        const { work } = await press({ inspectReview: () => { late = add('Docs box'); } });
        const id = await late!;
        await vi.waitFor(async () => expect(await row(id)).toMatchObject({ desired: 'delete' }), { timeout: 15_000 });
        await vi.waitFor(async () => expect(await row()).toMatchObject({ desired: 'delete' }));
        expect(askedAgain(confirm)).toHaveLength(1);
        expect(JSON.stringify(askedAgain(confirm))).toContain('Docs box');
        expect(JSON.stringify(askedAgain(confirm))).not.toContain('Build box');
        await settle();
        await settle([id]);
        await act(async () => { await work; });
        expect(await mode()).toBe('e2ee');
    });
});

it('asks as before, and then about the cloud computers, when they could not be read for the first question', async () => {
    await withHomeComputer(async ({ press, confirm, row, settle, mode }) => {
        refusedPath = '/v1/machines/managed/actions/list';
        const { work } = await press({ inspectReview: (summary, confirmLabel) => {
            expect(summary).not.toContain('settingsAccount.encryptionCloudDeleteMessage');
            expect(confirmLabel).toBe('settingsAccount.enableEncryptionConfirmTitle');
            refusedPath = undefined;
        } });
        await vi.waitFor(async () => expect(await row()).toMatchObject({ desired: 'delete' }), { timeout: 15_000 });
        expect(askedAgain(confirm)).toHaveLength(1);
        await settle();
        await act(async () => { await work; });
        expect(await mode()).toBe('e2ee');
    });
});

it('names the cloud computer that could not be deleted and leaves the Account readable', async () => {
    await withHomeComputer(async ({ press, screen, row, mode }) => {
        refusedPath = '/v1/machines/managed/controller/admit-control';
        const { work } = await press();
        await act(async () => { await work; });
        expect(screen.findByTestId('settings-account-encryption-cloud-problem')).toBeTruthy();
        expect(screen.getTextContent()).toContain('Build box');
        expect(await row()).toMatchObject({ desired: 'start' });
        expect(migrations).toEqual([400]);
        expect(await mode()).toBe('plain');
        // Pressing the switch again starts over with what is left.
        refusedPath = undefined;
        const again = await press();
        await vi.waitFor(async () => expect(await row()).toMatchObject({ desired: 'delete' }), { timeout: 15_000 });
        expect(screen.findByTestId('settings-account-encryption-cloud-problem')).toBeNull();
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('Build box'));
        await screen.unmount();
        await again.work;
    });
});

it('does not turn encryption on for a person who left the page before the cloud computers were gone', async () => {
    await withHomeComputer(async ({ press, screen, row, settle, mode }) => {
        const { work } = await press();
        await vi.waitFor(async () => expect(await row()).toMatchObject({ desired: 'delete' }), { timeout: 15_000 });
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('Build box'));
        await screen.unmount();
        await work;
        await settle();
        expect(migrations).toEqual([400]);
        expect(await mode()).toBe('plain');
    });
});

it('turns encryption on when the Account keeps a Workflow occurrence that was skipped', async () => {
    await withCurrentAccount(async fixture => {
        const { accountId } = fixture.scope;
        const automation = await db.automation.create({ data: { accountId, name: 'Push checks', enabled: true, targetType: null,
            workflowDefinitionId: 'builtin:keep-going', templateVersion: 1, templateCiphertext: JSON.stringify(
                createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Check the push' })) } });
        const triggerId = AutomationTriggerIdSchema.parse(randomUUID());
        const eventRef = { pluginId: 'happier.scm.github', localId: 'repository-pushed' };
        const sourceSelectorId = AutomationSourceSelectorIdV1Schema.parse(randomUUID());
        await db.automationTrigger.create({ data: { id: triggerId, automationId: automation.id, kind: 'pluginEvent', enabled: true,
            eventPluginId: eventRef.pluginId, eventLocalId: eventRef.localId, sourceSelectorId, sourceContractVersion: 1,
            observationTransport: 'checkpointedPull', definitionEnvelope: JSON.stringify(sealAutomationTriggerDefinitionStoredEnvelopeV1({
                mode: 'plain', binding: { v: 1, automationId: automation.id, triggerId, triggerRevision: 0,
                    triggerKind: 'pluginEvent', eventRef, sourceSelectorId },
                definition: { v: 1, sourceInstanceId: 'repo-one', sourceConfig: {}, displayLabel: 'Repo one', filter: null,
                    maximumObservationAgeMs: null } })) } });
        const now = new Date();
        const evidence = buildAutomationPluginEventOccurrenceEvidenceV1({ eventRef, sourceSelectorId,
            occurrenceId: randomUUID(), occurredAt: now.getTime(), payload: { branch: 'main' } });
        const skipped = await inTx(tx => admitAutomationRunTx({ tx, accountId, automationId: automation.id, now,
            triggerEvidenceEnvelope: JSON.stringify({ t: 'plain', v: evidence }), terminalSkippedReason: 'overlap_coalesced',
            cause: AutomationRunCauseSchema.parse({ kind: 'trigger', triggerId, triggerRevision: 0, triggerKind: 'pluginEvent',
                occurredAt: now.getTime(), occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId, evidence }),
                evidence: { eventRef, sourceSelectorId } }) }));
        if (skipped.kind !== 'admitted') throw new Error(`Fixture admission returned ${skipped.kind}`);
        const readRun = () => db.automationRun.findUniqueOrThrow({ where: { id: skipped.run.id }, select: { state: true,
            workflowCustodyState: true, executionInputEnvelope: true, workflowAcceptedSnapshotEnvelope: true, triggerEvidenceEnvelope: true } });
        const notStarted = { state: 'skipped', workflowCustodyState: 'settled', executionInputEnvelope: null,
            workflowAcceptedSnapshotEnvelope: null };
        expect(await readRun()).toMatchObject(notStarted);

        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(true);
            expect(migrations, JSON.stringify({ alerts: alert.mock.calls, requests: homeRequests.slice(-30) })).toEqual([200]);
            const converted = await readRun();
            expect(converted).toMatchObject(notStarted);
            const stored = JSON.parse(converted.triggerEvidenceEnvelope!);
            const { serverId } = fixture.scope;
            const credentials = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId });
            if (!credentials) throw new Error('Conversion did not retain the device credential');
            const context = await captureLazyActionAccountContext(serverId, undefined, undefined, fixture.scope);
            try {
                const { encryption } = await context.resolveAccountEncryption();
                const admitted = await resolveAccountScopedStorageContext(credentials, { request: fixture.request, encryption, serverId,
                    usage: 'fresh-authority' });
                if (admitted.mode !== 'e2ee') throw new Error('Expected an end-to-end encrypted Account');
                expect(openAccountScopedBlobCiphertext({ kind: 'automation_trigger_evidence', ciphertext: stored.c,
                    material: admitted.material })?.value).toEqual(evidence);
            } finally { context.dispose(); }
        });
    }, 'plain-created');
});

it('shows the re-enable limitation for a rotated Plain Account without prompting for recovery or offering reset', async () => {
    await withCurrentAccount(async fixture => {
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(false);
            expect(migrations).toEqual([200]);
            const downgraded = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: fixture.scope.serverId });
            if (!downgraded) throw new Error('Conversion did not retain the device credential');
            const plain = await fetchAccountEncryptionCurrentness(downgraded, { request: fixture.request });
            expect(plain.mode).toBe('plain');
            expect(plain.rotatedContentKeyFingerprint).toBeUndefined();
            const previousRequestCount = homeRequests.length;
            alert.mockClear();
            const recoveryOpened = vi.fn();
            await toggle(true, { closeRecovery: recoveryOpened });
            expect(recoveryOpened).not.toHaveBeenCalled();
            expect(alert).toHaveBeenCalledWith('common.error', 'settingsAccount.rotatedE2eeReenableUnavailable');
            expect(homeRequests.slice(previousRequestCount).filter(row => row.startsWith('PATCH /v1/account/encryption ')))
                .toEqual(['PATCH /v1/account/encryption 409']);
            expect(migrations).toEqual([200]);
            await expect(fetchAccountEncryptionCurrentness(downgraded, { request: fixture.request })).resolves.toMatchObject({ mode: 'plain' });
            // Start a new challenge with the portable Recovery Key, independent of the current client's token or cached data.
            if (!isLegacyAuthCredentials(fixture.credentials) || !fixture.credentials.recoveryLocator) {
                throw new Error('Expected the rotated Recovery Key');
            }
            const secret = decodeBase64(fixture.credentials.secret, 'base64url');
            try {
                const fresh = await authGetTokenAtEndpoint({ endpointUrl: homeUrl, serverId: homeId, serverIdentityId: homeId,
                    secret, locator: decodeBase64(fixture.credentials.recoveryLocator, 'base64url'), proofSuite: 'discover' });
                expect(await serverAuth.verifyToken(fresh.token)).toMatchObject({ userId: fixture.scope.accountId });
            } finally { secret.fill(0); }
        });
    }, 'rotated');
});

const accountPassword = 'correct horse battery staple';

/** Add a password as Settings does. Only the mailbox click is replaced, by the Home's own verified-address writer. */
async function enrollPassword({ scope, credentials, request }: CurrentAccount): Promise<string> {
    installPasswordKdfWorkerBoundary();
    const { serverId, accountId } = scope;
    const email = normalizeVerifiedEmail(`${accountId}@example.test`);
    const expectedAudience = resolveHomeKeyChallengeExpectedAudience({ kind: 'saved_profile', profileRef: serverId });
    if (!email || !expectedAudience || !isLegacyAuthCredentials(credentials)) throw new Error('Expected a Recovery Key on a saved Home');
    await inTx(tx => upsertVerifiedMailboxEvidenceInTx(tx, { accountId, email }));
    await enrollAccountPassword(request, await prepareE2eeAccountPasswordEnroll(request, {
        accountId, email: email.address, normalizedNativeEmail: email.normalizedEmail, newPassword: accountPassword, expectedAudience,
        secret: decodeBase64(credentials.secret, 'base64url'),
        ...(credentials.recoveryLocator ? { recoveryLocator: decodeBase64(credentials.recoveryLocator, 'base64url') } : {}),
    }));
    return email.normalizedEmail;
}

// 0.2 created such Accounts until February 2026: the Home knows the signing key, and no content key was ever stored.
it.each([false, true])('turns encryption on for a Plain Account whose content key was never stored, password %s', async password => {
    const prompt = vi.spyOn(Modal, 'prompt').mockResolvedValue(accountPassword);
    try {
        await withCurrentAccount(async fixture => {
            const { scope: { accountId }, request } = fixture;
            const stored = () => db.account.findUniqueOrThrow({ where: { id: accountId },
                select: { encryptionMode: true, contentPublicKey: true, contentPublicKeySig: true } });
            const { contentPublicKey } = await stored();
            await db.account.update({ where: { id: accountId }, data: { contentPublicKey: null, contentPublicKeySig: null } });
            if (password) {
                const email = normalizeVerifiedEmail(`${accountId}@example.test`)!;
                await inTx(tx => upsertVerifiedMailboxEvidenceInTx(tx, { accountId, email }));
                installPasswordKdfWorkerBoundary();
                await db.accountIdentity.create({ data: { accountId, provider: 'email', providerUserId: email.normalizedEmail } });
                await db.accountPasswordCredential.create({ data: { accountId, credential: await preparePlainAccountPasswordEnroll(request,
                    { normalizedNativeEmail: email.normalizedEmail, newPassword: accountPassword }) } });
            }
            await withEncryptionSettings(fixture, async (toggle, alert) => {
                await toggle(true);
                expect(migrations, JSON.stringify({ alerts: alert.mock.calls, requests: homeRequests.slice(-30) })).toEqual([200]);
            });
            expect(prompt).toHaveBeenCalledTimes(password ? 1 : 0);
            expect(contentPublicKey).not.toBeNull();
            expect(await stored()).toEqual({ encryptionMode: 'e2ee', contentPublicKey, contentPublicKeySig: expect.any(Uint8Array) });
        }, 'plain-created');
    } finally { prompt.mockRestore(); }
});

// The Home checks a password change against the Account's original signing key, which a rotated secret no longer derives.
it.each([
    { signIn: 'recovery', address: homeUrl },
    { signIn: 'rotated', address: homeUrl },
    { signIn: 'recovery', address: '' },
] as const)('turns encryption off for an Account with a password: $signIn at the address "$address"', async ({ signIn, address }) => {
    database.resetEnv({ HAPPIER_PUBLIC_SERVER_URL: address });
    const prompt = vi.spyOn(Modal, 'prompt').mockResolvedValue(accountPassword);
    try {
        await withCurrentAccount(async fixture => {
            const { scope, request } = fixture;
            const email = await enrollPassword(fixture);
            await withEncryptionSettings(fixture, async (toggle, alert) => {
                await toggle(false);
                expect(migrations, JSON.stringify({ alerts: alert.mock.calls, requests: homeRequests.slice(-30) })).toEqual([200]);
            });
            const downgraded = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: scope.serverId });
            if (!downgraded) throw new Error('Conversion did not retain the device credential');
            await expect(fetchAccountEncryptionCurrentness(downgraded, { request })).resolves.toMatchObject({ mode: 'plain' });
            const signedIn = await loginEmailPassword({ email, password: accountPassword, target: { endpointUrl: homeUrl,
                canonicalServerUrl: homeUrl, addressAnchorUrl: homeUrl, serverId: scope.serverId, serverIdentityId: homeId } });
            expect(await serverAuth.verifyToken(signedIn.token)).toMatchObject({ userId: scope.accountId });
        }, signIn);
    } finally { prompt.mockRestore(); database.resetEnv(); }
});

async function createPlainSession({ credentials, request }: CurrentAccount, name: string) {
    const fields = buildSessionMetadataEnvelopeCreateFields({ credentials: { token: credentials.token, encryption: null },
        accountEncryptionMode: 'plain', storedContentMode: 'plain', agentState: null, metadata: { name, path: `/workspace/${name}` },
        writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }) });
    const response = await request('/v1/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: name, encryptionMode: 'plain', dataEncryptionKey: null, ...fields }) });
    const body = await response.json();
    expect(response.status, JSON.stringify({ error: body.error, code: body.code })).toBe(200);
    return { id: V2SessionByIdResponseSchema.parse(body).session.id, path: `/workspace/${name}` };
}

/** A 0.2 schedule that writes to a Session, stored in the Account's own mode, with the Runs it already had on this version. */
async function createReleasedSessionSchedule(fixture: CurrentAccount, mode: 'plain' | 'e2ee', ranAs: readonly ('trigger' | 'manual')[]) {
    const { credentials, request, scope: { accountId } } = fixture;
    if (!isLegacyAuthCredentials(credentials)) throw new Error('The released schedule requires the fixture Recovery Key');
    const session = await (mode === 'e2ee' ? createLayoutOneSession : createPlainSession)(fixture, 'scheduled');
    const secret = decodeBase64(credentials.secret, 'base64url');
    const machineId = randomUUID();
    const machine = { host: 'scheduled-computer', platform: 'linux', happyCliVersion: 'test', homeDir: '/home/test', happyHomeDir: '/home/test/.happier' };
    await db.machine.create({ data: { id: machineId, accountId, installationId: randomUUID(), metadataVersion: 1,
        ...(mode === 'e2ee' ? { metadata: encodeBase64(encryptLegacy(machine, secret)) } : { metadata: encodePlainMachineStoredContent(machine),
            dataEncryptionKey: new Uint8Array(decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER)) }) } });
    await db.accessKey.create({ data: { accountId, machineId, sessionId: session.id, data: 'opaque-access' } });
    const payload = { directory: session.path, prompt: 'Scheduled message', agent: 'claude', existingSessionId: session.id };
    const template = JSON.stringify(mode === 'plain' ? { kind: 'happier_automation_template_plain_v1', existingSessionId: session.id, payload }
        : { kind: 'happier_automation_template_encrypted_v1', existingSessionId: session.id,
        payloadCiphertext: sealAccountScopedBlobCiphertext({ kind: 'automation_template_payload', material: { type: 'legacy', secret },
            writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), randomBytes: nacl.randomBytes,
            payload }) });
    const automation = await db.automation.create({ data: { accountId, name: 'Scheduled message', targetType: 'existing_session',
        templateVersion: 1, templateCiphertext: template, assignments: { create: { machineId } },
        triggers: { create: { id: randomUUID(), kind: 'schedule', scheduleKind: 'cron', scheduleExpr: '* * * * *' } } }, include: { triggers: true } });
    const triggerId = AutomationTriggerIdSchema.parse(automation.triggers[0]?.id);
    const { signedXWingRecipient } = await fetchAccountEncryptionCurrentness(credentials, { request });
    const acceptedSnapshot = await materializeWorkflowAcceptedSnapshotFixture({
        definition: { version: 1, inputs: [], defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
            blocks: [{ kind: 'step', id: 'message', document: { text: 'Scheduled message', references: [], attachments: [] }, input: [], result: { kind: 'text' } }] },
        context: { source: { kind: 'inline' }, inputs: {}, machineId, executionTarget: { kind: 'session' },
            workspaceTarget: { project: { machineId, directory: session.path, checkoutRootPath: session.path } },
            origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } } });
    const at = Date.now() - 60_000;
    const runs: string[] = [];
    const causes = [
        { kind: 'trigger' as const, triggerId, triggerRevision: 0, triggerKind: 'schedule' as const, occurredAt: at, evidence: { scheduledFor: at },
            occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId, evidence: { v: 1, kind: 'schedule', scheduledFor: at } }) },
        { kind: 'manual' as const, invokedAt: at },
    ];
    for (const cause of causes.filter(cause => ranAs.includes(cause.kind))) {
        const runId = randomUUID();
        const [rootId, stepId] = [randomUUID(), randomUUID()];
        const key = mode === 'plain' ? null : await createResourceDataKey({ credentials: {
            encryption: { type: 'legacy' as const, secret } }, mode, suite: 'self', purpose: 'workflow-run' });
        const sealing = key?.mode === 'e2ee' ? { mode: 'e2ee' as const, runDataKey: key.dataKey, randomBytes: nacl.randomBytes }
            : { mode: 'plain' as const };
        const accepted = sealWorkflowRunAcceptedEnvelopesV1({ ...sealing, accountId, runId, acceptedSnapshot });
        const checkpoint = encodeStoredText(serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({ ...sealing,
            binding: { v: 1, purpose: 'checkpoint', accountId, runId },
            checkpoint: { kind: 'happier.workflow-checkpoint.v1', rootRecordId: rootId, nextSequence: '2', frontier: { nextBlockOrdinal: 1, paused: false } } })));
        const invocation = (id: string, sequence: number, parentRecordId: string | null) => ({ id, sequence: BigInt(sequence), parentRecordId,
            memberOrdinal: 0n, attempt: 0n, contentRevision: 3n, lifecycle: 'completed' as const,
            contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ ...sealing,
                binding: { v: 1, purpose: 'invocation_progress', accountId, runId, recordId: id, sequence: String(sequence), parentRecordId, memberOrdinal: '0', attempt: '0' },
                progress: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: parentRecordId ? 'message' : '$root', scope: [] },
                    blockKind: parentRecordId ? 'step' : 'root', attempt: '0', logicalInvocationRecordId: id } })) });
        await db.automationRun.create({ data: { id: runId, accountId, linkedAccountId: accountId, automationId: automation.id, state: 'succeeded',
            scheduledAt: new Date(at), dueAt: new Date(at), finishedAt: new Date(), workflowCustodyState: 'settled', revision: 6,
            ...encodeAutomationRunCause(cause), claimedByMachineId: machineId,
            executionInputEnvelope: JSON.stringify({ kind: 'happier_automation_run_execution_input_v1', targetType: 'existing_session',
                templateVersion: 1, templateCiphertext: template,
                origin: cause.kind === 'manual' ? { kind: 'manual', invokedAt: at } : { kind: 'scheduled', scheduledFor: at } }),
            workflowAcceptedSnapshotEnvelope: accepted.acceptedEnvelope, workflowDisplaySummaryEnvelope: accepted.displayEnvelope,
            workflowHasCleanup: accepted.hasCleanup,
            workflowCheckpointEnvelope: checkpoint.value, workflowCheckpointEnvelopeBytes: checkpoint.bytes,
            workflowInvocations: { create: [invocation(rootId, 0, null), invocation(stepId, 1, rootId)] } } });
        if (key?.mode === 'e2ee' && signedXWingRecipient) await db.workflowRunDataKeyEnvelope.create({ data: { runId, recipientAccountId: accountId,
            recipientContentPublicKeyFingerprint: projectVerifiedOtherResourceRecipientV1(signedXWingRecipient.binding).bindingFingerprint,
            encryptedDataKey: new Uint8Array(decodeBase64(key.dataEncryptionKey)) } });
        runs.push(runId);
    }
    const readContent = async () => ({
        template: (await db.automation.findUniqueOrThrow({ where: { id: automation.id } })).templateCiphertext,
        snapshots: (await db.automationRun.findMany({ where: { id: { in: runs } } }))
            .map(run => JSON.parse(run.workflowAcceptedSnapshotEnvelope ?? 'null')?.t),
        runKeys: await db.workflowRunDataKeyEnvelope.count({ where: { runId: { in: runs } } }),
    });
    /** The next Run as the assigned computer gets it from the Home. */
    const startNextRun = async () => {
        const run = await runAutomationNow({ accountId, automationId: automation.id });
        if (!run) throw new Error('The schedule did not start a Run');
        const claimed = await claimAutomationRun({ accountId, machineId, leaseDurationMs: 30_000, scope: 'workflow',
            recipeFeaturePolicy: { workflowsEnabled: true } });
        const { state, errorCode } = await db.automationRun.findUniqueOrThrow({ where: { id: run.id } });
        if (claimed.run) await db.automationRun.update({ where: { id: claimed.run.id }, data: { state: 'succeeded', finishedAt: new Date() } });
        return { started: claimed.run?.id === run.id, state, errorCode };
    };
    return { sessionId: session.id, template, readContent, startNextRun };
}

it.each([
    { from: 'e2ee', ranAs: [], session: 'kept', password: false },
    { from: 'e2ee', ranAs: ['trigger'], session: 'kept', password: false },
    { from: 'e2ee', ranAs: ['trigger', 'manual'], session: 'kept', password: true },
    { from: 'e2ee', ranAs: ['trigger'], session: 'deleted', password: false },
    { from: 'e2ee', ranAs: [], session: 'archived', password: false },
    { from: 'plain', ranAs: [], session: 'kept', password: false },
    { from: 'plain', ranAs: ['trigger'], session: 'kept', password: false },
] as const)('switches encryption both ways with a 0.2 schedule for a Session: from $from, Runs $ranAs, Session $session, password $password', async ({ from, ranAs, session, password }) => {
    database.resetEnv({ HAPPIER_PUBLIC_SERVER_URL: '' });
    const prompt = vi.spyOn(Modal, 'prompt').mockResolvedValue(accountPassword);
    try {
        await withCurrentAccount(async fixture => {
            if (password) await enrollPassword(fixture);
            const schedule = await createReleasedSessionSchedule(fixture, from, ranAs);
            if (session === 'deleted') {
                expect((await fixture.request(`/v1/sessions/${schedule.sessionId}`, { method: 'DELETE' })).status).toBe(200);
            }
            if (session === 'archived') await db.session.update({ where: { id: schedule.sessionId }, data: { archivedAt: new Date() } });
            await withEncryptionSettings(fixture, async (toggle, alert) => {
                const directions = from === 'e2ee' ? ['plain', 'e2ee'] as const : ['e2ee', 'plain'] as const;
                for (const [index, mode] of directions.entries()) {
                    await toggle(mode === 'e2ee');
                    expect(migrations, JSON.stringify({ alerts: alert.mock.calls, requests: homeRequests.slice(-30) }))
                        .toEqual(directions.slice(0, index + 1).map(() => 200));
                    const content = await schedule.readContent();
                    expect(content).toMatchObject({ snapshots: ranAs.map(() => mode === 'e2ee' ? 'encrypted' : 'plain'),
                        runKeys: mode === 'e2ee' ? ranAs.length : 0 });
                    // An encrypted Session keeps its message encrypted in every Account mode.
                    if (from === 'e2ee') expect(content.template).toBe(schedule.template);
                    if (session !== 'kept') continue;
                    // On an unencrypted Account that message waits until the person saves the schedule again.
                    expect(await schedule.startNextRun()).toEqual(from === 'e2ee' && mode === 'plain'
                        ? { started: false, state: 'failed', errorCode: 'automation_rearm_required' }
                        : { started: true, state: 'claimed', errorCode: null });
                }
            });
        }, from === 'e2ee' ? 'recovery' : 'plain-created');
    } finally { prompt.mockRestore(); database.resetEnv(); }
});

it('presents the restore step and leaves storage encrypted when a data-key device has no content root', async () => {
    await withCurrentAccount(async fixture => {
        const { scope, credentials, request } = fixture;
        await expect(convertAccountEncryptionMode({ credentials, settingsScope: scope,
            profile: { connectedServicesV2: [], connectedAccountsV4: [], linkedProviders: [] },
            accountEncryptionMode: 'e2ee', toMode: 'plain', admitSettings: async () => {},
            persistCredentials: async () => { throw new Error('A refused transition cannot persist credentials'); },
        })).rejects.toMatchObject({ code: 're_link_required' });
        await withEncryptionSettings(fixture, async (toggle, alert) => {
            await toggle(false);
            expect(alert).toHaveBeenCalledWith('common.error', 'settingsAccount.secretKeyMissing');
            expect(migrations).toEqual([]);
            await expect(fetchAccountEncryptionCurrentness(credentials, { request })).resolves.toMatchObject({ mode: 'e2ee' });
        });
    }, 'data-key');
});
