import { randomUUID } from 'node:crypto';
import type { PrivateProvisionBrokerOccurrenceV1, PrivateProvisionBrokerOperationReceiptV1 } from '@happier-dev/protocol/machines/managed/privateProvisionBrokerV1';
import { decodeMachineStoredContent } from '@/storage/sessionMachineStoredContent';
import { removeMachinePluginDeclarationsInTx } from '@/app/plugins/availability/machineDeclarationRemoval';
import { isStoredOpaquePresetMachine, projectManagedMachineFull, projectManagedMachineOpaque } from './managedMachineProjection';
import { readManagedCreationBirthInTx } from './managedCreationBirth';
import { admitsManagedTargetInTx, projectManagedMachineReadForActorInTx, requireManagedCreationAccessInTx,
    projectManagedMachineForActorInTx, readManagedPairingBinding, revokePendingManagedPairingInTx } from './managedRead';
import { isManagedMetadataControlActionIdV1, isManagedResizeActionIdV1, MANAGED_POWER_SET_ACTION_ID_V1, MANAGED_RESIZE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { type ManagedControllerResizeReportV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { digestManagedControllerPresetContentV1, type ManagedControllerSubmitInputV1, type ManagedControllerCurrentnessV1, type ManagedControllerReportV1, type ManagedEnrollmentCorrelationV1, type ManagedBootstrapCredentialCreateV1, type ManagedControlAdmissionInputV1, type ManagedControllerIntentReportV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { ManagedMachineV1Schema, type ManagedHostedLifecycleV1, type ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { buildManagedConfigurationFactsV1 } from '@happier-dev/protocol/machines/managed/managedConfigurationV1';
import { createPluginJsonSchemaZodValueAdapter } from '@happier-dev/protocol/plugins/actions/json-schema-validation';
import { ManagedOpaquePresetObservationV1Schema, ProviderObservationV1Schema } from '@happier-dev/protocol/machines/managed/providerFactsV1';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import { type ManagedControllerStoppedObservationV1, type ManagedPolicyAdmissionInputV1, type ManagedPolicyPurposeV1 } from '@happier-dev/protocol/machines/managed/managedPolicyV1';
import { type ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD } from '@happier-dev/protocol/machines/managed/managedIntentV1';
import { verifyMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { isMachineRetentionPolicySupportedV1, isManagedMachineDeleteUnstartedV1, resolveMachineRetentionNativeIntentV1, resolveMachineWakeNativeIntentV1 } from '@happier-dev/protocol/machines/managed/resolveMachineRetentionPolicyV1';
import { validateManagedLaunchInTx, validateManagedPresetSnapshotRecipientsInTx } from "./machinePresetService";
import type { ManagedMachinePresetV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetV1';
import type { TeamOperationAuthenticationContext } from "@/app/teams/actorContext";
import { createSavedSecretResourceInTx } from "@/app/account/savedSecrets/savedSecretResourceService";
import type { Prisma } from "@prisma/client";
import * as privacyKit from "privacy-kit";
import { eventRouter } from "@/app/events/eventRouter";
import { afterTx, inReadSnapshot, type Tx } from "@/storage/inTx";
import { getActivePrismaRuntime } from "@/storage/db";
import { jsonPathEquals } from "@/storage/jsonPathFilter";
import { hasUniqueManagedNativeResourceInTx, readManagedNativeResourceCommitmentStatusInTx } from './nativeResourceIdentity';
import { readCurrentServerIdentityId } from "@/app/serverIdentity/serverIdentity";
import { classifyMachineAvailabilityState } from "@/app/machines/machineStateGuards";
import { NEVER_REPORTED_MACHINE, readQueuedUnassignedHostedRunIds } from './hostedPresetController';
import { applyMachineReplacement } from "@/app/machines/applyMachineReplacement";
import { admitManagedWakeOriginInTx } from './managedWake';
import { doesManagedNativeObservationSettleIntent } from './managedNativeObservation';
import {
    ManagedControllerDeclarationError, ManagedMachineError, requireCurrentManagedMachineInTx, requireCurrentManagedMachineRowInTx, resolveManagedRowDeclarationInTx, resolveManagedDeclarationInTx,
    requireActiveManagedResizeInTx, readManagedIntentReportAuthority,
    projectManagedMachine, invalidateManagedMachineInTx, sameManagedInput, matchesManagedEnrollmentResource,
    createManagedMachineRetainedSchema,
    readManagedLaunchSnapshot,
    requireManagedControllerInTx,
    readManagedMachineInTx,
    type StoredManagedMachine, type ManagedDeclarationBodies,
    readHeldRunStart, readManagedAdmissionState, readManagedCurrentRequestId, isAcceptedManagedDelete, readManagedEnrollmentAccountId, markManagedBootstrapInstalled,
    requireReviewedManagedOneOffEnrollment,
    readManagedJsonEqualityOperand,
    inManagedMachinePublicationTx,
    readManagedController, readManagedOpaquePresetContent, readManagedOpaquePresetContentOverride, requireManagedHomeInTx, resolveManagedMachineRoleInTx,
    hasPossibleManagedNativeResource, hasBoundManagedLifecycle, withoutHostedTeardownCopyDataKey, type StoredManagedAdmission,
} from "./managedRows";
import { mayControlManagedMachineInTx } from './managedWakeBinding';
import { readHostedNativeTarget, settleActiveHostedSandboxLeaseForMachineInTx } from './hostedMachineCleanup';
import { openMadeComputerCredentialInTx } from './madeComputerCredential';
import { canHomeStartManagedMachine, doesHomeDeleteManagedMachine, isFundedHostedMachine, isHomeManagedStartUnderway, isHomeProvidedMachine, isManagedMachineObservedAsleep, readStoredOpaquePresetLaunch } from './managedMachineProjection';
import { markManagedMachineOfflineInTx, publishInactiveMachines } from '@/app/presence/timeout';
import { revokeAccountSignInInTx } from '@/app/auth/accountSignIns';
import { emitHostedPresetWake } from '@/app/automations/automationScheduleWake';
import { readEndedManagedMachineRunAccountIdsInTx, settleRunsOfEndedManagedMachineInTx } from '@/app/automations/automationMachineAssignmentRemoval';
import { readManagedWakeControllerPublicationAccountIdsInTx } from './managedWakeAvailability';
import { closeInstalledMachinePublishersInTx, readInstalledMachinePublisherAudienceInTx,
    readInstalledMachinePublisherSessionIdsInTx, type InstalledMachinePublisher,
    type InstalledMachinePublisherScope } from '@/app/presence/sessionPublisherPresence';
import { prepareMachineRunsEndPoolSelections } from '@/app/automations/automationRunLifecycleAdmission';
import { prepareSessionLifecyclePoolSelections, type SessionLifecyclePoolSelections,
    type SessionLifecyclePoolTransport } from '@/app/automations/automationSessionLifecycleAdmission';
import { publishHostedTelegramWakeFailure } from '@/app/plugins/webhooks/hostedTelegramStatusNotice';
import { recordHomeAdministrationEventInTx } from '@/app/home/audit/homeAdministrationEvents';

async function recordManagedInfrastructureActionInTx(tx: Tx, machineId: string,
    operation: 'create' | 'start' | 'stop' | 'suspend' | 'resume' | 'delete' | 'rebuild' | 'resize',
    actorAccountId?: string) {
    await recordHomeAdministrationEventInTx(tx, {
        actor: actorAccountId ? { kind: 'account', accountId: actorAccountId } : { kind: 'managed_controller' },
        target: { kind: 'machine', id: machineId },
        detail: { action: 'machine.infrastructure_action', summary: { operation } },
    });
}

/** Admission/control returns the exact retained opaque envelope, never a latest Preset read. */
function projectManagedAdmissionCarrier(row: StoredManagedMachine, machine = projectManagedMachine(row)) {
    if (!isStoredOpaquePresetMachine(row)) return { machine };
    const presetContentOverride = readManagedOpaquePresetContentOverride(row);
    return { machine, presetContent: readManagedOpaquePresetContent(row),
        ...(presetContentOverride ? { presetContentOverride } : {}) };
}

/** The controller owns private content; Home validates its existing envelope mode. */
function replaceOpaquePresetContent(row: StoredManagedMachine, content: NonNullable<ManagedControllerSubmitInputV1['presetContent']>) {
    if (!isStoredOpaquePresetMachine(row)) throw new ManagedMachineError('invalid_request');
    const stored = readStoredOpaquePresetLaunch(row.launch);
    if ((stored.contentEncryptionMode === 'plain') !== (content.t === 'plain')) throw new ManagedMachineError('account_mode_mismatch');
    return { ...stored, content };
}

/** Recipient writes share the existing admitted report and current Team census owner. */
async function replaceOpaquePresetReportInTx(tx: Tx, row: StoredManagedMachine,
    report: Readonly<{ presetContent: NonNullable<ManagedControllerSubmitInputV1['presetContent']>;
        presetRecipients?: ManagedMachinePresetV1['recipients'] }>) {
    const replacement = replaceOpaquePresetContent(row, report.presetContent);
    if (report.presetRecipients === undefined) return replacement;
    await validateManagedPresetSnapshotRecipientsInTx(tx, row, report.presetRecipients);
    return { ...replacement, recipients: report.presetRecipients };
}

/** Declared reconciliation can recover partial cleanup; native submission still requires its concrete target. */
async function hasPendingManagedCleanupTargetInTx(tx: Tx, row: StoredManagedMachine, allowCorrelation = false): Promise<boolean> {
    if (row.allocation !== 'may-exist' || row.resource !== null) return false;
    // Home admits the retained lifecycle; the keyholding controller owns
    // private reconciliation support and concrete native target validation.
    if (isStoredOpaquePresetMachine(row)) return true;
    const launch = readManagedLaunchSnapshot(row.launch);
    const declaration = await resolveManagedRowDeclarationInTx(tx, row);
    if (!declaration?.reconciliation || declaration.schemaVersion !== launch.schemaVersion) return false;
    return row.nativeOperationRef === null ? allowCorrelation : projectManagedMachine(row).nativeOperationRef !== undefined;
}

/**
 * Whether a person's Start has to finish the setup too: this computer never came online, and the Run or person it was made for
 * was told so. A computer whose setup is still going on is left to that.
 */
async function isSetupLeftUndoneInTx(tx: Tx, row: StoredManagedMachine, admitted: StoredManagedAdmission): Promise<boolean> {
    // The Home may turn an encrypted Account's computer on, but not open its setup to finish it.
    return row.desired === 'stop' && row.enrolledMachineId !== null && !admitted.homeCreation?.pending && !admitted.privateProvisionBroker
        && admitted.hostedTeardownCopyDataKeySealed === undefined
        && await tx.machine.count({ where: { id: row.enrolledMachineId, ...NEVER_REPORTED_MACHINE, signInId: { not: null } } }) === 1
        && await tx.automationRun.count({ where: { id: row.admittedActionRequestId, state: 'queued' } }) === 0;
}

/** Policy execution consumes committed row intent, guest drain or an accepted origin, never caller ids alone. */
export async function requireManagedPolicyPurposeInTx(tx: Tx, row: StoredManagedMachine, purpose: ManagedPolicyPurposeV1, options: Readonly<{ admission?: boolean; actionOrigin?: ExternalActionExecutionAuthorizationV1 }> = {}): Promise<Readonly<{
    intent: 'start' | 'resume' | 'stop' | 'suspend' | 'delete';
    /** The accepted work comes from the computer's own Account. */
    causedByCustodian?: true;
    /** Accepted work starts this computer by itself. */
    acceptedWork?: true;
}>> {
    const machine = projectManagedMachine(row);
    const pendingCleanup = purpose.kind === 'creation-cleanup' && await hasPendingManagedCleanupTargetInTx(tx, row);
    if (machine.archivedAt !== undefined || (!hasBoundManagedLifecycle(row) && !pendingCleanup)
        || (purpose.kind === 'creation-cleanup'
            ? machine.creationState !== 'canceled' || machine.desired !== 'delete' || machine.desiredWhen !== 'now'
            : machine.creationState !== 'active')) throw new ManagedMachineError('resource_mismatch');
    const admission = readManagedAdmissionState(row.admittedInput).currentAdmission;
    const admittedPurpose = admission?.kind === 'policy' ? admission.request.purpose : undefined;
    if (!options.admission && !sameManagedInput(admittedPurpose, purpose)) {
        if (purpose.kind !== 'accepted-input-start' || admittedPurpose?.kind !== 'accepted-input-start'
            || !sameManagedInput({ ...admittedPurpose.target, expectedIntentRevision: purpose.target.expectedIntentRevision }, purpose.target)) throw new ManagedMachineError('request_conflict');
        purpose = admittedPurpose;
    }
    // Cancel already committed this Delete intent through its ordinary Action
    // owner. The installation proof binds its execution, not a new approval.
    if (purpose.kind === 'creation-cleanup') return { intent: 'delete' };
    if (purpose.kind === 'accepted-input-start') {
        if ((!machine.wakeOnAcceptedMessage && purpose.target.origin.kind !== 'finite-command')
            || machine.desired === 'delete') throw new ManagedMachineError('intent_changed');
        const { causedByAccountId, acceptedWork } = await admitManagedWakeOriginInTx(tx, { row, target: purpose.target, actionOrigin: options.actionOrigin });
        if (options.admission && purpose.target.expectedIntentRevision !== row.intentRevision) throw new ManagedMachineError('intent_changed');
        const cause = { ...(causedByAccountId === row.custodianAccountId ? { causedByCustodian: true as const } : {}),
            ...(acceptedWork ? { acceptedWork: true as const } : {}) };
        if (isStoredOpaquePresetMachine(row)) return { intent: machine.desired === 'resume' ? 'resume' : 'start', ...cause };
        const declaration = await resolveManagedRowDeclarationInTx(tx, row);
        if (!options.admission && machine.desired === 'resume' && declaration?.retention.supportedIntents.includes('resume')) return { intent: 'resume', ...cause };
        const intent = resolveMachineWakeNativeIntentV1(machine.observation?.power, declaration?.retention.supportedIntents ?? []);
        if (!intent) throw new ManagedMachineError('provider_unavailable');
        return { intent, ...cause };
    }
    if (machine.retention.kind === 'until-delete') throw new ManagedMachineError('permission_denied');
    /** A retention Stop is carried out by the provider's native Stop, or its Suspend when that is how it parks. */
    const retentionIntent = async (effect: 'stop' | 'delete') => {
        if (isStoredOpaquePresetMachine(row)) return { intent: effect };
        const declaration = await resolveManagedRowDeclarationInTx(tx, row);
        const intent = declaration && resolveMachineRetentionNativeIntentV1(effect, declaration.retention.supportedIntents);
        if (!intent) throw new ManagedMachineError('provider_unavailable');
        return { intent };
    };
    if (machine.retention.kind === 'deadline') {
        if (Date.now() < machine.retention.at) throw new ManagedMachineError('intent_changed');
        return await retentionIntent(machine.retention.effect);
    }
    // An unenrolled Fresh target is occupied by its authoritative Session.
    // The archive owner stamps this scope end; restoring the Session removes it
    // and changes the intent revision before a new deletion can be admitted.
    if (machine.acquisitionMode === 'resource-bound' && machine.creationScopeRetention?.source?.kind === 'session'
        && machine.creationScopeRetention.endedAt !== undefined && machine.creationScopeRetention.effect === 'delete'
        && machine.retention.effect === 'delete' && machine.retention.afterMs === 0) {
        return await retentionIntent('delete');
    }
    const evidence = purpose.evidence;
    if (!evidence) throw new ManagedMachineError('permission_denied');
    const { context, method, managedTarget, decision, proof } = evidence;
    const guest = await tx.machine.findUnique({ where: { id: context.machineId } }).then(decodeMachineStoredContent);
    const enrollmentAccountId = readManagedEnrollmentAccountId(row);
    if (context.custodianAccountId !== enrollmentAccountId || context.actorAccountId !== row.custodianAccountId
        || row.enrolledMachineId !== context.machineId || context.role !== 'manage'
        || !guest || guest.accountId !== enrollmentAccountId || guest.installationId !== context.installationId
        || classifyMachineAvailabilityState(guest) !== 'available' || !guest.installationPublicKey
        || method !== `${context.machineId}:${MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD}`
        || managedTarget.homeId !== row.homeId || managedTarget.managedId !== row.id
        || !sameManagedInput(managedTarget.controller, machine.controller)
        || (options.admission && managedTarget.expectedRevision !== row.intentRevision)
        || !verifyMachineInstallationProof({ payload: { version: 1, machineId: context.machineId, installationId: context.installationId,
            accountId: context.custodianAccountId, rpcAdmission: { context, method, managedTarget, managedIdleDecision: decision } }, proof,
            publicKey: guest.installationPublicKey })) throw new ManagedMachineError('permission_denied');
    const account = await tx.account.findUnique({ where: { id: enrollmentAccountId }, select: { encryptionMode: true } });
    if (account?.encryptionMode !== context.encryptionMode || decision.confirmedAt - decision.since < machine.retention.afterMs) throw new ManagedMachineError('intent_changed');
    return await retentionIntent(machine.retention.effect);
}

/** The existing row is the one policy/current-request authority; no extra wake queue or effect journal. */
export async function admitManagedPolicy(params: Readonly<{ custodianAccountId: string; input: ManagedPolicyAdmissionInputV1; actionOrigin?: ExternalActionExecutionAuthorizationV1 }>) {
    return readOrAdmitManagedPolicy(params, true);
}

/** Approval reviews the same qualified policy without committing a desired intent. */
export async function prepareManagedPolicy(params: Readonly<{ custodianAccountId: string; input: ManagedPolicyAdmissionInputV1; actionOrigin?: ExternalActionExecutionAuthorizationV1 }>) {
    // Preserve the exact opaque admission carrier for a preset row.  A
    // preparatory policy read is also a restart-safe content delivery edge.
    return await readOrAdmitManagedPolicy(params, false);
}

async function readOrAdmitManagedPolicy(params: Readonly<{ custodianAccountId: string; input: ManagedPolicyAdmissionInputV1; actionOrigin?: ExternalActionExecutionAuthorizationV1 }>, admit: boolean) {
    const { input } = params;
    const execute = async (tx: Tx) => {
        const row = await readManagedMachineInTx(tx, input);
        if (row.custodianAccountId !== params.custodianAccountId || (row.controllerMachineId !== null
            && (row.controllerMachineId !== input.controller.machineId || row.controllerInstallationId !== input.controller.installationId))) throw new ManagedMachineError('permission_denied');
        await requireManagedHomeInTx(tx, input.homeId);
        const admitted = readManagedAdmissionState(row.admittedInput);
        const pending = admitted.submittedEffect;
        const currentAdmission = { kind: 'policy' as const, request: input };
        if (readManagedCurrentRequestId(row) === input.requestId) {
            if (admitted.currentAdmission?.kind !== 'policy'
                || !sameManagedInput(admitted.currentAdmission.request, input)) throw new ManagedMachineError('request_conflict');
            return { ...projectManagedAdmissionCarrier(row), requestId: input.requestId, replayed: true };
        }
        const previousPurpose = admitted.currentAdmission?.kind === 'policy' ? admitted.currentAdmission.request.purpose : undefined;
        if (pending && previousPurpose?.kind === 'retention'
            && input.purpose.kind === 'retention') {
            return { ...projectManagedAdmissionCarrier(row), requestId: readManagedCurrentRequestId(row), replayed: true };
        }
        if (input.purpose.kind === 'accepted-input-start'
            && previousPurpose?.kind === 'accepted-input-start' && (row.desired === 'start' || row.desired === 'resume')
            && sameManagedInput(previousPurpose.target.origin, input.purpose.target.origin)) {
            await requireManagedPolicyPurposeInTx(tx, row, previousPurpose, { actionOrigin: params.actionOrigin });
            return { ...projectManagedAdmissionCarrier(row), requestId: readManagedCurrentRequestId(row), replayed: true };
        }
        await requireManagedControllerInTx(tx, { ...input, custodianAccountId: params.custodianAccountId });
        if (row.intentRevision !== input.expectedIntentRevision) throw new ManagedMachineError('intent_changed');
        // The managing computer goes on with the person's own request: nothing new is admitted, so whichever of
        // the two submits it first is the only one, and the person's call isn't displaced.
        if (input.purpose.kind === 'creation-cleanup' && isAcceptedManagedDelete(row) && isManagedMachineDeleteUnstartedV1(projectManagedMachine(row))) {
            return { ...projectManagedAdmissionCarrier(row), requestId: readManagedCurrentRequestId(row), replayed: true };
        }
        const { intent, ...cause } = await requireManagedPolicyPurposeInTx(tx, row, input.purpose, { admission: true, actionOrigin: params.actionOrigin });
        const machine = projectManagedMachine(row);
        const declaration = await resolveManagedRowDeclarationInTx(tx, row);
        if (!isStoredOpaquePresetMachine(row) && !declaration?.retention.supportedIntents.includes(intent)) throw new ManagedMachineError('provider_unavailable');
        if (!admit) return { ...projectManagedAdmissionCarrier(row, { ...machine, desired: intent, desiredWhen: 'now' as const, desiredAfterMs: undefined }),
            requestId: input.requestId, replayed: false, ...cause };
        const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: input.expectedIntentRevision,
            controllerMachineId: row.controllerMachineId, controllerInstallationId: row.controllerInstallationId, admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } },
            data: { desired: intent, desiredWhen: 'now', desiredAfterMs: null, intentRevision: { increment: 1 },
                admittedInput: { ...admitted, currentAdmission },
                ...(intent === 'delete' ? { cleanup: { disposition: 'pending', reason: 'delete_requested' } } : {}) } });
        if (changed.count !== 1) throw new ManagedMachineError('intent_changed');
        if (intent === 'delete') await revokePendingManagedPairingInTx(tx, row);
        const current = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
        await invalidateManagedMachineInTx(tx, row);
        return { ...projectManagedAdmissionCarrier(current), requestId: readManagedCurrentRequestId(current), replayed: false };
    };
    return admit ? inManagedMachinePublicationTx(input, execute) : inReadSnapshot(execute);
}

/** Same-row admission owns immediate CAS, fire-time idle intent, policy and future controller custody. */
export async function admitManagedControl(params: Readonly<{
    actorAccountId: string; custodianAccountId: string; authentication?: TeamOperationAuthenticationContext;
    /** Internal verified Home admission, never a controller request body field. */
    admittedCreationRecovery?: true;
    /** A start its own admission already allowed: an exec root's reviewed wake child, or a new Session on a sleeping computer. */
    admittedWake?: true;
    /** The operator stops a computer the Home pays for; whoever it belongs to starts it again. */
    admittedHomeOperator?: true;
    /** The computer that manages this one signed the request, so the answer goes there and not to the person who asked. */
    signedController?: true;
    input: ManagedControlAdmissionInputV1;
}>) {
    const request = params.input;
    return await inManagedMachinePublicationTx({ homeId: request.input.homeId,
        managedId: 'managedMachineId' in request.input ? request.input.managedMachineId : request.input.managedId,
        ...(request.action === 'machines.managed.controller.update' && request.input.controller ? { nextControllerMachineId: request.input.controller.machineId } : {}) }, async tx => {
        const input = request.input;
        const row = await readManagedMachineInTx(tx, { homeId: input.homeId,
            managedId: 'managedMachineId' in input ? input.managedMachineId : input.managedId });
        const controller = readManagedController(row);
        if (row.custodianAccountId !== params.custodianAccountId) throw new ManagedMachineError('permission_denied');
        let startedByUser = false;
        if (params.admittedWake) {
            if (request.action !== MANAGED_POWER_SET_ACTION_ID_V1 || request.input.when !== 'now'
                || (request.input.intent !== 'start' && request.input.intent !== 'resume')) {
                throw new ManagedMachineError('permission_denied');
            }
        } else if (params.admittedHomeOperator) {
            if (!isFundedHostedMachine(row) || request.action !== MANAGED_POWER_SET_ACTION_ID_V1
                || request.input.when !== 'now' || request.input.intent !== 'stop') throw new ManagedMachineError('permission_denied');
        } else if (request.action === 'machines.managed.delete') {
            if (!params.admittedCreationRecovery) await requireManagedCreationAccessInTx(tx, row, params.actorAccountId);
        } else {
            const role = await resolveManagedMachineRoleInTx(tx, row, params.actorAccountId);
            if (role === null) throw new ManagedMachineError('permission_denied');
            // A Start nobody would carry out is refused: the Home does its own, a controller only what it signed for.
            startedByUser = role === 'use' && await mayControlManagedMachineInTx(tx, row, params.actorAccountId, role, { actionId: request.action, input })
                && (controller ? params.signedController === true : canHomeStartManagedMachine(row));
            if (role !== 'manage' && !startedByUser) throw new ManagedMachineError(request.action === 'machines.managed.power.set' && !controller
                ? 'managed_power_required' : 'permission_denied');
        }
        const projectControl = async (current: StoredManagedMachine) => {
            if (!isManagedMetadataControlActionIdV1(request.action)) {
                const carrier = projectManagedAdmissionCarrier(current);
                if (!startedByUser || controller) return carrier;
                // Someone who may only use it gets this answer themselves: what they may read of it, and no more.
                const machine = await projectManagedMachineForActorInTx(tx, current, params.actorAccountId);
                return 'presetContent' in carrier && carrier.presetContent ? { machine, presetContent: { ...carrier.presetContent, recipients: [] } } : { machine };
            }
            const admittedRole = current.controllerMachineId === row.controllerMachineId ? 'manage' : undefined;
            const read = await projectManagedMachineReadForActorInTx(tx, current, params.actorAccountId, admittedRole);
            return 'machine' in read ? read : { machine: read };
        };
        // A retained request remains routed to its admitted Home.  Replays do
        // not re-admit the controller's current availability; fresh control
        // admission below still does.
        await requireManagedHomeInTx(tx, row.homeId);
        // Nothing takes an installed key rule along when another computer takes over, the native resource is replaced or
        // Happier stops looking after it. Stop, Start and Delete need no such proof: the provider's own power takes it out.
        if ((request.action === 'machines.managed.controller.update' || request.action === 'machines.managed.rebuild'
            || request.action === 'machines.managed.retire')
            && await tx.sessionTeamCredentialBinding.findFirst({ where: { nativeManagedId: row.id }, select: { sessionId: true } })) {
            throw new ManagedMachineError('credential_unavailable');
        }
        const stored = readManagedAdmissionState(row.admittedInput);
        // Somebody takes back a Delete that failed: the Home stops counting how long it has tried.
        const admitted = row.desired === 'delete' && request.action === MANAGED_POWER_SET_ACTION_ID_V1 && stored.hostedLifecycle && !isHomeProvidedMachine(row)
            ? { ...stored, hostedLifecycle: { ...stored.hostedLifecycle, deleteAt: null } } : stored;
        if (admitted.workspaceAttachment && (request.action === 'machines.managed.delete'
            || request.action === 'machines.managed.rebuild' || request.action === 'machines.managed.retention.update')) {
            throw new ManagedMachineError('native_intent_unsupported');
        }
        const isRemovalOfGone = request.action === 'machines.managed.retire' && row.allocation === 'confirmed-absent';
        // The Home pays for this one, so it stays the one that turns it off and deletes it. Once it is gone, the person may take it off their list.
        if (isHomeProvidedMachine(row) && !params.admittedCreationRecovery && !isRemovalOfGone && request.action !== 'machines.managed.retention.update'
            && !((request.action === MANAGED_POWER_SET_ACTION_ID_V1 || request.action === 'machines.managed.delete') && request.input.when === 'now')) {
            throw new ManagedMachineError('permission_denied');
        }
        const currentAdmission = { kind: 'control' as const, request, actorAccountId: params.actorAccountId };
        const opaqueResize = request.action === MANAGED_RESIZE_ACTION_ID_V1
            && 'presetContentOverride' in request.input;
        if (request.action === MANAGED_RESIZE_ACTION_ID_V1) {
            if (!isStoredOpaquePresetMachine(row) && opaqueResize) throw new ManagedMachineError('invalid_request');
            if (isStoredOpaquePresetMachine(row)) {
                if (!('presetContentOverride' in request.input)) throw new ManagedMachineError('invalid_request');
                const storedPreset = readStoredOpaquePresetLaunch(row.launch);
                if ((storedPreset.contentEncryptionMode === 'plain') !== (request.input.presetContentOverride.content.t === 'plain')) {
                    throw new ManagedMachineError('account_mode_mismatch');
                }
            }
        }
        if (readManagedCurrentRequestId(row) === request.requestId) {
            if (admitted.currentAdmission?.kind !== 'control'
                || !sameManagedInput(admitted.currentAdmission.request, request)) throw new ManagedMachineError("request_conflict");
            return { ...await projectControl(row), replayed: true,
                ...(!isStoredOpaquePresetMachine(row) && admitted.currentAdmission.resizeProvisioner
                    ? { resizeProvisioner: admitted.currentAdmission.resizeProvisioner } : {}) };
        }
        if (request.action === 'machines.managed.retire' && row.archivedAt !== null) return { ...await projectControl(row), replayed: true };
        const immediateStop = request.action === MANAGED_POWER_SET_ACTION_ID_V1
            && request.input.when === 'now' && request.input.intent === 'stop';
        const homePower = canHomeStartManagedMachine(row);
        // Whoever asks hears it now: the worker could only try the same copy again and again.
        if (homePower && row.allocation === 'bound' && request.action === MANAGED_POWER_SET_ACTION_ID_V1 && admitted.hostedTeardownCopyDataKeySealed !== undefined) {
            if ((await readHostedNativeTarget(row))?.resource === undefined) throw new ManagedMachineError('computer_unreadable');
            if (await openMadeComputerCredentialInTx(tx, row) === null) throw new ManagedMachineError('computer_key_unavailable');
        }
        if (!controller && immediateStop && !homePower) {
            throw new ManagedMachineError('controller_unavailable');
        }
        await requireManagedControllerInTx(tx, { homeId: row.homeId, custodianAccountId: row.custodianAccountId, controller });
        // A person's Start, Stop, keep or approved size is their latest wish for this computer, so it applies to the
        // row as it is now, whatever their page still showed. An automatic wake needs the row it was admitted for,
        // and no older press undoes a Delete.
        const latestWish = request.action === MANAGED_RESIZE_ACTION_ID_V1
            || (request.action === MANAGED_POWER_SET_ACTION_ID_V1 || request.action === 'machines.managed.retention.update')
                && !params.admittedWake && !params.admittedHomeOperator && row.desired !== 'delete';
        const expected = latestWish ? row.intentRevision
            : 'when' in input ? input.when === 'now' ? input.expectedRevision : row.intentRevision
            : 'expectedRevision' in input ? input.expectedRevision
            : 'expectedIntentRevision' in input ? input.expectedIntentRevision : row.intentRevision;
        if (row.intentRevision !== expected) throw new ManagedMachineError("intent_changed");
        const data: Prisma.ManagedMachineUpdateManyMutationInput = {
            intentRevision: { increment: 1 }, admittedInput: { ...admitted, currentAdmission },
        };
        if (request.action === "machines.managed.retire") {
            data.cleanup = { disposition: "unavailable", reason: "manual_responsibility" };
            // Home gave up reaching a computer it had to delete: it stays listed until its person removes it, but signed out.
            // A person who takes one over keeps it signed in.
            if (params.admittedCreationRecovery) await revokeManagedGuestSignInInTx(tx, row);
            else data.archivedAt = new Date();
            data.admittedInput = withoutHostedTeardownCopyDataKey({ ...admitted, currentAdmission });
        } else if (request.action === 'machines.managed.delete'
            && !hasPossibleManagedNativeResource(row)) {
            // Admission owns allocation: unsubmitted and confirmed-absent
            // allocations need neither a provisioner nor a cleanup operation.
            data.allocation = 'confirmed-absent';
            await revokeManagedGuestSignInInTx(tx, row);
            if (!row.enrolledMachineId) data.creationState = 'canceled';
            data.desired = 'delete';
            data.desiredWhen = 'now';
            data.desiredAfterMs = null;
            data.cleanup = getActivePrismaRuntime().DbNull;
            data.admittedInput = withoutHostedTeardownCopyDataKey({ ...admitted, currentAdmission });
        } else {
            const pendingCleanup = request.action === 'machines.managed.delete' && request.input.when === 'now'
                && await hasPendingManagedCleanupTargetInTx(tx, row, true);
            const canceledCleanup = request.action === 'machines.managed.delete' && request.input.when === 'now'
                && row.creationState === 'canceled' && row.archivedAt === null
                && row.desired === 'delete' && row.desiredWhen === 'now';
            if ((row.creationState !== "active" && !canceledCleanup)
                || (!hasBoundManagedLifecycle(row) && !pendingCleanup)) throw new ManagedMachineError("resource_mismatch");
            if (isStoredOpaquePresetMachine(row)) {
                // Private provisioner capabilities live in the opened preset on
                // the controller.  This owner retains only the structural
                // intent/custody transition and never reads the envelope.
                if (request.action === "machines.managed.controller.update") {
                    if (request.input.controller) {
                        await requireManagedControllerInTx(tx, { homeId: row.homeId, custodianAccountId: row.custodianAccountId,
                            controller: request.input.controller });
                    } else if (params.actorAccountId !== row.custodianAccountId) {
                        throw new ManagedMachineError('permission_denied');
                    }
                    data.controllerMachineId = request.input.controller?.machineId ?? null;
                    data.controllerInstallationId = request.input.controller?.installationId ?? null;
                } else if (request.action === "machines.managed.retention.update") {
                    const policy = request.input;
                    if ('creationScopeRetention' in policy) {
                        const { creationScopeRetention: _previousScope, ...admission } = admitted;
                        const choice = policy.creationScopeRetention;
                        const birth = choice ? await readManagedCreationBirthInTx(tx, {
                            accountId: readManagedEnrollmentAccountId(row), managedId: row.id,
                        }) : null;
                        if (choice && !birth) throw new ManagedMachineError('resource_mismatch');
                        const retention = projectManagedMachineOpaque({ ...row, admittedInput: admission }).retention;
                        data.admittedInput = { ...admission, currentAdmission,
                            ...(choice && birth ? { creationScopeRetention: { ...choice, ...birth,
                                ...(retention.kind === 'unused' && retention.afterMs > 0 ? { afterMs: retention.afterMs } : {}) } } : {}),
                        };
                    } else {
                        data.retention = policy.retention;
                        data.wakeOnAcceptedMessage = policy.wakeOnAcceptedMessage;
                    }
                } else if (request.action === "machines.managed.rebuild") {
                    data.desired = 'rebuild';
                    data.desiredWhen = 'now';
                    data.desiredAfterMs = null;
                } else if ('intent' in request.input) {
                    // The Home stops and starts its computers in whichever way their provider parks them.
                    data.desired = !homePower || request.input.when !== 'now' ? request.input.intent
                        : request.input.intent === 'suspend' ? 'stop' : request.input.intent === 'resume' ? 'start' : request.input.intent;
                    data.desiredWhen = request.input.when;
                    data.desiredAfterMs = request.input.when === "after-idle" && request.input.afterMs !== undefined
                        ? request.input.afterMs : null;
                    if (homePower && data.desired === 'start' && await isSetupLeftUndoneInTx(tx, row, admitted)) {
                        data.admittedInput = { ...admitted, currentAdmission, homeCreation: { pending: true },
                            // One made for a Run stays the preset's, like one a person's Run asked for.
                            ...(admitted.computeInput && !admitted.homeCreation ? { computeInput: { ...admitted.computeInput, reuse: true } } : {}) };
                        afterTx(tx, () => emitHostedPresetWake({ kind: 'run', runId: row.admittedActionRequestId }));
                    }
                    // Whoever turns it off before it started the Run it was pressed for ends that Run as well, so no later Start brings it back.
                    const heldRun = homePower && data.desired === 'stop' && admitted.homeCreation?.pending && readHeldRunStart(admitted.homeCreation.agentStart);
                    if (heldRun) data.admittedInput = { ...admitted, currentAdmission, homeCreation: { errorCode: 'creation_canceled', agentStart: admitted.homeCreation!.agentStart } };
                    if (request.input.intent === "delete") data.cleanup = { disposition: "pending", reason: "delete_requested" };
                }
            } else {
                const launch = readManagedLaunchSnapshot(row.launch);
                const declaration = request.action === MANAGED_RESIZE_ACTION_ID_V1
                    ? await resolveManagedDeclarationInTx(tx, { homeId: row.homeId, custodianAccountId: row.custodianAccountId,
                        controller, provider: launch.provider, reviewedFacts: row.reviewedFacts })
                    : await resolveManagedRowDeclarationInTx(tx, row);
                if (!declaration || (request.action !== MANAGED_RESIZE_ACTION_ID_V1 && declaration.schemaVersion !== launch.schemaVersion)) {
                    throw new ManagedMachineError("provider_unavailable");
                }
                if (request.action === "machines.managed.controller.update") {
                if (declaration.billing.location !== "cloud") throw new ManagedMachineError("controller_unavailable");
                if (request.input.controller) {
                    await requireManagedControllerInTx(tx, { homeId: row.homeId, custodianAccountId: row.custodianAccountId, controller: request.input.controller });
                    await validateManagedLaunchInTx(tx, { accountId: params.actorAccountId, authentication: params.authentication }, {
                        homeId: row.homeId, controller: request.input.controller, launch,
                    });
                } else {
                    if (params.actorAccountId !== row.custodianAccountId) throw new ManagedMachineError('permission_denied');
                    if (!declaration.accountAcquire) throw new ManagedMachineError('provider_unavailable');
                    const current = projectManagedMachineFull(row);
                    const reviewedPrerequisites = current.reviewedFacts?.prerequisites;
                    if (reviewedPrerequisites === undefined && declaration.provisioner.prerequisites.length > 0) {
                        throw new ManagedMachineError('provider_unavailable');
                    }
                    data.reviewedFacts = buildManagedConfigurationFactsV1({ choicesSchema: createPluginJsonSchemaZodValueAdapter(declaration.launchSchema),
                        launch, provisioner: declaration.provisioner, optionStatus: 'current',
                        prerequisites: reviewedPrerequisites ?? [], billing: declaration.billing, retentionCapabilities: declaration.retention,
                        machineOverride: { retention: current.retention, wakeOnAcceptedMessage: current.wakeOnAcceptedMessage },
                        ...(current.preset ? { preset: current.preset } : {}), ...(current.machineSetup ? { setup: current.machineSetup.setup } : {}) });
                }
                data.controllerMachineId = request.input.controller?.machineId ?? null;
                data.controllerInstallationId = request.input.controller?.installationId ?? null;
                } else if (request.action === "machines.managed.retention.update") {
                const policy = request.input;
                if ('creationScopeRetention' in policy) {
                    const { creationScopeRetention: _previousScope, ...admission } = admitted;
                    const choice = policy.creationScopeRetention;
                    if (choice && !resolveMachineRetentionNativeIntentV1(choice.effect, declaration.retention.supportedIntents)) {
                        throw new ManagedMachineError('provider_unavailable');
                    }
                    const birth = choice ? await readManagedCreationBirthInTx(tx, {
                        accountId: readManagedEnrollmentAccountId(row), managedId: row.id,
                    }) : null;
                    if (choice && !birth) throw new ManagedMachineError('resource_mismatch');
                    const retention = projectManagedMachineFull({ ...row, admittedInput: admission }).retention;
                    data.admittedInput = { ...admission, currentAdmission,
                        ...(choice && birth ? { creationScopeRetention: { ...choice, ...birth,
                            ...(retention.kind === 'unused' && retention.afterMs > 0 ? { afterMs: retention.afterMs } : {}) } } : {}),
                    };
                } else {
                    if (!isMachineRetentionPolicySupportedV1(policy, declaration.retention)) throw new ManagedMachineError("provider_unavailable");
                    data.retention = policy.retention;
                    data.wakeOnAcceptedMessage = policy.wakeOnAcceptedMessage;
                }
                } else if (request.action === MANAGED_RESIZE_ACTION_ID_V1) {
                data.admittedInput = { ...admitted, currentAdmission: { ...currentAdmission, resizeProvisioner: declaration.provisioner } };
                } else if (request.action === "machines.managed.rebuild") {
                if (!declaration.retention.supportedIntents.includes('rebuild')
                    || !declaration.actions.rebuild) throw new ManagedMachineError("provider_unavailable");
                data.desired = 'rebuild';
                data.desiredWhen = 'now';
                data.desiredAfterMs = null;
                } else {
                if (!declaration.retention.supportedIntents.includes(request.input.intent)) throw new ManagedMachineError("provider_unavailable");
                data.desired = request.input.intent;
                data.desiredWhen = request.input.when;
                data.desiredAfterMs = request.input.when === "after-idle" && request.input.afterMs !== undefined ? request.input.afterMs : null;
                if (request.input.intent === "delete") data.cleanup = { disposition: "pending", reason: "delete_requested" };
                }
            }
        }
        const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: expected,
            controllerMachineId: row.controllerMachineId, controllerInstallationId: row.controllerInstallationId, admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } }, data });
        if (changed.count !== 1) throw new ManagedMachineError("intent_changed");
        if (request.action === 'machines.managed.retire' || data.desired === 'delete') {
            await revokePendingManagedPairingInTx(tx, row);
        }
        const current = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
        await invalidateManagedMachineInTx(tx, row);
        if (row.controllerMachineId !== current.controllerMachineId) await invalidateManagedMachineInTx(tx, current);
        if (!params.admittedCreationRecovery
            && (homePower && request.action === MANAGED_POWER_SET_ACTION_ID_V1 && request.input.when === 'now' && current.desired !== 'delete'
                || doesHomeDeleteManagedMachine(row) && (current.desired === 'delete' || isRemovalOfGone))) {
            // Home's hosted worker performs this row's Start, Stop or cleanup; its own cleanup needs no wake.
            const machineId = current.enrolledMachineId;
            // Stopped before its setup was done: the Start goes on with that.
            const runId = admitted.homeCreation?.pending && current.desired === 'start' ? row.admittedActionRequestId : undefined;
            afterTx(tx, () => {
                if (runId) emitHostedPresetWake({ kind: 'run', runId });
                emitHostedPresetWake(machineId ? { kind: 'machine', machineId } : { kind: 'lifecycle' });
            });
        }
        const retainedControl = readManagedAdmissionState(current.admittedInput).currentAdmission;
        return { ...await projectControl(current), replayed: false,
            ...(!isStoredOpaquePresetMachine(current) && retainedControl?.kind === 'control' && retainedControl.resizeProvisioner
                ? { resizeProvisioner: retainedControl.resizeProvisioner } : {}) };
    });
}

