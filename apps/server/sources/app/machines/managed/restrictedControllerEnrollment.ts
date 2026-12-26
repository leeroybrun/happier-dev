import { createHash } from 'node:crypto';
import type { z } from 'zod';
import type { AccountPqCurrentBindingProof } from '@happier-dev/protocol/crypto/accountPqCurrentBinding';
import type { AccountArmedWorkflowGrantV1 } from '@happier-dev/protocol/automations/automationApiV3';
import { deriveManagedRestrictedMachineIdV1, type ManagedRestrictedEnrollmentActionV1Schema } from '@happier-dev/protocol/machines/enrollmentV1';
import type { MachineInstallationBindingV2, MachineInstallationBindingV3, MachineInstallationPublicFactsV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import type { ManagedEnrollmentCorrelationV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import type { RestrictedMachineCredentialScopeV1 } from '@happier-dev/protocol/auth/authToken';
import { verifyRestrictedMachineProof } from '@/app/machines/installationProof';
import { auth } from '@/app/auth/auth';
import { createAccountSignInInTx } from '@/app/auth/accountSignIns';
import { hasFullControllerInTx, readArmedWorkflowStartForRunInTx, readCurrentHostedArmedWorkflowGrantInTx } from '@/app/automations/automationArmingGrant';
import { readCurrentAccountPqBindingInTx } from '@/app/encryption/accountContentKeyAdmission';
import type { Tx } from '@/storage/inTx';
import { ManagedMachineError, readManagedEnrollmentAccountId, readManagedAdmissionState, readManagedJsonEqualityOperand, resolveManagedRowDeclarationInTx, sameManagedInput, type StoredManagedMachine } from './managedRows';
import { isStoredOpaquePresetMachine } from './managedMachineProjection';
import { readPrivateProvisionBrokerReceiptInTx } from './readPrivateProvisionBrokerReceipt';

type Issue = Extract<z.infer<typeof ManagedRestrictedEnrollmentActionV1Schema>['restrictedEnrollment'], { kind: 'issue' }>;
type EnrolledInstallation = MachineInstallationPublicFactsV1 & Readonly<{ machineId: string }>;

/** Resolve enrollment custody once for both controller preparation and pairing. `unattendedSignIn` is what may answer with nobody present. */
export async function readManagedEnrollmentAccessInTx(tx: Tx, row: StoredManagedMachine) {
    // A computer somebody else manages signs in as the member who asked for it: that person's own choice counts, not the managing person's.
    const enrollmentAccountId = readManagedEnrollmentAccountId(row);
    const member = enrollmentAccountId === row.custodianAccountId ? null
        : await tx.account.findUniqueOrThrow({ where: { id: enrollmentAccountId }, select: { cloudMachineDefaultAccess: true, encryptionMode: true } });
    // An encrypted member's key goes there only when they press "Give full access" for that computer.
    if (member?.encryptionMode === 'e2ee') return { accessClass: 'restricted' as const, controllerPairingAllowed: false, unattendedSignIn: 'restricted' as const };
    const memberSignIn = !member || member.cloudMachineDefaultAccess === 'full' ? 'full' as const : null;
    const declaration = await resolveManagedRowDeclarationInTx(tx, row);
    const identity = readManagedAdmissionState(row.admittedInput).computeInput?.enrollmentIdentity;
    if (declaration?.billing.location === 'local' && identity?.kind !== 'guestProcess') return { accessClass: 'full' as const, controllerPairingAllowed: true, unattendedSignIn: memberSignIn };
    const account = await tx.account.findUniqueOrThrow({ where: { id: row.custodianAccountId }, select: { cloudMachineDefaultAccess: true } });
    const accessClass = account.cloudMachineDefaultAccess === 'full' ? 'full' as const : 'restricted' as const;
    const unattendedSignIn = !member && accessClass !== 'full' ? null : memberSignIn;
    // Full custody pairs through the admitted controller for known local provisioning and for an
    // opaque preset, whose declaration Home cannot read. Cloud and unknown billing keep the present user.
    return { accessClass, unattendedSignIn, controllerPairingAllowed: accessClass === 'full'
        && (declaration?.billing.location === 'local' || isStoredOpaquePresetMachine(row)) };
}

/** This private lookup follows the already authenticated and validated controller enrollment origin. */
export async function readRestrictedControllerEnrollmentInTx(tx: Tx, row: StoredManagedMachine, requestId: string,
    controller: Readonly<{ machineId: string; installationId: string }>) {
    if (row.admittedActionRequestId !== requestId || readManagedEnrollmentAccountId(row) !== row.custodianAccountId
        || (row.controllerMachineId !== null && (row.controllerMachineId !== controller.machineId
            || row.controllerInstallationId !== controller.installationId))) {
        throw new ManagedMachineError('permission_denied');
    }
    const accountId = row.custodianAccountId;
    const current = await readArmedWorkflowStartForRunInTx(tx, {
        accountId, runId: requestId, placedTarget: row,
    });
    if (current.status === 'automation_rearm_required') throw new ManagedMachineError(current.status);

    const access = await readManagedEnrollmentAccessInTx(tx, row);
    if (access.accessClass === 'full') return { kind: 'full' as const };
    const accountBinding = await readCurrentAccountPqBindingInTx(tx, accountId);
    if (current.status === 'no_run') {
        if (!await hasFullControllerInTx(tx, accountId, controller.machineId, controller.installationId)) {
            throw new ManagedMachineError('no_trusted_machine_online');
        }
        const { encryptionMode } = await tx.account.findUniqueOrThrow({ where: { id: accountId }, select: { encryptionMode: true } });
        if (encryptionMode === 'plain') return { kind: 'machine-plain' as const };
        if (!accountBinding) throw new ManagedMachineError('controller_pairing_required');
        return { kind: 'machine' as const, accountBinding: accountBinding.proof };
    }
    if (current.status !== 'available' || !accountBinding) throw new ManagedMachineError('automation_rearm_required');
    return { kind: 'restricted' as const, grant: current.grant,
        accountBinding: accountBinding.proof, frozenInputs: current.frozenInputs };
}

/** The controller signed for this computer with its own key; Home admits only the pairing it holds for that controller now. */
export async function issueRestrictedControllerMachineEnrollmentInTx(tx: Tx, input: Readonly<{
    homeId: string; accountId: string; row: StoredManagedMachine; requestId: string; controllerMachineId: string;
    accountBinding: AccountPqCurrentBindingProof; installationBinding: MachineInstallationBindingV3;
    installationKeySelfBindingV1: string;
}>) {
    const { homeId, accountId, row, requestId, accountBinding, installationBinding } = input;
    const managedId = row.id;
    const controller = await tx.machine.findUnique({ where: { id: input.controllerMachineId }, select: { installationBinding: true } });
    if (!sameManagedInput(controller?.installationBinding, installationBinding.approver)) throw new ManagedMachineError('controller_pairing_required');
    const { installationId, installationEd25519Pk, installationXWingPk } = installationBinding;
    const machineId = deriveManagedRestrictedMachineIdV1({ homeId, accountId, managedId, installationId });
    const expected = { v: 1 as const, homeId, accountId, machineId, installationId, installationEd25519Pk, installationXWingPk };
    if (!await verifyRestrictedMachineProof({ binding: installationBinding, expected, accountMlDsa65Pk: accountBinding.binding.mlDsa65Pk })) {
        throw new ManagedMachineError('permission_denied');
    }
    const { token } = await mintRestrictedControllerEnrollmentInTx(tx, {
        homeId, accountId, managedId, requestId, installationBinding, armingGrantId: null,
    });
    await retainRestrictedKeySelfBindingInTx(tx, row, { machineId, installationId, seal: input.installationKeySelfBindingV1 });
    return { token };
}

/** Registration writes it once, for exactly this computer. */
export async function retainRestrictedKeySelfBindingInTx(tx: Tx, row: StoredManagedMachine,
    restrictedKeySelfBinding: NonNullable<ReturnType<typeof readManagedAdmissionState>['restrictedKeySelfBinding']>) {
    const updated = await tx.managedMachine.updateMany({
        where: { id: row.id, admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } },
        data: { admittedInput: { ...readManagedAdmissionState(row.admittedInput), restrictedKeySelfBinding } },
    });
    if (updated.count !== 1) throw new ManagedMachineError('request_conflict');
}

/** A plain Account has no key to sign with; its Full computer names the installation and Home's own sign-in limits it. */
export async function issueRestrictedPlainMachineEnrollmentInTx(tx: Tx, input: Readonly<{
    homeId: string; accountId: string; managedId: string; requestId: string; installation: MachineInstallationPublicFactsV1;
}>) {
    const { installation, ...allocation } = input;
    const machineId = deriveManagedRestrictedMachineIdV1({ ...allocation, installationId: installation.installationId });
    const { token } = await mintRestrictedControllerEnrollmentInTx(tx, { ...allocation,
        installationBinding: { ...installation, machineId }, armingGrantId: null });
    return { token };
}

/** Mint an exact installation bearer only for a currently armed, Account-signed delivery. */
export async function issueRestrictedControllerEnrollmentInTx(tx: Tx, input: Readonly<{
    grant: AccountArmedWorkflowGrantV1;
    accountBinding: AccountPqCurrentBindingProof;
    managedId: string;
    runId: string;
    registration: Omit<Issue, 'kind'>;
}>) {
    const { grant, accountBinding, runId, managedId, registration } = input;
    const { installationBinding, restrictedRunGrant } = registration;
    const { installationId, installationEd25519Pk, installationXWingPk, machineId } = installationBinding;
    const { homeId, accountId, automationId, templateVersion, armingGrantId } = grant;
    const expected = { v: 1 as const, homeId, accountId, machineId, installationId, installationEd25519Pk, installationXWingPk };
    const delegation = grant.armingDelegation;
    if (!delegation || delegation.delegate.kind !== 'teamController'
        || delegation.delegate.accountId !== accountId) throw new ManagedMachineError('permission_denied');
    const { mlDsa65Pk: _delegateKey, ...delegate } = delegation.delegate;
    if (!await verifyRestrictedMachineProof({
        binding: installationBinding, expected, accountMlDsa65Pk: accountBinding.binding.mlDsa65Pk,
        delegated: { currentArm: grant, presetId: delegation.presetId, delegate,
            scope: { homeId, accountId, machineId, installationId, installationEd25519Pk, installationXWingPk,
                automationId, templateVersion, armingGrantId, runId, automationRunId: runId, managedId } },
        run: { scope: { automationId, templateVersion, armingGrantId, runId, managedId }, grant: restrictedRunGrant },
    })) {
        throw new ManagedMachineError('permission_denied');
    }
    const { token } = await mintRestrictedControllerEnrollmentInTx(tx, {
        homeId, accountId, managedId, requestId: runId, installationBinding, armingGrantId,
    });
    return { token };
}

/** Called after the hosted allocation owner verifies the current V2 binding, under its enrollment fence. */
export async function issueHostedRestrictedEnrollmentInTx(tx: Tx, input: Readonly<{
    installationBinding: MachineInstallationBindingV2;
    managedId: string;
    requestId: string;
    boundSignInId?: string | null;
}>) {
    const { installationBinding, managedId, requestId, boundSignInId } = input;
    const { homeId, accountId, delegation } = installationBinding;
    return await mintRestrictedControllerEnrollmentInTx(tx, {
        homeId, accountId, managedId, requestId, installationBinding,
        armingGrantId: delegation.armingGrantId, boundSignInId,
    });
}

/** Confirm the durable credential, installation and current arm through the existing registration endpoint. */
export async function confirmHostedRestrictedEnrollmentInTx(tx: Tx, input: Readonly<{
    accountId: string;
    scope?: RestrictedMachineCredentialScopeV1;
    signInId?: string;
    tokenEpoch?: number;
    enrollment: ManagedEnrollmentCorrelationV1;
    binding: MachineInstallationBindingV2;
}>): Promise<'confirmed' | 'credential_scope_denied' | 'automation_rearm_required'> {
    const { accountId, scope, enrollment, binding, signInId, tokenEpoch } = input;
    if (!scope?.managedEnrollment || !signInId || scope.homeId !== enrollment.homeId
        || scope.homeId !== binding.homeId || binding.accountId !== accountId
        || binding.machineId !== scope.machineId || binding.installationId !== scope.installationId
        || scope.managedEnrollment.managedId !== enrollment.managedId
        || scope.managedEnrollment.requestId !== enrollment.requestId || enrollment.controller || 'resource' in enrollment) {
        return 'credential_scope_denied';
    }
    const [signIn, managed] = await Promise.all([
        auth.isSignedCredentialCurrent(tx, { accountId, signInId, tokenEpoch }),
        tx.managedMachine.findFirst({
            where: { id: enrollment.managedId, homeId: enrollment.homeId, custodianAccountId: accountId,
                admittedActionRequestId: enrollment.requestId, intentRevision: enrollment.expectedIntentRevision,
                enrolledMachineId: scope.machineId, creationState: 'active', allocation: 'bound', desired: 'start',
                archivedAt: null, controllerMachineId: null, controllerInstallationId: null },
            select: { presetId: true, admittedInput: true, enrolledMachine: { select: {
                accessClass: true, installationId: true, installationBinding: true, signInId: true,
                installationDataEncryptionKey: true, revokedAt: true, replacedByMachineId: true,
            } } },
        }),
    ]);
    const guest = managed?.enrolledMachine;
    if (signIn?.signIn?.machineId !== scope.machineId || !managed?.presetId || !guest
        || guest.accessClass !== 'restricted' || guest.signInId !== signInId || guest.revokedAt || guest.replacedByMachineId
        || !guest.installationDataEncryptionKey || guest.installationId !== scope.installationId
        || !sameManagedInput(guest.installationBinding, binding)) return 'credential_scope_denied';
    const privateReceipt = await readPrivateProvisionBrokerReceiptInTx(tx, {
        accountId, homeId: enrollment.homeId, runId: enrollment.requestId, presetId: managed.presetId,
        managedId: enrollment.managedId, admittedInput: managed.admittedInput,
    });
    if (privateReceipt.kind !== 'absent') {
        return privateReceipt.kind === 'verified' && sameManagedInput(privateReceipt.receipt.installationBinding, binding)
            ? 'confirmed' : 'automation_rearm_required';
    }
    const arm = await readCurrentHostedArmedWorkflowGrantInTx(tx, {
        accountId, homeId: enrollment.homeId, runId: enrollment.requestId, presetId: managed.presetId,
    });
    return arm && sameManagedInput(arm.armingDelegation, binding.delegation) ? 'confirmed' : 'automation_rearm_required';
}

async function mintRestrictedControllerEnrollmentInTx(tx: Tx, input: Readonly<{
    homeId: string; accountId: string; managedId: string; requestId: string;
    installationBinding: EnrolledInstallation; armingGrantId: string | null;
    boundSignInId?: string | null;
}>) {
    const { homeId, accountId, managedId, requestId, installationBinding, armingGrantId } = input;
    const { machineId, installationId, installationEd25519Pk, installationXWingPk } = installationBinding;
    // Replayed issuance for the same attempt and immutable recipient reuses the sign-in.
    const signInId = `managed_restricted_${createHash('sha256').update(JSON.stringify([homeId, accountId, requestId,
        managedId, armingGrantId, machineId, installationId, installationEd25519Pk, installationXWingPk])).digest('hex')}`;
    const retained = await tx.accountSignIn.findUnique({ where: { id: signInId }, select: { id: true } });
    if (input.boundSignInId !== undefined && (input.boundSignInId !== signInId || !retained)) {
        throw new ManagedMachineError('enrollment_retired');
    }
    if (!retained) {
        // Reissuing a revoked sign-in must never replace a registered installation.
        if (await tx.machine.findUnique({ where: { id: machineId }, select: { id: true } })) throw new ManagedMachineError('enrollment_retired');
        await createAccountSignInInTx(tx, { id: signInId, accountId, kind: 'terminal', method: 'restricted_managed_enrollment' });
    }
    const token = await auth.createTokenInTx(tx, accountId, { restrictedMachine: { v: 1, homeId, machineId, installationId, managedEnrollment: { managedId, requestId } } }, {
        signIn: { existing: signInId }, kind: 'restricted_machine', authority: 'account_automation',
    });
    return { token, signInId };
}
