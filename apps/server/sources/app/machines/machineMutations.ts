import { auth } from "@/app/auth/auth";
import { endMachineUsageLimitWaitsInTx } from "@/app/session/metadata/sessionUsageLimitWait";
import { deleteMachineSessionSecretGrantsInTx } from "@/app/session/secretGrants/sessionSecretGrants";
import { removeMachinePluginDeclarationsInTx } from "@/app/plugins/availability/machineDeclarationRemoval";
import { linkLegacyPairingToMachineInTx, revokeLegacyMachinePairingsInTx, revokeAccountSignInInTx } from "@/app/auth/accountSignIns";
import { decodeMachineStoredContent, encodeMachineStoredContent } from '@/storage/sessionMachineStoredContent';
import { removeAutomationMachineAssignmentsTx } from "@/app/automations/automationMachineAssignmentRemoval";
import { closeInstalledMachinePublishersInTx } from "@/app/presence/sessionPublisherPresence";
import type { WorkflowLifecyclePoolSelections } from "@/app/automations/automationRunLifecycleAdmission";
import { type MachineKind, isPersistentMachine } from '@happier-dev/protocol/machines/machineKind';
import { decodeEncryptedDataKeyEnvelopeV1Base64, isLegacyEncryptedDataKeyEnvelopeV1, readEncryptedDataKeyEnvelopeV1Tag } from "@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1";
import { ENCRYPTED_DATA_KEY_OTHER_TAG } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import type { RestrictedMachineCredentialScopeV1 } from '@happier-dev/protocol/auth/authToken';
import { AccountRecipientKeyUnavailableError, resolveResourceBirthEnvelopeV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { isPlainMachineDataKeyMarker, machineStoredContentMatchesAccountMode } from "@happier-dev/protocol/machines/machineStoredContent";
import { completeAccountContentRootUpgradeInTx } from "@/app/encryption/completeAccountContentRootUpgrade";
import { deriveAccountEncryptionCurrentnessFromRow, projectResourceBirthRecipientState, readAccountResourceRecipientAdmissionsInTx } from "@/app/encryption/accountContentKeyAdmission";
import { acquireAccountChangePublicationLocksInTx, beforeAccountChangePublication, markAccountChanged } from "@/app/changes/markAccountChanged";
import {
    buildNewMachineUpdate,
    buildUpdateMachineUpdate,
    eventRouter,
} from "@/app/events/eventRouter";
import { getActivePrismaRuntime } from "@/storage/db";
import { afterTx, TransactionReplayRequiredError, type Tx } from "@/storage/inTx";
import { randomKeyNaked } from "@/utils/keys/randomKeyNaked";
import { readMachineAccessKeySessionBindingsInTx } from "@/app/accessKeys/sessionMachineAccessKeyMutations";
import { serializeMachineKeyBasis } from "./machineSerialization";
import { acquireManagedMachinePublicationAccountsInTx, readMachineDevcontainerChildInTx, readManagedMachineInTx,
    readManagedAdmissionState, readManagedRowDeclarationBodiesInTx, type ManagedDeclarationBodies } from './managed/managedRows';
import { linkMachineEnrollmentInTx } from './machineEnrollment';
import { isDeploymentAppEnrollmentCorrelationV1, type MachineEnrollmentCorrelationV1 } from '@happier-dev/protocol/machines/enrollmentV1';
import { resolveMachineAccessInTx } from './machineAccess';
import { withManagedWakeAvailabilityInTx, invalidateManagedWakeControllerInTx,
    readManagedWakeControllerPublicationAccountIdsInTx } from './managed/managedWakeAvailability';

import {
    applyVerifiedMachineRegistrationReplacement,
    MachineRegistrationReplacementError,
    type MachineRegistrationReplacementResult,
} from "./applyVerifiedMachineRegistrationReplacement";
import { MACHINE_REGISTRATION_SIGN_IN_CONFLICT, MACHINE_REGISTRATION_SIGN_IN_REQUIRED, MACHINE_SIGN_IN_RE_PAIR_UNAVAILABLE } from "@happier-dev/protocol/machines/identity/installationIdentity";
import { computeContentPublicKeyFingerprint, matchesMachineInstallationIdentity, type VerifiedMachineInstallationIdentity } from "./installationProof";
import { readHomeEffectiveEnv } from "@/app/features/catalog/serverFeatureGate";
import { machineRecoveryNoticeRequestKey } from "@/app/activity/remoteAlerts/submitMachineRemoteAlerts";
import { admitRegisteredPersistentMachineInTx, managedServerEnrollmentKey } from "@/app/plans/accountPlanEntitlement";
import { readTransactionDatabaseTime } from "@/storage/transactionDatabaseTime";
import { readInstallationReplacementPublicationAccountIdsInTx, resolveMachineContentPublicKeyFingerprintForStorage } from "./installationIdentityUpdate";

function copyToArrayBufferBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy;
}