/** Accepted work joins an existing Start or saves the ordinary power request. */
export async function admitHostedWakeStartInTx(tx: Tx, candidate: StoredManagedMachine): Promise<
    { kind: 'start'; row: StoredManagedMachine } | { kind: 'owned' } | null
> {
    const row = await tx.managedMachine.findUnique({ where: { id: candidate.id } });
    if (!row || row.archivedAt !== null || row.desired === 'delete' || row.desired === 'rebuild'
        || row.intentRevision !== candidate.intentRevision || row.desired !== candidate.desired
        || row.desiredWhen !== candidate.desiredWhen || row.desiredAfterMs !== candidate.desiredAfterMs
        || !isManagedMachineObservedAsleep(row)) return null;
    const admitted = readManagedAdmissionState(row.admittedInput);
    if (row.desired === 'start' && row.desiredWhen === 'now') {
        if (isHomeManagedStartUnderway(row) || isFundedHostedMachine(row)) return { kind: 'start', row };
        // Setup or a queued Run still owns the provider call. An abandoned Run's wish can be replaced.
        if (admitted.homeCreation?.pending || (await readQueuedUnassignedHostedRunIds(tx, [row.admittedActionRequestId])).size > 0) {
            return { kind: 'owned' };
        }
    }
    const currentAdmission: StoredManagedAdmission['currentAdmission'] = {
        kind: 'control', request: { action: MANAGED_POWER_SET_ACTION_ID_V1, requestId: randomUUID(),
            input: { homeId: row.homeId, managedId: row.id, intent: 'start', when: 'now', expectedRevision: row.intentRevision } },
    };
    const changed = await tx.managedMachine.updateMany({
        where: { id: row.id, desired: row.desired, desiredWhen: row.desiredWhen, desiredAfterMs: row.desiredAfterMs,
            intentRevision: row.intentRevision, archivedAt: null,
            admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } },
        data: { desired: 'start', desiredWhen: 'now', desiredAfterMs: null, intentRevision: { increment: 1 },
            admittedInput: { ...admitted, currentAdmission } },
    });
    if (changed.count === 0) return null;
    await invalidateManagedMachineInTx(tx, row);
    return { kind: 'start', row: await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } }) };
}

