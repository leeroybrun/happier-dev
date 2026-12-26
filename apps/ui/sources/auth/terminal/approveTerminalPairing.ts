import { deriveAccountMlDsa65PublicKey } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { computeAccountPqBindingDigest, type AccountPqCurrentBinding } from '@happier-dev/protocol/crypto/accountPqCurrentBinding';
import { deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';
import { requireAccountSealCurrentnessProofV1, requireOwnAccountSealRecipientV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { deriveAccountSigningSeedV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import {
    MachineInstallationPairingCandidateV1Schema,
    readVerifiedMachineInstallationPairingCandidateV1,
    sealMachineInstallationKeySelfBindingV1,
    signMachineInstallationBindingV1,
    type MachineInstallationBindingV1,
} from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { isLegacyAuthCredentials, readAccountE2eeCustody, type AuthCredentials } from '@/auth/storage/tokenStorage';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { parseToken } from '@/utils/auth/parseToken';
import { authApproveWithTransport, TerminalApprovalRefusal, type AdmittedTerminalAuthRequest, type AuthApproveOutcome, type AuthApproveResult } from '@/auth/flows/approve';
import type { HomeEnrollmentTransport } from '@/auth/enrollment/homeEnrollmentTransport';
import { fetchAccountEncryptionCurrentness } from '@/sync/api/account/apiAccountEncryptionMode';
import { isRuntimeFeatureEnabled } from '@/sync/domains/features/featureDecisionInputs';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';
import { decodeBase64, encodeBase64 } from '@/encryption/base64';
import { resolveTerminalProvisioningMaterial } from './resolveProvisioningMaterial';
import { buildTerminalProvisioningV3Response } from './terminalProvisioning';

/** Pairing disclosure and issuance read the persisted mode from the exact target Home. */
export async function resolveTerminalPairingCurrentness(params: Readonly<{
    target: HomeEnrollmentTransport;
    targetCredentials: AuthCredentials;
    signal?: AbortSignal;
}>): Promise<AccountEncryptionCurrentnessResponse> {
    const fetchAt = params.target.createRequest({ credentials: null });
    const currentness = await fetchAccountEncryptionCurrentness(params.targetCredentials, {
        ...(params.signal ? { signal: params.signal } : {}),
        request: async (path, init) => await fetchAt(path, { ...init, ...(params.signal ? { signal: params.signal } : {}) }, { includeAuth: false }),
    });
    return currentness;
}

/**
 * Only a device holding the active recovery key signs the terminal's installation
 * binding. Other approvers pair the Machine Full. The Home verifies the
 * signature against the Account's enrolled key before it stores it.
 * A restricted answer also seals which keys the person's devices may trust for that computer.
 */
function prepareInstallationApproval(params: Readonly<{
    credentials: AuthCredentials;
    homeId: string;
    pairingSecret: Uint8Array;
    terminalPublicKey: Uint8Array;
    restricted?: Readonly<{ contentRoot: Uint8Array; accountMlDsa65Pk: string }>;
}>): ((candidate: unknown) => Promise<Readonly<{
    installationBinding: MachineInstallationBindingV1;
    accountMlDsa65PublicKey?: Uint8Array;
    installationKeySelfBindingV1?: string;
}> | null>) | undefined {
    const { credentials } = params;
    if (!isLegacyAuthCredentials(credentials) || readAccountE2eeCustody(credentials) !== 'active') return undefined;
    return async (candidate) => {
        const payload = readVerifiedMachineInstallationPairingCandidateV1({
            candidate, pairingSecret: params.pairingSecret, terminalPublicKey: params.terminalPublicKey,
            homeId: params.homeId, accountId: parseToken(credentials.token),
        });
        if (!payload) return null;
        const recoverySecret = decodeBase64(credentials.secret, 'base64url');
        const seed = deriveAccountSigningSeedV2(recoverySecret);
        try {
            const publicKey = await deriveAccountMlDsa65PublicKey(seed);
            const installationBinding = await signMachineInstallationBindingV1({
                payload, recoverySecret, randomBytes: getRandomBytes,
                accountMlDsa65Pk: encodeBase64(publicKey, 'base64url'),
            });
            if (!installationBinding) return null;
            const { restricted } = params;
            if (restricted) {
                // The computer accepts the keys named in the sealed answer: they have to be this device's own.
                if (restricted.accountMlDsa65Pk !== encodeBase64(publicKey, 'base64url')) return null;
                return { installationBinding, installationKeySelfBindingV1: sealMachineInstallationKeySelfBindingV1({
                    contentRoot: restricted.contentRoot, randomBytes: getRandomBytes, restricted: true,
                    target: { homeId: payload.homeId, accountId: payload.accountId, machineId: payload.machineId,
                        installationId: payload.installationId,
                        installationPublicKey: decodeBase64(payload.installationEd25519Pk, 'base64url'),
                        installationXWingPublicKey: decodeBase64(payload.installationXWingPk, 'base64url') } }) };
            }
            const advertisesPin = MachineInstallationPairingCandidateV1Schema.parse(candidate).supportsAccountSigningKeyPin === true;
            return { installationBinding, ...(advertisesPin ? { accountMlDsa65PublicKey: publicKey } : {}) };
        } finally {
            seed.fill(0);
            recoverySecret.fill(0);
        }
    };
}

type ApproveTerminalPairingParams = Readonly<{
    target: HomeEnrollmentTransport;
    requesterPublicKey: Uint8Array;
    pairingContext: Readonly<{ secret: Uint8Array; createdAtMs: number; expiresAtMs: number }>;
    targetCredentials: AuthCredentials;
    supportsTokenOnly: boolean;
    /** Home relayed the terminal key and pairing secret, so Home could have chosen them. */
    relayedByHome?: true;
    admittedManagedMachine?: Readonly<{ homeId: string; managedId: string }>;
    /** A computer somebody else manages: an encrypted Account signs it in restricted, without its key. A plain Account has no key. */
    restrictedManagedMachine?: Readonly<{ homeId: string; managedId: string }>;
    signal?: AbortSignal;
}>;

export function approveTerminalPairing(params: ApproveTerminalPairingParams & {
    admittedRequest: AdmittedTerminalAuthRequest;
    currentness: AccountEncryptionCurrentnessResponse;
}): Promise<AuthApproveOutcome | 'plain_pairing_disabled'>;
export function approveTerminalPairing(params: ApproveTerminalPairingParams): Promise<AuthApproveResult | 'plain_pairing_disabled'>;
export async function approveTerminalPairing(params: ApproveTerminalPairingParams & (
    | { admittedRequest: AdmittedTerminalAuthRequest; currentness: AccountEncryptionCurrentnessResponse }
    | { admittedRequest?: undefined }
)): Promise<AuthApproveOutcome | AuthApproveResult | 'plain_pairing_disabled'> {
    params.signal?.throwIfAborted();
    const currentness = params.admittedRequest ? params.currentness : await resolveTerminalPairingCurrentness(params);
    const material = await resolveTerminalProvisioningMaterial(params.targetCredentials, currentness);
    // Encrypted Account material is sealed only to a key the approver received without Home in between.
    if (params.relayedByHome && material.type !== 'tokenOnly') {
        if (material.type === 'rotatedContent') material.contentRoot.fill(0);
        throw new TerminalApprovalRefusal('account_mode_mismatch');
    }
    if (material.type === 'tokenOnly') {
        if (!params.supportsTokenOnly) {
            throw new Error('Token-only terminal pairing requires an authenticated compatible reader');
        }
        const plaintextStorageEnabled = await isRuntimeFeatureEnabled({
            featureId: 'encryption.plaintextStorage',
            scope: { scopeKind: 'spawn' as const, serverId: params.target.homeServerIdentityId },
        });
        if (!plaintextStorageEnabled) {
            return 'plain_pairing_disabled';
        }
    }
    const restrictedManagedMachine = material.type === 'tokenOnly' ? undefined : params.restrictedManagedMachine;
    const provisioningContext = {
        terminalEphemeralPublicKey: params.requesterPublicKey,
        pairingSecret: params.pairingContext.secret,
        createdAtMs: params.pairingContext.createdAtMs,
        expiresAtMs: params.pairingContext.expiresAtMs,
    };
    try {
        params.signal?.throwIfAborted();
        let restrictedAccount: AccountPqCurrentBinding | undefined;
        if (restrictedManagedMachine && material.type !== 'tokenOnly') {
            const signedXWingRecipient = requireAccountSealCurrentnessProofV1(currentness);
            await requireOwnAccountSealRecipientV1({ homeId: params.target.homeServerIdentityId, signedXWingRecipient,
                own: { accountId: parseToken(params.targetCredentials.token),
                    xWingPublicKey: await deriveAccountXWingDraft11PublicKey(material.contentRoot) } });
            restrictedAccount = signedXWingRecipient.binding;
        }
        const result = await authApproveWithTransport({
            transport: params.target,
            token: params.targetCredentials.token,
            publicKeyBase64: encodeBase64(params.requesterPublicKey),
            responseBase64: accountMlDsa65PublicKey => {
                try {
                    if (restrictedAccount) return encodeBase64(buildTerminalProvisioningV3Response(provisioningContext,
                        { type: 'restricted', accountPqBindingDigest: computeAccountPqBindingDigest(restrictedAccount) }));
                    return encodeBase64(buildTerminalProvisioningV3Response(provisioningContext, { ...material, accountMlDsa65PublicKey }));
                } finally {
                    if (material.type === 'rotatedContent') material.contentRoot.fill(0);
                }
            },
            responseKind: restrictedAccount ? 'restricted' : material.type,
            prepareInstallationApproval: prepareInstallationApproval({
                credentials: params.targetCredentials,
                homeId: params.target.homeServerIdentityId,
                pairingSecret: params.pairingContext.secret,
                terminalPublicKey: params.requesterPublicKey,
                ...(restrictedAccount && material.type !== 'tokenOnly'
                    ? { restricted: { contentRoot: material.contentRoot, accountMlDsa65Pk: restrictedAccount.mlDsa65Pk } } : {}),
            }),
            signal: params.signal,
            ...(params.admittedRequest ? { admittedRequest: params.admittedRequest } : {}),
            ...(restrictedManagedMachine || params.admittedManagedMachine
                ? { admittedManagedMachine: restrictedManagedMachine ?? params.admittedManagedMachine } : {}),
        });
        return params.admittedRequest ? result : result.status;
    } finally {
        if (material.type === 'rotatedContent') material.contentRoot.fill(0);
    }

}