export class MachineStorageModeMismatchError extends Error {
    readonly code = "machine_storage_mode_mismatch";

    constructor() {
        super("Machine content does not match the persisted Account encryption mode");
        this.name = "MachineStorageModeMismatchError";
    }
}

export class MachineRegistrationLimitError extends Error {
    readonly statusCode: 403 | 503;
    readonly code: "registered_persistent_machines_limit" | "plan_config_unavailable";
    readonly limit?: number;
    readonly current?: number;

    constructor(
        code: "registered_persistent_machines_limit" | "plan_config_unavailable",
        limit?: number,
        current?: number,
    ) {
        super(code);
        this.name = "MachineRegistrationLimitError";
        this.code = code;
        this.statusCode = code === "plan_config_unavailable" ? 503 : 403;
        this.limit = limit;
        this.current = current;
    }
}

/** A peer key transition cannot make a legacy mutation return a plain carrier. */
export function recheckMachineStoredContentMutationAdmissionInTx(tx: Tx, input: Readonly<{
    accountId: string; machineId: string; supportsCurrentStoredContentProtocol: boolean;
}>): void {
    if (input.supportsCurrentStoredContentProtocol) return;
    beforeAccountChangePublication(tx, [input.accountId], async client => {
        const current = await client.machine.findFirst({ where: { id: input.machineId, accountId: input.accountId },
            select: { dataEncryptionKey: true } });
        if (current && isPlainMachineDataKeyMarker(current.dataEncryptionKey)) {
            throw new TransactionReplayRequiredError('transaction-account-audience-changed');
        }
    });
}

/** Persistent registration fences its predicates; Runner creation keeps activation's content admission. */
export async function acquireMachineRegistrationAccountsInTx(tx: Tx, input: Readonly<{
    accountId: string; machineId: string; kind?: MachineKind; managedEnrollment?: MachineEnrollmentCorrelationV1;
    installationIdentity?: VerifiedMachineInstallationIdentity | null;
    declarationBodies?: ManagedDeclarationBodies;
}>): Promise<ManagedDeclarationBodies | undefined> {
    const intent = isPersistentMachine(input) ? 'exclusive' : 'content';
    const managedEnrollment = input.managedEnrollment && !isDeploymentAppEnrollmentCorrelationV1(input.managedEnrollment)
        ? input.managedEnrollment : undefined;
    const declarationBodies = input.declarationBodies ?? (intent === 'exclusive' && managedEnrollment
        ? await readManagedRowDeclarationBodiesInTx(tx, await readManagedMachineInTx(tx, managedEnrollment)) : undefined);
    const replacesMachineId = input.installationIdentity?.replacesMachineId;
    const replacesMachine = replacesMachineId && replacesMachineId !== input.machineId && intent === 'exclusive'
        ? await tx.machine.findFirst({ where: { id: replacesMachineId, accountId: input.accountId, kind: 'persistent' },
            select: { id: true } })
        : null;
    const replacementControllers = replacesMachine ? [replacesMachine.id] : [];
    const installationAccounts = intent === 'exclusive' && input.installationIdentity
        ? await readInstallationReplacementPublicationAccountIdsInTx(tx, { accountId: input.accountId,
            machineId: input.machineId, installationId: input.installationIdentity.installationId }) : [];
    const registrationAccounts = [input.accountId, ...installationAccounts];
    if (managedEnrollment) {
        await acquireManagedMachinePublicationAccountsInTx(tx, managedEnrollment,
            { intent, additionalAccountIds: registrationAccounts, additionalMachineIds: [input.machineId],
                readAdditionalAccountIdsInTx: (client, row) => {
                    const previousId = readManagedAdmissionState(row.admittedInput).replacementEnrollment?.machineId;
                    return readManagedWakeControllerPublicationAccountIdsInTx(client,
                        previousId && previousId !== input.machineId ? [...replacementControllers, previousId] : replacementControllers);
                },
            });
    } else {
        const guestAccountIds = await readManagedWakeControllerPublicationAccountIdsInTx(tx, replacementControllers);
        await acquireAccountChangePublicationLocksInTx(tx, [...registrationAccounts, ...guestAccountIds], { includeSingleAccount: true, intent });
    }
    return declarationBodies;
}