/** The Home is about to stop this computer: work accepted from here on waits for the start that follows. */
export async function submitHomeManagedStopInTx(tx: Tx, managedId: string, decidedIntentRevision?: number): Promise<boolean> {
    const row = await tx.managedMachine.findUnique({ where: { id: managedId } });
    // A Run or a person took the computer after this stop was decided, so it no longer counts.
    const decided = decidedIntentRevision === undefined ? {} : { intentRevision: decidedIntentRevision };
    if (row && decidedIntentRevision !== undefined && row.intentRevision !== decidedIntentRevision) return false;
    if (!row || row.archivedAt !== null || row.desired === 'delete'
        || (row.observation as { power?: unknown } | null)?.power !== 'running') return true;
    const admitted = readManagedAdmissionState(row.admittedInput);
    if (admitted.submittedEffect) return true;
    const submitted = await tx.managedMachine.updateMany({ where: { id: row.id, ...decided }, data: { admittedInput: {
        ...admitted, submittedEffect: { homeId: row.homeId, managedId: row.id,
            expectedIntentRevision: row.intentRevision, requestId: row.admittedActionRequestId, intent: 'stop' } } } });
    if (submitted.count !== 1) return false;
    await invalidateManagedMachineInTx(tx, row);
    return true;
}

/** The stop did not happen, or no longer counts: the computer isn't stopping. */
export async function withdrawHomeManagedStopInTx(tx: Tx, managedId: string): Promise<void> {
    const row = await tx.managedMachine.findUnique({ where: { id: managedId } });
    if (!row) return;
    const { submittedEffect, ...retained } = readManagedAdmissionState(row.admittedInput);
    if (submittedEffect?.intent !== 'stop' || submittedEffect.requestId !== row.admittedActionRequestId) return;
    await tx.managedMachine.update({ where: { id: row.id }, data: { admittedInput: retained } });
    await invalidateManagedMachineInTx(tx, row);
}

