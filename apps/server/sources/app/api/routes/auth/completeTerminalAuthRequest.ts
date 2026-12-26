import { createAccountSignInInTx } from "@/app/auth/accountSignIns";
import { type Tx } from "@/storage/inTx";
import { evaluateProvisioningResponsePolicy, type ProvisioningResponseKind } from "./provisioningResponsePolicy";
import { sameManagedInput } from "@/app/machines/managed/managedRows";
import { deploymentAppTerminalEnrollmentIsActiveInTx } from "@/app/deployments/deploymentAppEnrollment";
import { resolveCurrentAuthenticationEvidenceInTx } from "@/app/auth/authenticationEvidence";
import { AuthTokenAuthenticationEvidenceSnapshotV1Schema, type AuthTokenAuthenticationEvidenceV1 } from "@happier-dev/protocol/auth/authToken";
import { type TerminalApprovalSuccess } from "@happier-dev/protocol/auth/terminalApproval";
import { MachineInstallationPairingCandidateV1Schema,
    MachineInstallationStoredBindingSchema, selectMachineInstallationBindingPayloadV1,
    verifyMachineInstallationBindingV1, type MachineInstallationStoredBinding,
} from "@happier-dev/protocol/machines/identity/machineInstallationBindingV1";

/**
 * Admit a signature only over the relayed installation facts for the approving
 * Account. Before the Account has post-quantum keys nothing can be restricted,
 * so the pairing completes Full and the receipt omits `installationBinding`.
 */
export async function verifyApprovedInstallationBinding(input: Readonly<{
    binding: unknown;
    candidate: unknown;
    homeId: string;
    accountId: string;
    accountSigningPublicKey: Uint8Array | null;
}>): Promise<MachineInstallationStoredBinding | "account_not_enrolled" | null> {
    if (!input.accountSigningPublicKey) return "account_not_enrolled";
    const expected = selectMachineInstallationBindingPayloadV1({
        candidate: input.candidate, homeId: input.homeId, accountId: input.accountId,
    });
    if (!expected) return null;
    return await verifyMachineInstallationBindingV1({
        binding: input.binding, expected,
        accountMlDsa65Pk: Buffer.from(input.accountSigningPublicKey).toString("base64url"),
    });
}

/** A request is claimed only after its response; one consumed without a response was declined by a person. */
export function isTerminalAuthRequestDeclined(request: Readonly<{
    response: string | null; responseAccountId: string | null; claimedAt: Date | null;
}>): boolean {
    return request.claimedAt !== null && request.response === null && request.responseAccountId === null;
}