type MachineTerminalBinding = Readonly<{
    id: string;
    kind: MachineKind;
    accountId: string;
    signInId: string | null;
    deploymentAppDeploymentId: string | null;
    replacedByMachineId: string | null;
    installationId: string | null;
    installationPublicKey: Uint8Array | null;
}>;

export type MachineRegistrationCredential = Readonly<{
    legacySignIn?: true;
    tokenEpoch?: number;
    currentSignInId?: string;
    legacyPairingId?: string;
    managedEnrollment?: MachineEnrollmentCorrelationV1;
    signInId?: string;
    rePairInstallation?: VerifiedMachineInstallationIdentity;
    /** From `canRePairPastEndedSignIn`: the Home ended every sign-in it doesn't record. */
    rePairsPastEndedSignIn?: true;
    restrictedMachine?: RestrictedMachineCredentialScopeV1;
}>;

/** The legacy bearer can reconnect an incumbent but cannot introduce or retire installation identity. */
export function assertLegacyMachineRegistrationAllowed(
    machine: MachineTerminalBinding | null,
    identity: VerifiedMachineInstallationIdentity | null,
    credential: MachineRegistrationCredential,
): void {
    if (credential.legacySignIn && (
        !machine || credential.managedEnrollment || identity?.replacesMachineId
        || (identity && !matchesMachineInstallationIdentity(machine, identity))
    )) {
        throw new MachineRegistrationReplacementError(403, MACHINE_REGISTRATION_SIGN_IN_REQUIRED);
    }
}

/** A signed registration that installs a key must carry a live, real sign-in, not a pairing correlation. */
export async function requireCurrentMachineInstallationSignInInTx(
    tx: Tx,
    accountId: string,
    credential: MachineRegistrationCredential,
): Promise<string | undefined> {
    if (credential.tokenEpoch === undefined || (credential.managedEnrollment
        && isDeploymentAppEnrollmentCorrelationV1(credential.managedEnrollment))) return undefined;
    if (!credential.currentSignInId || !await auth.isSignedCredentialCurrent(tx, {
        accountId, tokenEpoch: credential.tokenEpoch, signInId: credential.currentSignInId,
    })) {
        throw new MachineRegistrationReplacementError(403, MACHINE_REGISTRATION_SIGN_IN_REQUIRED);
    }
    return credential.currentSignInId;
}

/** Check the durable binding after registration, including the replacement owner's transfer path. */
export async function assertMachineInstallationSignInBoundInTx(
    tx: Tx,
    machineId: string,
    signInId: string | undefined,
): Promise<void> {
    if (!signInId) return;
    const bound = await tx.machine.findUnique({ where: { signInId }, select: { id: true } });
    if (bound?.id !== machineId) {
        throw new MachineRegistrationReplacementError(409, MACHINE_REGISTRATION_SIGN_IN_CONFLICT);
    }
}

function supportsRegistrationCredentialBinding(machine: MachineTerminalBinding, { managedEnrollment }: MachineRegistrationCredential): boolean {
    return (!managedEnrollment || !isDeploymentAppEnrollmentCorrelationV1(managedEnrollment))
        && !machine.deploymentAppDeploymentId && !machine.replacedByMachineId && isPersistentMachine(machine);
}