/** Publish the provider's stopped fact from an installed controller's Project read. */
export async function reportManagedStoppedObservationInTx(tx: Tx, row: StoredManagedMachine,
    report: Pick<ManagedControllerStoppedObservationV1, 'observedAt'>,
    options: Readonly<{ hostedRetentionStop?: true; startNext?: true; hostedLifecycle?: ManagedHostedLifecycleV1 }> = {}) {
    if (!hasBoundManagedLifecycle(row) || row.creationState !== 'active' || row.archivedAt !== null || row.desired === 'delete') {
        throw new ManagedMachineError('resource_mismatch');
    }
    // Observation was validated when written; publication consumes that field without re-projecting the row.
    const previous = row.observation as ManagedMachineV1['observation'] | null;
    if ((previous?.power === 'stopped' && !options.hostedRetentionStop)
        || (previous && previous.observedAt >= report.observedAt && !options.hostedRetentionStop)) return;
    const admitted = previous?.power === 'running' || options.hostedLifecycle !== undefined
        ? readManagedAdmissionState(row.admittedInput) : null;
    const { submittedEffect, ...retained } = admitted ?? {};
    const clearWakeSubmission = submittedEffect?.intent === 'start' || submittedEffect?.intent === 'resume'
        || submittedEffect?.intent === 'stop' && options.hostedRetentionStop === true;
    const nextAdmittedInput = options.hostedLifecycle !== undefined
        ? { ...(clearWakeSubmission ? retained : admitted), hostedLifecycle: options.hostedLifecycle }
        : clearWakeSubmission ? retained : undefined;
    // A wake that already reached running cannot become pending again when a Project sees a later vendor Stop.
    // A read of an already stopped workspace above leaves a newly submitted wake to its own operation.
    await tx.managedMachine.update({ where: { id: row.id }, data: {
        observation: { ...previous, observedAt: report.observedAt, availability: 'present', power: 'stopped',
            // The provider confirmed its own parked state, which keeps the disk for the next start.
            ...(options.hostedRetentionStop ? { storage: 'retained' as const } : {}) },
        ...(options.hostedRetentionStop && !options.startNext ? { desired: 'stop', desiredWhen: 'now', desiredAfterMs: null } : {}),
        ...(nextAdmittedInput !== undefined ? { admittedInput: nextAdmittedInput } : {}),
    } });
    await invalidateManagedMachineInTx(tx, row);
    if (options.hostedRetentionStop) {
        const asked = readManagedAdmissionState(row.admittedInput).currentAdmission;
        await recordManagedInfrastructureActionInTx(tx, row.id, 'stop', asked?.kind === 'control'
            && asked.request.action === MANAGED_POWER_SET_ACTION_ID_V1 && asked.request.input.intent === 'stop' ? asked.actorAccountId : undefined);
    }
    if (options.hostedRetentionStop && row.enrolledMachineId) {
        await settleRunsOfEndedManagedMachineInTx(tx, { machineId: row.enrolledMachineId, now: new Date() });
        const offline = await markManagedMachineOfflineInTx(tx, row.enrolledMachineId);
        if (offline) afterTx(tx, () => { void publishInactiveMachines([offline]); });
    }
}

