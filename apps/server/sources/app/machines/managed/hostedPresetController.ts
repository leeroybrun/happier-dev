import { createCipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { getActivePrismaRuntime } from '@/storage/prisma';
import {
    MACHINE_PLAIN_DATA_KEY_MARKER,
    decodeBase64,
    encodePlainMachineStoredContent,
    encodeBase64,
    machineStoredContentMatchesAccountMode,
} from '@happier-dev/protocol';
import { packSessionDataKeyBundle, serializeSessionDataKeyValue } from '@happier-dev/protocol/crypto/sessionDataKeyBundleV0';
import { deriveAccountEncryptionCurrentnessFromRow, projectResourceBirthRecipientState, readAccountResourceRecipientAdmissionsInTx,
    type AccountResourceRecipientAdmission } from '@/app/encryption/accountContentKeyAdmission';
import { deriveAccountRecipientEnvelopeReadinessFromRow } from '@/app/encryption/accountRecipientEnvelopeReadiness';
import { accountSealRecipientFingerprint, sealDataKeyForAccountRecipient } from '@/app/encryption/sealToAccountRecipient';
import { resolveResourceBirthEnvelopeV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { derivePrivateProvisionBrokerIdsV1, type PrivateProvisionBrokerOccurrenceV1 } from '@happier-dev/protocol/machines/managed/privateProvisionBrokerV1';
import { readAutomationRunPresetPlacement } from '@/app/automations/automationRunPresetPlacement';
import { AUTOMATION_RUN_RELEASED_STATES } from '@/app/automations/automationTypes';
import { acquireAccountSessionOwnerMetadataFenceInTx } from '@/app/encryption/accountSessionOwnerMetadataFence';
import { MachineInstallationPublicFactsV1Schema, type MachineInstallationBindingPayloadV1, type MachineInstallationStoredBinding, type MachineInstallationBindingV2, type MachineInstallationPublicFactsV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { deriveManagedRestrictedMachineIdV1, type ManagedHostedPlainEnrollmentRegistrationV1, type ManagedHostedRestrictedEnrollmentRegistrationV1 } from '@happier-dev/protocol/machines/enrollmentV1';
import { MachineInstallationBindingV2Schema } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import type { JsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { RestrictedArmingDelegationContextV1 } from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import { sealMachineInstallationDataKeyEnvelopeV1 } from '@happier-dev/protocol/machines/identity/machineInstallationDataKeyV1';
import { isMachineReachableV1 } from '@happier-dev/protocol/machines/machineReachabilityV1';
import { jsonPathEquals } from '@/storage/jsonPathFilter';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { verifyRestrictedMachineProof } from '@/app/machines/installationProof';
import { takesMachinePoolWork } from '@/app/machines/pools/machinePoolPresetMembers';
import { auth } from '@/app/auth/auth';
import { createAccountSignInInTx } from '@/app/auth/accountSignIns';
import { classifyMachineAvailabilityState } from '@/app/machines/machineStateGuards';
import { serializeMachinePresence } from '@/app/machines/machineSerialization';
import {
    assertMachineInstallationSignInBoundInTx,
    bindMachineRegistrationCredentialInTx,
    requireCurrentMachineInstallationSignInInTx,
} from '@/app/machines/machineMutations';
import { ManagedMachinePresetStoredContentV1Schema, openManagedMachinePresetRecipientProjectionWithDataKeyV1, type ManagedMachinePresetContentV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';
import { acceptHostedTermsOptInInTx } from '@/app/legal/termsAcceptance';
import { sandboxCredentialSource, type SandboxCredentialSource } from '@/app/sandboxes/sandboxLedger';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import type { Tx } from '@/storage/inTx';
import { admitManagedAcquire } from './managedAcquire';
import { issueHostedRestrictedEnrollmentInTx, readManagedEnrollmentAccessInTx } from './restrictedControllerEnrollment';
import { issueHostedRestrictedInstallationBindingInTx, openHostedArmedWorkflowPresetCopyInTx, readArmedWorkflowStartForRunInTx, readCurrentHostedArmedWorkflowGrantInTx, type PrivateProvisionStart } from '@/app/automations/automationArmingGrant';
import { resolveMachinePresetForAcquireInTx } from './machinePresetService';
import { isNeverReportedMachine, NEVER_REPORTED_MACHINE, readAdmittedOpaquePresetLaunch } from './managedMachineProjection';
export { isNeverReportedMachine, NEVER_REPORTED_MACHINE };
import { readPrivateProvisionBrokerReceiptInTx } from './readPrivateProvisionBrokerReceipt';
import {
    ManagedMachineError,
    type StoredPrivateProvisionBrokerSchema,
    invalidateManagedMachineInTx,
    projectManagedAcquisitionComputeInput,
    readManagedAcquisitionDigest,
    readManagedAdmissionState,
    readManagedJsonEqualityOperand,
    readManagedOpaquePresetContent,
    sameManagedInput,
    type StoredManagedMachine,
    type StoredManagedAdmission,
} from './managedRows';
import {
    bindPresetAcquiredMachineToAutomationRunInTx,
} from './managedWake';

export type HostedReadyPlacementModeV1 = 'hosted_offline' | 'trusted_handover';

export const HostedReadyPlacementV1Schema = z.strictObject({
    homeId: z.string().min(1),
    accountId: z.string().min(1),
    managedId: z.string().min(1),
    machineId: z.string().min(1),
    installationId: z.string().min(1),
    automationId: z.string().min(1),
    runId: z.string().min(1),
    automationRunId: z.string().min(1),
    templateVersion: z.number().int().nonnegative().optional(),
    placementMode: z.enum(['hosted_offline', 'trusted_handover']),
});

/**
 * Ready placement emitted ONLY after shared enrollment and first ready
 * observation of the credential-bound installation, carrying the frozen
 * `automationId` and `templateVersion` captured at Run admission (`33b4bf85c1f`).
 */
export type HostedReadyPlacementV1 = Readonly<z.infer<typeof HostedReadyPlacementV1Schema>>;

/**
 * Home-authenticated placement pin exposed for trusted pre-ready re-seal edges
 * (`RESTRICTED-E-1208`) so the trusted daemon can verify the pinned native
 * resource and exact frozen arming revision before re-sealing grant material.
 */
export type HostedPlacementPinV1 = Readonly<{
    homeId: string;
    accountId: string;
    managedId: string;
    presetId: string;
    nativeResource: unknown;
    automationId: string;
    runId: string;
    automationRunId: string;
    templateVersion?: number;
}>;

/**
 * Job-scoped Home-owned capability for Lane 6's stateless `runtime_worker`.
 * Strictly scoped to one `(homeId, requesterAccountId, requestId, presetId)` job;
 * never a persistent fake user `Machine` row and never mintable from external HTTP input.
 */
export type HostedPresetControllerJobCapability = Readonly<{
    kind: 'hosted_runtime_controller_job';
    homeId: string;
    requesterAccountId: string;
    requestId: string;
    presetId: string;
    /** The Machine Pool the Run's computer belongs to. */
    poolId?: string;
    hostedEscrowArmingGrantId?: string;
    privateProvision?: PrivateProvisionStart;
}>;

export async function issueHostedPresetControllerJobCapabilityInTx(tx: Tx, input: Readonly<{
    homeId: string;
    requesterAccountId: string;
    requestId: string;
    presetId: string;
    poolId?: string;
}>): Promise<HostedPresetControllerJobCapability> {
    if (await readCurrentServerIdentityId(process.env, tx) !== input.homeId) {
        throw new ManagedMachineError('admission_unavailable');
    }
    const account = await tx.account.findUnique({
        where: { id: input.requesterAccountId },
        select: { id: true, status: true },
    });
    const hostedPreset = await tx.managedMachinePreset.findFirst({
        where: {
            id: input.presetId, homeId: input.homeId, custodianAccountId: input.requesterAccountId,
            teamId: null, controllerMachineId: null, controllerInstallationId: null, archivedAt: null,
        },
        select: { launch: true },
    });
    if (!account || account.status !== 'active') {
        throw new ManagedMachineError('permission_denied');
    }
    let hostedEscrowArmingGrantId: string | undefined;
    let privateProvision: PrivateProvisionStart | undefined;
    if (hostedPreset && readAdmittedOpaquePresetLaunch(hostedPreset.launch).contentEncryptionMode === 'e2ee') {
        const start = await readArmedWorkflowStartForRunInTx(tx, {
            accountId: input.requesterAccountId, runId: input.requestId,
        });
        if ('privateProvision' in start && start.privateProvision) {
            privateProvision = start.privateProvision;
            if (privateProvision.arm.homeId !== input.homeId || privateProvision.arm.presetId !== input.presetId) {
                throw new ManagedMachineError('automation_rearm_required');
            }
        } else {
            const grant = await readCurrentHostedArmedWorkflowGrantInTx(tx, {
                accountId: input.requesterAccountId, runId: input.requestId, homeId: input.homeId, presetId: input.presetId,
            });
            if (!grant) throw new ManagedMachineError('automation_rearm_required');
            hostedEscrowArmingGrantId = grant.armingGrantId;
        }
    }
    return Object.freeze({
        kind: 'hosted_runtime_controller_job',
        homeId: input.homeId,
        requesterAccountId: input.requesterAccountId,
        requestId: input.requestId,
        presetId: input.presetId,
        ...(input.poolId ? { poolId: input.poolId } : {}),
        ...(hostedEscrowArmingGrantId ? { hostedEscrowArmingGrantId } : {}),
        ...(privateProvision ? { privateProvision } : {}),
    });
}

const hostedPresetPageSize = 32;
type HostedPresetPageCursor = Readonly<{ dueAt: Date; id: string }>;

export async function readHostedPresetAutomationRunJobsInTx(tx: Tx, input: Readonly<{
    homeId: string;
    legacy: boolean;
    after?: HostedPresetPageCursor;
    runIds?: readonly string[];
}>) {
    const after = input.after;
    const rows = await tx.automationRun.findMany({
        where: {
            ...(input.runIds ? { id: { in: [...input.runIds] } } : {}),
            state: 'queued',
            claimedByMachineId: null,
            assignments: { none: {} },
            automationId: { not: null },
            automation: { is: { enabled: true, deletedAt: null } },
            ...(input.legacy
                ? { admittedPresetPlacement: { equals: getActivePrismaRuntime().DbNull } }
                : { AND: [
                    { admittedPresetPlacement: jsonPathEquals(['kind'], 'hosted') },
                    { admittedPresetPlacement: jsonPathEquals(['homeId'], input.homeId) },
                ] }),
            ...(after ? { OR: [
                { dueAt: { gt: after.dueAt } },
                { dueAt: after.dueAt, id: { gt: after.id } },
            ] } : {}),
        },
        select: {
            id: true,
            automationId: true,
            accountId: true,
            dueAt: true,
            revision: true,
            errorCode: true,
            admittedPresetPlacement: true,
            automation: input.legacy ? { select: { templateCiphertext: true } } : false,
        },
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
        take: hostedPresetPageSize,
    });
    const jobs = rows.flatMap(row => {
        const placement = readAutomationRunPresetPlacement(row);
        if (row.automationId === null || !placement || placement.homeId !== input.homeId
            || placement.controllerMachineId !== undefined) return [];
        return [{
            runId: row.id,
            automationId: row.automationId,
            templateVersion: placement.templateVersion,
            requesterAccountId: row.accountId,
            presetId: placement.presetId,
            ...(placement.poolId ? { poolId: placement.poolId } : {}),
            revision: row.revision,
            errorCode: row.errorCode,
        }];
    });
    const last = rows.length === hostedPresetPageSize ? rows.at(-1) : undefined;
    return { jobs, next: last && { dueAt: last.dueAt, id: last.id } };
}

/** Computers a person's own press waits for, until their Happier has reported once. */
function pendingHomeCreationWhere(homeId: string) {
    return {
        homeId, controllerMachineId: null, controllerInstallationId: null, presetId: { not: null },
        creationState: 'active', desired: 'start', archivedAt: null,
        admittedInput: jsonPathEquals(['homeCreation', 'pending'], true),
        OR: [{ enrolledMachineId: null }, { enrolledMachine: { is: { ...NEVER_REPORTED_MACHINE, signInId: { not: null } } } }],
    } satisfies Prisma.ManagedMachineWhereInput;
}

export async function readPendingHomeCreationsInTx(tx: Tx, input: Readonly<{ homeId: string; requestIds?: readonly string[] }>): Promise<StoredManagedMachine[]> {
    return await tx.managedMachine.findMany({ where: { ...pendingHomeCreationWhere(input.homeId),
        ...(input.requestIds ? { admittedActionRequestId: { in: [...input.requestIds] } } : {}) }, orderBy: { id: 'asc' } });
}

/** A cancelled or deleted creation is refused before its next lasting step. */
export async function assertHomeCreationPendingInTx(tx: Tx, homeId: string, managedId: string): Promise<void> {
    if (await tx.managedMachine.count({ where: { ...pendingHomeCreationWhere(homeId), id: managedId } }) !== 1) throw new ManagedMachineError('intent_changed');
}

export function computeHostedPresetAcquireRequestEnvelopeDigest(input: Readonly<{
    homeId: string;
    requesterAccountId: string;
    requestId: string;
    presetId: string;
    hostedEscrowArmingGrantId?: string;
    privateProvision?: PrivateProvisionBrokerOccurrenceV1;
}>): string {
    const hash = createHash('sha256')
        .update(`hosted_preset_acquire_v1:${input.homeId}:${input.requesterAccountId}:${input.requestId}:${input.presetId}`);
    if (input.hostedEscrowArmingGrantId) hash.update(`:hosted_escrow:${input.hostedEscrowArmingGrantId}`);
    if (input.privateProvision) hash.update(`:private_broker:${input.privateProvision.arm.armId}:${input.privateProvision.scheduledFor}`);
    return hash.digest('hex');
}

const HOSTED_PRESET_PLACEMENT_PIN_MANAGED_SELECT = {
    id: true,
    homeId: true,
    custodianAccountId: true,
    controllerMachineId: true,
    controllerInstallationId: true,
    admittedActionRequestId: true,
    presetId: true,
    creationState: true,
    archivedAt: true,
    allocation: true,
    admittedInput: true,
    launch: true,
    resource: true,
} as const satisfies Prisma.ManagedMachineSelect;

type HostedPresetPlacementPinManagedRow = Pick<
    StoredManagedMachine,
    keyof typeof HOSTED_PRESET_PLACEMENT_PIN_MANAGED_SELECT
>;

type HostedPresetSandboxEscrowManagedRow = Pick<
    StoredManagedMachine,
    | 'homeId'
    | 'custodianAccountId'
    | 'admittedActionRequestId'
    | 'presetId'
    | 'controllerMachineId'
    | 'controllerInstallationId'
    | 'creationState'
    | 'archivedAt'
    | 'admittedInput'
    | 'launch'
>;

/** Opens the exact allocation snapshot with the current arm's copy key. */
export async function openHostedPresetSandboxEscrowInTx(tx: Tx, job: HostedPresetControllerJobCapability, managed: HostedPresetSandboxEscrowManagedRow) {
    const armingGrantId = job.hostedEscrowArmingGrantId;
    if (!armingGrantId || job.homeId !== managed.homeId || job.requesterAccountId !== managed.custodianAccountId
        || job.requestId !== managed.admittedActionRequestId || job.presetId !== managed.presetId
        || managed.controllerMachineId !== null || managed.controllerInstallationId !== null
        || managed.creationState !== 'active' || managed.archivedAt !== null
        || readManagedAcquisitionDigest(readManagedAdmissionState(managed.admittedInput))
            !== computeHostedPresetAcquireRequestEnvelopeDigest(job)) return null;
    const presetContent = readManagedOpaquePresetContent(managed);
    const retained = ManagedMachinePresetStoredContentV1Schema.safeParse(presetContent.content);
    const recipientEnvelope = presetContent.recipients[0]?.envelope;
    if (retained.data?.t !== 'encrypted' || !recipientEnvelope) return null;
    const copy = await openHostedArmedWorkflowPresetCopyInTx(tx, {
        accountId: job.requesterAccountId, runId: job.requestId, homeId: job.homeId, presetId: job.presetId, armingGrantId,
    });
    if (!copy) return null;
    const opened = await openManagedMachinePresetRecipientProjectionWithDataKeyV1({
        presetId: job.presetId,
        projection: { content: retained.data, recipientEnvelope },
        openDataKey: async () => decodeBase64(copy.copyDataKey),
    });
    return opened ? { opened, presetContent, copyDataKey: copy.copyDataKey } : null;
}

/**
 * Admits (or idempotently replays by `(homeId, admittedActionRequestId)`) a
 * Home-owned preset sandbox allocation through the canonical `admitManagedAcquire`
 * owner without a persistent user daemon controller.
 */
export async function admitHostedPresetSandbox(input: Readonly<{
    job: HostedPresetControllerJobCapability;
}>) {
    const { job } = input;
    const requestEnvelopeDigest = computeHostedPresetAcquireRequestEnvelopeDigest(job);
    return await admitManagedAcquire({
        hostedPreset: true,
        ...(job.hostedEscrowArmingGrantId ? { hostedEscrowArmingGrantId: job.hostedEscrowArmingGrantId } : {}),
        ...(job.privateProvision ? { privateProvisionAllocationId:
            derivePrivateProvisionBrokerIdsV1(job.privateProvision.arm, job.privateProvision.scheduledFor).managedId } : {}),
        custodianAccountId: job.requesterAccountId,
        requesterAccountId: job.requesterAccountId,
        requestEnvelopeDigest,
        input: {
            requestId: job.requestId,
            requestEnvelopeDigest,
            continuationPresent: false,
            input: {
                selection: {
                    kind: 'preset',
                    homeId: job.homeId,
                    id: job.presetId,
                    ...(job.poolId ? { poolId: job.poolId } : {}),
                },
            },
        },
    });
}

/**
 * Before a computer is created: Restricted needs the Account's signing key, which a plain Account doesn't have,
 * and Home must not hand out a Full sign-in instead.
 */
export async function assertHostedPlainGuestAccessInTx(tx: Tx, input: Readonly<{
    job: HostedPresetControllerJobCapability; managedId: string;
}>): Promise<void> {
    const { job, managedId } = input;
    if (job.hostedEscrowArmingGrantId || job.privateProvision) return;
    const account = await tx.account.findUniqueOrThrow({ where: { id: job.requesterAccountId }, select: { encryptionMode: true } });
    if (account.encryptionMode !== 'plain') return;
    const row = await tx.managedMachine.findUniqueOrThrow({ where: { id: managedId } });
    if ((await readManagedEnrollmentAccessInTx(tx, row)).accessClass !== 'full') {
        throw new ManagedMachineError('no_trusted_machine_online');
    }
}

/** The ordinary Machine sign-in of a plain Account's own cloud computer. Home already bound it to these pinned keys. */
async function issueHostedPlainEnrollmentInTx(tx: Tx, input: Readonly<{
    accountId: string; managedId: string; machineId: string; signInId: string; installation: MachineInstallationPublicFactsV1;
}>): Promise<ManagedHostedPlainEnrollmentRegistrationV1> {
    const { accountId, managedId, machineId, signInId, installation } = input;
    const account = await tx.account.findUniqueOrThrow({ where: { id: accountId }, select: { encryptionMode: true } });
    // Encrypted since this computer was created: only the person's own device may admit it now.
    if (account.encryptionMode !== 'plain') throw new ManagedMachineError('automation_rearm_required');
    const token = await auth.createTokenInTx(tx, accountId, { session: signInId }, {
        signIn: { existing: signInId }, kind: 'terminal', authority: 'account_automation',
    });
    return { kind: 'hosted-plain', managedId, machineId, installationId: installation.installationId,
        installationEd25519Pk: installation.installationEd25519Pk, token };
}

/**
 * Enrolls a newly provisioned sandbox Machine directly under Home's job-scoped
 * controller capability (idempotent on replay) and binds `ManagedMachine` to
 * the enrolled installation without creating a fake persistent controller Machine.
 */
export async function enrollHostedPresetSandboxInTx(tx: Tx, input: Readonly<{
    job: HostedPresetControllerJobCapability;
    managedId: string;
    nativeResource: Prisma.InputJsonValue;
    installationPublicKey: Uint8Array;
    metadata?: Readonly<Record<string, unknown>>;
    /** Exact public facts returned by the Home worker over the pinned native connection. */
    hostedInstallation?: MachineInstallationPublicFactsV1;
    privateProvision?: z.infer<typeof StoredPrivateProvisionBrokerSchema>;
    /** The native bootstrap's pinned installation and the trusted Account holder's response. */
    restrictedInstallation?: Readonly<{
        machineId: string;
        installation: MachineInstallationPublicFactsV1;
        binding: MachineInstallationStoredBinding;
        /**
         * Current Account sign-in bound into the Restricted Machine row (`e32ce4b1e17` convergence).
         * SECURITY: Only a caller that has verified possession of this sign-in (or the daemon's
         * own authenticated registration path) may supply `signIn`.
         */
        signIn?: Readonly<{
            signInId: string;
            tokenEpoch: number;
        }>;
    }>;
}>): Promise<Readonly<{
    managedId: string;
    enrolledMachineId: string;
    installationId: string;
    alreadyEnrolled?: boolean;
    nativeRegistration?: ManagedHostedRestrictedEnrollmentRegistrationV1 | ManagedHostedPlainEnrollmentRegistrationV1;
    nativeRegistrationIntentRevision?: number;
}>> {
    const { job } = input;
    if (await readCurrentServerIdentityId(process.env, tx) !== job.homeId) {
        throw new ManagedMachineError('admission_unavailable');
    }
    const hostedArmId = job.hostedEscrowArmingGrantId;
    if (!sameManagedInput(job.privateProvision?.arm ?? null, input.privateProvision?.arm ?? null)
        || job.privateProvision?.scheduledFor !== input.privateProvision?.scheduledFor) {
        throw new ManagedMachineError('automation_rearm_required');
    }
    if (hostedArmId || input.restrictedInstallation || input.privateProvision) {
        await acquireAccountSessionOwnerMetadataFenceInTx(tx, job.requesterAccountId, 'content');
    }
    const row = await tx.managedMachine.findUnique({ where: { id: input.managedId } });
    if (
        !row
        || row.homeId !== job.homeId
        || row.custodianAccountId !== job.requesterAccountId
        || row.controllerMachineId !== null
        || row.controllerInstallationId !== null
        || row.admittedActionRequestId !== job.requestId
        || row.presetId !== job.presetId
        || row.creationState !== 'active'
        || row.archivedAt !== null
    ) {
        throw new ManagedMachineError('admission_unavailable');
    }
    const retained = ManagedMachinePresetStoredContentV1Schema.safeParse(readManagedOpaquePresetContent(row).content);
    const restricted = input.restrictedInstallation;
    const admitted = readManagedAdmissionState(row.admittedInput) ?? {};
    if (admitted.privateProvisionBroker && (!sameManagedInput(admitted.privateProvisionBroker.arm, input.privateProvision?.arm)
        || admitted.privateProvisionBroker.scheduledFor !== input.privateProvision?.scheduledFor
        || (admitted.privateProvisionBroker.receipt && !sameManagedInput(admitted.privateProvisionBroker.receipt, input.privateProvision?.receipt)))) {
        throw new ManagedMachineError('automation_rearm_required');
    }
    const privateAdmission = input.privateProvision ? { ...admitted, privateProvisionBroker: input.privateProvision } : undefined;
    const privateReceipt = privateAdmission ? await readPrivateProvisionBrokerReceiptInTx(tx, {
        homeId: job.homeId, accountId: job.requesterAccountId, runId: job.requestId, presetId: job.presetId,
        managedId: row.id, admittedInput: privateAdmission,
    }) : undefined;
    if (privateReceipt && (privateReceipt.kind !== 'verified' || retained.data?.t !== 'encrypted' || restricted || input.hostedInstallation
        || privateReceipt.receipt.installation.installationEd25519Pk !== encodeBase64(input.installationPublicKey, 'base64url')
        || privateReceipt.receipt.nativeResult.kind !== 'bound'
        || !sameManagedInput(privateReceipt.receipt.nativeResult.resource.value, input.nativeResource))) {
        throw new ManagedMachineError('automation_rearm_required');
    }
    if (hostedArmId && (restricted || !input.hostedInstallation)
        || !hostedArmId && (restricted && input.hostedInstallation || (!privateReceipt && retained.data?.t === 'encrypted'))) {
        throw new ManagedMachineError('admission_unavailable');
    }
    const plainInstallation = hostedArmId ? undefined : input.hostedInstallation;
    const hostedPlacement = hostedArmId ? await readHostedPresetPlacementPinCoreInTx(tx, {
        homeId: job.homeId, managedId: row.id, runId: job.requestId, escrowJob: job,
    }, { loadedManaged: row, homeIdVerified: true }) : null;
    if (hostedArmId && !hostedPlacement) throw new ManagedMachineError('automation_rearm_required');
    const nativeResult = retained.data?.t === 'plain' ? retained.data.v.nativeResult : undefined;
    const resource = hostedPlacement?.nativeResource ?? (nativeResult?.kind === 'bound' ? nativeResult.resource.value : undefined);
    if ((restricted && resource === undefined) || (resource !== undefined && !sameManagedInput(resource, input.nativeResource))) {
        throw new ManagedMachineError('resource_mismatch');
    }

    let accountRecipientAdmission: AccountResourceRecipientAdmission | undefined;
    let verifiedRestricted: Readonly<{
        expected: MachineInstallationBindingPayloadV1;
        binding: MachineInstallationStoredBinding | MachineInstallationBindingV2;
        accountMlDsa65Pk: string;
        delegated?: RestrictedArmingDelegationContextV1;
    }> | undefined;
    if (privateReceipt?.kind === 'verified') {
        const { arm, receipt, accountMlDsa65Pk } = privateReceipt;
        const { homeId, accountId, presetId, automationId, templateVersion, armId: armingGrantId, armingDelegation } = arm;
        const { managedId, runId } = derivePrivateProvisionBrokerIdsV1(arm, receipt.scheduledFor);
        const machineId = deriveManagedRestrictedMachineIdV1({ homeId, accountId, managedId, installationId: receipt.installation.installationId });
        const installation = { homeId, accountId, machineId, ...receipt.installation };
        const runScope = { automationId, templateVersion, armingGrantId, managedId, runId };
        const expected = { v: 1 as const, ...installation };
        const delegated = {
            currentArm: { homeId, accountId, automationId, templateVersion, armingGrantId,
                resources: armingDelegation.resources, armingDelegation },
            delegate: { kind: 'home' as const, keyId: armingGrantId }, presetId,
            scope: { ...installation, ...runScope, automationRunId: runId },
        };
        const binding = await verifyRestrictedMachineProof({ binding: receipt.installationBinding, expected, accountMlDsa65Pk,
            delegated, run: { scope: runScope, grant: receipt.hostedRunDelivery } });
        if (!binding) throw new ManagedMachineError('automation_rearm_required');
        verifiedRestricted = { expected, accountMlDsa65Pk, delegated, binding };
    } else if (hostedPlacement || restricted) {
        const installation = MachineInstallationPublicFactsV1Schema.safeParse(input.hostedInstallation ?? restricted?.installation);
        if (!installation.success
            || Buffer.from(input.installationPublicKey).toString('base64url') !== installation.data.installationEd25519Pk) {
            throw new ManagedMachineError('admission_unavailable');
        }
        accountRecipientAdmission = (await readAccountResourceRecipientAdmissionsInTx(tx, [job.requesterAccountId])).get(job.requesterAccountId);
        if (accountRecipientAdmission?.status !== 'available') throw new ManagedMachineError('admission_unavailable');
        const machineId = restricted?.machineId ?? deriveManagedRestrictedMachineIdV1({
            homeId: job.homeId, accountId: job.requesterAccountId, managedId: row.id, installationId: installation.data.installationId,
        });
        const expected = { v: 1 as const, homeId: job.homeId, accountId: job.requesterAccountId,
            machineId, ...installation.data };
        const accountMlDsa65Pk = accountRecipientAdmission.value.signedXWingRecipient.binding.mlDsa65Pk;
        if (hostedPlacement) {
            if (row.enrolledMachineId !== null && row.enrolledMachineId !== machineId) {
                throw new ManagedMachineError('enrollment_retired');
            }
            const issued = await issueHostedRestrictedInstallationBindingInTx(tx, {
                job, placement: hostedPlacement, verifiedInstallation: expected,
            });
            if (!issued) throw new ManagedMachineError('automation_rearm_required');
            const binding = await verifyRestrictedMachineProof({ ...issued, expected, accountMlDsa65Pk });
            if (binding?.v !== 2) throw new ManagedMachineError('automation_rearm_required');
            verifiedRestricted = { expected, binding, accountMlDsa65Pk, delegated: issued.delegated };
        } else {
            const binding = await verifyRestrictedMachineProof({ binding: restricted?.binding, expected, accountMlDsa65Pk });
            if (!binding) throw new ManagedMachineError('admission_unavailable');
            if (restricted?.signIn) {
                await requireCurrentMachineInstallationSignInInTx(tx, job.requesterAccountId, {
                    tokenEpoch: restricted.signIn.tokenEpoch,
                    currentSignInId: restricted.signIn.signInId,
                    signInId: restricted.signIn.signInId,
                });
            }
            verifiedRestricted = { expected, binding, accountMlDsa65Pk };
        }
    }

    if (row.enrolledMachineId !== null) {
        const existingGuest = await tx.machine.findUnique({
            where: { id: row.enrolledMachineId },
            select: { id: true, accountId: true, accessClass: true, signInId: true, installationId: true, installationPublicKey: true,
                installationXWingPublicKey: true, installationBinding: true, installationDataEncryptionKey: true,
                revokedAt: true, replacedByMachineId: true },
        });
        if (
            !existingGuest
            || existingGuest.accountId !== job.requesterAccountId
            || classifyMachineAvailabilityState(existingGuest) !== 'available'
            || !existingGuest.installationId
            || (existingGuest.accessClass === 'restricted') !== Boolean(verifiedRestricted)
            || ((!existingGuest.installationPublicKey
                || !Buffer.from(existingGuest.installationPublicKey).equals(input.installationPublicKey)))
        ) {
            throw new ManagedMachineError('enrollment_retired');
        }
        if (verifiedRestricted && (existingGuest.id !== verifiedRestricted.expected.machineId
            || existingGuest.installationId !== verifiedRestricted.expected.installationId
            || (restricted?.signIn && existingGuest.signInId !== restricted.signIn.signInId)
            || !existingGuest.installationXWingPublicKey || !existingGuest.installationDataEncryptionKey
            || Buffer.from(existingGuest.installationXWingPublicKey).toString('base64url') !== verifiedRestricted.expected.installationXWingPk
            || !await (verifiedRestricted.delegated
                ? verifyRestrictedMachineProof({ ...verifiedRestricted, delegated: verifiedRestricted.delegated, binding: existingGuest.installationBinding })
                : verifyRestrictedMachineProof({ expected: verifiedRestricted.expected,
                    accountMlDsa65Pk: verifiedRestricted.accountMlDsa65Pk, binding: existingGuest.installationBinding })))) {
            throw new ManagedMachineError('enrollment_retired');
        }
        const hostedBinding = hostedPlacement || privateReceipt?.kind === 'verified' ? MachineInstallationBindingV2Schema.parse(existingGuest.installationBinding) : undefined;
        const credential = hostedBinding ? await issueHostedRestrictedEnrollmentInTx(tx, {
            installationBinding: hostedBinding, requestId: job.requestId, managedId: row.id, boundSignInId: existingGuest.signInId,
        }) : undefined;
        const plainRegistration = plainInstallation && existingGuest.signInId && existingGuest.installationId === plainInstallation.installationId
            ? await issueHostedPlainEnrollmentInTx(tx, { accountId: job.requesterAccountId, managedId: row.id,
                machineId: existingGuest.id, signInId: existingGuest.signInId, installation: plainInstallation }) : undefined;
        return {
            managedId: row.id,
            enrolledMachineId: existingGuest.id,
            installationId: existingGuest.installationId,
            alreadyEnrolled: true,
            ...(plainRegistration ? { nativeRegistration: plainRegistration, nativeRegistrationIntentRevision: row.intentRevision } : {}),
            ...(hostedBinding && credential ? {
                nativeRegistration: { kind: 'hosted', installationBinding: hostedBinding, ...(verifiedRestricted ? { privateProvisionTrust: { accountMlDsa65Pk: verifiedRestricted.accountMlDsa65Pk } } : {}), token: credential.token },
                nativeRegistrationIntentRevision: row.intentRevision,
            } : {}),
        };
    }

    const account = await tx.account.findUnique({
        where: { id: job.requesterAccountId },
        select: { publicKey: true, encryptionMode: true, contentPublicKey: true, contentPublicKeySig: true },
    });
    const currentness = account ? deriveAccountEncryptionCurrentnessFromRow(account) : null;
    if (currentness?.status !== 'ready') throw new ManagedMachineError('admission_unavailable');
    const mode = currentness.currentness.encryptionMode;
    if (verifiedRestricted && mode !== 'e2ee') throw new ManagedMachineError('admission_unavailable');
    const plainGuest = mode === 'plain' ? plainInstallation : undefined;
    const initialMetadata = {
        host: 'hosted-sandbox', platform: 'linux', happyCliVersion: 'hosted',
        homeDir: '/home/sandbox', happyHomeDir: '/home/sandbox/.happier',
        // The preset's name, as a computer that a person's own Happier makes gets it; the sandbox's host name says nothing.
        ...(retained.data?.t === 'plain' ? { displayName: retained.data.v.launch?.name ?? retained.data.v.name } : {}),
        ...(input.metadata ?? {}),
    };
    let metadata: string;
    let dataEncryptionKey: Uint8Array<ArrayBuffer> | null;
    let installationDataEncryptionKey: Uint8Array<ArrayBuffer> | null = null;
    let contentPublicKeyFingerprint = currentness.currentness.contentPublicKeyFingerprint;
    if (mode === 'plain') {
        metadata = encodePlainMachineStoredContent(initialMetadata);
        dataEncryptionKey = new Uint8Array(decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64'));
    } else {
        const admission = accountRecipientAdmission ??
            (await readAccountResourceRecipientAdmissionsInTx(tx, [job.requesterAccountId])).get(job.requesterAccountId);
        const format = resolveResourceBirthEnvelopeV1({
            mode, accountRecipient: projectResourceBirthRecipientState(admission), custody: 'public-recipient',
        });
        const classical = account && format.kind === 'legacy' && !verifiedRestricted
            ? deriveAccountRecipientEnvelopeReadinessFromRow(account, currentness) : null;
        const recipient = format.kind === 'other' && admission?.status === 'available' ? { kind: 'other' as const, recipient: admission.value.recipient }
            : classical?.status === 'available' ? { kind: 'legacy' as const, binding: classical.binding } : null;
        if (!recipient) {
            throw new ManagedMachineError('admission_unavailable');
        }
        const dataKey = randomBytes(32);
        try {
            const nonce = randomBytes(12);
            const cipher = createCipheriv('aes-256-gcm', dataKey, nonce);
            const ciphertext = Buffer.concat([cipher.update(serializeSessionDataKeyValue(initialMetadata), 'utf8'), cipher.final()]);
            metadata = encodeBase64(packSessionDataKeyBundle({ nonce, ciphertext, authTag: cipher.getAuthTag(), version: 0 }));
            dataEncryptionKey = await sealDataKeyForAccountRecipient({ recipient, purpose: 'machine', dataKey });
            if (verifiedRestricted) {
                installationDataEncryptionKey = await sealMachineInstallationDataKeyEnvelopeV1({
                    ...verifiedRestricted, dataKey, scope: { purpose: 'machine' }, randomBytes,
                });
                if (!installationDataEncryptionKey) throw new ManagedMachineError('admission_unavailable');
            }
            contentPublicKeyFingerprint = accountSealRecipientFingerprint(recipient);
        } finally {
            dataKey.fill(0);
        }
    }
    if (!machineStoredContentMatchesAccountMode({ mode, metadata, dataEncryptionKey })) {
        throw new ManagedMachineError('admission_unavailable');
    }
    const machineId = verifiedRestricted?.binding.machineId ?? randomUUID();
    const installationId = verifiedRestricted?.binding.installationId ?? plainInstallation?.installationId ?? randomUUID();
    const hostedBinding = verifiedRestricted?.binding.v === 2 ? verifiedRestricted.binding : undefined;
    const hostedCredential = hostedBinding ? await issueHostedRestrictedEnrollmentInTx(tx, {
        installationBinding: hostedBinding, requestId: job.requestId, managedId: row.id,
    }) : undefined;
    const createdMachine = await tx.machine.create({
        data: {
            id: machineId,
            accountId: job.requesterAccountId,
            installationId,
            active: false,
            installationPublicKey: new Uint8Array(input.installationPublicKey),
            ...(verifiedRestricted ? {
                accessClass: 'restricted' as const,
                installationBinding: verifiedRestricted.binding,
                installationXWingPublicKey: new Uint8Array(decodeBase64(verifiedRestricted.binding.installationXWingPk, 'base64url')),
                installationDataEncryptionKey,
            } : plainInstallation ? {
                installationXWingPublicKey: new Uint8Array(decodeBase64(plainInstallation.installationXWingPk, 'base64url')),
            } : {}),
            metadata,
            dataEncryptionKey,
            contentPublicKeyFingerprint,
        },
        select: {
            id: true,
            accountId: true,
            kind: true,
            signInId: true,
            deploymentAppDeploymentId: true,
            replacedByMachineId: true,
            installationId: true,
            installationPublicKey: true,
        },
    });
    const plainSignInId = plainGuest ? await createAccountSignInInTx(tx, {
        accountId: job.requesterAccountId, kind: 'terminal', method: 'hosted_managed_enrollment',
    }) : undefined;
    const signInId = hostedCredential?.signInId ?? restricted?.signIn?.signInId ?? plainSignInId;
    if (signInId) {
        const credential = {
            tokenEpoch: restricted?.signIn?.tokenEpoch,
            currentSignInId: signInId,
            signInId,
        };
        await bindMachineRegistrationCredentialInTx(tx, createdMachine, credential);
        await assertMachineInstallationSignInBoundInTx(tx, createdMachine.id, signInId);
    }
    const updated = await tx.managedMachine.updateMany({
        where: {
            id: row.id,
            enrolledMachineId: null,
            creationState: 'active',
            archivedAt: null,
            intentRevision: row.intentRevision,
            ...(hostedArmId ? {
                allocation: 'bound',
                launch: { equals: readManagedJsonEqualityOperand(row.launch) },
                admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) },
            } : privateAdmission ? { admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } } : {}),
        },
        data: {
            enrolledMachineId: machineId,
            allocation: 'bound',
            ...(resource === undefined && !privateAdmission ? { resource: input.nativeResource } : {}),
            ...(privateAdmission ? { admittedInput: privateAdmission } : {}),
            intentRevision: { increment: 1 },
        },
    });
    if (updated.count !== 1) {
        throw new ManagedMachineError('intent_changed');
    }
    // `invalidateManagedMachineInTx` reads current rows itself inside the publication fence;
    // pass the exact post-update row without an extra findUniqueOrThrow round-trip.
    const refreshed: StoredManagedMachine = {
        ...row,
        enrolledMachineId: machineId,
        allocation: 'bound',
        ...(resource === undefined && !privateAdmission ? { resource: input.nativeResource as StoredManagedMachine['resource'] } : {}),
        ...(privateAdmission ? { admittedInput: privateAdmission } : {}),
        intentRevision: row.intentRevision + 1,
    };
    await invalidateManagedMachineInTx(tx, refreshed);
    return {
        managedId: row.id,
        enrolledMachineId: machineId,
        installationId,
        ...(plainGuest && plainSignInId ? {
            nativeRegistration: await issueHostedPlainEnrollmentInTx(tx, { accountId: job.requesterAccountId, managedId: row.id,
                machineId, signInId: plainSignInId, installation: plainGuest }),
            nativeRegistrationIntentRevision: refreshed.intentRevision,
        } : {}),
        ...(hostedBinding && hostedCredential ? {
            nativeRegistration: { kind: 'hosted', installationBinding: hostedBinding, ...(verifiedRestricted ? { privateProvisionTrust: { accountMlDsa65Pk: verifiedRestricted.accountMlDsa65Pk } } : {}), token: hostedCredential.token },
            nativeRegistrationIntentRevision: refreshed.intentRevision,
        } : {}),
    };
}

/** Verifies the admitted hosted Run is still queued and unbound before enrolling a new sandbox. */
export async function assertHostedPresetRunStillQueuedInTx(tx: Tx, input: Readonly<{
    homeId: string;
    runId: string;
    requesterAccountId: string;
    presetId: string;
}>): Promise<void> {
    const run = await tx.automationRun.findUnique({
        where: { id: input.runId },
        select: {
            id: true,
            accountId: true,
            state: true,
            claimedByMachineId: true,
            admittedPresetPlacement: true,
            assignments: { select: { machineId: true }, take: 1 },
            automation: { select: { templateCiphertext: true } },
        },
    });
    const placement = run && readAutomationRunPresetPlacement(run);
    if (
        !run
        || run.accountId !== input.requesterAccountId
        || run.state !== 'queued'
        || run.claimedByMachineId !== null
        || run.assignments.length > 0
        || !placement
        || placement.homeId !== input.homeId
        || placement.presetId !== input.presetId
        || placement.controllerMachineId !== undefined
    ) {
        throw new ManagedMachineError('admission_unavailable');
    }
}

/**
 * Reads the Home-authenticated placement pin for a hosted preset allocation
 * (`RESTRICTED-E-1208`), preserving the frozen `automationId` and `templateVersion`
 * captured at Run admission (`33b4bf85c1f`). Never reads the live Automation revision.
 */
export async function readHostedPresetPlacementPinInTx(tx: Tx, input: Readonly<{
    homeId: string;
    managedId: string;
    runId: string;
    escrowJob?: HostedPresetControllerJobCapability;
}>): Promise<HostedPlacementPinV1 | null> {
    return readHostedPresetPlacementPinCoreInTx(tx, input);
}

async function readHostedPresetPlacementPinCoreInTx(
    tx: Tx,
    input: Readonly<{
        homeId: string;
        managedId: string;
        runId: string;
        escrowJob?: HostedPresetControllerJobCapability;
    }>,
    preloaded?: Readonly<{ loadedManaged?: HostedPresetPlacementPinManagedRow; homeIdVerified?: boolean }>,
): Promise<HostedPlacementPinV1 | null> {
    if (!preloaded?.homeIdVerified && await readCurrentServerIdentityId(process.env, tx) !== input.homeId) return null;
    const managed = preloaded?.loadedManaged
        ?? await tx.managedMachine.findUnique({
            where: { id: input.managedId },
            select: HOSTED_PRESET_PLACEMENT_PIN_MANAGED_SELECT,
        });
    const run = await tx.automationRun.findUnique({
        where: { id: input.runId },
        select: {
            id: true,
            accountId: true,
            automationId: true,
            state: true,
            claimedByMachineId: true,
            admittedPresetPlacement: true,
            automation: { select: { templateCiphertext: true } },
        },
    });
    const placement = run && readAutomationRunPresetPlacement(run);
    if (
        !managed
        || !run
        || !placement
        || run.automationId === null
        || managed.homeId !== input.homeId
        || managed.controllerMachineId !== null
        || managed.controllerInstallationId !== null
        || managed.custodianAccountId !== run.accountId
        || managed.admittedActionRequestId !== run.id
        || managed.presetId !== placement.presetId
        || managed.creationState !== 'active'
        || managed.archivedAt !== null
        || managed.allocation !== 'bound'
        || placement.homeId !== input.homeId
        || placement.controllerMachineId !== undefined
    ) {
        return null;
    }
    let nativeResource: unknown;
    if (readManagedAdmissionState(managed.admittedInput).privateProvisionBroker !== undefined) {
        const receipt = await readPrivateProvisionBrokerReceiptInTx(tx, {
            accountId: managed.custodianAccountId, homeId: managed.homeId, runId: input.runId,
            presetId: managed.presetId, managedId: managed.id, admittedInput: managed.admittedInput,
        });
        if (receipt.kind !== 'verified' || receipt.receipt.nativeResult.kind !== 'bound') return null;
        nativeResource = receipt.receipt.nativeResult.resource.value;
    } else if (input.escrowJob) {
        const escrow = await openHostedPresetSandboxEscrowInTx(tx, input.escrowJob, managed);
        const opened = escrow?.opened;
        if (opened?.nativeResult?.kind !== 'bound') return null;
        nativeResource = opened.nativeResult.resource.value;
    } else {
        const { content } = readManagedOpaquePresetContent(managed);
        const retained = ManagedMachinePresetStoredContentV1Schema.safeParse(content);
        nativeResource = retained.data?.t === 'plain' && retained.data.v.nativeResult?.kind === 'bound'
            ? retained.data.v.nativeResult.resource.value
            : managed.resource;
    }
    if (nativeResource == null) return null;
    return Object.freeze({
        homeId: managed.homeId,
        accountId: run.accountId,
        managedId: managed.id,
        presetId: placement.presetId,
        nativeResource,
        automationId: run.automationId,
        runId: run.id,
        automationRunId: run.id,
        ...(placement.templateVersion === undefined ? {} : { templateVersion: placement.templateVersion }),
    });
}

/**
 * Resolves `HostedReadyPlacementV1` ONLY after shared enrollment AND first ready
 * observation of the credential-bound installation (`Machine.active === true`,
 * reachable, available, matching `installationId`, and bound `signInId` for
 * `restricted` rows). Treats inactive or pre-enrollment rows as incomplete.
 */
export async function readHostedPresetReadyPlacementInTx(tx: Tx, input: Readonly<{
    homeId: string;
    managedId: string;
    runId: string;
    placementMode?: HostedReadyPlacementModeV1;
}>): Promise<HostedReadyPlacementV1 | null> {
    if (await readCurrentServerIdentityId(process.env, tx) !== input.homeId) return null;
    const managed = await tx.managedMachine.findUnique({
        where: { id: input.managedId },
        select: {
            id: true,
            homeId: true,
            custodianAccountId: true,
            controllerMachineId: true,
            controllerInstallationId: true,
            admittedActionRequestId: true,
            presetId: true,
            creationState: true,
            archivedAt: true,
            allocation: true,
            desired: true,
            enrolledMachineId: true,
            enrolledMachine: {
                select: {
                    id: true,
                    accountId: true,
                    installationId: true,
                    accessClass: true,
                    signInId: true,
                    installationBinding: true,
                    active: true,
                    lastActiveAt: true,
                    revokedAt: true,
                    replacedByMachineId: true,
                },
            },
        },
    });
    if (
        !managed
        || managed.homeId !== input.homeId
        || managed.controllerMachineId !== null
        || managed.controllerInstallationId !== null
        || managed.admittedActionRequestId !== input.runId
        || managed.creationState !== 'active'
        || managed.archivedAt !== null
        || managed.allocation !== 'bound'
        || managed.desired !== 'start'
        || !managed.enrolledMachineId
        || !managed.enrolledMachine
    ) {
        return null;
    }
    const guest = managed.enrolledMachine;
    if (
        guest.accountId !== managed.custodianAccountId
        || classifyMachineAvailabilityState(guest) !== 'available'
        || !guest.installationId
        || !isMachineReachableV1({ machine: serializeMachinePresence(guest) })
    ) {
        return null;
    }
    // Restricted Machines must carry their bound sign-in and verified binding
    // (`e32ce4b1e17` convergence) before emitting ready placement.
    if (guest.accessClass === 'restricted' && (!guest.signInId || !guest.installationBinding)) {
        return null;
    }
    const run = await tx.automationRun.findUnique({
        where: { id: input.runId },
        select: {
            id: true,
            accountId: true,
            automationId: true,
            state: true,
            claimedByMachineId: true,
            admittedPresetPlacement: true,
            assignments: { select: { machineId: true }, take: 1 },
            automation: { select: { templateCiphertext: true } },
        },
    });
    const placement = run && readAutomationRunPresetPlacement(run);
    if (
        !run
        || !placement
        || run.automationId === null
        || run.accountId !== managed.custodianAccountId
        || run.state !== 'queued'
        || run.claimedByMachineId !== null
        || run.assignments.length > 0
        || placement.homeId !== input.homeId
        || placement.presetId !== managed.presetId
        || placement.controllerMachineId !== undefined
    ) {
        return null;
    }
    return Object.freeze(HostedReadyPlacementV1Schema.parse({
        homeId: managed.homeId,
        accountId: run.accountId,
        managedId: managed.id,
        machineId: guest.id,
        installationId: guest.installationId,
        automationId: run.automationId,
        runId: run.id,
        automationRunId: run.id,
        ...(placement.templateVersion === undefined ? {} : { templateVersion: placement.templateVersion }),
        placementMode: input.placementMode ?? 'hosted_offline',
    }));
}

export type HostedReusableMachineCandidate = Readonly<{
    selection: NonNullable<Awaited<ReturnType<typeof selectReusableHostedPresetCandidatesInTx>>>;
    managedId: string;
    enrolledMachineId: string;
    installationId: string;
    /** Its setup never ended: only a start of the Home finishes it. */
    neverReported: boolean;
    fundingSource: SandboxCredentialSource;
    funding?: ManagedMachinePresetContentV1['funding'];
    launch?: ManagedMachinePresetContentV1['launch'];
}>;

/** Single canonical candidate selector shared by pure read lookup and atomic claim. Whether hours are left is decided when they are reserved. */
async function selectReusableHostedPresetCandidatesInTx(tx: Tx, input: Readonly<{
    homeId: string;
    requesterAccountId: string;
    presetId: string;
    /** Only computers of this Machine Pool. */
    poolId?: string;
    runId: string;
    managedId?: string;
}>) {
    if (await readCurrentServerIdentityId(process.env, tx) !== input.homeId) return null;
    const existingForRun = await tx.managedMachine.findUnique({
        where: { homeId_admittedActionRequestId: { homeId: input.homeId, admittedActionRequestId: input.runId } },
        select: { id: true },
    });
    if (existingForRun) return null;
    const selected = await resolveMachinePresetForAcquireInTx(tx, {
        accountId: input.requesterAccountId,
        homeId: input.homeId,
        id: input.presetId,
        checkCapacity: false,
        hosted: true,
    });
    if (selected.kind !== 'ready' || selected.preset.controller !== undefined || selected.custodianAccountId !== input.requesterAccountId) {
        return null;
    }
    const hostedContent = selected.presetContent.content.t === 'plain'
        ? ManagedMachinePresetStoredContentV1Schema.parse(selected.presetContent.content) : undefined;
    const hostedPresetFacts = hostedContent?.t === 'plain' ? hostedContent.v : undefined;
    const fundingSource = sandboxCredentialSource(hostedPresetFacts?.funding);
    const account = await tx.account.findUnique({ where: { id: input.requesterAccountId }, select: { status: true } });
    if (account?.status !== 'active') throw new ManagedMachineError('permission_denied');

    const presetRevision = selected.preset.revision;
    const presetConfigurationRevision = selected.preset.configurationRevision ?? 0;
    const candidates = await tx.managedMachine.findMany({
        where: {
            ...(input.managedId ? { id: input.managedId } : {}),
            homeId: input.homeId,
            custodianAccountId: input.requesterAccountId,
            presetId: input.presetId,
            ...(input.poolId ? { machinePoolId: input.poolId } : {}),
            presetRevision,
            presetConfigurationRevision,
            controllerMachineId: null,
            controllerInstallationId: null,
            creationState: 'active',
            archivedAt: null,
            allocation: 'bound',
            // A computer that is on is free when its daemon says nothing is going on there, the same word idle Stop goes by.
            // One paid by Happier is only taken once it has stopped, because its hold ends there.
            ...(fundingSource === 'home_provider' ? { desired: 'stop' } : { OR: [{ desired: 'stop' },
                { desired: 'start', enrolledMachine: { is: { OR: [{ active: true, managedActivityKind: 'idle' }, { active: false }] } } }] }),
            enrolledMachineId: { not: null },
            enrolledMachine: {
                is: {
                    accountId: input.requesterAccountId,
                    revokedAt: null,
                    replacedByMachineId: null,
                    installationId: { not: null },
                },
            },
        },
        // 'start' before 'stop': one that is on answers sooner.
        orderBy: [{ desired: 'asc' }, { updatedAt: 'asc' }, { id: 'asc' }],
        select: {
            id: true,
            admittedActionRequestId: true,
            admittedInput: true,
            machinePoolId: true,
            intentRevision: true,
            desired: true,
            updatedAt: true,
            observation: true,
            enrolledMachineId: true,
            enrolledMachine: { select: { accountId: true, accessClass: true, installationId: true, active: true, lastActiveAt: true, daemonStateVersion: true, managedActivityKind: true } },
        },
    });
    if (candidates.length === 0) return null;
    // Taken by the Run it was made or last started for, or by an earlier one that goes on there.
    const takenBy = new Set<string>();
    for (const ids of portableQueryChunks({
        values: candidates.flatMap(candidate => [candidate.admittedActionRequestId, candidate.id]),
        bindingsPerValue: 2,
        fixedBindings: 4 + AUTOMATION_RUN_RELEASED_STATES.length,
    })) {
        const workingRuns = await tx.automationRun.findMany({
            where: { state: { notIn: [...AUTOMATION_RUN_RELEASED_STATES] },
                OR: [{ id: { in: [...ids] } }, { accountId: input.requesterAccountId, managedCreationId: { in: [...ids] } }] },
            select: { id: true, managedCreationId: true },
        });
        for (const run of workingRuns) { takenBy.add(run.id); if (run.managedCreationId) takenBy.add(run.managedCreationId); }
    }
    const unused = candidates.filter(candidate => {
        const admitted = readManagedAdmissionState(candidate.admittedInput);
        // One a person made by hand is theirs, also while it has nothing to do. One made for a Run that never came online is the Preset's.
        const failedForRun = admitted.homeCreation?.errorCode && admitted.computeInput && 'reuse' in admitted.computeInput;
        // One their own Pool made is for whatever work comes next, once it is set up.
        const readyInPool = candidate.machinePoolId && !admitted.homeCreation?.pending && !admitted.homeCreation?.errorCode;
        if (admitted.privateProvisionBroker !== undefined || admitted.homeCreation && !failedForRun && !readyInPool) return false;
        if (!candidate.enrolledMachineId || !candidate.enrolledMachine?.installationId) return false;
        // A restricted one serves only the Run it was made for.
        if (!takesMachinePoolWork(input.requesterAccountId, candidate.enrolledMachine)) return false;
        // One that is already being stopped isn't free until it is recorded as stopped.
        if (candidate.desired === 'start' && admitted.submittedEffect?.intent === 'stop') return false;
        // An interrupted Run does nothing until somebody continues it. Its files stay, and it goes on there like any other work.
        return !takenBy.has(candidate.admittedActionRequestId) && !takenBy.has(candidate.id);
    });
    const isHeard = (candidate: (typeof unused)[number]) => isMachineReachableV1({ machine: serializeMachinePresence(candidate.enrolledMachine!) });
    /** On, and its Happier reported before, but nothing is heard from it now. Asked to stop, it stays that until the stop is recorded. */
    const isSilent = (candidate: (typeof unused)[number]) => !isNeverReportedMachine(candidate.enrolledMachine!) && !isHeard(candidate)
        && (candidate.desired === 'start' || fundingSource !== 'home_provider'
            && (candidate.observation as { power?: unknown } | null)?.power === 'running');
    // A Pool's is never turned off and on for a Run: a person may have a Session there.
    const silent = unused.filter(candidate => isSilent(candidate) && !candidate.machinePoolId);
    const eligible = unused.filter(candidate => !isSilent(candidate) && (candidate.desired === 'stop'
        || candidate.enrolledMachine!.managedActivityKind === 'idle' && isHeard(candidate)))
        // One made for a Run comes first, so a Pool keeps what it holds ready while there is another.
        .sort((a, b) => Number(a.machinePoolId !== null) - Number(b.machinePoolId !== null));
    return { fundingSource, hostedPresetFacts, presetRevision, eligible, silent };
}

/** The computer of this Preset that a Run without a free one waits for, or turns off and on, before another one is made. */
export async function findSilentHostedPresetMachineInTx(tx: Tx, input: Parameters<typeof selectReusableHostedPresetCandidatesInTx>[1]): Promise<(StoredManagedMachine & Readonly<{ enrolledMachine: Readonly<{ lastActiveAt: Date }> | null }>) | null> {
    const silent = (await selectReusableHostedPresetCandidatesInTx(tx, input))?.silent[0];
    return silent ? await tx.managedMachine.findUnique({ where: { id: silent.id }, include: { enrolledMachine: { select: { lastActiveAt: true } } } }) : null;
}

/**
 * Pure read lookup for a stopped or idle hosted `ManagedMachine` eligible
 * for reuse on the same `(homeId, requesterAccountId, presetId)` and current
 * preset revision.
 */
export async function findReusableHostedPresetMachineCandidateInTx(tx: Tx, input: Readonly<{
    homeId: string;
    requesterAccountId: string;
    presetId: string;
    poolId?: string;
    runId: string;
}>): Promise<HostedReusableMachineCandidate | null> {
    const selection = await selectReusableHostedPresetCandidatesInTx(tx, input);
    const candidate = selection?.eligible[0];
    if (!selection || !candidate || !candidate.enrolledMachineId || !candidate.enrolledMachine?.installationId) {
        return null;
    }
    return {
        selection,
        managedId: candidate.id,
        enrolledMachineId: candidate.enrolledMachineId,
        installationId: candidate.enrolledMachine.installationId,
        neverReported: isNeverReportedMachine(candidate.enrolledMachine),
        fundingSource: selection.fundingSource,
        ...(selection.hostedPresetFacts?.funding ? { funding: selection.hostedPresetFacts.funding } : {}),
        ...(selection.hostedPresetFacts?.launch ? { launch: selection.hostedPresetFacts.launch } : {}),
    };
}

/** A Run's Start ends when it takes the computer or leaves the queue. */
export async function readQueuedUnassignedHostedRunIds(client: Pick<Tx, 'automationRun'>, runIds: readonly string[]): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const chunk of portableQueryChunks({ values: runIds, bindingsPerValue: 1, fixedBindings: 3 })) {
        const runs = await client.automationRun.findMany({ where: { id: { in: [...chunk] }, state: 'queued',
            claimedByMachineId: null, assignments: { none: {} } }, select: { id: true } });
        for (const run of runs) ids.add(run.id);
    }
    return ids;
}

/**
 * Atomically claims an existing stopped or idle hosted `ManagedMachine`
 * for a new queued Automation Run on the same `(homeId, requesterAccountId, presetId)`
 * and current preset revision, reusing the enrolled sandbox without provisioning
 * a second machine. Funded Home-provided sandboxes require a verified reserved
 * billed lease (`fundedLease`) and retain `hostedLifecycle`
 * intact until the wake actually succeeds.
 */
export async function findAndClaimStoppedHostedPresetMachineInTx(tx: Tx, input: Readonly<{
    homeId: string;
    requesterAccountId: string;
    presetId: string;
    poolId?: string;
    runId: string;
    managedId?: string;
    fundedLease?: Readonly<{ leaseId: string; fenceToken: string }>;
    selection?: HostedReusableMachineCandidate['selection'];
    /** A person asks for it instead of a scheduled Run: their request, which the Home keeps like that of a computer it makes for them. */
    press?: Pick<StoredManagedAdmission, 'acquisitionMode' | 'reuseIdle' | 'requestEnvelopeDigest' | 'homeCreation'> & Readonly<{
        computeInput: JsonValue; continuation: Readonly<{ requestEnvelopeDigest: string; workflowRoot?: JsonValue }> | null }>;
}>): Promise<Readonly<{
    managedId: string;
    enrolledMachineId: string;
    installationId: string;
    previousAdmittedActionRequestId: string;
}> | null> {
    const selection = input.selection ?? await selectReusableHostedPresetCandidatesInTx(tx, input);
    if (!selection || selection.eligible.length === 0) return null;
    let verifiedLeaseManagedMachineId: string | null = null;
    if (selection.fundingSource === 'home_provider') {
        if (!input.fundedLease) {
            // Pool-billed sandboxes MUST carry a verified reserved billed lease; never reuse unbilled.
            return null;
        }
        const lease = await tx.hostedSandboxLease.findUnique({
            where: { id: input.fundedLease.leaseId },
            select: { managedMachineId: true, accountId: true, status: true, fenceToken: true },
        });
        if (
            !lease
            || lease.accountId !== input.requesterAccountId
            || lease.status !== 'reserved'
            || lease.fenceToken !== input.fundedLease.fenceToken
        ) {
            return null;
        }
        verifiedLeaseManagedMachineId = lease.managedMachineId;
    }
    await acceptHostedTermsOptInInTx(tx, { accountId: input.requesterAccountId, context: 'cloud_machine', env: process.env });

    const requestEnvelopeDigest = computeHostedPresetAcquireRequestEnvelopeDigest({
        homeId: input.homeId,
        requesterAccountId: input.requesterAccountId,
        requestId: input.runId,
        presetId: input.presetId,
    });
    const computeInput = projectManagedAcquisitionComputeInput({
        selection: {
            kind: 'preset',
            homeId: input.homeId,
            id: input.presetId,
            ...(input.poolId ? { poolId: input.poolId } : {}),
            revision: selection.presetRevision,
        },
    });
    for (const candidate of selection.eligible) {
        if (!candidate.enrolledMachineId || !candidate.enrolledMachine?.installationId) continue;
        if (verifiedLeaseManagedMachineId !== null && verifiedLeaseManagedMachineId !== candidate.id) {
            continue;
        }
        const {
            currentAdmission: _clearedAdmission,
            submittedEffect: _clearedEffect,
            homeCreation: _failedCreation,
            ...retainedAdmitted
        } = readManagedAdmissionState(candidate.admittedInput);
        // Preserve `retainedAdmitted.hostedLifecycle` (including `deleteAt`) until the wake
        // actually succeeds, so a failed wake never restarts the time its files are kept.
        const nextAdmittedInput = {
            ...retainedAdmitted,
            computeInput,
            continuation: null,
            enrollmentAccountId: input.requesterAccountId,
            requestEnvelopeDigest,
            ...input.press,
        };
        // One that never came online may still be going off: its new start counts from here, not from the one that failed.
        const seenOn = candidate.desired === 'start' || isNeverReportedMachine(candidate.enrolledMachine)
            && (candidate.observation as { power?: unknown } | null)?.power === 'running';
        const claimed = await tx.managedMachine.updateMany({
            where: {
                id: candidate.id,
                desired: candidate.desired,
                // Asking for a Stop doesn't raise the revision, so a computer that is on must be as it was read.
                ...(candidate.desired === 'start' ? { updatedAt: candidate.updatedAt } : {}),
                creationState: 'active',
                archivedAt: null,
                allocation: 'bound',
                intentRevision: candidate.intentRevision,
            },
            data: {
                desired: 'start',
                desiredWhen: 'now',
                admittedActionRequestId: input.runId,
                admittedInput: nextAdmittedInput,
                // Seen on just now: how long it had nothing to do before this Run says nothing about it any more.
                ...(seenOn ? { observation: { ...(candidate.observation as Prisma.JsonObject | null),
                    observedAt: Date.now(), availability: 'present', power: 'running' } } : {}),
                intentRevision: { increment: 1 },
            },
        });
        if (claimed.count !== 1) continue;
        const refreshed = await tx.managedMachine.findUniqueOrThrow({ where: { id: candidate.id } });
        await invalidateManagedMachineInTx(tx, refreshed);
        return {
            managedId: candidate.id,
            enrolledMachineId: candidate.enrolledMachineId,
            installationId: candidate.enrolledMachine.installationId,
            previousAdmittedActionRequestId: candidate.admittedActionRequestId,
        };
    }
    return null;
}

/** Binds a Home-enrolled hosted preset sandbox to its waiting Automation Run. */
export async function bindHostedPresetSandboxToAutomationRunInTx(tx: Tx, input: Readonly<{
    job: HostedPresetControllerJobCapability;
    managedId: string;
    enrolledMachineId: string;
    hostedRunGrant?: unknown;
    expectedInstallationId?: string;
}>) {
    return await bindPresetAcquiredMachineToAutomationRunInTx(tx, {
        custodianAccountId: input.job.requesterAccountId,
        homeId: input.job.homeId,
        runId: input.job.requestId,
        managedId: input.managedId,
        enrolledMachineId: input.enrolledMachineId,
        hostedRunGrant: input.hostedRunGrant,
        expectedInstallationId: input.expectedInstallationId,
    });
}
