import {
    ACCOUNT_RECOVERY_ROTATION_PATH_V1,
    AccountRecoveryRotationErrorResponseV1Schema,
    AccountRecoveryRotationResponseV1Schema,
    computeAccountRecoveryHistoryDigestV1,
    computeAccountRecoveryPasswordEnvelopeDigestV1,
    createAccountRecoveryRotationContinuationV1,
    createAccountRecoveryRotationPossessionSigningInputV1,
    type AccountRecoveryRotationErrorCodeV1,
    type AccountRecoveryRotationFactsV1,
    type AccountRecoveryRotationRequestV1,
} from '@happier-dev/protocol/auth/accountRecoveryRotation';
import { encodePasswordCredentialFieldV1, type PasswordEnvelopeKdfV1 } from '@happier-dev/protocol/auth/accountPasswordCredential';
import { openAccountRecoveryHistoryLegacySecretV1, openAccountRecoveryHistoryV1, sealAccountRecoveryHistoryV1 } from '@happier-dev/protocol/auth/recoveryHistoryV1';
import { formatRecoveryKey, parseRecoveryKey } from '@happier-dev/protocol/auth/recoveryKey';
import { deriveAccountMlDsa65PublicKey, signAccountMlDsa65 } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { deriveAccountContentRootV2, deriveAccountSigningSeedV2, deriveAccountXWingSeedV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import { authChallengeProofV3, deriveAccountSigningPublicKey, readReportedHomeAddress } from '@/auth/flows/challenge';
import { sealRotatedPasswordEnvelope } from '@/auth/password/passwordEnvelope';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { deriveLegacyAccountContentKey } from '@/sync/encryption/encryption';
import type { ServerFetch } from '@/sync/http/client';

export class AccountRecoveryRotationError extends Error {
    constructor(readonly code: AccountRecoveryRotationErrorCodeV1 | 'invalid_backup' | 'history_unavailable' | 'action_outcome_unknown') {
        super(code);
        this.name = 'AccountRecoveryRotationError';
    }
}

export async function prepareAccountRecoveryKeyRotation(input: Readonly<{
    request: ServerFetch;
    accountId: string;
    homeId: string;
    homeOrigin: string;
    currentBackup: string;
    password: Readonly<{ authKey: Uint8Array; wrappingKey: Uint8Array; kdf: PasswordEnvelopeKdfV1 }> | null;
}>): Promise<Readonly<{ backup: string; commit(): Promise<boolean> }>> {
    const mutate = async (data: AccountRecoveryRotationRequestV1) => {
        const response = await input.request(ACCOUNT_RECOVERY_ROTATION_PATH_V1, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        }, { retry: 'none' });
        if (!response.ok) {
            const error = AccountRecoveryRotationErrorResponseV1Schema.safeParse(await response.json().catch(() => null));
            if (error.success) throw new AccountRecoveryRotationError(error.data.error);
            throw new Error('account_recovery_rotation_failed');
        }
        return AccountRecoveryRotationResponseV1Schema.parse(await response.json());
    };
    const incumbent = parseRecoveryKey(input.currentBackup);
    if (!incumbent.ok) throw new AccountRecoveryRotationError('invalid_backup');
    const allocated: Uint8Array[] = [incumbent.bytes];
    const keep = (bytes: Uint8Array) => {
        allocated.push(bytes);
        return bytes;
    };
    try {
        const ready = await mutate({ operation: 'read' });
        const locator = incumbent.locator ?? deriveAccountSigningPublicKey(incumbent.bytes);
        if (ready.status !== 'ready' || ready.homeId !== input.homeId || ready.accountId !== input.accountId
            || ready.locator !== encodeBase64(locator, 'base64url')) {
            throw new AccountRecoveryRotationError('stale_binding');
        }
        if ((ready.passwordRevision === null) !== (input.password === null)) {
            throw new AccountRecoveryRotationError(input.password === null ? 'rotation_password_required' : 'credential_revision_conflict');
        }
        const outgoingSeed = keep(deriveAccountSigningSeedV2(incumbent.bytes));
        if (ready.mlDsa65Pk !== encodeBase64(await deriveAccountMlDsa65PublicKey(outgoingSeed), 'base64url')) {
            throw new AccountRecoveryRotationError('stale_binding');
        }
        const outgoingRoot = keep(deriveAccountContentRootV2(incumbent.bytes));
        const outgoingRecipient = await createXWingDraft11Recipient(keep(deriveAccountXWingSeedV1(outgoingRoot)));
        keep(outgoingRecipient.secretKey);
        if (ready.xWingDraft11Pk !== encodeBase64(outgoingRecipient.publicKey, 'base64url')) {
            throw new AccountRecoveryRotationError('stale_binding');
        }
        const scope = { homeId: input.homeId, accountId: input.accountId, locator };
        const historical = ready.historyCapsule ? decodeBase64(ready.historyCapsule, 'base64url') : null;
        const prior = historical && openAccountRecoveryHistoryV1({ scope, contentRoot: outgoingRoot, capsule: historical });
        if (prior) {
            keep(prior.legacyContentKey);
            prior.predecessorContentRoots.forEach(keep);
        }
        const legacySecretboxKey = historical
            ? openAccountRecoveryHistoryLegacySecretV1({ scope, recoverySecret: incumbent.bytes, capsule: historical })
            : incumbent.bytes;
        if (legacySecretboxKey) keep(legacySecretboxKey);
        if (historical && (!prior || !legacySecretboxKey)) throw new AccountRecoveryRotationError('history_unavailable');
        const legacyContentKey = prior?.legacyContentKey ?? keep(await deriveLegacyAccountContentKey(incumbent.bytes));
        if (!legacySecretboxKey) throw new AccountRecoveryRotationError('history_unavailable');
        const nextRecovery = keep(getRandomBytes(32));
        const nextRoot = keep(deriveAccountContentRootV2(nextRecovery));
        const nextSigningSeed = keep(deriveAccountSigningSeedV2(nextRecovery));
        const mlDsa65Pk = encodeBase64(await deriveAccountMlDsa65PublicKey(nextSigningSeed), 'base64url');
        const recipient = await createXWingDraft11Recipient(keep(deriveAccountXWingSeedV1(nextRoot)));
        keep(recipient.secretKey);
        const history = sealAccountRecoveryHistoryV1({
            scope, recoverySecret: nextRecovery,
            legacyContentKey, legacySecretboxKey,
            predecessorContentRoots: [...(prior?.predecessorContentRoots ?? []), outgoingRoot],
            randomBytes: getRandomBytes,
        });
        const passwordEnvelope = input.password && await sealRotatedPasswordEnvelope({
            homeId: scope.homeId, accountId: scope.accountId, locator, mlDsa65Pk,
            secret: nextRecovery, wrapKey: input.password.wrappingKey, kdf: input.password.kdf, nonce: getRandomBytes(12),
        });
        const facts: AccountRecoveryRotationFactsV1 = {
            v: 2, homeId: scope.homeId, accountId: scope.accountId, ed25519Pk: ready.locator,
            mlDsa65Pk, xWingDraft11Pk: encodeBase64(recipient.publicKey, 'base64url'),
            previousBindingDigest: ready.bindingDigest, historyDigest: computeAccountRecoveryHistoryDigestV1(history),
            expectedPasswordRevision: ready.passwordRevision,
            passwordEnvelopeDigest: passwordEnvelope ? computeAccountRecoveryPasswordEnvelopeDigestV1(passwordEnvelope) : null,
        };
        const issued = await mutate({
            operation: 'challenge',
            facts,
            ...(input.password ? { passwordAuthKey: encodePasswordCredentialFieldV1(input.password.authKey) } : {}),
        });
        if (issued.status !== 'challenge') throw new Error('account_recovery_rotation_failed');
        const operation = createAccountRecoveryRotationContinuationV1(facts);
        const { signature } = await authChallengeProofV3(incumbent.bytes, {
            proofSuite: 'ml-dsa-65', purpose: operation.kind, credentialKind: 'account', locator,
            challenge: issued.challenge, expectedAccountId: scope.accountId,
            expectedAudience: { origin: input.homeOrigin, serverIdentityId: input.homeId },
            readReportedAddress: () => readReportedHomeAddress(input.request),
            continuation: { operation, credentialKind: 'account' },
        });
        const payload = {
            operation: 'commit' as const, binding: facts, challengeId: issued.challenge.challengeId,
            signature: encodeBase64(signature, 'base64url'), historyCapsule: encodeBase64(history, 'base64url'),
            possessionSignature: encodeBase64(await signAccountMlDsa65(createAccountRecoveryRotationPossessionSigningInputV1(facts), nextSigningSeed, getRandomBytes), 'base64url'),
            passwordEnvelope,
        };
        return {
            backup: formatRecoveryKey(nextRecovery, locator),
            commit: async () => {
                try {
                    if ((await mutate(payload)).status === 'rotated') return true;
                } catch (error) {
                    if (error instanceof AccountRecoveryRotationError) throw error;
                }
                throw new AccountRecoveryRotationError('action_outcome_unknown');
            },
        };
    } finally {
        for (const secret of allocated) secret.fill(0);
    }
}