/** Persists a hosted Cloud sandbox lifecycle transition (stopped/running) and notifies subscribers. */
export async function updateManagedHostedLifecycleInTx(
    tx: Tx,
    row: StoredManagedMachine,
    hostedLifecycle: ManagedHostedLifecycleV1,
    options: Readonly<{
        desired?: 'start' | 'stop';
        observation?: ManagedMachineV1['observation'];
    }> = {},
): Promise<StoredManagedMachine> {
    const admitted = readManagedAdmissionState(row.admittedInput);
    const current = await tx.managedMachine.update({
        where: { id: row.id },
        data: {
            admittedInput: { ...admitted, hostedLifecycle },
            ...(options.desired ? { desired: options.desired, desiredWhen: 'now', desiredAfterMs: null } : {}),
            ...(options.observation ? { observation: options.observation } : {}),
        },
    });
    await invalidateManagedMachineInTx(tx, row);
    return current;
}

/** Keeps the later deadline its Broker signed. The deadline never goes back, whichever answer comes last. */
export async function recordRenewedPrivateProvisionReceiptInTx(tx: Tx, managedId: string, receipt: PrivateProvisionBrokerOperationReceiptV1): Promise<void> {
    const row = await tx.managedMachine.findUnique({ where: { id: managedId }, select: { admittedInput: true, archivedAt: true } });
    if (!row || row.archivedAt !== null) return;
    const admitted = readManagedAdmissionState(row.admittedInput);
    const stored = admitted.privateProvisionBroker;
    if (!stored?.receipt || stored.receipt.expiresAt >= receipt.expiresAt) return;
    await tx.managedMachine.update({ where: { id: managedId },
        data: { admittedInput: { ...admitted, privateProvisionBroker: { ...stored, receipt } } } });
}

/** A deleted computer's sign-in goes with it, and so does every connection opened with it. */
async function revokeManagedGuestSignInInTx(tx: Tx, row: StoredManagedMachine): Promise<void> {
    if (!row.enrolledMachineId) return;
    const accountId = readManagedEnrollmentAccountId(row);
    const guest = await tx.machine.findFirst({ where: { id: row.enrolledMachineId, accountId }, select: { signInId: true } });
    const signInId = guest?.signInId;
    if (signInId && await revokeAccountSignInInTx(tx, accountId, signInId)) {
        afterTx(tx, () => eventRouter.disconnectSignInSockets(accountId, signInId));
    }
}

/** Store native resize observation under the active admitted job, without re-admitting approved work. */
export async function reportManagedResize(canonical: ManagedControllerResizeReportV1) {
    return inManagedMachinePublicationTx(canonical, async tx => {
        const row = await requireActiveManagedResizeInTx(tx, canonical);
        if (isStoredOpaquePresetMachine(row)) {
            if (!('presetContent' in canonical)) throw new ManagedMachineError('invalid_request');
            const replacementLaunch = await replaceOpaquePresetReportInTx(tx, row, canonical);
            const admitted = readManagedAdmissionState(row.admittedInput);
            const currentAdmission = admitted.currentAdmission;
            if (currentAdmission?.kind !== 'control' || !isManagedResizeActionIdV1(currentAdmission.request.action)) {
                throw new ManagedMachineError('request_conflict');
            }
            const updated = await tx.managedMachine.updateMany({ where: { id: row.id,
                launch: { equals: readManagedJsonEqualityOperand(row.launch) },
                admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } }, data: {
                launch: replacementLaunch,
                resource: getActivePrismaRuntime().DbNull,
                nativeOperationRef: getActivePrismaRuntime().DbNull,
                recovery: getActivePrismaRuntime().DbNull,
                admittedInput: { ...admitted, currentAdmission: { ...currentAdmission, resizeSettled: true } },
                ...(canonical.observation ? { observation: canonical.observation } : {}),
            } });
            if (updated.count !== 1) throw new ManagedMachineError('intent_changed');
            const current = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
            await invalidateManagedMachineInTx(tx, row);
            if (canonical.result.kind === 'confirmed' && !currentAdmission.resizeSettled) {
                await recordManagedInfrastructureActionInTx(tx, row.id, 'resize', currentAdmission.actorAccountId);
            }
            return { machine: projectManagedMachine(current) };
        }
        if ('presetContent' in canonical) throw new ManagedMachineError('invalid_request');
        if (!canonical.observation && canonical.result.kind !== 'confirmed') return { machine: projectManagedMachine(row) };
        const admitted = readManagedAdmissionState(row.admittedInput);
        const currentAdmission = admitted.currentAdmission;
        const newlyConfirmed = canonical.result.kind === 'confirmed' && currentAdmission?.kind === 'control'
            && !currentAdmission.resizeSettled;
        const current = await tx.managedMachine.update({ where: { id: row.id }, data: {
            ...(canonical.observation ? { observation: canonical.observation } : {}),
            ...(newlyConfirmed ? { admittedInput: { ...admitted, currentAdmission: { ...currentAdmission, resizeSettled: true } } } : {}),
        } });
        await invalidateManagedMachineInTx(tx, row);
        if (newlyConfirmed) await recordManagedInfrastructureActionInTx(tx, row.id, 'resize', currentAdmission?.actorAccountId);
        return { machine: projectManagedMachine(current) };
    });
}

/** Claim only the current single native effect before IO; submitted ambiguity survives policy/Move edits. */
export async function submitManagedIntent(canonical: ManagedControllerCurrentnessV1) {
    return await inManagedMachinePublicationTx(canonical, async tx => {
        const row = await requireCurrentManagedMachineInTx(tx, canonical, { allowInactiveCurrentIntent: true });
        // Also for an already-admitted one: a rebuild replaces the resource its key rules are on.
        if (row.desired === 'rebuild' && await tx.sessionTeamCredentialBinding.findFirst({ where: { nativeManagedId: row.id }, select: { sessionId: true } })) {
            throw new ManagedMachineError('credential_unavailable');
        }
        // Also one the provider has no handle for: that its look found nothing is recorded as the end of this submit.
        const pendingCleanup = row.archivedAt === null && row.desired === 'delete' && row.desiredWhen === 'now'
            && await hasPendingManagedCleanupTargetInTx(tx, row, true);
        if (!hasBoundManagedLifecycle(row) && !pendingCleanup) throw new ManagedMachineError("resource_mismatch");
        const admitted = readManagedAdmissionState(row.admittedInput);
        if (admitted.submittedEffect) return { machine: projectManagedMachine(row), submitted: false };
        const rebuild = admitted.currentAdmission?.kind === 'control' && admitted.currentAdmission.request.action === 'machines.managed.rebuild'
            ? admitted.currentAdmission.request.input : undefined;
        if (row.desired === 'rebuild' && !rebuild) throw new ManagedMachineError('request_conflict');
        if (row.desired === 'rebuild' && admitted.currentAdmission?.kind === 'control' && admitted.currentAdmission.rebuildSettled) {
            return { machine: projectManagedMachine(row), submitted: false };
        }
        const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: canonical.expectedIntentRevision, admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } },
            data: { admittedInput: { ...admitted, submittedEffect: { ...canonical, intent: row.desired,
                ...(rebuild ? { reviewedEffectDigest: rebuild.reviewedEffectDigest } : {}) } } } });
        const current = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
        if (changed.count) await invalidateManagedMachineInTx(tx, row);
        return { machine: projectManagedMachine(current), submitted: changed.count === 1 };
    });
}

