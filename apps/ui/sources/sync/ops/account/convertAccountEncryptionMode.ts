import { projectAccountEncryptionIdentity } from '@happier-dev/sync-client';
import { resolveAccountScopedStorageContext } from '@/sync/encryption/accountStorageContext';
import { resolveScopedAccountEncryption } from '@/sync/encryption/scopedAccountEncryption';
import { AccountPqEnrollmentConflictError, requestAccountPqEnrollmentAtHome } from '@/auth/flows/enrollCreatedAccountPq';
import { authChallengeProofV3, readReportedHomeAddress } from '@/auth/flows/challenge';
import { KeyChallengeV2IssueResponseSchema } from '@happier-dev/protocol/auth/keyChallenge';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { createFirstAccountPqEnrollmentFromRecoverySecretV1, verifyAccountPqEnrollmentV1 } from '@happier-dev/protocol/crypto/accountPqEnrollment';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { resolveAccountScopedCryptoMaterialFromCredentials } from '@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials';
import { deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';
import { AccountRecipientKeyUnavailableError, projectVerifiedOtherResourceRecipientV1, summarizeResourceRecipientReadinessV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { AccountScopedContentRootRequiredError, admitAccountWritePolicy, type AccountScopedCryptoMaterial } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { ConnectedServiceIdSchema } from '@happier-dev/protocol/connect/connected-service-schemas';
import { z } from 'zod/mini';
import { Modal } from '@/modal';
import { t } from '@/text';
import { sync } from '@/sync/sync';
import { storage } from '@/sync/domains/state/storage';
import { getMachineDisplayName, readMachineName } from '@/utils/sessions/machineDisplayNames';
import { HappyError } from '@/utils/errors/errors';
import { holdsAccountE2eeMaterial, isLegacyAuthCredentials, isTokenOnlyAuthCredentials, withAccountE2eeCustody } from '@/auth/storage/tokenStorage';
import { sealAccountEncryptionOffStatementV1 } from '@happier-dev/protocol/account/encryptionOffStatementV1';
import { fetchAccountEncryptionCurrentness } from '@/sync/api/account/apiAccountEncryptionMode';
import { migrateAccountEncryptionMode } from '@/sync/api/account/apiAccountEncryptionMigrate';
import { buildAccountEncryptionMigrateToPlainRequest } from '@/sync/ops/account/buildAccountEncryptionMigrateToPlainRequest';
import { getConnectedServiceCredentialSealed } from '@/sync/api/account/apiConnectedServicesV2';
import { buildAccountEncryptionMigrateToE2eeRequest } from '@/sync/ops/account/buildAccountEncryptionMigrateToE2eeRequest';
import { getConnectedServiceCredentialPlain } from '@/sync/api/account/apiConnectedServicesV3';
import { getQualifiedConnectedAccountConfigurationV4, getQualifiedConnectedAccountCredentialV4 } from '@/sync/api/account/apiQualifiedConnectedAccountsV4';
import { AccountEncryptionMigrateRequestSchema, AccountEncryptionMigrateSettingsHistoryInventoryPageSchema,
    createAccountEncryptionMigrateRequestBindingDigestV1, type AccountEncryptionMigrateRequest } from '@happier-dev/protocol/account/encryptionMigrate';
import { accountEncryptionSettingsHistoryUnavailable, type AccountEncryptionSettingsHistoryMigrationCandidate } from './buildAccountEncryptionSettingsHistoryDirective';
import { createEncryptionFromAuthCredentials } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { fetchLiveOwnedMachineRows } from '@/sync/engine/machines/syncMachines';
import { fetchAccountEncryptionMigrationKvInventory } from '@/sync/ops/account/fetchAccountEncryptionMigrationKvInventory';
import { createArtifactAccessApi, fetchArtifactBlob, stageArtifactBlobAccountEncryptionConversion, cancelArtifactBlobAccountEncryptionConversion } from '@/sync/api/artifacts/apiArtifacts';
import { readStepSessionOwnerFactsForPlain } from '@/sync/api/session/claimWorkflowStepSession';
import { createServerFetchAtEndpoint } from '@/sync/http/client';
import { readTaskSharesOfInventory } from '@/sync/ops/account/buildAccountEncryptionTodosDirective';
import { AccountEncryptionMachineKeyUnavailableError, buildAccountEncryptionMigrationStorageDirectives } from '@/sync/ops/account/buildAccountEncryptionMigrationStorageDirectives';
import { fetchAccountEncryptionMigrationSessionInventory } from '@/sync/ops/account/fetchAccountEncryptionMigrationSessionInventory';
import { fetchAccountEncryptionMigrationArtifactInventory } from '@/sync/ops/account/fetchAccountEncryptionMigrationArtifactInventory';
import { fetchAccountEncryptionMigrationDiscussionInventory, readDiscussionSharesOfInventory } from '@/sync/ops/account/buildAccountEncryptionDiscussionsDirective';
import { fetchAccountEncryptionMigrationAutomationsInventory } from '@/sync/ops/account/fetchAccountEncryptionMigrationAutomationsInventory';
import { fetchAccountEncryptionMigrationPrivateLabelInventory } from '@/sync/ops/account/fetchAccountEncryptionMigrationPrivateLabelInventory';
import { fetchAccountEncryptionMigrationManagedMachinePresetsInventory } from '@/sync/ops/account/fetchAccountEncryptionMigrationManagedMachinePresetsInventory';
import { fetchReviewCommentAccountEncryptionMigrationInventory } from '@/sync/domains/reviews/comments/accountEncryptionMigrationApi';
import { fetchSessionOrganizationAccountEncryptionMigrationInventory } from '@/sync/ops/account/fetchSessionOrganizationAccountEncryptionMigrationInventory';
import { accountEncryptionRestoreRequired, isAccountKeyRegistered, prepareAccountEncryptionMigrateToE2eeKey } from '@/sync/ops/account/prepareAccountEncryptionMigrateToE2eeKey';
import { openAccountEncryptionFirstKeyExternalAuthUrl, requestAccountEncryptionFirstKeyPasswordProof, retryPendingAccountEncryptionFirstKeyExternalAuth, resumeAccountEncryptionFirstKeyExternalAuth, startAccountEncryptionFirstKeyExternalAuth, shouldRetainAccountEncryptionMigrationArtifactUploads } from '@/sync/ops/account/accountEncryptionFirstKeyExternalAuth';
import { ensureSessionDraftRepositoryHydrated, listNewSessionDraftEncryptionMigrationCandidates } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import { fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates } from '@/sync/ops/account/fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates';
import { fetchAccountEncryptionProjectTrustMigrationCandidates } from '@/sync/ops/account/fetchAccountEncryptionProjectTrustMigrationCandidates';
import { runAccountEncryptionModeMigration } from '@/sync/ops/account/runAccountEncryptionModeMigration';
import { fetchAccountEncryptionSessionFollowRulesMigrationCandidates } from '@/sync/ops/account/fetchAccountEncryptionSessionFollowRulesMigrationCandidates';
import { fetchAccountEncryptionAuthoringMemoryMigrationCandidates } from '@/sync/ops/account/fetchAccountEncryptionAuthoringMemoryMigrationCandidates';
import { fetchAccountEncryptionProjectRowsMigrationCandidates } from '@/sync/ops/account/fetchAccountEncryptionProjectRowsMigrationCandidates';
import { readProfileCatalog } from '@/sync/api/account/apiProfileCatalog';
import { readPromptLibraryCatalogProjection } from '@/sync/api/account/apiPromptLibraryCatalog';
import { readProviderCatalog } from '@/sync/api/account/apiProviderCatalog';
import { fetchAccountEncryptionProviderConnectionsMigrationCandidate } from '@/sync/ops/account/fetchAccountEncryptionProviderConnectionsMigrationCandidate';
import { fetchAccountEncryptionAcpCatalogMigrationCandidate } from '@/sync/ops/account/fetchAccountEncryptionAcpCatalogMigrationCandidate';
import { fetchAccountEncryptionMcpServerCatalogMigrationCandidate } from '@/sync/ops/account/fetchAccountEncryptionMcpServerCatalogMigrationCandidate';
import { fetchAccountEncryptionConnectedAccountCatalogMigrationCandidates } from '@/sync/ops/account/fetchAccountEncryptionConnectedAccountCatalogMigrationCandidates';
import { fetchAccountEncryptionEntityCatalogMigrationCandidates } from '@/sync/ops/account/fetchAccountEncryptionEntityCatalogMigrationCandidates';
import { prepareAccountEncryptionModePasswordCredential } from '@/sync/api/auth/accountSecurity';
import { decodeBase64 } from '@/encryption/base64';
import { buildItemSharesKvKeyV1, emptyItemSharesV1, type ItemSharesV1 } from '@happier-dev/protocol/teams/itemShareRecordV1';
import { kvMutate } from '@/sync/api/account/apiKv';
import { encodeAccountStoredJsonContent } from '@/sync/encryption/accountStoredJsonContent';
import type { ServerFetch } from '@/sync/http/client';
import { presentAccountRecoveryKeyEntry } from '@/components/settings/account/presentAccountRecoveryKeyEntry';
import { captureAccountSettingsRequest } from '@/sync/api/account/accountSettingsRequest';
import { persistAccountE2eeMaterialCustody } from './accountE2eeMaterialCustody';
import { readAccountSettingsBaseline } from '@/sync/engine/settings/accountSettingsBaseline';
import { settingsParse } from '@/sync/domains/settings/settings';
import { resolveHomeKeyChallengeExpectedAudience } from '@/auth/flows/resolveHomeAuthenticationTarget';
import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import type { Profile } from '@/sync/domains/profiles/profile';
import type { AccountSettingsScope } from '@/sync/domains/settings/scope/accountSettingsScope';
import type { AuthContextType } from '@/auth/context/AuthContext';
import { fetchAccountSecurity } from '@/sync/api/auth/accountSecurity';
import { readSavedSecretCatalog } from '@/sync/api/account/apiSavedSecretCatalog';
import { readDiscussionAttachmentStoredContent, stageDiscussionAttachmentAccountEncryptionConversion,
    cancelDiscussionAttachmentAccountEncryptionConversion } from '@/sync/api/discussions/discussionAttachmentTransport';

class AccountEncryptionScopeChangedError extends Error {
    constructor() {
        super('Account encryption scope changed');
        this.name = 'AccountEncryptionScopeChangedError';
    }
}

export class AccountEncryptionModeChangedError extends Error {
    constructor(readonly mode: 'plain' | 'e2ee') {
        super('Account encryption mode changed while preparing the migration');
        this.name = 'AccountEncryptionModeChangedError';
    }
}

async function createPlainAccountKvRow(key: string, content: unknown, credentials: AuthCredentials, request: ServerFetch) {
    const value = await encodeAccountStoredJsonContent({ mode: 'plain', value: content, encryption: null });
    const created = await kvMutate(credentials, [{ key, value, version: -1 }], { request, retry: 'none' });
    const row = created.success ? created.results.find(result => result.key === key) : undefined;
    if (!row) throw new Error('Account migration could not create the record of shared items');
    return { key, value, version: row.version };
}

const AccountEncryptionModeSchema = z.enum(['plain', 'e2ee']);
/** The `settings.invoke` value of a completed conversion. */
export const AccountEncryptionModeConversionResultSchema = z.object({
    mode: AccountEncryptionModeSchema,
    sharedReadersAwaitingEncryption: z.optional(z.literal(true)),
});
/** The `settings.invoke` value of an unavailable conversion; `mode` is set when the Account mode moved underneath it. */
export const AccountEncryptionModeConversionFailureSchema = z.object({
    message: z.optional(z.string()),
    mode: z.optional(AccountEncryptionModeSchema),
    status: z.optional(z.number()),
});

/** Plain currentness omits a rotated recipient; the Home's retained proof refusal names it before a person is asked for a different key. */
function readRetainedRecipient(request: ServerFetch, signal?: AbortSignal) {
    return requestAccountPqEnrollmentAtHome(
        async (path, init, consume) => consume(await request(path, init, { retry: 'none' })),
        { operation: 'prepare_pq_enrollment' }, signal,
    ).catch((error: unknown) => {
        if (error instanceof AccountPqEnrollmentConflictError) {
            throw new HappyError(t('settingsAccount.rotatedE2eeReenableUnavailable'), false, { code: error.code, status: 409 });
        }
        throw error;
    });
}

/**
 * Turning encryption on needs the Account's key. A sign-in that holds none, on an Account that has one, can't keep it on the
 * device either: only restoring the Account brings it. That is said before the person is asked anything about the switch.
 */
export async function refuseEncryptionWithoutAccountKey({ credentials, currentness, request, signal }: Readonly<{
    credentials: AuthCredentials;
    currentness: Pick<Awaited<ReturnType<typeof fetchAccountEncryptionCurrentness>>, 'mode' | 'signingKeyFingerprint' | 'contentKeyFingerprint'>;
    request: ServerFetch;
    signal?: AbortSignal;
}>): Promise<void> {
    const { mode, signingKeyFingerprint, contentKeyFingerprint } = currentness;
    if (mode !== 'plain') return;
    const registered = isAccountKeyRegistered(signingKeyFingerprint);
    if (registered ? !isTokenOnlyAuthCredentials(credentials) : contentKeyFingerprint === null) return;
    if (registered) await readRetainedRecipient(request, signal);
    throw accountEncryptionRestoreRequired();
}

/** One whole-Account conversion owner shared by Settings and Agent Actions. */
export async function convertAccountEncryptionMode(params: Readonly<{
    credentials: AuthCredentials;
    profile: Pick<Profile, 'connectedServicesV2' | 'connectedAccountsV4' | 'linkedProviders'>;
    settingsScope: AccountSettingsScope;
    accountEncryptionMode: 'plain' | 'e2ee';
    toMode: 'plain' | 'e2ee';
    admitSettings: () => Promise<Readonly<{ sessionDraftSyncEnabled: boolean }>>;
    persistCredentials: AuthContextType['loginWithCredentials'];
    signal?: AbortSignal;
}>): Promise<Readonly<z.infer<typeof AccountEncryptionModeConversionResultSchema>> | 'interaction_opened' | null> {
    const { credentials, profile, settingsScope, accountEncryptionMode } = params;
    const nextMode = params.toMode;
    let temporaryRecoverySecret: Uint8Array | undefined;
    let targetMaterial: AccountScopedCryptoMaterial | undefined;
    let capturedRequest: Awaited<ReturnType<typeof captureAccountSettingsRequest>> = null;
    const stagedArtifactUploads: string[] = [];
    const stagedDiscussionUploads: string[] = [];
    let retainStagedArtifactUploads = false;
    let firstKeyArtifactCustody: Parameters<typeof shouldRetainAccountEncryptionMigrationArtifactUploads>[0]['firstKey'];
    let cancelStagedArtifactUploads: (() => Promise<void>) | null = null;
    try {
        capturedRequest = await captureAccountSettingsRequest({
            credentials,
            settingsScope,
            signal: params.signal,
        });
        if (!capturedRequest) return null;
        const homeScope = capturedRequest.scope;
        const accountId = homeScope.accountId;
        const requireCurrentScope = (): void => {
            if (!capturedRequest?.isCurrent()) {
                throw new AccountEncryptionScopeChangedError();
            }
        };
        const homeRequest = capturedRequest.request;
        const target = capturedRequest.target;
        // Terminal cleanup remains bound to the old Home/Account even after its active scope retires.
        const cleanupRequest = createServerFetchAtEndpoint({ endpointUrl: target.serverUrl,
            serverId: target.serverId, credentials,
            ...(target.runtimeOrigin ? { runtimeOrigin: target.runtimeOrigin } : {}),
            ...(target.homeCarrier ? { homeCarrier: target.homeCarrier } : {}),
            ...(target.certificateEndpoint ? { certificateEndpoint: target.certificateEndpoint } : {}),
        });
        cancelStagedArtifactUploads = async () => {
            await Promise.allSettled([
                ...stagedArtifactUploads.map(uploadId => cancelArtifactBlobAccountEncryptionConversion(credentials, uploadId, { request: cleanupRequest })),
                ...stagedDiscussionUploads.map(uploadId => cancelDiscussionAttachmentAccountEncryptionConversion({ request: cleanupRequest, uploadId })),
            ]);
        };
        if (!capturedRequest.isCurrent()) return null;
        if (
            nextMode === 'e2ee'
            && isTokenOnlyAuthCredentials(
                credentials,
            )
        ) {
            const replayed =
                await retryPendingAccountEncryptionFirstKeyExternalAuth({
                    currentCredentials: credentials,
                    persistCredentials: params.persistCredentials,
                    target,
                    scopeGuard: capturedRequest,
                });
            if (replayed) {
                requireCurrentScope();
                return replayed;
            }
        }
        const currentness =
            await fetchAccountEncryptionCurrentness(
                credentials,
                { request: homeRequest },
            );
        if (!capturedRequest.isCurrent()) return null;
        requireCurrentScope();
        if (
            currentness.mode
            !== accountEncryptionMode
        ) {
            requireCurrentScope();
            throw new AccountEncryptionModeChangedError(currentness.mode);
        }
        if (currentness.mode === nextMode) {
            await params.admitSettings();
            requireCurrentScope();
            return { mode: currentness.mode };
        }
        const sourceIdentity = projectAccountEncryptionIdentity(currentness);
        if (currentness.mode === 'e2ee' && isTokenOnlyAuthCredentials(credentials)) throw new AccountScopedContentRootRequiredError();
        const sourceEncryption = currentness.mode === 'plain' ? null : await resolveScopedAccountEncryption({
            serverId: target.serverId, serverUrl: target.serverUrl, credentials, observedIdentity: sourceIdentity,
        });
        const sourceStorage = await resolveAccountScopedStorageContext(credentials, {
            encryption: sourceEncryption, request: homeRequest, serverId: target.serverId, usage: 'identity',
            readIdentity: async () => sourceIdentity,
        });
        requireCurrentScope();
        if (sourceStorage.mode === 'e2ee' && !sourceStorage.material.contentRoot) throw new AccountScopedContentRootRequiredError();
        const { sessionDraftSyncEnabled } = await params.admitSettings();
        requireCurrentScope();
        const connectedServiceProfiles = profile.connectedServicesV2.flatMap((svc) =>
            svc.profiles.map((p) => ({
                serviceId: ConnectedServiceIdSchema.parse(svc.serviceId),
                profileId: p.profileId,
            })),
        );
        const accountSecurity = await fetchAccountSecurity(homeRequest, params.signal);
        requireCurrentScope();
        let retainedRecipientPreparation: ReturnType<typeof readRetainedRecipient> | undefined;
        const prepareRetainedRecipient = () => retainedRecipientPreparation ??= readRetainedRecipient(homeRequest, params.signal);
        const prepareKey = async () => {
            const expectedSigningKeyFingerprint = currentness.signingKeyFingerprint;
            const expectedContentKeyFingerprint = currentness.contentKeyFingerprint;
            const keyParams = { credentials, expectedSigningKeyFingerprint, expectedContentKeyFingerprint };
            try {
                return await prepareAccountEncryptionMigrateToE2eeKey(keyParams);
            } catch (error) {
                if (!(error instanceof HappyError) || error.code !== 'restore_required'
                    || !isAccountKeyRegistered(expectedSigningKeyFingerprint)) throw error;
                requireCurrentScope();
                await prepareRetainedRecipient();
                requireCurrentScope();
                const entered = await presentAccountRecoveryKeyEntry(t('settingsAccount.enableEncryptionRecoveryKeyRequired'));
                try {
                    requireCurrentScope();
                    if (!entered || entered.locator) throw error;
                    return await prepareAccountEncryptionMigrateToE2eeKey({ ...keyParams, recoverySecret: entered.secret });
                } finally {
                    entered?.secret.fill(0);
                }
            }
        };
        if (nextMode === 'e2ee') await refuseEncryptionWithoutAccountKey({ credentials, currentness, request: homeRequest, signal: params.signal });
        requireCurrentScope();
        const preparedE2eeKey = nextMode === 'e2ee' ? await prepareKey() : null;
        temporaryRecoverySecret = preparedE2eeKey?.seed;
        requireCurrentScope();
        const transitionPassword = accountSecurity.password.status === 'enrolled'
            ? await Modal.prompt(
                t('settingsAccount.nativePassword.currentPassword'),
                t('settingsAccount.nativePassword.currentPasswordForEncryptionChange'),
                { inputType: 'secure-text' },
            )
            : null;
        requireCurrentScope();
        if (accountSecurity.password.status === 'enrolled' && transitionPassword === null) return null;
        const transitionCredentialRevision = accountSecurity.password.status === 'enrolled'
            ? accountSecurity.password.revision
            : null;
        const transitionChallengeAudience = accountSecurity.password.status === 'enrolled'
            ? resolveHomeKeyChallengeExpectedAudience({
                kind: 'saved_profile',
                profileRef: target.serverId,
            })
            : null;
        if (accountSecurity.password.status === 'enrolled' && transitionCredentialRevision === null) {
            throw new Error('Account password credential revision is unavailable');
        }
        if (accountSecurity.password.status === 'enrolled' && !transitionChallengeAudience) {
            throw new Error('Account password challenge audience is unavailable');
        }
        if (accountSecurity.password.status === 'enrolled' && !temporaryRecoverySecret) {
            if (isLegacyAuthCredentials(credentials)) {
                try {
                    temporaryRecoverySecret = decodeBase64(credentials.secret, 'base64url');
                } catch {
                    throw accountEncryptionRestoreRequired();
                }
            } else {
                if (!isAccountKeyRegistered(currentness.signingKeyFingerprint)) {
                    throw accountEncryptionRestoreRequired();
                }
                temporaryRecoverySecret = (await prepareKey()).seed;
            }
            if (temporaryRecoverySecret.length !== 32) throw accountEncryptionRestoreRequired();
            requireCurrentScope();
        }
        const transitionSecret = temporaryRecoverySecret ?? null;
        const targetE2eePasswordCredential = transitionPassword !== null && transitionSecret && nextMode === 'e2ee'
            ? await prepareAccountEncryptionModePasswordCredential(homeRequest, {
                fromMode: 'plain', toMode: 'e2ee', password: transitionPassword,
                accountId,
                expectedCredentialRevision: transitionCredentialRevision!,
                normalizedNativeEmail: accountSecurity.nativeEmail,
                secret: transitionSecret,
                expectedAudience: transitionChallengeAudience!,
                scope: capturedRequest,
            })
                : null;
        requireCurrentScope();
        const targetEncryption =
            nextMode === 'e2ee'
                ? await createEncryptionFromAuthCredentials(
                    preparedE2eeKey!
                        .credentials,
                )
                : null;
        requireCurrentScope();
        let recipientProof: Parameters<typeof buildAccountEncryptionMigrateToE2eeRequest>[0]['recipientProof'];
        const expectedAudience = preparedE2eeKey
            ? resolveHomeKeyChallengeExpectedAudience({ kind: 'saved_profile', profileRef: target.serverId })
            : null;
        if (preparedE2eeKey && !expectedAudience) throw new AccountRecipientKeyUnavailableError('update_required');
        if (preparedE2eeKey) {
            targetMaterial = resolveAccountScopedCryptoMaterialFromCredentials(preparedE2eeKey.credentials, true);
        }
        if (preparedE2eeKey?.requiresExternalAuthProof && expectedAudience) {
            const enrollment = await createFirstAccountPqEnrollmentFromRecoverySecretV1({
                homeId: expectedAudience.serverIdentityId, accountId,
                recoverySecret: preparedE2eeKey.seed, randomBytes: getRandomBytes,
            });
            requireCurrentScope();
            recipientProof = { targetAccountRecipient: enrollment };
        } else if (preparedE2eeKey && expectedAudience) {
            const response = await prepareRetainedRecipient();
            requireCurrentScope();
            if (response?.status === 'ready') {
                // A keyed Plain Account never enrolled: this conversion enrolls it, exactly as for a keyless one.
                // A Machine that predates enrollment has to update first; the Home refuses to admit it unnamed.
                if (response.predecessorInstallations.length !== 0) throw new AccountRecipientKeyUnavailableError('update_required');
                const enrollment = await createFirstAccountPqEnrollmentFromRecoverySecretV1({
                    homeId: expectedAudience.serverIdentityId, accountId,
                    recoverySecret: preparedE2eeKey.seed, randomBytes: getRandomBytes,
                });
                requireCurrentScope();
                recipientProof = { targetAccountRecipient: enrollment };
            } else if (response?.status !== 'enrolled') throw new AccountRecipientKeyUnavailableError('update_required');
            else {
                // prepareKey compared this locator to the independent Account currentness fingerprint.
                const ed25519Pk = encodeBase64(decodeBase64(preparedE2eeKey.keyProof.publicKey), 'base64url');
                const admitted = await verifyAccountPqEnrollmentV1(response.enrollment, { homeId: expectedAudience.serverIdentityId, accountId, ed25519Pk });
                if (!admitted) throw new AccountRecipientKeyUnavailableError('encryption_inconsistent');
                if (!targetMaterial?.contentRoot) throw new AccountRecipientKeyUnavailableError('update_required');
                const recipientPublicKey = encodeBase64(await deriveAccountXWingDraft11PublicKey(targetMaterial.contentRoot), 'base64url');
                requireCurrentScope();
                if (recipientPublicKey !== admitted.binding.xWingDraft11Pk) {
                    throw new AccountRecipientKeyUnavailableError('encryption_inconsistent');
                }
                recipientProof = {
                    targetAccountRecipient: admitted,
                    signContinuation: async operation => {
                        requireCurrentScope();
                        const response = await homeRequest('/v1/auth/challenge', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ expectedAccountId: accountId, continuation: operation }),
                            signal: params.signal,
                        }, { includeAuth: false, retry: 'none' });
                        if (!response.ok) throw new AccountRecipientKeyUnavailableError('update_required');
                        const challenge = KeyChallengeV2IssueResponseSchema.parse(await response.json());
                        requireCurrentScope();
                        const { signature } = await authChallengeProofV3(preparedE2eeKey.seed, {
                            proofSuite: 'ml-dsa-65', credentialKind: 'account', purpose: operation.kind,
                            challenge, expectedAudience, expectedAccountId: accountId,
                            readReportedAddress: () => readReportedHomeAddress(homeRequest),
                            continuation: { operation, credentialKind: 'account' },
                        });
                        requireCurrentScope();
                        return { proofSuite: 'ml-dsa-65', challengeId: challenge.challengeId,
                            signature: encodeBase64(signature, 'base64') };
                    },
                };
            }
        }
        let artifactShares: ItemSharesV1 | undefined;
        const sessionModes = new Map<string, Readonly<{ sessionId: string; encryptionMode: 'plain' | 'e2ee' }>>();
        const [
            machineRows,
            todoRows,
            storedWorkspaceRows,
            artifactRows,
            sessionRows,
            reviewCommentsInventory,
            sessionOrganizationInventory,
            automationsInventory,
            discussionsInventory,
            privateLabelsInventory,
            managedMachinePresetsInventory,
        ] = await Promise.all([
            fetchLiveOwnedMachineRows({
                credentials,
                daemonStateScope: 'full',
                request: homeRequest,
                fresh: true,
                accountId,
            }),
            fetchAccountEncryptionMigrationKvInventory({ namespace: 'todo', credentials, request: homeRequest, scope: capturedRequest }),
            fetchAccountEncryptionMigrationKvInventory({ namespace: 'workspace', credentials, request: homeRequest, scope: capturedRequest }),
            fetchAccountEncryptionMigrationArtifactInventory({ credentials, request: homeRequest,
                scope: capturedRequest, encryptionMode: currentness.mode, onShares: shares => { artifactShares = shares; } }),
            fetchAccountEncryptionMigrationSessionInventory({
                token: credentials.token,
                request: homeRequest,
                scope: capturedRequest,
                onSession: session => sessionModes.set(session.sessionId, session),
            }),
            fetchReviewCommentAccountEncryptionMigrationInventory({ request: homeRequest }),
            fetchSessionOrganizationAccountEncryptionMigrationInventory({ request: homeRequest }),
            fetchAccountEncryptionMigrationAutomationsInventory({ request: homeRequest }),
            fetchAccountEncryptionMigrationDiscussionInventory({ request: homeRequest, token: credentials.token, scope: capturedRequest }),
            fetchAccountEncryptionMigrationPrivateLabelInventory({ request: homeRequest, scope: capturedRequest }),
            fetchAccountEncryptionMigrationManagedMachinePresetsInventory({ request: homeRequest, scope: capturedRequest }),
        ]);
        requireCurrentScope();
        // The conversion replaces rows that exist, so an Account that never had this record gets an empty one first.
        const workspaceRows = [...storedWorkspaceRows];
        for (const record of nextMode === 'e2ee' ? [artifactShares, readTaskSharesOfInventory(accountId, todoRows), readDiscussionSharesOfInventory(discussionsInventory)] : []) {
            const key = record && buildItemSharesKvKeyV1(record.itemKind);
            if (!key || workspaceRows.some(row => row.key === key)) continue;
            workspaceRows.push(await createPlainAccountKvRow(key, emptyItemSharesV1(record.itemKind), credentials, homeRequest));
            requireCurrentScope();
        }
        // The owner's Saved Secret materials: the migration reseals the ones it
        // owns with no grants. A Home without the resource route has none.
        const savedSecretCatalog = await readSavedSecretCatalog(capturedRequest.scope, params.signal);
        requireCurrentScope();
        if (!savedSecretCatalog.ok && savedSecretCatalog.failure.kind !== 'unsupported') {
            throw new Error('Saved Secret migration census is unavailable');
        }
        const automations = automationsInventory.templates.map(row => ({
            id: row.automationId, templateVersion: row.expectedTemplateVersion,
            templateCiphertext: row.templateCiphertext,
        }));
        const targetWritePolicy = admitAccountWritePolicy({
            mode: nextMode, accountScopedWriteV2At: currentness.accountScopedWriteV2At ?? null,
        });
        let sharedReadersAwaitingEncryption = false;
        const storageDirectives =
            await buildAccountEncryptionMigrationStorageDirectives({
                sourceAccountCurrentness: currentness,
                sourceStorage,
                fromMode:
                    currentness.mode,
                toMode: nextMode,
                sourceEncryption:
                    nextMode === 'plain'
                        ? sourceEncryption
                        : null,
                targetEncryption,
                targetWritePolicy,
                ...(recipientProof ? {
                    targetAccountRecipient: projectVerifiedOtherResourceRecipientV1(recipientProof.targetAccountRecipient.binding),
                    targetRecipientHomeId: recipientProof.targetAccountRecipient.binding.homeId,
                } : {}),
                machines: machineRows,
                todos: todoRows,
                workspace: workspaceRows,
                artifacts: artifactRows,
                artifactShares,
                discussionsInventory,
                reportSharedRecipients: recipients => {
                    sharedReadersAwaitingEncryption ||= Object.values(
                        summarizeResourceRecipientReadinessV1('e2ee', recipients).unavailableCounts,
                    ).some(count => count > 0);
                },
                readDiscussionAttachment: (discussionId, messageId, blobId) => readDiscussionAttachmentStoredContent({
                    request: homeRequest, discussionId, messageId, blobId,
                }, params.signal),
                stageDiscussionAttachment: async (discussionId, messageId, blobId, content) => {
                    requireCurrentScope();
                    const staged = await stageDiscussionAttachmentAccountEncryptionConversion({
                        request: homeRequest, discussionId, messageId, blobId, content,
                    }, params.signal);
                    stagedDiscussionUploads.push(staged.uploadId);
                    requireCurrentScope();
                    return staged;
                },
                readArtifactRecipients: createArtifactAccessApi(credentials, { request: homeRequest }).readRecipients,
                ...(sourceEncryption ? { openStepSessionOwnerMetadata: row => readStepSessionOwnerFactsForPlain({
                    scope: homeScope, credentials, encryption: sourceEncryption, request: homeRequest,
                    check: requireCurrentScope, signal: params.signal, sessionId: row.id, row,
                }) } : {}),
                readArtifactBlob: (artifactId, blobId) => fetchArtifactBlob(credentials, artifactId, blobId, currentness.mode, { request: homeRequest }),
                savedSecretResources: savedSecretCatalog.ok ? savedSecretCatalog.resources : undefined,
                stageArtifactBlob: async (artifactId, blobId, content) => {
                    requireCurrentScope();
                    const staged = await stageArtifactBlobAccountEncryptionConversion(credentials, artifactId, blobId, content, { request: homeRequest });
                    stagedArtifactUploads.push(staged.uploadId);
                    requireCurrentScope();
                    return staged;
                },
                sessions: sessionRows,
                reviewCommentsInventory,
                sessionOrganizationInventory,
                automationsInventory,
                privateLabels: privateLabelsInventory,
                managedMachinePresetsInventory,
                resolveSession: async sessionId => sessionModes.get(sessionId) ?? null,
                sessionSourceCredentials:
                    credentials,
                sessionTargetCredentials:
                    preparedE2eeKey
                        ?.credentials
                    ?? null,
                scope: capturedRequest,
            });
        const sessionDraftScope = sessionDraftSyncEnabled
            ? settingsScope
            : null;
        // The Home may hold newer revisions, for instance right after this device's last change.
        if (sessionDraftScope) {
            await ensureSessionDraftRepositoryHydrated(sessionDraftScope, { addressKind: 'newSession', isCurrent: capturedRequest.isCurrent });
            requireCurrentScope();
        }
        const sessionDrafts = sessionDraftScope
            ? listNewSessionDraftEncryptionMigrationCandidates(
                sessionDraftScope,
            )
            : [];
        const [authoringMemory, sessionFollowRules, projectRows, workspaceExecutionConfig] = await Promise.all([
            fetchAccountEncryptionAuthoringMemoryMigrationCandidates({ storage: sourceStorage, request: homeRequest }),
            fetchAccountEncryptionSessionFollowRulesMigrationCandidates({
                storage: sourceStorage, request: homeRequest, assertCurrent: requireCurrentScope,
            }),
            fetchAccountEncryptionProjectRowsMigrationCandidates({ storage: sourceStorage, request: homeRequest }),
            fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates({ storage: sourceStorage, request: homeRequest }),
        ]);
        const profileRows = await readProfileCatalog(capturedRequest.scope);
        const promptLibraryProjection = await readPromptLibraryCatalogProjection(capturedRequest.scope);
        requireCurrentScope();
        if (promptLibraryProjection.catalog.status !== 'ready') {
            throw new Error('Prompt library migration census is unavailable');
        }
        const promptLibrary = promptLibraryProjection.catalog.rows;
        const acpCatalog = await fetchAccountEncryptionAcpCatalogMigrationCandidate({
            storage: sourceStorage, request: homeRequest, assertCurrent: requireCurrentScope,
        });
        const mcpServerCatalog = await fetchAccountEncryptionMcpServerCatalogMigrationCandidate({
            storage: sourceStorage, request: homeRequest, assertCurrent: requireCurrentScope,
        });
        const providerCatalog = await readProviderCatalog(capturedRequest.scope, undefined, requireCurrentScope);
        requireCurrentScope();
        if (providerCatalog.status !== 'ready') {
            throw new Error('Provider catalog migration census is unavailable');
        }
        const providerConnections = await fetchAccountEncryptionProviderConnectionsMigrationCandidate({
            storage: sourceStorage, request: homeRequest,
        });
        requireCurrentScope();
        const connectedCatalogs = await fetchAccountEncryptionConnectedAccountCatalogMigrationCandidates({
            storage: sourceStorage, request: homeRequest, assertCurrent: requireCurrentScope,
        });
        requireCurrentScope();
        const projectTrust = await fetchAccountEncryptionProjectTrustMigrationCandidates({ storage: sourceStorage, request: homeRequest });
        requireCurrentScope();
        const entityCatalogs = await fetchAccountEncryptionEntityCatalogMigrationCandidates({
            storage: sourceStorage, capturedRequest,
        });
        requireCurrentScope();
        // Catalog admission can atomically transfer retained roots and
        // advance Settings; capture its conversion revision only afterward.
        const settingsBaseline = await readAccountSettingsBaseline({
            credentials, encryption: sourceEncryption, accountMode: currentness.mode,
            request: homeRequest,
        });
        requireCurrentScope();
        const rawSettings = settingsBaseline.raw;
        const settings = settingsParse(rawSettings ?? {});
        const expectedSettingsVersion = settingsBaseline.version;
        const settingsHistory: AccountEncryptionSettingsHistoryMigrationCandidate[] = [];
        let beforeVersion: number | null = null;
        do {
            requireCurrentScope();
            const query = beforeVersion === null ? '' : `?beforeVersion=${beforeVersion}`;
            const response = await homeRequest(`/v1/account/encryption/migrate/settings-history/inventory${query}`,
                { method: 'GET' }, { includeAuth: true, retry: 'none' });
            requireCurrentScope();
            if (!response.ok) throw accountEncryptionSettingsHistoryUnavailable();
            const page = AccountEncryptionMigrateSettingsHistoryInventoryPageSchema.safeParse(await response.json().catch(() => null));
            requireCurrentScope();
            if (!page.success) throw accountEncryptionSettingsHistoryUnavailable();
            for (const row of page.data.items) {
                if (settingsHistory.length > 0 && row.version >= settingsHistory[settingsHistory.length - 1]!.version) {
                    throw accountEncryptionSettingsHistoryUnavailable();
                }
                settingsHistory.push(row);
            }
            if (page.data.nextBeforeVersion !== null && (page.data.items.at(-1)?.version !== page.data.nextBeforeVersion
                || (beforeVersion !== null && page.data.nextBeforeVersion >= beforeVersion))) {
                throw accountEncryptionSettingsHistoryUnavailable();
            }
            beforeVersion = page.data.nextBeforeVersion;
        } while (beforeVersion !== null);
        // Catalog admission can initialize rows and advance the Account cursor.
        // Capture that cursor after the census, before signing; source key
        // fingerprints stay bound to the material used to open the inventory.
        const { version: expectedAccountVersion } = await fetchAccountEncryptionCurrentness(credentials, { request: homeRequest });
        requireCurrentScope();
        let request: AccountEncryptionMigrateRequest = sourceStorage.mode === 'e2ee'
            ? await buildAccountEncryptionMigrateToPlainRequest({
                sourceStorage,
                expectedAccountVersion,
                expectedSigningKeyFingerprint:
                    currentness
                        .signingKeyFingerprint,
                expectedContentKeyFingerprint:
                    currentness
                        .contentKeyFingerprint,
                storageDirectives,
                expectedSettingsVersion,
                settings,
                rawSettings,
                settingsHistory,
                connectedServiceProfiles,
                qualifiedConnectedAccounts:
                    profile.connectedAccountsV4,
                automations,
                sessionDrafts,
                authoringMemory,
                sessionFollowRules,
                projectRows,
                workspaceExecutionConfig,
                profileRows,
                promptLibrary,
                acpCatalog,
                mcpServerCatalog,
                providerConnections,
                ...entityCatalogs,
                ...connectedCatalogs,
                projectTrust,
                fetchConnectedServiceCredentialSealed: async ({ serviceId, profileId }) =>
                    await getConnectedServiceCredentialSealed(credentials, { serviceId, profileId }, { request: homeRequest }),
                fetchQualifiedConnectedAccountCredential: async (ref) =>
                    await getQualifiedConnectedAccountCredentialV4(credentials, ref, { request: homeRequest }),
                fetchQualifiedConnectedAccountConfiguration: async (ref) =>
                    await getQualifiedConnectedAccountConfigurationV4(credentials, ref, { request: homeRequest }),
                decryptAutomationTemplateRaw: async (payloadCiphertext: string) =>
                    await sourceEncryption!.decryptAutomationTemplateRaw(payloadCiphertext),
                resolveSession: async sessionId => sessionModes.get(sessionId) ?? null,
            })
            : await buildAccountEncryptionMigrateToE2eeRequest({
                targetWritePolicy,
                targetMaterial: targetMaterial!,
                accountId,
                expectedAccountVersion,
                expectedSigningKeyFingerprint:
                    currentness
                        .signingKeyFingerprint,
                expectedContentKeyFingerprint:
                    currentness
                        .contentKeyFingerprint,
                storageDirectives,
                recipientProof,
                expectedSettingsVersion,
                settings,
                rawSettings,
                settingsHistory,
                connectedServiceProfiles,
                qualifiedConnectedAccounts:
                    profile.connectedAccountsV4,
                automations,
                sessionDrafts,
                authoringMemory,
                sessionFollowRules,
                projectRows,
                workspaceExecutionConfig,
                profileRows,
                promptLibrary,
                acpCatalog,
                mcpServerCatalog,
                providerConnections,
                ...entityCatalogs,
                ...connectedCatalogs,
                projectTrust,
                keyProof:
                    preparedE2eeKey!
                        .keyProof,
                ...(targetE2eePasswordCredential
                    ? { passwordCredential: targetE2eePasswordCredential }
                    : {}),
                fetchConnectedServiceCredentialPlain: async ({ serviceId, profileId }) =>
                    await getConnectedServiceCredentialPlain(credentials, { serviceId, profileId }, { request: homeRequest }),
                fetchQualifiedConnectedAccountCredential: async (ref) =>
                    await getQualifiedConnectedAccountCredentialV4(credentials, ref, { request: homeRequest }),
                fetchQualifiedConnectedAccountConfiguration: async (ref) =>
                    await getQualifiedConnectedAccountConfigurationV4(credentials, ref, { request: homeRequest }),
            });
        requireCurrentScope();
        // The person's own computers and other devices go on by this statement; the Home can't make one.
        const encryptionOffHomeId = nextMode === 'plain'
            ? resolveHomeKeyChallengeExpectedAudience({ kind: 'saved_profile', profileRef: target.serverId })?.serverIdentityId : undefined;
        const encryptionOffAtMs = encryptionOffHomeId && sourceStorage.mode === 'e2ee' && holdsAccountE2eeMaterial(credentials)
            ? Math.max(Date.now(), (credentials.encryptionOffAtMs ?? -1) + 1) : undefined;
        if (encryptionOffHomeId && encryptionOffAtMs !== undefined && sourceStorage.mode === 'e2ee') {
            request = AccountEncryptionMigrateRequestSchema.parse({ ...request, encryptionOffStatement: sealAccountEncryptionOffStatementV1({
                accountId, homeId: encryptionOffHomeId, offAtMs: encryptionOffAtMs, material: sourceStorage.material,
                writePolicy: sourceStorage.writePolicy, randomBytes: getRandomBytes,
            }) });
        }
        if (transitionPassword !== null && transitionSecret && nextMode === 'plain') {
            const passwordCredential = await prepareAccountEncryptionModePasswordCredential(homeRequest, {
                fromMode: 'e2ee', toMode: 'plain', password: transitionPassword,
                accountId,
                expectedCredentialRevision: transitionCredentialRevision!,
                normalizedNativeEmail: accountSecurity.nativeEmail,
                secret: transitionSecret,
                // After rotation the Account keeps its original signing key, which the current secret cannot derive.
                ...(isLegacyAuthCredentials(credentials) && credentials.recoveryLocator
                    ? { recoveryLocator: decodeBase64(credentials.recoveryLocator, 'base64url') }
                    : {}),
                expectedAudience: transitionChallengeAudience!,
                baseRequest: request,
                scope: capturedRequest,
            });
            requireCurrentScope();
            request = AccountEncryptionMigrateRequestSchema.parse({ ...request, passwordCredential });
        }
        // A retained-key Plain Account with a password proves the
        // current password for this exact request (L02-R22); the
        // keyless first-key journey below obtains the same proof.
        if (transitionPassword !== null && nextMode === 'e2ee'
            && !preparedE2eeKey!.requiresExternalAuthProof) {
            const externalAuthProof = await requestAccountEncryptionFirstKeyPasswordProof({
                request: homeRequest,
                token: credentials.token,
                password: transitionPassword,
                requestDigest: createAccountEncryptionMigrateRequestBindingDigestV1({
                    request,
                    accountId,
                    sourceMode: 'plain',
                }),
            });
            requireCurrentScope();
            request = AccountEncryptionMigrateRequestSchema.parse({ ...request, externalAuthProof });
        }

        const captured = capturedRequest;
        const targetCustody = nextMode === 'plain' ? 'historical' : 'active';
        const committedOffAtMs = nextMode === 'plain' ? encryptionOffAtMs : undefined;
        // This device's own committed transition reclassifies its material:
        // retained keys keep reading encrypted history on a plain Account, and
        // a retained-key re-enable makes them active again. A failed write
        // leaves the downgrade lock, whose in-place action reclassifies.
        const persistCustody = async () => {
            await persistAccountE2eeMaterialCustody({
                credentials,
                custody: targetCustody,
                ...(committedOffAtMs !== undefined ? { encryptionOffAtMs: committedOffAtMs } : {}),
                captured,
                persistCredentials: params.persistCredentials,
            });
        };
        const result =
            nextMode === 'e2ee'
            && preparedE2eeKey!
                .requiresExternalAuthProof
                ? await (async () => {
                    firstKeyArtifactCustody = { accountId, request, target };
                    const externalAuth =
                        await startAccountEncryptionFirstKeyExternalAuth({
                            accountId:
                                accountId,
                            currentCredentials:
                                credentials,
                            proposedCredentials:
                                preparedE2eeKey!
                                    .credentials,
                            request,
                            linkedProviderIds:
                                (
                                    profile
                                        .linkedProviders
                                    ?? []
                                ).map(
                                    (
                                        provider,
                                    ) =>
                                        provider.id,
                                ),
                            returnTo:
                                '/settings/account/security',
                            ...(sharedReadersAwaitingEncryption ? { sharedReadersAwaitingEncryption: true } : {}),
                            target,
                            ...(transitionPassword !== null
                                ? { nativePassword: transitionPassword }
                                : {}),
                        });
                    if (
                        externalAuth.kind
                        === 'oauth'
                    ) {
                        requireCurrentScope();
                        await openAccountEncryptionFirstKeyExternalAuthUrl(
                            externalAuth.url,
                        );
                            return 'interaction_opened' as const;
                    }
                    const resumed =
                        await resumeAccountEncryptionFirstKeyExternalAuth({
                            provider: externalAuth.externalAuthProof.provider,
                            pending: externalAuth.externalAuthProof.pending,
                            currentCredentials: credentials,
                            persistCredentials: params.persistCredentials,
                            target,
                            scopeGuard: capturedRequest,
                        });
                    requireCurrentScope();
                    return resumed.migration;
                })()
                : await runAccountEncryptionModeMigration({
                    request,
                    migrate: async (migrationRequest) =>
                        await migrateAccountEncryptionMode(
                            credentials,
                            migrationRequest,
                            { request: (path, init, options) => homeRequest(path, init, {
                                ...options, onIssued: () => { retainStagedArtifactUploads = true; },
                            }), target },
                        ),
                    settleCommitted: persistCustody,
                    isCurrent: capturedRequest.isCurrent,
                    activateTargetMode: () => {
                        if (!capturedRequest?.isCurrent()) return;
                        const source = nextMode === 'e2ee' ? preparedE2eeKey!.credentials : credentials;
                        // Reads under the old custody would refuse the mode that was just committed.
                        const active = holdsAccountE2eeMaterial(source)
                            ? withAccountE2eeCustody(source, targetCustody, committedOffAtMs) : source;
                        sync.reconfigureAuthoringMemoryForAccountMode(active, nextMode);
                        sync.reconfigureSessionDraftRepositoryForAccountMode(active, nextMode);
                    },
                });

        if (result === 'interaction_opened') return result;
        if (!result) return null;
        return { mode: result.mode, ...(sharedReadersAwaitingEncryption ? { sharedReadersAwaitingEncryption: true } : {}) };

    } catch (error) {
        retainStagedArtifactUploads = await shouldRetainAccountEncryptionMigrationArtifactUploads({
            error, migrationIssued: retainStagedArtifactUploads, firstKey: firstKeyArtifactCustody,
        });
        if (!retainStagedArtifactUploads) await cancelStagedArtifactUploads?.();
        if (error instanceof AccountScopedContentRootRequiredError) {
            throw new HappyError(t('settingsAccount.secretKeyMissing'), false, { code: error.code, cause: error });
        }
        if (error instanceof AccountEncryptionMachineKeyUnavailableError && capturedRequest?.isCurrent()) {
            const machines = storage.getState().machineListByServerId[capturedRequest.scope.serverId];
            const machine = machines?.find(row => row.id === error.machineId);
            const name = machine && readMachineName(machine) ? getMachineDisplayName(machine, machines ?? undefined) : error.machineId;
            throw new HappyError(t('settingsAccount.encryptionMachineKeyUnavailable', { name }), false, {
                code: error.code,
                cause: error,
            });
        }
        throw error;
    } finally {
        temporaryRecoverySecret?.fill(0);
        targetMaterial?.contentRoot?.fill(0);
        if (targetMaterial?.type === 'legacy') targetMaterial.secret.fill(0);
        if (targetMaterial?.type === 'dataKey') targetMaterial.machineKey.fill(0);
        capturedRequest?.dispose();
    }
}