/** Complete the admitted terminal request in its caller's authorization transaction. */
export async function completeTerminalAuthRequestInTx(tx: Tx, input: Readonly<{
    accountId: string;
    publicKeyHex: string;
    response: string;
    responseKind: ProvisioningResponseKind;
    restricted: boolean;
    requestedUnattendedAccess: boolean;
    submittedInstallationBinding?: unknown;
    bindingHomeId: string | null;
    requestHomeEnv: NodeJS.ProcessEnv;
    authenticationEvidence: readonly AuthTokenAuthenticationEvidenceV1[] | undefined;
    isTerminalAuthExpired: (createdAt: Date) => boolean;
    signInMethod?: "terminal_pairing" | "deployment_app" | "managed_pairing";
}>) {
    const { publicKeyHex, responseKind, restricted, requestedUnattendedAccess, submittedInstallationBinding,
        bindingHomeId, requestHomeEnv, isTerminalAuthExpired } = input;
    const capturesApprovalEpoch = requestedUnattendedAccess || restricted || input.signInMethod === "managed_pairing";
    const approved = (hasEvidenceSnapshot: boolean, storedBinding: MachineInstallationStoredBinding | null) => {
        const receipt: TerminalApprovalSuccess = {
            success: true,
            ...(requestedUnattendedAccess && !hasEvidenceSnapshot ? { unattendedTeamAccess: "authentication_evidence_unavailable" as const } : {}),
            ...(storedBinding ? { installationBinding: "stored" as const, machineId: storedBinding.machineId } : {}),
        };
        return { status: "success", receipt, binding: storedBinding } as const;
    };
    const authRequest = await tx.terminalAuthRequest.findUnique({
        where: { publicKey: publicKeyHex },
    });
    if (!authRequest) return { status: "not_found" } as const;
    if (isTerminalAuthExpired(authRequest.createdAt)) {
        await tx.terminalAuthRequest.deleteMany({ where: { id: authRequest.id } });
        return { status: "expired" } as const;
    }
    if (isTerminalAuthRequestDeclined(authRequest)) return { status: "not_found" } as const;
    if (!authRequest.supportsV2) return { status: "update_required" } as const;
    if (authRequest.deploymentAppEnrollment !== null && !await deploymentAppTerminalEnrollmentIsActiveInTx(
        tx, authRequest.deploymentAppEnrollment, input.accountId)) return { status: 'enrollment_unavailable' } as const;

    const account = await tx.account.findUnique({
        where: { id: input.accountId },
        select: {
            publicKey: true,
            encryptionMode: true,
            contentPublicKey: true,
            contentPublicKeySig: true,
            pqRecoveryRotationProofV1: true,
            pqSigningPublicKey: true,
            tokenEpoch: true,
        },
    });
    if (!account) return { status: "material_unavailable" } as const;
    const candidate = MachineInstallationPairingCandidateV1Schema.safeParse(authRequest.installationBindingCandidate);
    if (restricted) {
        if (!authRequest.claimSecretHash || authRequest.deploymentAppEnrollment !== null
            || candidate.data?.supportsRestrictedMachine !== true) return { status: "update_required" } as const;
        const binding = MachineInstallationStoredBindingSchema.safeParse(submittedInstallationBinding);
        if (!binding.success) return { status: "installation_binding_invalid" } as const;
        // A paired computer answered with its own key; Home admits only the pairing it holds for that computer now.
        if (binding.data.v === 3) {
            const { approver } = binding.data;
            const answering = await tx.machine.findUnique({ where: { accountId_id: { accountId: input.accountId, id: approver.machineId } },
                select: { installationBinding: true, accessClass: true, revokedAt: true, replacedByMachineId: true } });
            if (!answering || answering.accessClass !== "full" || answering.revokedAt || answering.replacedByMachineId
                || !sameManagedInput(answering.installationBinding, approver)) return { status: "installation_binding_invalid" } as const;
        }
    }
    const policy = await evaluateProvisioningResponsePolicy({
        tx, accountId: input.accountId, account,
        responseBase64: input.response,
        responseKind,
        allowRotatedTerminal: authRequest.claimSecretHash !== null && authRequest.deploymentAppEnrollment === null,
        allowAccountSigningKeyPin: !restricted && submittedInstallationBinding !== undefined
            && candidate.data?.supportsAccountSigningKeyPin === true,
        allowRestrictedMachine: restricted,
    });
    if (policy.status === "rejected") {
        return { status: "policy_rejected", reason: policy.reason } as const;
    }
    if (policy.status === "recipient_key_unavailable") return policy;
    const verifiedBinding = submittedInstallationBinding === undefined || bindingHomeId === null
        ? null
        : await verifyApprovedInstallationBinding({
            binding: submittedInstallationBinding,
            candidate: authRequest.installationBindingCandidate,
            homeId: bindingHomeId,
            accountId: input.accountId,
            accountSigningPublicKey: account.pqSigningPublicKey,
        });
    if ((submittedInstallationBinding !== undefined && verifiedBinding === null)
        || (restricted && verifiedBinding === "account_not_enrolled")) {
        return { status: "installation_binding_invalid" } as const;
    }
    const installationBinding = verifiedBinding === "account_not_enrolled" ? null : verifiedBinding;

    if (authRequest.response !== null || authRequest.responseAccountId !== null) {
        const existingAuthorized = authRequest.approvalTokenEpoch !== null;
        return authRequest.response === input.response
            && authRequest.responseAccountId === input.accountId
            && existingAuthorized === capturesApprovalEpoch
            ? approved(authRequest.authenticationEvidence !== null, authRequest.installationBinding === null
                ? null : MachineInstallationStoredBindingSchema.parse(authRequest.installationBinding))
            : { status: "already_completed" } as const;
    }
    const evidence = requestedUnattendedAccess
        ? await resolveCurrentAuthenticationEvidenceInTx(tx, {
            env: requestHomeEnv,
            accountId: input.accountId,
            evidence: input.authenticationEvidence,
        })
        : [];
    const evidenceSnapshot = evidence.length > 0
        ? AuthTokenAuthenticationEvidenceSnapshotV1Schema.parse({ v: 1, evidence })
        : null;
    const completed = await tx.terminalAuthRequest.updateMany({
        where: {
            id: authRequest.id,
            response: null,
            responseAccountId: null,
            claimedAt: null,
        },
        data: {
            response: input.response,
            responseAccountId: input.accountId,
            authenticationEvidence: evidenceSnapshot,
            approvalTokenEpoch: capturesApprovalEpoch ? account.tokenEpoch : null,
            ...(installationBinding === null ? {} : { installationBinding }),
        },
    });
    if (completed.count === 1) {
        await createAccountSignInInTx(tx, {
            id: authRequest.id,
            accountId: input.accountId,
            kind: "terminal",
            method: input.signInMethod ?? (authRequest.deploymentAppEnrollment ? "deployment_app" : "terminal_pairing"),
            notify: true,
        });
        return approved(evidenceSnapshot !== null, installationBinding);
    }
    const raced = await tx.terminalAuthRequest.findUnique({
        where: { id: authRequest.id },
        select: { response: true, responseAccountId: true, claimedAt: true, approvalTokenEpoch: true, authenticationEvidence: true, installationBinding: true },
    });
    if (raced && isTerminalAuthRequestDeclined(raced)) return { status: "not_found" } as const;
    return raced?.response === input.response
        && raced.responseAccountId === input.accountId
        && (raced.approvalTokenEpoch !== null) === capturesApprovalEpoch
        ? approved(raced.authenticationEvidence !== null, raced.installationBinding === null
            ? null : MachineInstallationStoredBindingSchema.parse(raced.installationBinding))
        : { status: "already_completed" } as const;
}

/** Preserve the terminal completion owner's typed refusal at either approval entry. */
export function terminalAuthCompletionFailure(outcome: Exclude<Awaited<ReturnType<typeof completeTerminalAuthRequestInTx>>, { status: "success" }>) {
    switch (outcome.status) {
        case "expired":
        case "not_found": return { statusCode: 404, error: "Request not found" } as const;
        case "update_required": return { statusCode: 426, error: "terminal_provisioning_update_required" } as const;
        case "material_unavailable": return { statusCode: 409, error: "provisioning_material_unavailable" } as const;
        case "recipient_key_unavailable": return { statusCode: 409, error: outcome.status, reason: outcome.reason } as const;
        case "already_completed": return { statusCode: 409, error: "already_completed" } as const;
        case "enrollment_unavailable": return { statusCode: 409, error: "enrollment_unavailable" } as const;
        case "installation_binding_invalid": return { statusCode: 409, error: "installation_binding_invalid" } as const;
        case "policy_rejected": return outcome.reason === "invalid_provisioning_response"
            ? { statusCode: 400, error: outcome.reason } as const
            : { statusCode: 409, error: outcome.reason } as const;
    }
}