/** Native facts reconcile the exact submitted or still-current admitted command, never a newer intent. */
export async function reportManagedIntent(canonical: ManagedControllerIntentReportV1,
    poolTransport?: SessionLifecyclePoolTransport,
    /** The Home itself deleted it: its hold ends then, together with the record that it is gone. */
    hostedLeaseEndedAt?: Date) {
    const endedGuest = (row: StoredManagedMachine, intent: string | undefined, observation: ManagedControllerIntentReportV1['observation']): InstalledMachinePublisherScope | null => {
        if (!row.enrolledMachineId) return null;
        const scope = { homeId: row.homeId, machineId: row.enrolledMachineId };
        if (intent === 'delete' && observation?.availability === 'absent') return { ...scope, deleted: true as const };
        return intent === 'stop' && observation?.power === 'stopped' ? scope : null;
    };
    const samePublisherScope = (left: InstalledMachinePublisherScope, right: InstalledMachinePublisherScope): boolean =>
        left.homeId === right.homeId && left.machineId === right.machineId && left.deleted === right.deleted;
    const possibleSessionIds = poolTransport && canonical.observation?.availability === 'absent'
        ? await inReadSnapshot(async tx => {
            const row = await readManagedMachineInTx(tx, canonical);
            const pending = readManagedIntentReportAuthority(row, canonical);
            const scope = pending ? endedGuest(row, pending.intent, canonical.observation) : null;
            return scope?.deleted ? await readInstalledMachinePublisherSessionIdsInTx(tx, scope) : [];
        }) : [];
    const presetPoolSelectionsBySession = new Map<string, SessionLifecyclePoolSelections>(
        poolTransport && possibleSessionIds.length > 0
            ? await Promise.all([...new Set(possibleSessionIds)].map(async sessionId => [
                sessionId,
                await prepareSessionLifecyclePoolSelections({
                    sessionId, event: 'parentTurnCancelled', transport: poolTransport,
                }),
            ] as const))
            : [],
    );
    const endedMachineId = poolTransport && (canonical.observation?.availability === 'absent' || canonical.observation?.power === 'stopped')
        ? (await inReadSnapshot(tx => readManagedMachineInTx(tx, canonical))).enrolledMachineId : null;
    const lifecyclePoolSelections = poolTransport && endedMachineId
        ? await prepareMachineRunsEndPoolSelections({ machineId: endedMachineId, ...poolTransport }) : undefined;
    let fencedPublishers: Readonly<{
        tx: Tx;
        scope: InstalledMachinePublisherScope;
        publishers: readonly InstalledMachinePublisher[];
    }> | undefined;
    return await inManagedMachinePublicationTx(canonical, async tx => {
        const row = await readManagedMachineInTx(tx, canonical);
        const admitted = readManagedAdmissionState(row.admittedInput);
        const pending = readManagedIntentReportAuthority(row, canonical);
        if (!pending) throw new ManagedMachineError("request_conflict");
        const actorAccountId = admitted.currentAdmission?.kind === 'control'
            && admitted.currentAdmission.request.requestId === pending.requestId
            ? admitted.currentAdmission.actorAccountId : undefined;
        const settleSubmittedEffect = (observation: ManagedControllerIntentReportV1['observation']) => {
            const { submittedEffect: _settled, ...retained } = admitted;
            const current = retained.currentAdmission;
            if (observation?.availability === 'present' && observation.power === 'running' && observation.storage !== 'lost'
                && canonical.result.kind !== 'refused'
                && current?.kind === 'policy' && current.request.purpose.kind === 'accepted-input-start'
                && current.request.requestId === pending.requestId && row.intentRevision === pending.expectedIntentRevision) {
                return { ...retained, currentAdmission: { ...current, wakeSettled: true as const } };
            }
            return retained;
        };
        const publishManagedTerminalPresence = async (observation: ManagedControllerIntentReportV1['observation']): Promise<void> => {
            const scope = endedGuest(row, pending.intent, observation);
            if (!scope) return;
            const publishers = fencedPublishers?.tx === tx && samePublisherScope(fencedPublishers.scope, scope)
                ? fencedPublishers.publishers : undefined;
            await closeInstalledMachinePublishersInTx(tx, { ...scope, requestId: canonical.requestId,
                presetPoolSelectionsBySession, ...(publishers !== undefined ? { publishers } : {}) });
            if (scope.deleted) {
                await removeMachinePluginDeclarationsInTx(tx, { accountId: readManagedEnrollmentAccountId(row), machineId: scope.machineId });
                await revokeManagedGuestSignInInTx(tx, row);
            }
            await settleRunsOfEndedManagedMachineInTx(tx, { ...scope, now: new Date(), lifecyclePoolSelections });
            const offline = await markManagedMachineOfflineInTx(tx, scope.machineId);
            if (offline) afterTx(tx, () => { void publishInactiveMachines([offline]); });
        };
        const recordEnd = async (observation: ManagedControllerIntentReportV1['observation']): Promise<void> => {
            await publishManagedTerminalPresence(observation);
            // Only now: one that never reported counts as such once it is offline, and then costs nothing.
            if (hostedLeaseEndedAt && observation?.availability === 'absent') await settleActiveHostedSandboxLeaseForMachineInTx(tx, {
                managedMachineId: row.id, endedAt: hostedLeaseEndedAt, activeStatus: 'settled' });
        };
        const publishAcceptedWakeFailure = (observation: ManagedControllerIntentReportV1['observation']): void => {
            const current = admitted.currentAdmission;
            const machineId = row.enrolledMachineId;
            if (!admitted.submittedEffect || current?.kind !== 'policy' || current.wakeSettled
                || current.request.requestId !== pending.requestId || row.intentRevision !== pending.expectedIntentRevision
                || current.request.purpose.kind !== 'accepted-input-start' || !machineId
                || observation?.power === 'running') return;
            const { origin } = current.request.purpose.target;
            if (origin.kind !== 'webhook-delivery') return;
            const { result } = canonical;
            const cause = 'nativeCause' in result ? result.nativeCause : undefined;
            const providerError = cause && typeof cause === 'object' && 'httpStatusClass' in cause && cause.httpStatusClass === '5xx'
                ? cause.httpStatusClass : undefined;
            // A provider 5xx is user-visible even while the submitted effect awaits native reconciliation.
            if (result.kind !== 'refused' && !(result.kind === 'unknown' && providerError)) return;
            afterTx(tx, () => {
                void publishHostedTelegramWakeFailure({
                    deliveryId: origin.deliveryId, endpointId: origin.endpointId, machineId,
                    status: { notice: 'wakeFailed', providerError },
                });
            });
        };
        if (isStoredOpaquePresetMachine(row)) {
            if (!('presetContent' in canonical)) throw new ManagedMachineError('invalid_request');
            if (canonical.result.kind === 'pending' && pending.intent !== 'delete') throw new ManagedMachineError('resource_mismatch');
            if (canonical.result.kind === 'accepted' && pending.intent !== 'delete') throw new ManagedMachineError('resource_mismatch');
            const replacementLaunch = await replaceOpaquePresetReportInTx(tx, row, canonical);
            const data: Prisma.ManagedMachineUncheckedUpdateManyInput = {
                launch: replacementLaunch,
                resource: getActivePrismaRuntime().DbNull,
                nativeOperationRef: getActivePrismaRuntime().DbNull,
                recovery: getActivePrismaRuntime().DbNull,
            };
            if (canonical.result.kind === 'bound') {
                if (pending.intent !== 'rebuild') throw new ManagedMachineError('resource_mismatch');
                const { submittedEffect: _settled, bootstrapInstalled: _installed, ...retained } = admitted;
                const currentAdmission = admitted.currentAdmission;
                const settlesCurrentRebuild = currentAdmission?.kind === 'control'
                    && currentAdmission.request.action === 'machines.managed.rebuild'
                    && currentAdmission.request.requestId === pending.requestId
                    && row.intentRevision === pending.expectedIntentRevision
                    && (row.controllerMachineId === null || sameManagedInput(readManagedController(row), pending.controller));
                data.allocation = 'bound';
                data.enrolledMachineId = null;
                data.observation = getActivePrismaRuntime().DbNull;
                data.cleanup = getActivePrismaRuntime().DbNull;
                data.admittedInput = { ...retained,
                    ...(settlesCurrentRebuild ? { currentAdmission: { ...currentAdmission, rebuildSettled: true } } : {}),
                    ...(row.enrolledMachineId ? { replacementEnrollment: { machineId: row.enrolledMachineId } } : {}) };
                const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision,
                    launch: { equals: readManagedJsonEqualityOperand(row.launch) },
                    admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } }, data });
                if (changed.count !== 1) throw new ManagedMachineError('intent_changed');
                const current = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
                await invalidateManagedMachineInTx(tx, row);
                if (settlesCurrentRebuild) await recordManagedInfrastructureActionInTx(tx, row.id, 'rebuild', actorAccountId);
                return { machine: projectManagedMachine(current) };
            }
            const previousObservation = createStoredReadSchema(ManagedOpaquePresetObservationV1Schema).safeParse(row.observation);
            const currentObservation = canonical.observation && (!previousObservation.success || canonical.observation.observedAt >= previousObservation.data.observedAt)
                ? canonical.observation : undefined;
            if (currentObservation) {
                data.observation = currentObservation;
                if (currentObservation.availability === 'absent' && pending.intent !== 'rebuild') {
                    data.allocation = 'confirmed-absent';
                }
            }
            if (!admitted.submittedEffect) {
                // Settled custody admits newer observations, never its old private snapshot.
                if (!currentObservation || previousObservation.success && sameManagedInput(previousObservation.data, currentObservation)) {
                    return { machine: projectManagedMachine(row) };
                }
                const observationUpdate: Prisma.ManagedMachineUncheckedUpdateManyInput = {
                    observation: currentObservation,
                    ...(currentObservation.availability === 'absent' ? {
                        allocation: 'confirmed-absent', nativeOperationRef: getActivePrismaRuntime().DbNull,
                        cleanup: getActivePrismaRuntime().DbNull,
                        ...(admitted.hostedTeardownCopyDataKeySealed !== undefined
                            ? { admittedInput: withoutHostedTeardownCopyDataKey(admitted) } : {}),
                    } : {}),
                };
                const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision,
                    admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } }, data: observationUpdate });
                if (changed.count !== 1) throw new ManagedMachineError('intent_changed');
                const current = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
                await invalidateManagedMachineInTx(tx, row);
                await recordEnd(currentObservation);
                return { machine: projectManagedMachine(current) };
            }
            const currentControl = admitted.currentAdmission?.kind === 'control' ? admitted.currentAdmission.request : undefined;
            const retryDelete = pending.intent === 'delete' && row.intentRevision > pending.expectedIntentRevision
                && row.archivedAt === null && (row.creationState === 'active' || row.creationState === 'canceled')
                && hasBoundManagedLifecycle(row)
                && row.desired === 'delete' && row.desiredWhen === 'now'
                && currentControl?.action === 'machines.managed.delete' && currentControl.input.when === 'now'
                && currentControl.requestId !== pending.requestId
                && (row.controllerMachineId === null || sameManagedInput(readManagedController(row), pending.controller));
            const observedSettlement = doesManagedNativeObservationSettleIntent(pending.intent, currentObservation,
                previousObservation.success ? previousObservation.data : undefined, retryDelete);
            const ownsCleanup = pending.intent === 'delete' || pending.intent === 'rebuild';
            const preservesNewerCleanup = !ownsCleanup && (row.desired === 'delete' || row.desired === 'rebuild');
            if (canonical.result.kind !== 'refused' && !observedSettlement) {
                if (row.archivedAt === null && !preservesNewerCleanup) data.cleanup = ownsCleanup
                    ? { disposition: 'pending', reason: 'native_effect_unknown' }
                    : getActivePrismaRuntime().DbNull;
            } else {
                const settledAdmission = settleSubmittedEffect(observedSettlement ? currentObservation : undefined);
                data.admittedInput = currentObservation?.availability === 'absent' && pending.intent !== 'rebuild'
                    ? withoutHostedTeardownCopyDataKey(settledAdmission)
                    : settledAdmission;
                if (currentObservation?.availability === 'absent') data.cleanup = getActivePrismaRuntime().DbNull;
                else if (row.archivedAt === null && !preservesNewerCleanup) data.cleanup = canonical.result.kind === 'refused' && ownsCleanup
                    // One the Home provides stays the Home's to delete: its person has no account at that provider.
                    ? isHomeProvidedMachine(row) ? { disposition: 'pending', reason: 'delete_requested' } : { disposition: 'unavailable', reason: 'native_effect_refused' }
                    : retryDelete ? { disposition: 'pending', reason: 'delete_requested' } : getActivePrismaRuntime().DbNull;
            }
            const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision,
                launch: { equals: readManagedJsonEqualityOperand(row.launch) },
                admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } }, data });
            if (changed.count !== 1) throw new ManagedMachineError('intent_changed');
            const current = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
            await invalidateManagedMachineInTx(tx, row);
            await recordEnd(currentObservation);
            publishAcceptedWakeFailure(currentObservation);
            if (observedSettlement && canonical.result.kind !== 'refused') {
                await recordManagedInfrastructureActionInTx(tx, row.id, pending.intent, actorAccountId);
            }
            return { machine: projectManagedMachine(current) };
        }
        if ('presetContent' in canonical) throw new ManagedMachineError('invalid_request');
        const data: Prisma.ManagedMachineUncheckedUpdateManyInput = {};
        if ((canonical.result.kind === 'pending' || canonical.result.kind === 'accepted') && pending.intent !== 'delete') throw new ManagedMachineError('resource_mismatch');
        if (canonical.result.kind === 'bound' && pending.intent !== 'rebuild') throw new ManagedMachineError('resource_mismatch');
        const previousObservation = createStoredReadSchema(ProviderObservationV1Schema).safeParse(row.observation);
        const currentObservation = canonical.observation && (!previousObservation.success || canonical.observation.observedAt >= previousObservation.data.observedAt)
            ? canonical.observation : undefined;
        const recordObservation = () => {
            if (currentObservation) {
                data.observation = currentObservation;
                if (currentObservation.availability === "absent" && pending.intent !== 'rebuild') {
                    data.allocation = "confirmed-absent";
                    data.nativeOperationRef = getActivePrismaRuntime().DbNull;
                }
            }
        };
        const publish = async () => {
            const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision,
                admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } }, data });
            if (changed.count !== 1) throw new ManagedMachineError("intent_changed");
            const current = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
            await invalidateManagedMachineInTx(tx, row);
            await recordEnd(currentObservation);
            publishAcceptedWakeFailure(currentObservation);
            return { machine: projectManagedMachine(current) };
        };
        if (!admitted.submittedEffect) {
            // Custody is already settled. Publish only a newer native fact;
            // replaying a Delete acknowledgement must not restore its handle.
            if (!currentObservation || previousObservation.success && sameManagedInput(previousObservation.data, currentObservation)) {
                return { machine: projectManagedMachine(row) };
            }
            recordObservation();
            if (currentObservation.availability === 'absent') data.cleanup = getActivePrismaRuntime().DbNull;
            return await publish();
        }
        if (canonical.result.kind === 'accepted') {
            const launch = readManagedLaunchSnapshot(row.launch);
            const declaration = await resolveManagedRowDeclarationInTx(tx, row);
            if (!declaration?.reconciliation || declaration.schemaVersion !== launch.schemaVersion) {
                throw new ManagedMachineError('provider_unavailable');
            }
            const previous = projectManagedMachine(row);
            const parsed = createManagedMachineRetainedSchema(undefined,
                declaration.reconciliation.nativeOperationSchema).safeParse({ ...previous,
                nativeOperationRef: canonical.result.nativeOperationRef });
            if (!parsed.success) throw new ManagedMachineError('resource_mismatch');
            data.nativeOperationRef = ManagedMachineV1Schema.parse(parsed.data).nativeOperationRef;
            data.recovery = getActivePrismaRuntime().DbNull;
        }
        if (canonical.result.kind === 'bound') {
            const previous = projectManagedMachine(row);
            const launch = readManagedLaunchSnapshot(row.launch);
            const declaration = await resolveManagedRowDeclarationInTx(tx, row);
            if (!declaration || declaration.schemaVersion !== launch.schemaVersion || !declaration.actions.rebuild) throw new ManagedMachineError('provider_unavailable');
            const previousNativeId = previous.resource?.devcontainerObservation?.nativeResourceId;
            const replacementNativeId = canonical.result.resource.devcontainerObservation?.nativeResourceId;
            // A retained child remains a child for the lifetime of the row.
            // A new namespace on the same native resource proves no replacement.
            if ((declaration.provisioner.nestedChild || previousNativeId !== undefined)
                && (previousNativeId === undefined || replacementNativeId === undefined || replacementNativeId === previousNativeId)) {
                throw new ManagedMachineError('resource_mismatch');
            }
            const parsed = createManagedMachineRetainedSchema(declaration.resourceSchema)
                .safeParse({ ...previous, enrolledMachineId: undefined, devcontainerChild: undefined, resource: canonical.result.resource });
            if (!parsed.success) throw new ManagedMachineError('resource_mismatch');
            const replacementResource = ManagedMachineV1Schema.parse(parsed.data).resource;
            const { submittedEffect: _settled, bootstrapInstalled: _installed, ...retained } = admitted;
            const currentAdmission = admitted.currentAdmission;
            const settlesCurrentRebuild = currentAdmission?.kind === 'control'
                && currentAdmission.request.action === 'machines.managed.rebuild'
                && currentAdmission.request.requestId === pending.requestId
                && row.intentRevision === pending.expectedIntentRevision
                && (row.controllerMachineId === null || sameManagedInput(readManagedController(row), pending.controller));
            data.resource = replacementResource;
            data.allocation = 'bound';
            data.enrolledMachineId = null;
            data.observation = getActivePrismaRuntime().DbNull;
            data.recovery = getActivePrismaRuntime().DbNull;
            data.cleanup = getActivePrismaRuntime().DbNull;
            data.admittedInput = { ...retained,
                ...(settlesCurrentRebuild ? { currentAdmission: { ...currentAdmission, rebuildSettled: true } } : {}),
                ...(row.enrolledMachineId ? { replacementEnrollment: { machineId: row.enrolledMachineId } } : {}) };
            const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision,
                admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } }, data });
            if (changed.count !== 1) throw new ManagedMachineError('intent_changed');
            const current = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
            await invalidateManagedMachineInTx(tx, row);
            if (settlesCurrentRebuild) await recordManagedInfrastructureActionInTx(tx, row.id, 'rebuild', actorAccountId);
            return { machine: projectManagedMachine(current) };
        }
        if (pending.intent === 'rebuild' && canonical.result.kind === 'unknown' && 'recovery' in canonical.result) {
            data.recovery = canonical.result.recovery;
        }
        recordObservation();
        const currentControl = admitted.currentAdmission?.kind === 'control' ? admitted.currentAdmission.request : undefined;
        const retryDelete = pending.intent === 'delete' && row.intentRevision > pending.expectedIntentRevision
            && row.archivedAt === null && (row.creationState === 'active' || row.creationState === 'canceled')
            && hasBoundManagedLifecycle(row)
            && row.nativeOperationRef === null && row.desired === 'delete' && row.desiredWhen === 'now'
            && currentControl?.action === 'machines.managed.delete' && currentControl.input.when === 'now'
            && currentControl.requestId !== pending.requestId
            && (row.controllerMachineId === null || sameManagedInput(readManagedController(row), pending.controller));
        const observedSettlement = doesManagedNativeObservationSettleIntent(pending.intent, currentObservation,
            previousObservation.success ? previousObservation.data : undefined, retryDelete);
        // Only destruction or replacement owns cleanup. Power uncertainty
        // remains in submittedEffect and its independent native observation.
        const ownsCleanup = pending.intent === 'delete' || pending.intent === 'rebuild';
        const preservesNewerCleanup = !ownsCleanup && (row.desired === 'delete' || row.desired === 'rebuild');
        if (canonical.result.kind !== "refused" && !observedSettlement) {
            // Retire transfers cleanup to the user; an unresolved native
            // effect retains its fact without reclaiming that responsibility.
            if (row.archivedAt === null && !preservesNewerCleanup) data.cleanup = ownsCleanup
                ? { disposition: "pending", reason: ('code' in canonical.result ? canonical.result.code : undefined) ?? "native_effect_unknown" }
                : getActivePrismaRuntime().DbNull;
        } else {
            data.admittedInput = settleSubmittedEffect(observedSettlement ? currentObservation : undefined);
            if (currentObservation?.availability === "absent") data.cleanup = getActivePrismaRuntime().DbNull;
            else if (row.archivedAt === null && !preservesNewerCleanup) data.cleanup = canonical.result.kind === "refused" && ownsCleanup
                ? { disposition: "unavailable", reason: canonical.result.code }
                : retryDelete ? { disposition: 'pending', reason: 'delete_requested' } : getActivePrismaRuntime().DbNull;
        }
        const result = await publish();
        if (observedSettlement && canonical.result.kind !== 'refused') {
            await recordManagedInfrastructureActionInTx(tx, row.id, pending.intent, actorAccountId);
        }
        return result;
    }, canonical.observation?.power === 'stopped' || canonical.observation?.availability === 'absent' ? {
        intent: 'content',
        async readAdditionalAccountIdsInTx(tx, row) {
            fencedPublishers = undefined;
            const scope = endedGuest(row, readManagedIntentReportAuthority(row, canonical)?.intent, canonical.observation);
            if (!scope) return [];
            const publisherAudience = await readInstalledMachinePublisherAudienceInTx(tx, scope);
            const guestAccounts = await readManagedWakeControllerPublicationAccountIdsInTx(tx, [scope.machineId]);
            fencedPublishers = { tx, scope, publishers: publisherAudience.publishers };
            const runAccounts = await readEndedManagedMachineRunAccountIdsInTx(tx, scope);
            return [...publisherAudience.accountIds, ...guestAccounts, ...runAccounts];
        },
    } : undefined);
}