/**
 * Socket admission accepts only the sign-in bound to a Machine, so ordinary registration from another
 * sign-in refuses with the re-pair cause instead of succeeding for a credential that can never connect.
 */
export function assertMachineRegistrationUsesBoundSignIn(
    machine: MachineTerminalBinding,
    credential: MachineRegistrationCredential,
): void {
    if (!credential.rePairInstallation && !credential.managedEnrollment && credential.signInId && machine.signInId
        && machine.signInId !== credential.signInId && supportsRegistrationCredentialBinding(machine, credential)) {
        throw new MachineRegistrationReplacementError(403, MACHINE_REGISTRATION_SIGN_IN_REQUIRED);
    }
}

export function readMachineRegistrationCredentialToBind(
    machine: MachineTerminalBinding,
    credential: MachineRegistrationCredential,
): string | undefined {
    // Ordinary registration preserves any incumbent, including a retained legacy credential.
    return supportsRegistrationCredentialBinding(machine, credential) && machine.signInId === null ? credential.signInId : undefined;
}

/** The registration Account lock serializes writers for the signed, Account-owned terminal id. */
export async function bindMachineRegistrationCredentialInTx(
    tx: Tx,
    machine: MachineTerminalBinding,
    credential: MachineRegistrationCredential,
): Promise<void> {
    if (credential.legacySignIn && credential.legacyPairingId
        && !await linkLegacyPairingToMachineInTx(tx, { accountId: machine.accountId, machineId: machine.id, pairingId: credential.legacyPairingId })) {
        throw new MachineRegistrationReplacementError(403, MACHINE_REGISTRATION_SIGN_IN_REQUIRED);
    }
    const explicitlyRePairing = credential.rePairInstallation;
    const signInId = explicitlyRePairing ? credential.signInId : readMachineRegistrationCredentialToBind(machine, credential);
    const previousSignInId = machine.signInId;
    if (explicitlyRePairing && (
        !supportsRegistrationCredentialBinding(machine, credential) || !signInId
        || !matchesMachineInstallationIdentity(machine, explicitlyRePairing)
        || await requireCurrentMachineInstallationSignInInTx(tx, machine.accountId, credential) !== signInId
    )) {
        throw new MachineRegistrationReplacementError(409, MACHINE_SIGN_IN_RE_PAIR_UNAVAILABLE);
    }
    if (!signInId || signInId === previousSignInId) return;
    const bound = await tx.machine.findUnique({ where: { signInId }, select: { id: true } });
    if (bound) {
        if (explicitlyRePairing) throw new MachineRegistrationReplacementError(409, MACHINE_SIGN_IN_RE_PAIR_UNAVAILABLE);
        return;
    }
    if (previousSignInId) {
        // A retained terminal binding has no row to delete. Leave it available to Remove. Once the Account ended
        // every sign-in, approving the same Machine again has none to revoke.
        if (await revokeAccountSignInInTx(tx, machine.accountId, previousSignInId)) {
            afterTx(tx, () => eventRouter.disconnectSignInSockets(machine.accountId, previousSignInId));
        } else if (!explicitlyRePairing || !credential.rePairsPastEndedSignIn) {
            throw new MachineRegistrationReplacementError(409, MACHINE_SIGN_IN_RE_PAIR_UNAVAILABLE);
        }
    }
    await tx.machine.update({
        where: { accountId_id: { accountId: machine.accountId, id: machine.id } },
        data: { signInId, installationKeyIsPredecessor: false, contentRootUpgradeV1: getActivePrismaRuntime().DbNull },
        select: { id: true },
    });
}

