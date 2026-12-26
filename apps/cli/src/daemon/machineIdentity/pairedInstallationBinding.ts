import { randomBytes, randomUUID } from 'node:crypto';
import type { RestrictedMachineCredentialScopeV1 } from '@happier-dev/protocol/auth/authToken';
import {
    MachineInstallationBindingV2Schema,
    MachineInstallationStoredBindingSchema,
    computeMachineInstallationPairingAccountDigestV1,
    readMachineInstallationBindingPayloadV1,
    signMachineInstallationBindingV1,
    tagMachineInstallationPairingCandidateV1,
    verifyMachineInstallationBindingV1,
    type MachineInstallationBindingV1,
    type MachineInstallationPairingCandidateV1,
    type MachineInstallationPublicFactsV1,
    type MachineInstallationStoredBinding,
} from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { ACCOUNT_ML_DSA_65_PUBLIC_KEY_BYTES, deriveAccountMlDsa65PublicKey } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { createCanonicalJsonSigningInput } from '@happier-dev/protocol/crypto/canonicalJson';
import { deriveAccountSigningSeedV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { decodeCanonicalBase64UrlFixedLength, encodeCanonicalBase64Url } from '@happier-dev/protocol/machines/peer/mediation/strictBase64Url';
import { ManagedRestrictedRunDeliveryV1Schema } from '@happier-dev/protocol/machines/enrollmentV1';
import type { MachineInstallationIdentityV1 } from '@happier-dev/protocol/machines/identity/installationIdentity';
import type { RestrictedArmingDelegationV1 } from '@happier-dev/protocol/deployments/machineSecretGrantV1';

import { readRestrictedMachineCredentialScope } from '@/auth/restrictedMachineCredentialScope';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { readInstallationXWingPublicKey } from '@/daemon/identity/readInstallationXWingPublicKey';
import { readInstallationIdentityIfExists, readOrCreateInstallationIdentity } from '@/daemon/identity/store';

import { readMachineRegistration, updateMachineRegistration, type MachineRegistration } from './machineRegistrationStore';

/**
 * The Machine id `ensureLocalMachineId` keeps for this Account, or null when it
 * would mint a new one. Pairing offers a fresh id for that case and adopts it
 * once the approver has signed it.
 */
function keptMachineIdForAccount(registration: MachineRegistration, accountId: string): string | null {
    const mapped = Object.hasOwn(registration.machineIdByAccountId ?? {}, accountId)
        ? registration.machineIdByAccountId?.[accountId]?.trim() : undefined;
    if (mapped) return mapped;
    const previousAccount = registration.accountId?.trim();
    const previousMachineId = registration.machineId?.trim();
    return previousMachineId && (!previousAccount || previousAccount === accountId) ? previousMachineId : null;
}

/** Installation facts for the pairing transcript, authenticated with the out-of-band pairing secret. */
export async function buildTerminalInstallationBindingCandidate(params: Readonly<{
    pairingSecret: Uint8Array;
    terminalPublicKey: Uint8Array;
    homeServerIdentityId: string;
    /** This terminal can also start with a restricted sign-in, which carries no Account key. */
    supportsRestrictedMachine?: true;
}>): Promise<MachineInstallationPairingCandidateV1> {
    const installation = await readOrCreateInstallationIdentity();
    const registration = await readMachineRegistration();
    const previousAccount = registration.accountId?.trim();
    const previousMachineId = previousAccount ? keptMachineIdForAccount(registration, previousAccount) : null;
    const machineId = previousAccount ? randomUUID() : registration.machineId?.trim() || randomUUID();
    return tagMachineInstallationPairingCandidateV1({
        candidate: {
            v: 1,
            installationId: installation.installationId,
            installationEd25519Pk: installation.publicKey,
            installationXWingPk: await readInstallationXWingPublicKey(installation),
            machineId,
            supportsAccountSigningKeyPin: true,
            ...(params.supportsRestrictedMachine ? { supportsRestrictedMachine: true } : {}),
            ...(previousAccount && previousMachineId ? { previousAccount: {
                accountDigest: computeMachineInstallationPairingAccountDigestV1(params.homeServerIdentityId, previousAccount),
                machineId: previousMachineId,
            } } : {}),
        },
        pairingSecret: params.pairingSecret,
        terminalPublicKey: params.terminalPublicKey,
    });
}

function namesThisInstallation(binding: Pick<MachineInstallationBindingV1, 'installationId' | 'installationEd25519Pk' | 'installationXWingPk'>,
    installation: MachineInstallationIdentityV1, xWingPk: string): boolean {
    return binding.installationId === installation.installationId
        && binding.installationEd25519Pk === installation.publicKey
        && binding.installationXWingPk === xWingPk;
}

function withoutPairedInstallationBinding(registration: MachineRegistration, machineId: string): MachineRegistration {
    const remaining = { ...registration.installationBindingByMachineId };
    delete remaining[machineId];
    const pins = { ...registration.accountMlDsa65PkByMachineId };
    delete pins[machineId];
    return { ...registration, installationBindingByMachineId: remaining, accountMlDsa65PkByMachineId: pins };
}

/** Forget only the exact binding the Home rejected, in case pairing has since replaced it. */
export async function forgetStalePairedInstallationBinding(binding: MachineInstallationStoredBinding): Promise<void> {
    await updateMachineRegistration(current => {
        const kept = MachineInstallationStoredBindingSchema.safeParse(current.installationBindingByMachineId?.[binding.machineId]);
        return kept.success && createCanonicalJsonSigningInput(kept.data) === createCanonicalJsonSigningInput(binding)
            ? withoutPairedInstallationBinding(current, binding.machineId) : current;
    });
}

/**
 * Keep the approver's signed binding for registration when it names this
 * installation and the claimed Account and Home. The signed pairing choice
 * replaces an older mapping when switching Accounts. Returns whether it was kept.
 */
export async function recordPairedInstallationBinding(params: Readonly<{
    binding: unknown;
    token: string;
    homeServerIdentityId: string;
    /** Only the authenticated outer provisioning claim supplies this field. */
    accountMlDsa65PublicKey?: Uint8Array;
}>): Promise<boolean> {
    const accountId = readAccountIdFromToken(params.token);
    if (!accountId) return false;
    if (params.binding === undefined || params.binding === null) {
        await updateMachineRegistration(current => {
            const machineId = keptMachineIdForAccount(current, accountId);
            const stored = machineId ? current.installationBindingByMachineId?.[machineId] : undefined;
            const hosted = MachineInstallationBindingV2Schema.safeParse(stored);
            const kept = hosted.success ? hosted : MachineInstallationStoredBindingSchema.safeParse(stored);
            return machineId && kept.success && kept.data.accountId === accountId && kept.data.homeId === params.homeServerIdentityId
                ? withoutPairedInstallationBinding(current, machineId) : current;
        });
        return false;
    }
    const parsed = MachineInstallationStoredBindingSchema.safeParse(params.binding);
    if (!parsed.success) return false;
    const binding = parsed.data;
    if (binding.accountId !== accountId || binding.homeId !== params.homeServerIdentityId) return false;
    const installation = await readOrCreateInstallationIdentity();
    if (!namesThisInstallation(binding, installation, await readInstallationXWingPublicKey(installation))) return false;
    const expected = readMachineInstallationBindingPayloadV1(binding);
    const pin = params.accountMlDsa65PublicKey && encodeCanonicalBase64Url(params.accountMlDsa65PublicKey);
    if (pin && !await verifyMachineInstallationBindingV1({ binding, expected, accountMlDsa65Pk: pin })) return false;
    let kept = false;
    await updateMachineRegistration(current => {
        const keptMachineId = keptMachineIdForAccount(current, accountId);
        const activeAccountId = current.accountId?.trim();
        if ((!activeAccountId || activeAccountId === accountId) && keptMachineId && keptMachineId !== binding.machineId) {
            return current;
        }
        kept = true;
        const accountMlDsa65PkByMachineId = { ...current.accountMlDsa65PkByMachineId };
        if (pin) accountMlDsa65PkByMachineId[binding.machineId] = pin;
        else delete accountMlDsa65PkByMachineId[binding.machineId];
        return {
            ...current,
            machineIdByAccountId: { ...current.machineIdByAccountId, [accountId]: binding.machineId },
            installationBindingByMachineId: { ...current.installationBindingByMachineId, [binding.machineId]: binding },
            accountMlDsa65PkByMachineId,
        };
    });
    return kept;
}

/**
 * A recovery-key re-pair holds the Account signing key, so this installation signs the binding an approving
 * device otherwise supplies. A binding signed before a key replacement no longer verifies at the Home.
 */
export async function signOwnInstallationBinding(params: Readonly<{
    installation: MachineInstallationIdentityV1;
    machineId: string;
    token: string;
    homeServerIdentityId: string;
    recoverySecret: Uint8Array;
}>): Promise<boolean> {
    const { installation, machineId, token, homeServerIdentityId, recoverySecret } = params;
    const accountId = readAccountIdFromToken(token);
    if (!accountId) return false;
    const seed = deriveAccountSigningSeedV2(recoverySecret);
    try {
        const accountMlDsa65PublicKey = await deriveAccountMlDsa65PublicKey(seed);
        const binding = await signMachineInstallationBindingV1({
            payload: {
                v: 1, homeId: homeServerIdentityId, accountId, machineId, installationId: installation.installationId,
                installationEd25519Pk: installation.publicKey, installationXWingPk: await readInstallationXWingPublicKey(installation),
            },
            recoverySecret, accountMlDsa65Pk: encodeCanonicalBase64Url(accountMlDsa65PublicKey), randomBytes,
        });
        return binding !== null && await recordPairedInstallationBinding({ binding, token, homeServerIdentityId, accountMlDsa65PublicKey });
    } finally {
        seed.fill(0);
    }
}

/** Read the local trust pin for this exact paired Account and Machine. */
export async function readPairedAccountSigningKey(params: Readonly<{
    machineId: string;
    accountId: string;
    homeId: string;
}>): Promise<string | undefined> {
    const registration = await readMachineRegistration();
    const pin = registration.accountMlDsa65PkByMachineId?.[params.machineId];
    if (!pin || !decodeCanonicalBase64UrlFixedLength(pin, ACCOUNT_ML_DSA_65_PUBLIC_KEY_BYTES)) return undefined;
    const binding = MachineInstallationStoredBindingSchema.safeParse(registration.installationBindingByMachineId?.[params.machineId]);
    return binding.success && binding.data.machineId === params.machineId
        && binding.data.homeId === params.homeId && binding.data.accountId === params.accountId ? pin : undefined;
}

/** This device knows from its own pairing that the Account is enrolled, whatever a Home answers. */
export async function holdsPairedAccountSigningKey(params: Readonly<{ accountId: string; homeId: string }>): Promise<boolean> {
    const machineId = (await readMachineRegistration()).machineIdByAccountId?.[params.accountId];
    return machineId !== undefined && await readPairedAccountSigningKey({ ...params, machineId }) !== undefined;
}

/** The kept binding, only while it still names this installation and Account. */
export async function readPairedInstallationBinding(params: Readonly<{
    machineId: string;
    accountId: string | null;
    installation: MachineInstallationIdentityV1;
    installationXWingPublicKey: string;
}>): Promise<MachineInstallationStoredBinding | undefined> {
    const stored = (await readMachineRegistration()).installationBindingByMachineId?.[params.machineId];
    const parsed = stored === undefined ? null : MachineInstallationStoredBindingSchema.safeParse(stored);
    if (!parsed?.success || parsed.data.machineId !== params.machineId || parsed.data.accountId !== params.accountId) return undefined;
    return namesThisInstallation(parsed.data, params.installation, params.installationXWingPublicKey) ? parsed.data : undefined;
}

type RestrictedMachineSignIn = Readonly<{ scope: RestrictedMachineCredentialScopeV1; token: string; serverId?: string }>;

/** This installation as the Home confirmed it for this sign-in, with whatever signature was stored for it. */
async function readHomeConfirmedInstallation({ scope, token, serverId }: RestrictedMachineSignIn) {
    const accountId = readAccountIdFromToken(token);
    if (!accountId) return null;
    const registration = await readMachineRegistration(serverId);
    if (registration.confirmedByServer !== true || registration.machineId !== scope.machineId || registration.accountId !== accountId) {
        return null;
    }
    const installation = await readInstallationIdentityIfExists();
    if (!installation || installation.installationId !== scope.installationId) return null;
    return { accountId, installation, registration, binding: registration.installationBindingByMachineId?.[scope.machineId] };
}

/** A plain Account signs nothing for its Restricted Machine. This one may read plain content only; it receives no keys. */
export async function readUnsignedRestrictedMachineInstallation(params: RestrictedMachineSignIn) {
    const confirmed = await readHomeConfirmedInstallation(params);
    return confirmed && !confirmed.binding ? { accountId: confirmed.accountId, installation: confirmed.installation } : null;
}

/**
 * Read the local recipient of content sealed to this installation. A Restricted Machine needs its
 * Account's signature over these keys; a Full one may have none and opens with the keys it registered.
 */
export async function readConfirmedRestrictedMachineInstallation(params: RestrictedMachineSignIn): Promise<Readonly<{
    accountId: string;
    installation: MachineInstallationIdentityV1;
}> & (
    | Readonly<{ hostedDelegation: RestrictedArmingDelegationV1;
        installationPublicFacts: Pick<MachineInstallationPublicFactsV1, 'installationEd25519Pk' | 'installationXWingPk'> }>
    | Readonly<{ hostedDelegation?: never }>
) | null> {
    const { scope } = params;
    const confirmed = await readHomeConfirmedInstallation(params);
    if (!confirmed) return null;
    const { accountId, installation, registration, binding } = confirmed;
    const accountMlDsa65Pk = registration.accountMlDsa65PkByMachineId?.[scope.machineId];
    const ownScope = readRestrictedMachineCredentialScope(params.token);
    if ((!binding || !accountMlDsa65Pk) && ownScope === undefined) return { accountId, installation };
    if (!binding) return null;
    const installationXWingPk = await readInstallationXWingPublicKey(installation);
    const hosted = MachineInstallationBindingV2Schema.safeParse(binding);
    if (hosted.success) {
        // Only the authenticated Home registration receipt may populate this
        // entry. The subsequent scoped Home read enforces live credential state.
        const facts = hosted.data;
        // A Session's signed start names no enrollment. This computer's own sign-in does.
        const managedEnrollment = scope.managedEnrollment ?? ownScope?.managedEnrollment;
        const installationPublicFacts = { installationEd25519Pk: installation.publicKey, installationXWingPk };
        if (facts.delegation.delegate.kind === 'teamController') {
            const run = ManagedRestrictedRunDeliveryV1Schema.safeParse(registration.restrictedRunGrant).data;
            const { mlDsa65Pk: _delegateKey, ...delegate } = facts.delegation.delegate;
            if (!accountMlDsa65Pk || !run || !managedEnrollment
                || delegate.accountId !== accountId || run.managedId !== managedEnrollment.managedId
                || run.runId !== managedEnrollment.requestId || run.automationRunId !== run.runId) return null;
            const { v: _version, originProof: _proof, sealedContent: _content, ...runScope } = run;
            const verified = await verifyMachineInstallationBindingV1({ binding: facts, accountMlDsa65Pk,
                expected: { v: 1, homeId: scope.homeId, accountId, machineId: scope.machineId,
                    installationId: scope.installationId, ...installationPublicFacts },
                delegated: { scope: { ...runScope, ...installationPublicFacts },
                    currentArm: { ...facts.delegation, armingDelegation: facts.delegation },
                    presetId: facts.delegation.presetId, delegate } });
            return verified ? { accountId, installation, hostedDelegation: facts.delegation, installationPublicFacts } : null;
        }
        return managedEnrollment && facts.delegation.delegate.kind === 'home'
            && facts.homeId === scope.homeId && facts.machineId === scope.machineId && facts.accountId === accountId
            && namesThisInstallation(facts, installation, installationXWingPk)
            ? { accountId, installation, hostedDelegation: facts.delegation, installationPublicFacts } : null;
    }
    if (!accountMlDsa65Pk) return null;
    const verified = await verifyMachineInstallationBindingV1({
        binding,
        accountMlDsa65Pk,
        expected: {
            v: 1, homeId: scope.homeId, machineId: scope.machineId, installationId: scope.installationId,
            accountId,
            installationEd25519Pk: installation.publicKey,
            installationXWingPk,
        },
    });
    return verified ? { accountId, installation } : null;
}