/** Only the successful unsubmitted -> may-exist transition permits native acquisition. */
export async function submitManagedAcquire(canonical: ManagedControllerSubmitInputV1, privateProvision?: PrivateProvisionBrokerOccurrenceV1) {
    return await inManagedMachinePublicationTx(canonical, async (tx) => {
        const row = await requireCurrentManagedMachineInTx(tx, canonical, { requestAuthority: 'creation' });
        const launch = canonical.presetContent === undefined ? undefined : replaceOpaquePresetContent(row, canonical.presetContent);
        const replacing = canonical.replacesPresetContentDigest !== undefined;
        if (replacing && (row.allocation !== 'may-exist' || launch === undefined
            || digestManagedControllerPresetContentV1(readManagedOpaquePresetContent(row).content) !== canonical.replacesPresetContentDigest)) {
            return { machine: projectManagedMachine(row), submitted: false };
        }
        const { presetContentOverride: _override, ...admittedInput } = readManagedAdmissionState(row.admittedInput);
        // Admission already owns the exact account selections in row.launch.
        // Credential rotation is handled by the next secret acquisition, not
        // by capturing a second configuration authority before native spend.
        const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: canonical.expectedIntentRevision, creationState: "active",
            allocation: replacing ? 'may-exist' : 'unsubmitted',
            // The controller can replace only the exact submission whose native effect was refused before allocation.
            ...(replacing ? { launch: { equals: readManagedJsonEqualityOperand(row.launch) } } : {}),
        }, data: {
            allocation: "may-exist",
            ...(launch === undefined ? {} : { launch, admittedInput }),
            ...(privateProvision ? { admittedInput: { ...admittedInput, privateProvisionBroker: privateProvision } } : {}),
        } });
        const current = changed.count ? await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } }) : row;
        if (changed.count) await invalidateManagedMachineInTx(tx, current);
        return { machine: projectManagedMachine(current), submitted: changed.count === 1 };
    });
}

/** Bound identity is saved before bootstrap, including an exact late cleanup identity. */
export async function reportManagedAcquire(canonical: ManagedControllerReportV1, options: Readonly<{
    requestAuthority?: 'creation' | 'intent';
    cleanupReconciliation?: boolean;
    expectedPresetContentDigest?: string;
}> = {}) {
    return await inManagedMachinePublicationTx(canonical, async (tx) => {
        const row = await requireCurrentManagedMachineInTx(tx, canonical, { requestAuthority: options.requestAuthority ?? 'creation',
            allowCanceledResourceReport: (canonical.result.kind === "bound" || canonical.result.kind === "pending") && options.requestAuthority !== 'intent',
            allowInactiveCurrentIntent: options.requestAuthority === 'intent' });
        if (options.cleanupReconciliation && row.allocation !== 'may-exist') throw new ManagedMachineError('intent_changed');
        if (isStoredOpaquePresetMachine(row)) {
            if (!('presetContent' in canonical)) throw new ManagedMachineError('invalid_request');
            if (options.expectedPresetContentDigest !== undefined
                && digestManagedControllerPresetContentV1(readManagedOpaquePresetContent(row).content) !== options.expectedPresetContentDigest) {
                throw new ManagedMachineError('intent_changed');
            }
            // A controller snapshots its locally validated opaque content.
            // Native provider identity, recovery and diagnostics stay in that
            // sealed snapshot; Home retains only lifecycle state.
            const replacementLaunch = await replaceOpaquePresetReportInTx(tx, row, canonical);
            const admitted = readManagedAdmissionState(row.admittedInput);
            const { presetContentOverride: _override, ...nextAdmission } = admitted;
            if (canonical.result.kind === "bound") {
                if (row.allocation !== "may-exist" && row.allocation !== "bound") throw new ManagedMachineError("intent_changed");
                const commitment = canonical.resourceIdentityCommitment;
                if (admitted.reuseIdle && !commitment) throw new ManagedMachineError('resource_mismatch');
                if (commitment) {
                    if (admitted.resourceIdentityCommitment && admitted.resourceIdentityCommitment !== commitment) {
                        throw new ManagedMachineError('resource_mismatch');
                    }
                    if (await readManagedNativeResourceCommitmentStatusInTx(tx, row, commitment) === 'duplicate') {
                        throw new ManagedMachineError('resource_mismatch');
                    }
                }
                // A mixed-version controller may omit proof on a later bind. Drop the old proof with that report.
                const { resourceIdentityCommitment: _previousCommitment, ...boundAdmission } = nextAdmission;
                const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision,
                    creationState: row.creationState,
                    launch: { equals: readManagedJsonEqualityOperand(row.launch) },
                    admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) },
                }, data: {
                    allocation: "bound",
                    resource: getActivePrismaRuntime().DbNull,
                    nativeOperationRef: getActivePrismaRuntime().DbNull,
                    recovery: getActivePrismaRuntime().DbNull,
                    launch: replacementLaunch,
                    admittedInput: {
                        ...boundAdmission,
                        ...(commitment ? { resourceIdentityCommitment: commitment } : {}),
                        ...(canonical.bootstrapInstalled ? { bootstrapInstalled: true } : {}),
                    },
                    ...(row.creationState !== "active" && row.archivedAt === null ? { cleanup: { disposition: "pending", reason: "late_allocation" } } : {}),
                    ...(canonical.observation ? { observation: canonical.observation } : {}),
                } });
                if (changed.count !== 1) throw new ManagedMachineError("intent_changed");
                const updated = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
                await invalidateManagedMachineInTx(tx, row);
                if (row.allocation === 'may-exist') await recordManagedInfrastructureActionInTx(tx, row.id, 'create');
                return { machine: projectManagedMachine(updated) };
            }
            if (row.allocation !== "may-exist") throw new ManagedMachineError("intent_changed");
            const result = canonical.result;
            const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision,
                creationState: row.creationState, allocation: "may-exist", launch: { equals: readManagedJsonEqualityOperand(row.launch) },
                admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } }, data: {
                launch: replacementLaunch,
                admittedInput: result.kind === "rejected" ? withoutHostedTeardownCopyDataKey(nextAdmission) : nextAdmission,
                resource: getActivePrismaRuntime().DbNull,
                nativeOperationRef: getActivePrismaRuntime().DbNull,
                recovery: getActivePrismaRuntime().DbNull,
                ...(result.kind === "rejected" ? { allocation: "confirmed-absent", cleanup: getActivePrismaRuntime().DbNull } : {}),
                ...(canonical.observation ? { observation: canonical.observation } : {}),
            } });
            if (changed.count !== 1) throw new ManagedMachineError("intent_changed");
            const updated = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
            await invalidateManagedMachineInTx(tx, updated);
            return { machine: projectManagedMachine(updated) };
        }
        if ('presetContent' in canonical) throw new ManagedMachineError('invalid_request');
        const launch = readManagedLaunchSnapshot(row.launch);
        const declaration = await resolveManagedRowDeclarationInTx(tx, row);
        if (!declaration) throw new ManagedControllerDeclarationError('provider_declaration_missing');
        if (declaration.schemaVersion !== launch.schemaVersion) throw new ManagedControllerDeclarationError('provider_schema_mismatch');
        const current = projectManagedMachine(row);
        const configurationFacts = !current.reviewedFacts ? canonical.configurationFacts : undefined;
        if (configurationFacts && (!sameManagedInput(configurationFacts.launch, current.launch)
            || !sameManagedInput(configurationFacts.controller, current.controller)
            || !sameManagedInput(configurationFacts.retention, current.retention)
            || configurationFacts.wakeOnAcceptedMessage !== current.wakeOnAcceptedMessage
            || !sameManagedInput(configurationFacts.preset ? { id: configurationFacts.preset.id, revision: configurationFacts.preset.revision } : undefined, current.preset)
            || configurationFacts.setup !== undefined)) throw new ManagedMachineError('invalid_request');
        // Reporting adds presentation facts only. Home's existing declaration and
        // signed admission remain the authority for roles, setup and native effects.
        const factsUpdate = configurationFacts ? { reviewedFacts: { ...configurationFacts, provisioner: declaration.provisioner } } : {};
        if (canonical.result.kind === "bound") {
            if (row.allocation !== "may-exist" && row.allocation !== "bound") throw new ManagedMachineError("intent_changed");
            let boundResource: ManagedMachineV1['resource'] = undefined;
            if (row.resource === null) {
                const parsed = createManagedMachineRetainedSchema(declaration.resourceSchema).safeParse({ ...current, allocation: "bound", resource: canonical.result.resource });
                if (!parsed.success) throw new ManagedMachineError("resource_mismatch");
                boundResource = ManagedMachineV1Schema.parse(parsed.data).resource;
            } else if (!sameManagedInput(current.resource, canonical.result.resource)) {
                throw new ManagedMachineError("resource_mismatch");
            }
            // A retained cache is safe only while Home can prove that its native resource
            // is not also bound to another requester row on this controller.
            const identityPath = declaration.provisioner.resourceIdentityPath;
            if (readManagedAdmissionState(row.admittedInput).reuseIdle && !identityPath) {
                throw new ManagedMachineError('resource_mismatch');
            }
            if (identityPath && boundResource) {
                if (!await hasUniqueManagedNativeResourceInTx(tx, row, boundResource, identityPath)) {
                    throw new ManagedMachineError('resource_mismatch');
                }
            }
            if (canonical.bootstrapInstalled && current.bootstrapInstalled && !canonical.observation) return { machine: current };
            const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision, creationState: row.creationState,
                ...(canonical.bootstrapInstalled ? { admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } } : {}),
            }, data: {
                allocation: "bound",
                ...(boundResource === undefined ? {} : { resource: boundResource }),
                ...factsUpdate,
                ...(canonical.bootstrapInstalled ? { admittedInput: markManagedBootstrapInstalled(row.admittedInput) } : {}),
                // Binding settles acquisition custody; a late report must retain an outstanding Delete's handle.
                ...(row.allocation === 'may-exist' && current.submittedNativeEffect?.intent !== 'delete'
                    ? { nativeOperationRef: getActivePrismaRuntime().DbNull } : {}),
                ...(row.creationState !== "active" && row.archivedAt === null ? { cleanup: { disposition: "pending", reason: "late_allocation" } } : {}),
                ...(canonical.observation ? { observation: canonical.observation } : {}),
            } });
            if (changed.count !== 1) throw new ManagedMachineError("intent_changed");
            const updated = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
            await invalidateManagedMachineInTx(tx, row);
            if (row.allocation === 'may-exist') await recordManagedInfrastructureActionInTx(tx, row.id, 'create');
            return { machine: projectManagedMachine(updated) };
        }
        if (row.allocation !== "may-exist") throw new ManagedMachineError("intent_changed");
        const result = canonical.result;
        if (result.kind === "pending") {
            if (!declaration.reconciliation) throw new ManagedMachineError("provider_unavailable");
            const parsed = createManagedMachineRetainedSchema(undefined, declaration.reconciliation.nativeOperationSchema)
                .safeParse({ ...projectManagedMachine(row), nativeOperationRef: result.nativeOperationRef });
            if (!parsed.success) throw new ManagedMachineError("resource_mismatch");
        }
        const changed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision, creationState: row.creationState, allocation: "may-exist" }, data: {
            ...factsUpdate,
            // The found handle answers an earlier unknown result.
            ...(result.kind === "pending" ? { nativeOperationRef: result.nativeOperationRef, recovery: getActivePrismaRuntime().DbNull } : {}),
            ...(result.kind === "unknown" ? { recovery: result.recovery } : {}),
            ...(result.kind === "rejected" ? { allocation: "confirmed-absent", cleanup: getActivePrismaRuntime().DbNull } : {}),
            ...(canonical.observation ? { observation: canonical.observation } : {}),
        } });
        if (changed.count !== 1) throw new ManagedMachineError("intent_changed");
        const updated = await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
        await invalidateManagedMachineInTx(tx, updated);
        return { machine: projectManagedMachine(updated) };
    });
}