export async function createMachineWithInstallationIdentityInTx(
    tx: Tx,
    params: Readonly<{
        accountId: string;
        machineId: string;
        kind?: MachineKind;
        metadata: string;
        daemonState: string | null | undefined;
        dataEncryptionKey: string | null | undefined;
        /** Strict protocol parsing and creator-signature verification happen before this owner. */
        runnerContentKeyBinding?: Readonly<Record<string, unknown>> | null;
        installationIdentity: VerifiedMachineInstallationIdentity | null;
        contentPublicKeyFingerprint: string | null;
        installationDataEncryptionKey?: string;
        replacementReason: string;
        managedEnrollment?: MachineEnrollmentCorrelationV1;
        declarationBodies?: ManagedDeclarationBodies;
        registrationAccountsAcquired?: boolean;
    }> & MachineRegistrationCredential,
): Promise<Readonly<{
    machine: Awaited<ReturnType<Tx["machine"]["create"]>> & Readonly<{
        managedResource: Awaited<ReturnType<Tx["managedMachine"]["findUnique"]>>;
    }>;
    machineReplacement: MachineRegistrationReplacementResult | null;
}>> {
    const declarationBodies = params.registrationAccountsAcquired
        ? params.declarationBodies
        : await acquireMachineRegistrationAccountsInTx(tx, params);
    assertLegacyMachineRegistrationAllowed(null, params.installationIdentity, params);
    const requiredSignInId = params.installationIdentity
        ? await requireCurrentMachineInstallationSignInInTx(tx, params.accountId, params)
        : undefined;
    const restricted = params.restrictedMachine;
    const installationEnvelope = params.installationDataEncryptionKey === undefined ? null
        : decodeEncryptedDataKeyEnvelopeV1Base64(params.installationDataEncryptionKey);
    if (restricted && (!isPersistentMachine(params) || !requiredSignInId || restricted.machineId !== params.machineId
        || restricted.installationId !== params.installationIdentity?.installationId || params.installationIdentity.replacesMachineId
        || restricted.homeId !== await readCurrentServerIdentityId(process.env, tx))) {
        throw new MachineRegistrationReplacementError(403, 'credential_scope_denied');
    }
    // Persistent registration must recheck Account mode in its creation transaction;
    // Runner content is admitted separately against its signed activation facts.
    if (isPersistentMachine(params)) {
        const account = await tx.account.findUnique({
            where: { id: params.accountId },
            select: { publicKey: true, encryptionMode: true, contentPublicKey: true, contentPublicKeySig: true },
        });
        const currentness = account ? deriveAccountEncryptionCurrentnessFromRow(account) : null;
        if (currentness?.status !== "ready" || !machineStoredContentMatchesAccountMode({
            mode: currentness.currentness.encryptionMode,
            metadata: params.metadata,
            ...(typeof params.daemonState === "string" ? { daemonState: params.daemonState } : {}),
            dataEncryptionKey: params.dataEncryptionKey,
        })) {
            throw new MachineStorageModeMismatchError();
        }
        if (restricted && currentness.currentness.encryptionMode === "plain"
            && (installationEnvelope || params.installationIdentity?.installationBinding)) throw new MachineStorageModeMismatchError();
        if (currentness.currentness.encryptionMode === "e2ee") {
            const envelope = typeof params.dataEncryptionKey === "string"
                ? decodeEncryptedDataKeyEnvelopeV1Base64(params.dataEncryptionKey) : null;
            const admission = (await readAccountResourceRecipientAdmissionsInTx(tx, [params.accountId])).get(params.accountId);
            const format = resolveResourceBirthEnvelopeV1({
                mode: "e2ee", accountRecipient: projectResourceBirthRecipientState(admission),
                custody: restricted ? "public-recipient" : "local-root",
            });
            if (admission?.status === "available") {
                const { recipient, signedXWingRecipient } = admission.value;
                const tag = envelope && readEncryptedDataKeyEnvelopeV1Tag(envelope);
                // Initial Deployment App enrollment binds its exact terminal pairing below in this transaction.
                const usesInitialDeploymentAppPairing = signedXWingRecipient.binding.v === 1 && params.signInId
                    && params.managedEnrollment && isDeploymentAppEnrollmentCorrelationV1(params.managedEnrollment);
                if ((!requiredSignInId && !usesInitialDeploymentAppPairing) || params.installationIdentity?.contentPublicKeyFingerprint !==
                    computeContentPublicKeyFingerprint(recipient.publicKey)) {
                    throw new MachineStorageModeMismatchError();
                }
                if (!("tag" in format) || tag !== format.tag) throw new MachineStorageModeMismatchError();
                if (restricted) {
                    // The registration route verifies the delegated installation binding.
                    if (!params.installationIdentity?.installationBinding
                        || !installationEnvelope || readEncryptedDataKeyEnvelopeV1Tag(installationEnvelope) !== ENCRYPTED_DATA_KEY_OTHER_TAG) {
                        throw new MachineStorageModeMismatchError();
                    }
                }
            } else {
                const reason = admission?.reason ?? "encryption_inconsistent";
                if (restricted || format.kind !== "legacy") {
                    throw new AccountRecipientKeyUnavailableError(reason);
                }
                if (typeof params.dataEncryptionKey === "string" && (!envelope || !isLegacyEncryptedDataKeyEnvelopeV1(envelope))) {
                    throw new MachineStorageModeMismatchError();
                }
            }
        }
        const machineCap = await admitRegisteredPersistentMachineInTx(tx, {
            accountId: params.accountId,
            replacesMachineId: params.installationIdentity?.replacesMachineId,
            env: await readHomeEffectiveEnv({ tx }),
            now: await readTransactionDatabaseTime(tx),
        });
        if (!machineCap.ok) {
            throw new MachineRegistrationLimitError(
                machineCap.error === "plan_config_unavailable" ? "plan_config_unavailable" : "registered_persistent_machines_limit",
                machineCap.limit,
                machineCap.current,
            );
        }
    }

    // A Restricted computer can't seal its own keys: whoever signed for it did, its controller or the member's own device.
    const sealedForManagedId = restricted?.managedEnrollment?.managedId
        ?? (params.managedEnrollment && 'managedId' in params.managedEnrollment ? params.managedEnrollment.managedId : undefined);
    const issuedSelfBinding = restricted && sealedForManagedId
        ? readManagedAdmissionState((await tx.managedMachine.findUniqueOrThrow({ where: { id: sealedForManagedId },
            select: { admittedInput: true } })).admittedInput).restrictedKeySelfBinding : undefined;
    const installationKeySelfBindingV1 = restricted
        ? issuedSelfBinding?.machineId === params.machineId && issuedSelfBinding.installationId === restricted.installationId
            ? copyToArrayBufferBytes(decodeBase64(issuedSelfBinding.seal)) : undefined
        : params.installationIdentity?.installationKeySelfBindingV1;
    const machine = await tx.machine.create({
        data: encodeMachineStoredContent({
            id: params.machineId,
            kind: params.kind,
            accountId: params.accountId,
            metadata: params.metadata,
            metadataVersion: 1,
            ...(restricted ? { accessClass: 'restricted' as const, installationDataEncryptionKey: installationEnvelope } : {}),
            daemonState: params.daemonState || null,
            daemonStateVersion: params.daemonState ? 1 : 0,
            dataEncryptionKey: params.dataEncryptionKey
                ? copyToArrayBufferBytes(Buffer.from(params.dataEncryptionKey, "base64"))
                : undefined,
            ...(params.runnerContentKeyBinding !== undefined
                ? { runnerContentKeyBinding: params.runnerContentKeyBinding }
                : {}),
            ...(params.installationIdentity
                ? {
                    installationId: params.installationIdentity.installationId,
                    installationPublicKey: params.installationIdentity.installationPublicKey,
                    installationXWingPublicKey: params.installationIdentity.installationXWingPublicKey,
                    installationXWingKeySignature: params.installationIdentity.installationXWingKeySignature,
                    ...(params.installationIdentity.installationBinding
                        ? { installationBinding: params.installationIdentity.installationBinding } : {}),
                    ...(!isPlainMachineDataKeyMarker(params.dataEncryptionKey) && installationKeySelfBindingV1
                        ? { installationKeySelfBindingV1 } : {}),
                }
                : {}),
            contentPublicKeyFingerprint: resolveMachineContentPublicKeyFingerprintForStorage({
                dataEncryptionKey: params.dataEncryptionKey,
                contentPublicKeyFingerprint: params.installationIdentity
                    ? params.installationIdentity.contentPublicKeyFingerprint
                    : params.contentPublicKeyFingerprint,
            }),
            active: false,
        }),
    }).then(decodeMachineStoredContent);

    await bindMachineRegistrationCredentialInTx(tx, machine, params);

    const machineReplacement = isPersistentMachine(machine) && params.installationIdentity?.replacesMachineId
        ? await applyVerifiedMachineRegistrationReplacement({
            tx,
            accountId: params.accountId,
            replacementMachineId: machine.id,
            replacesMachineId: params.installationIdentity.replacesMachineId,
            reason: params.replacementReason,
            signInId: readMachineRegistrationCredentialToBind(machine, params),
        })
        : null;

    if (params.managedEnrollment) await linkMachineEnrollmentInTx(tx, params.managedEnrollment, params.accountId, machine.id, declarationBodies, params.signInId);
    await assertMachineInstallationSignInBoundInTx(tx, machine.id, requiredSignInId);
    const [enrolled] = params.managedEnrollment
        ? await withManagedWakeAvailabilityInTx(tx, [await tx.machine.findUniqueOrThrow({ where: { id: machine.id }, select: {
            managedResource: true,
        } })])
        : [{ managedResource: null, managedWakeAvailability: undefined }];
    const child = params.managedEnrollment ? await readMachineDevcontainerChildInTx(tx, machine.id) : null;
    const access = child ? await resolveMachineAccessInTx(tx, { actorAccountId: params.accountId, machineId: machine.id }) : null;
    const devcontainerChild = access?.accessState === 'ready' ? child : null;
    const cursor = await markAccountChanged(tx, {
        accountId: params.accountId,
        kind: "machine",
        entityId: machine.id,
    });

    afterTx(tx, () => {
        // Legacy inventory subscribers cannot distinguish temporary Machines.
        if (isPersistentMachine(machine)) {
            const newMachinePayload = buildNewMachineUpdate({ ...machine, ...enrolled, devcontainerChild }, cursor.resolveCursor(), randomKeyNaked(12));
            eventRouter.emitUpdate({
                userId: params.accountId,
                payload: newMachinePayload,
                recipientFilter: { type: "user-scoped-only" },
            });
        }

        const updatePayload = buildUpdateMachineUpdate(
            machine.id,
            cursor.resolveCursor(),
            randomKeyNaked(12),
            { version: 1, value: params.metadata },
            undefined,
            { keyBasis: serializeMachineKeyBasis(machine), devcontainerChild },
        );
        eventRouter.emitUpdate({
            userId: params.accountId,
            payload: updatePayload,
            recipientFilter: { type: "machine-scoped-only", machineId: machine.id },
        });
    });

    return { machine: { ...machine, managedResource: enrolled.managedResource }, machineReplacement };
}