/** Creates the private key at SavedSecret's owner and retains only its reference atomically. */
export async function createManagedBootstrapCredential(canonical: ManagedBootstrapCredentialCreateV1) {
    return await inManagedMachinePublicationTx(canonical, async (tx) => {
        const row = await requireCurrentManagedMachineInTx(tx, canonical, { requestAuthority: 'creation' });
        if (row.bootstrapCredentialRef !== null) return { machine: projectManagedMachine(row) };
        // Acquire the owning row's database write lock before creating a secret.
        // Concurrent callers then reuse the winning reference, never orphan a key.
        const claimed = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: row.intentRevision, creationState: "active", bootstrapCredentialRef: { equals: getActivePrismaRuntime().DbNull } }, data: { intentRevision: row.intentRevision } });
        if (claimed.count !== 1) {
            const current = await requireCurrentManagedMachineInTx(tx, canonical, { requestAuthority: 'creation' });
            if (current.bootstrapCredentialRef !== null) return { machine: projectManagedMachine(current) };
            throw new ManagedMachineError("intent_changed");
        }
        // The resource owner refuses a credential whose mode differs from the
        // custodian's Account mode; this caller only keeps the bootstrap key unshared.
        if ((canonical.credential.accountGrants?.length ?? 0) > 0
            || (canonical.credential.teamGrants?.length ?? 0) > 0
            || (canonical.credential.groupGrants?.length ?? 0) > 0) throw new ManagedMachineError("credential_unavailable");
        const created = await createSavedSecretResourceInTx(tx, { ...canonical.credential, accountId: row.custodianAccountId,
            keyEnvelopes: canonical.credential.keyEnvelopes?.map((envelope) => ({ ...envelope, encryptedDataKey: privacyKit.decodeBase64(envelope.encryptedDataKey) })),
        });
        if (!created.ok) throw new ManagedMachineError("credential_unavailable");
        const updated = await tx.managedMachine.update({ where: { id: row.id }, data: { bootstrapCredentialRef: { kind: "shared_resource", resourceId: created.value.resourceId } } });
        await invalidateManagedMachineInTx(tx, updated);
        return { machine: projectManagedMachine(updated) };
    });
}

/** Ordinary rejoin cannot bypass the proof retained for a rebuilt installation. */
type ManagedMachineRegistrationInput = Readonly<{
    accountId: string; machineId: string; enrollment?: ManagedEnrollmentCorrelationV1;
    declarationBodies?: ManagedDeclarationBodies;
}>;
export function requireManagedMachineRegistrationInTx(tx: Tx, input: ManagedMachineRegistrationInput & { enrollment: ManagedEnrollmentCorrelationV1 }): Promise<StoredManagedMachine>;
export function requireManagedMachineRegistrationInTx(tx: Tx, input: ManagedMachineRegistrationInput): Promise<StoredManagedMachine | undefined>;
export async function requireManagedMachineRegistrationInTx(tx: Tx, input: ManagedMachineRegistrationInput): Promise<StoredManagedMachine | undefined> {
    const homeId = await readCurrentServerIdentityId(process.env, tx);
    // An unavailable Home must not erase an existing pending proof requirement;
    // the exact Account/Machine predicate still recognizes it and refuses proof.
    const pending = await tx.managedMachine.findMany({ where: {
        ...(homeId === null ? {} : { homeId }),
        // Match requireCurrentManagedMachineInTx's enrollment lifecycle. Retire
        // keeps recovery history but hands ordinary custody back to its owner.
        creationState: 'active', archivedAt: null,
        admittedInput: jsonPathEquals(['replacementEnrollment', 'machineId'], input.machineId),
    }, select: { id: true, admittedInput: true, custodianAccountId: true } });
    for (const row of pending) {
        if (readManagedEnrollmentAccountId(row) !== input.accountId
            || readManagedAdmissionState(row.admittedInput).replacementEnrollment?.machineId !== input.machineId
            || !input.enrollment || input.enrollment.homeId !== homeId || input.enrollment.managedId !== row.id) {
            throw new ManagedMachineError('enrollment_retired');
        }
    }
    if (input.enrollment) return await requireManagedEnrollmentInTx(tx, input.enrollment, input.accountId, input.declarationBodies);
}

/** Enrollment remains inside ordinary registration's transaction, before any Machine write. */
export async function requireManagedEnrollmentInTx(tx: Tx, canonical: ManagedEnrollmentCorrelationV1,
    authority: string | Readonly<{ controllerCustodianAccountId: string }>, declarationBodies?: ManagedDeclarationBodies) {
    return requireManagedEnrollmentRowInTx(tx, await readManagedMachineInTx(tx, canonical), canonical, authority, declarationBodies);
}

export async function requireManagedEnrollmentRowInTx(tx: Tx, retained: StoredManagedMachine, canonical: ManagedEnrollmentCorrelationV1,
    authority: string | Readonly<{ controllerCustodianAccountId: string }>, declarationBodies?: ManagedDeclarationBodies) {
    const row = await requireCurrentManagedMachineRowInTx(tx, retained, canonical, { requestAuthority:
        canonical.requestId === retained.admittedActionRequestId ? 'creation' : 'intent' });
    const admission = readManagedAdmissionState(row.admittedInput);
    if (admission.workspaceAttachment || admission.submittedEffect?.intent === 'rebuild') throw new ManagedMachineError('enrollment_retired');
    const accountMatches = typeof authority === 'string'
        ? readManagedEnrollmentAccountId(row) === authority
        : row.custodianAccountId === authority.controllerCustodianAccountId;
    if (!accountMatches || row.allocation !== "bound") throw new ManagedMachineError("resource_mismatch");
    const stored = projectManagedMachine(row);
    if (isStoredOpaquePresetMachine(row)) {
        // The enrolled native identity is sealed in the admitted preset
        // snapshot; bound lifecycle/custody is the server-owned enrollment fact.
        if (!matchesManagedEnrollmentResource(row, 'resource' in canonical ? canonical.resource : undefined)) throw new ManagedMachineError('invalid_request');
        return row;
    }
    if (!('resource' in canonical)) throw new ManagedMachineError('invalid_request');
    const declaration = await resolveManagedRowDeclarationInTx(tx, row, declarationBodies);
    if (!declaration || declaration.schemaVersion !== readManagedLaunchSnapshot(row.launch).schemaVersion) throw new ManagedMachineError("provider_unavailable");
    if (!matchesManagedEnrollmentResource({ presetId: row.presetId, launch: row.launch, resource: stored.resource }, canonical.resource)) {
        throw new ManagedMachineError("resource_mismatch");
    }
    requireReviewedManagedOneOffEnrollment(row);
    return row;
}

export async function linkManagedEnrollmentInTx(tx: Tx, input: ManagedEnrollmentCorrelationV1, accountId: string, machineId: string,
    declarationBodies?: ManagedDeclarationBodies, signInId?: string): Promise<void> {
    const row = await requireManagedMachineRegistrationInTx(tx, { accountId, machineId, enrollment: input, declarationBodies });
    const machine = await tx.machine.findUnique({
        where: { id: machineId },
        select: {
            id: true,
            accountId: true,
            installationId: true,
            revokedAt: true,
            replacedByMachineId: true,
        },
    });
    if (!machine || machine.accountId !== readManagedEnrollmentAccountId(row) || classifyMachineAvailabilityState(machine) !== "available") throw new ManagedMachineError("enrollment_retired");
    if (machine.id === row.controllerMachineId || machine.installationId === row.controllerInstallationId) throw new ManagedMachineError("resource_mismatch");
    if (row.enrolledMachineId && row.enrolledMachineId !== machineId) throw new ManagedMachineError("resource_mismatch");
    const pairing = readManagedPairingBinding(row.admittedInput);
    if (pairing && (pairing.terminalAuthRequestId !== signInId || pairing.requestId !== input.requestId
        || pairing.machineId !== machineId || pairing.installationId !== machine.installationId)) {
        throw new ManagedMachineError('enrollment_retired');
    }
    const admitted = readManagedAdmissionState(row.admittedInput);
    const { replacementEnrollment, ...retainedAdmission } = admitted;
    if (replacementEnrollment && replacementEnrollment.machineId !== machineId) {
        const previous = await tx.machine.findUnique({
            where: { id: replacementEnrollment.machineId },
            select: {
                id: true,
                accountId: true,
            },
        });
        if (!previous || previous.accountId !== readManagedEnrollmentAccountId(row)) throw new ManagedMachineError('resource_mismatch');
        await applyMachineReplacement({ tx, accountId, oldMachineId: previous.id,
            replacementMachineId: machineId, reason: 'managed_native_rebuild', source: 'automatic',
            actorUserId: null });
    }
    const updated = await tx.managedMachine.updateMany({ where: { id: row.id, intentRevision: input.expectedIntentRevision, creationState: "active", enrolledMachineId: row.enrolledMachineId,
        admittedInput: { equals: readManagedJsonEqualityOperand(row.admittedInput) } }, data: { enrolledMachineId: machineId, ...(replacementEnrollment ? { admittedInput: retainedAdmission } : {}) } });
    if (updated.count !== 1) throw new ManagedMachineError("enrollment_retired");
    await invalidateManagedMachineInTx(tx, row);
}