export type RevokeMachineInTxResult =
    | Readonly<{ ok: false; reason: "machine_not_found" }>
    | Readonly<{
        ok: true;
        machine: Awaited<ReturnType<Tx["machine"]["update"]>>;
        deletedAccessKeys: number;
    }>;

export async function revokeMachineInTx(
    tx: Tx,
    params: Readonly<{ accountId: string; machineId: string; lifecyclePoolSelections?: WorkflowLifecyclePoolSelections }>,
): Promise<RevokeMachineInTxResult> {
    const machine = await tx.machine.findFirst({
        where: { accountId: params.accountId, id: params.machineId },
        select: {
            kind: true,
            revokedAt: true,
            replacedByMachineId: true,
            deploymentAppDeploymentId: true,
            dataEncryptionKey: true,
            managedResource: { select: { id: true } },
        },
    });
    if (!machine) return { ok: false, reason: "machine_not_found" };

    const withdrawsContentReader = isPersistentMachine(machine) && !machine.revokedAt && !machine.replacedByMachineId
        && !machine.deploymentAppDeploymentId && !machine.managedResource && !isPlainMachineDataKeyMarker(machine.dataEncryptionKey);
    const revokedAt = machine.revokedAt ?? new Date();
    // Open turns end with their computer, as when the Home deletes it. A temporary Runner is revoked by its own Session's
    // end, an App's Machine holds no Session, and a replaced Machine's Sessions go on at its successor.
    const endsSessionsOfHomeId = isPersistentMachine(machine) && !machine.deploymentAppDeploymentId && !machine.replacedByMachineId
        ? await readCurrentServerIdentityId(process.env, tx) ?? undefined : undefined;
    let updated: Awaited<ReturnType<Tx["machine"]["update"]>> | undefined;
    let invalidatedSessionBindings: Readonly<{ accountId: string; sessionId: string }>[] = [];
    let deletedAccessKeys = 0;

    // Automation owns assignment removal and stranded-Run settlement. Its
    // composition acquires the Account fence before invoking this mutation.
    await removeAutomationMachineAssignmentsTx({
        tx,
        accountId: params.accountId,
        machineId: params.machineId,
        lifecyclePoolSelections: params.lifecyclePoolSelections,
        endsSessionsOfHomeId,
        ...(withdrawsContentReader ? { accountFenceIntent: "exclusive" as const } : {}),
        markMachineUnavailableTx: async (fencedTx) => {
            invalidatedSessionBindings = await readMachineAccessKeySessionBindingsInTx(fencedTx, {
                accountId: params.accountId,
                machineId: params.machineId,
            });
            if (endsSessionsOfHomeId !== undefined) await closeInstalledMachinePublishersInTx(fencedTx, {
                homeId: endsSessionsOfHomeId, machineId: params.machineId, deleted: true, openTurnsOnly: true,
                requestId: `machine-removed:${params.machineId}` });
            updated = await fencedTx.machine.update({
                where: {
                    accountId_id: {
                        accountId: params.accountId,
                        id: params.machineId,
                    },
                },
                data: { active: false, revokedAt, contentRootUpgradeV1: getActivePrismaRuntime().DbNull },
            }).then(decodeMachineStoredContent);
            await endMachineUsageLimitWaitsInTx(fencedTx, params.machineId);
            const deleted = await fencedTx.accessKey.deleteMany({
                where: {
                    machineId: params.machineId,
                },
            });
            deletedAccessKeys = deleted.count;
            await deleteMachineSessionSecretGrantsInTx(fencedTx, params.machineId);
            await fencedTx.simpleCache.deleteMany({
                where: {
                    key: {
                        in: [
                            machineRecoveryNoticeRequestKey(params.accountId, params.machineId),
                            managedServerEnrollmentKey(params.accountId, params.machineId),
                        ],
                    },
                },
            });
        },
    });

    if (!updated) throw new Error("Revoked machine update did not execute");
    const revokedMachine = updated;

    await revokeLegacyMachinePairingsInTx(tx, params.accountId, revokedMachine);
    if (revokedMachine.signInId) await revokeAccountSignInInTx(tx, params.accountId, revokedMachine.signInId);
    if (withdrawsContentReader) await completeAccountContentRootUpgradeInTx(tx, params.accountId);
    await removeMachinePluginDeclarationsInTx(tx, params);
    await invalidateManagedWakeControllerInTx(tx, revokedMachine.id);
    const cursor = await markAccountChanged(tx, {
        accountId: params.accountId,
        kind: "machine",
        entityId: revokedMachine.id,
    });

    afterTx(tx, () => {
        eventRouter.disconnectMachineAndSessionSockets({
            accountId: params.accountId,
            machineId: params.machineId,
            signInId: revokedMachine.signInId,
            sessionBindings: invalidatedSessionBindings,
        });
        eventRouter.emitUpdate({
            userId: params.accountId,
            payload: buildUpdateMachineUpdate(
                revokedMachine.id,
                cursor.resolveCursor(),
                randomKeyNaked(12),
                undefined,
                undefined,
                { active: false, revokedAt: revokedAt.getTime(), devcontainerChild: null },
            ),
            recipientFilter: isPersistentMachine(revokedMachine)
                ? { type: "user-scoped-only" }
                : { type: "machine-scoped-only", machineId: revokedMachine.id },
        });
    });

    return { ok: true, machine: revokedMachine, deletedAccessKeys };
}
