import { projectMachineInstallationRecipient } from '@/app/machines/installationProof';
import type { Prisma } from '@prisma/client';
import {
    ManagedPresetAcquisitionWakeV1Schema,
    ManagedWakeTargetV1Schema,
    type ManagedPresetAcquisitionWakeV1,
    type ManagedWakeTargetV1,
    type ManagedWakeTargetsReadRequestV1,
    ManagedIntentResultSchema,
} from '@happier-dev/protocol/machines/managed/managedIntentV1';
import { setRunWaitForPresetComputerInTx } from '@/app/automations/automationRunClaimEligibility';
import { readAutomationRunPresetPlacement } from '@/app/automations/automationRunPresetPlacement';
import { verifyHostedRestrictedWorkflowRunGrantInTx } from '@/app/automations/automationArmingGrant';
import { HostedRestrictedRunDeliveryV2Schema } from '@happier-dev/protocol/automations/automationApiV3';
import type { MachineAdmission } from '@happier-dev/protocol/machines/machineAccessV1';
import { isExternalActionManagedWakeRootV1, type ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, isSessionSpawnNewActionIdV1, SESSION_MESSAGE_SEND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ManagedFiniteWakeRequestV1Schema, MANAGED_FINITE_WAKE_RPC_METHOD } from '@happier-dev/protocol/machines/managed/managedPolicyV1';
import { MachineInstallationPublicKeySchema } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { isApiTokenGrantRestrictedV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import { ACTION_API_SERVER_ORIGIN } from '@happier-dev/protocol/socketRpc';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { ActionExecuteFailureSchema, ActionOperationAcceptedResultSchema, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readRestrictedTargetForAccountCustody, resolveEffectiveMachineAccessClassInTx, resolveEffectiveMachineRoleInTx, resolveCurrentMachineRecipientAccountIdsInTx,
    resolveMachineAdmissionInTx, resolveMachineTargetAdmissionsInTx } from '@/app/machines/machineAccess';
import { readRestrictedRequesterAccountRefusalV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { auth } from '@/app/auth/auth';
import { ACCOUNT_DISPLAY_PROFILE_SELECT, resolveAccountDisplayLabelV1 } from '@/app/account/profile/accountDisplayProfile';
import { resolveExternalActionExecutionMachineAdmissionInTx, verifyCurrentExternalActionPrincipalInTx, verifyCurrentExternalActionPrincipal } from '@/app/auth/externalActionExecutionAuthorization';
import { readAdmittedExternalActionHandoffMachineInTx } from '@/app/auth/externalActionHandoffAdmission';
import { classifyMachineAvailabilityState } from '@/app/machines/machineStateGuards';
import { isCurrentSessionInputMachineTargetInTx, mayInputStartComputer, type InputStartSender } from '@/app/session/messages/sessionInputAdmission';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { emitAutomationRunUpdatedToMachineOnly } from '@/app/automations/automationChangePublisher';
import { db } from '@/storage/db';
import { afterTx, inReadSnapshot, type Tx } from '@/storage/inTx';
import { emitHostedPresetWake } from '@/app/automations/automationScheduleWake';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { jsonPathEquals } from '@/storage/jsonPathFilter';
import { markAccountChanged, type AccountChangePublication } from '@/app/changes/markAccountChanged';
import { readWorkflowRunOriginWakeCandidatesInTx } from '@/app/workflows/workflowRunAttention';
import { PLUGIN_WEBHOOK_UNPROVEN_SENDER_VERIFIER_KIND_V1 } from '@/app/plugins/webhooks/verifiers/catalog';
import { MANAGED_POWER_SET_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { canHomeStartManagedMachine, isManagedMachineObservedAsleep } from './managedMachineProjection';
import { admitManagedControl } from './managedMutations';
import { readMachineAudienceAccountIdsForMachinesInTx } from '@/app/machines/machineRecipientWork';
import { ManagedMachineError, hasBoundManagedLifecycle, projectManagedMachine, requireManagedControllerInTx, sameManagedInput, readManagedAdmissionState, readManagedController, readManagedEnrollmentAccountId, resolveManagedMachineRoleInTx, type StoredManagedMachine } from './managedRows';
import { forwardRpcCall } from '@/app/api/socket/rpc/forwardRpcCall';
import type { RpcAckResponseEmitter } from '@/app/api/socket/rpc/_types';
import { readMachineDaemonSocketIdentity } from '@/app/machines/machineDaemonPresence';
import { readVerifiedMachineSocketInstallationIdFromSocketData } from '@/app/api/socket/machineSocketInstallationProof';
import type { PendingActivationHoldReasonV1 } from '@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1';
import { resolveManagedFiniteWakeControllerV1, resolveManagedMachineRuntimeV1, resolveManagedWakeAvailabilityV1 } from '@happier-dev/protocol/machines/managed/resolveMachineRetentionPolicyV1';
import { isMachineReachableV1 } from '@happier-dev/protocol/machines/machineReachabilityV1';
import { serializeMachinePresence } from '@/app/machines/machineSerialization';
import { isManagedWakeOwnPressActionId, isManagedWakeStartedForRequesterActionId } from '@happier-dev/protocol/actions/agentStartActions';
import { hasManagedWakeAuthority, isManagedWakeMessageActionId, mayMemberStillStartInTx, readManagedWakeTargetBindingInTx, readManagedWakeTargetBindingsInTx } from './managedWakeBinding';
import { readManagedWakeSessionIdsForGuestsInTx, readManagedWakeSessionsInTx, readPendingManagedWakeTargetsInTx,
    readPendingManagedWakeInputTarget, readSessionContextWakePlacementsInTx, type ContextWakePlacementScope } from './managedWakePlacement';
import { readPendingSessionInputAdmission } from '@/app/session/pending/pendingInputAdmission';
import { readEmbedVisitorSender } from '@/app/session/access/sessionAccessAuthentication';

type FiniteWakePreparation = Readonly<{ kind: 'not-needed' | 'ready'; isCurrent(): Promise<boolean> }>
    | Readonly<{ kind: 'unavailable'; reason?: Extract<ReturnType<typeof resolveManagedWakeAvailabilityV1>, { kind: 'unavailable' }>['reason'] | Extract<PendingActivationHoldReasonV1, 'waits_for_person' | 'managed_power_required'>;
        /** The installed controller's own refusal code, so the Action result names why it could not wake. */
        controllerErrorCode?: string; failureCause?: ActionFailureCauseV1 }>
    | Readonly<{ kind: 'submitted-unknown' }>;

type VerifiedExternalActionBinding = NonNullable<Awaited<ReturnType<typeof auth.verifyExternalActionExecutionAuthorization>>>;

async function readVerifiedManagedFiniteWakeCustodyInTx(tx: Tx, input: Readonly<{
    actionOrigin: ExternalActionExecutionAuthorizationV1;
    binding: VerifiedExternalActionBinding;
    target: ManagedWakeTargetV1;
    controller?: Extract<MachineAdmission, { kind: 'admitted' }>;
}>): Promise<(NonNullable<ExternalActionExecutionAuthorizationV1['managedFiniteWake']> & Readonly<{
    requesterAccountRefusal?: NonNullable<ReturnType<typeof readRestrictedRequesterAccountRefusalV1>>;
}>) | null> {
    const { binding, target } = input;
    const finiteWake = resolveManagedFiniteWakeControllerV1(target);
    if (finiteWake.kind === 'unavailable') return null;
    const controllerBinding = finiteWake.controller;
    const row = await tx.managedMachine.findUnique({ where: { id: target.managedId } });
    if (!row) return null;
    try { await assertManagedWakeOriginCurrentInternalInTx(tx, { row, target, actionOrigin: input.actionOrigin }, binding); }
    catch (error) { if (error instanceof ManagedMachineError) return null; throw error; }
    // A terminal, a Run or a new Session of somebody who doesn't manage the computer takes no sign-in along: with it they would answer the
    // question about the start themselves. The controller asks Home under its own Account instead, and Home decides.
    if (isManagedWakeStartedForRequesterActionId(binding.actionId)
        && await resolveManagedMachineRoleInTx(tx, row, binding.accountId) !== 'manage') return null;
    const controller = input.controller && input.controller.custodianAccountId === row.custodianAccountId
        ? input.controller
        : await resolveMachineAdmissionInTx(tx, { actorAccountId: row.custodianAccountId,
            machineId: controllerBinding.machineId, requiredRole: 'manage', requireOnline: true });
    if (controller.kind !== 'admitted' || controller.installationId !== controllerBinding.installationId
        || controller.custodianAccountId !== row.custodianAccountId) return null;
    const installed = await tx.machine.findUnique({ where: { id: controllerBinding.machineId }, select: {
        installationId: true, installationPublicKey: true, installationXWingPublicKey: true, installationXWingKeySignature: true,
        accessClass: true, account: { select: ACCOUNT_DISPLAY_PROFILE_SELECT },
    } });
    if (installed?.installationId !== controllerBinding.installationId || !installed.installationPublicKey) return null;
    const publicKey = MachineInstallationPublicKeySchema.safeParse(encodeBase64(installed.installationPublicKey, 'base64url'));
    const recipient = projectMachineInstallationRecipient(installed);
    if (!publicKey.success || !recipient) return null;
    const needsRequesterCustody = controller.custodianAccountId !== binding.accountId;
    const effectiveClass = await resolveEffectiveMachineAccessClassInTx(tx, {
        machineId: controllerBinding.machineId, actorAccountId: binding.accountId,
    });
    const requesterAccountRefusal = readRestrictedRequesterAccountRefusalV1({
        restrictedTarget: readRestrictedTargetForAccountCustody(effectiveClass, installed.accessClass),
    }, 'account_credentials');
    // Enrollment may place another person's guest on this managed resource.
    // Guest disclosure covers its custodian once; only a new recipient needs another Ask.
    return { target, installationPublicKey: publicKey.data, installationXWingPublicKey: recipient.installationXWingPublicKey,
        ...(recipient.installationXWingKeySignature ? { installationXWingKeySignature: recipient.installationXWingKeySignature } : {}),
        ...(requesterAccountRefusal ? { requesterAccountRefusal } : {}),
        ...(needsRequesterCustody && controller.custodianAccountId !== binding.custodianAccountId
            ? { requesterCredentialDisclosure: { accountId: controller.custodianAccountId,
                displayName: resolveAccountDisplayLabelV1(installed.account) ?? '' } } : {}),
    };
}

/** A guest that answers needs no start, so its controller takes no part in the request. */
async function isManagedWakeGuestReachableInTx(tx: Tx, machineId: string): Promise<boolean> {
    const guest = await tx.machine.findUnique({ where: { id: machineId }, select: { active: true, lastActiveAt: true } });
    return guest !== null && isMachineReachableV1({ machine: serializeMachinePresence(guest) });
}

/** An answer starts a computer only while its request can still be answered or, once approved, still has to start. */
async function isRequestStillToDecideInTx(tx: Tx, binding: VerifiedExternalActionBinding): Promise<boolean> {
    const artifactId = binding.approvalDecisionAdmission?.artifactId;
    return artifactId !== undefined && await tx.artifact.count({ where: { id: artifactId, accountId: binding.accountId,
        approvalState: { in: ['open', 'approved'] }, deletedAt: null } }) === 1;
}

/**
 * Whether a message from somebody the owner lets steer may ask this computer for a start: it is the owner's own and answers
 * now. A cloud computer does so only while its owner lets messages start it.
 */
export async function mayGuestMessageAskForStartInTx(tx: Tx, input: Readonly<{ ownerAccountId: string; machineId: string }>): Promise<boolean> {
    const machine = await tx.machine.findUnique({ where: { id: input.machineId },
        select: { accountId: true, active: true, lastActiveAt: true, managedResource: { select: { wakeOnAcceptedMessage: true } } } });
    return machine?.accountId === input.ownerAccountId && isMachineReachableV1({ machine: serializeMachinePresence(machine) })
        && machine.managedResource?.wakeOnAcceptedMessage !== false;
}

/** One original finite root may disclose custody only to its current installed controller. */
export async function readCurrentManagedFiniteWakeCustodyInTx(tx: Tx, input: Readonly<{
    actionOrigin: ExternalActionExecutionAuthorizationV1;
    target?: ManagedWakeTargetV1;
}>): Promise<(NonNullable<ExternalActionExecutionAuthorizationV1['managedFiniteWake']> & Readonly<{
    requesterAccountRefusal?: NonNullable<ReturnType<typeof readRestrictedRequesterAccountRefusalV1>>;
}>) | null> {
    const binding = await auth.verifyExternalActionExecutionAuthorization(input.actionOrigin.token);
    if (!binding || !sameManagedInput(binding, input.actionOrigin.binding)
        || !isExternalActionManagedWakeRootV1(binding)
        || await readCurrentServerIdentityId(process.env, tx) !== binding.serverIdentityId) return null;
    // A person's own start on their Restricted computer is sealed for that computer alone, so a sleeping one is started first.
    if (binding.restrictedTarget && binding.accountId === binding.custodianAccountId && !binding.enrolledWorkflowRunStep
        && isSessionSpawnNewActionIdV1(binding.actionId)) return null;
    const target = input.target ?? await resolveManagedWakeTargetInTx(tx, {
        actorAccountId: binding.accountId, machineId: binding.machineId,
        origin: { kind: 'finite-command', actionRequestId: binding.requestId },
        finiteActionId: binding.actionId,
    });
    if (!target) return null;
    const custody = await readVerifiedManagedFiniteWakeCustodyInTx(tx, { actionOrigin: input.actionOrigin, binding, target });
    // A controller that can't take this requester's context only matters when it has to start the guest.
    if (custody?.requesterAccountRefusal && !input.target
        && await isManagedWakeGuestReachableInTx(tx, binding.machineId)) return null;
    return custody;
}

/** The Home's worker carries this Start out like one from the computer's page; taking it back ends the caller's wait. */
async function startHomeRunMachine(target: ManagedWakeTargetV1, actorAccountId: string, signal: AbortSignal): Promise<FiniteWakePreparation | null> {
    const row = await db.managedMachine.findUnique({ where: { id: target.managedId } });
    if (!row || !canHomeStartManagedMachine(row)) return null;
    if (row.desired !== 'start' || row.desiredWhen !== 'now') {
        try {
            await admitManagedControl({ actorAccountId, custodianAccountId: row.custodianAccountId, admittedWake: true,
                input: { action: MANAGED_POWER_SET_ACTION_ID_V1, requestId: randomUUID(), input: { homeId: target.homeId,
                    managedId: target.managedId, when: 'now', intent: 'start', expectedRevision: row.intentRevision } } });
        } catch (error) {
            if (!(error instanceof ManagedMachineError)) throw error;
            // Somebody else's Start may have been first; any other new wish wins over this one.
        }
    }
    const isCurrent = async () => !signal.aborted && (await db.managedMachine.findUnique({
        where: { id: target.managedId }, select: { desired: true } }))?.desired === 'start';
    return await isCurrent() ? { kind: 'ready', isCurrent } : { kind: 'unavailable' };
}

/** The HTTP or verified socket invocation owns this entire wait; no request/content is persisted or replayed. */
export async function prepareManagedFiniteActionWake(input: Readonly<{
    io: Server; actionOrigin: ExternalActionExecutionAuthorizationV1; signal: AbortSignal;
    forwardRpc?: typeof forwardRpcCall;
    isOriginalSourceCurrent?: () => Promise<boolean>;
}>): Promise<FiniteWakePreparation> {
    const binding = await auth.verifyExternalActionExecutionAuthorization(input.actionOrigin.token);
    if (input.signal.aborted || !binding || !sameManagedInput(binding, input.actionOrigin.binding)
        || !isExternalActionManagedWakeRootV1(binding)) return { kind: 'unavailable' };
    const principal = await verifyCurrentExternalActionPrincipal(binding);
    if (!principal) return { kind: 'unavailable' };
    // This finite request admits once. The HTTP/socket owner cancels its local
    // steps; guest dispatch and controller Home calls admit as new requests.
    const isCurrent = async (): Promise<boolean> => !input.signal.aborted;
    if (input.signal.aborted || (input.isOriginalSourceCurrent && !await input.isOriginalSourceCurrent())) return { kind: 'unavailable' };
    const initial = await inReadSnapshot(async tx => {
        if (await readCurrentServerIdentityId(process.env, tx) !== binding.serverIdentityId) return null;
        // Home admitted a Handoff leaf once, at its root. Later calls keep that admission after a grant is withdrawn.
        const admission = binding.handoffAdmission ? await readAdmittedExternalActionHandoffMachineInTx(tx, binding)
            : await resolveExternalActionExecutionMachineAdmissionInTx(tx, { actorAccountId: binding.accountId,
                machineId: binding.machineId, actionId: binding.actionId, executionBinding: binding });
        if (admission?.kind !== 'admitted' || admission.installationId !== binding.installationId
            || admission.custodianAccountId !== binding.custodianAccountId
            || binding.accountEncryptionMode === undefined) return null;
        if (await isManagedWakeGuestReachableInTx(tx, binding.machineId)
            || binding.actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1 && !await isRequestStillToDecideInTx(tx, binding)) return { nothingToStart: true as const };
        const wakeInput = { actorAccountId: binding.accountId, machineId: binding.machineId,
            origin: { kind: 'finite-command' as const, actionRequestId: binding.requestId }, finiteActionId: binding.actionId, requireInspection: true };
        const placement = await readManagedWakeTargetBindingInTx(tx, wakeInput);
        // The Home can't start this computer. Forwarding waits out a reconnect and names why it is away.
        if (!placement) return { nothingToStart: true as const };
        const joiningStart = binding.actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 && placement.wakeState === 'starting' && !placement.homeStarting;
        return { nothingToStart: false as const, joiningStart, asleep: placement.wakeState === 'asleep', wake: projectManagedWakeTarget(wakeInput, placement),
            wakeOnAcceptedMessage: placement.wakeOnAcceptedMessage, owners: placement.owners, controllerCustodianAccountId: placement.controllerAccountId };
    });
    if (!initial || input.signal.aborted) return { kind: 'unavailable' };
    if (initial.nothingToStart) return { kind: 'not-needed', isCurrent };
    // An admitted Start already owns power. Keep this Send's original invocation
    // waiting for guest registration, then let its ordinary Pending owner take input.
    if (initial.joiningStart) return { kind: 'ready', isCurrent };
    const target = initial.wake;
    // Nobody may be there to answer an Ask, so an Embed's visitor doesn't wait inside this request. Their message goes to
    // the Home, which keeps it and asks. Only a new chat's first message has no Session yet that could keep it.
    const visitor = 'embedConfig' in principal ? readEmbedVisitorSender(principal) : undefined;
    const startsByItself = initial.wakeOnAcceptedMessage && mayInputStartComputer(visitor, initial.owners) && isManagedWakeMessageActionId(binding.actionId);
    const asksForNewChat = target?.controller !== undefined && isSessionSpawnNewActionIdV1(binding.actionId);
    if (visitor && !startsByItself && !asksForNewChat) return { kind: 'unavailable', reason: 'waits_for_person' };
    // It sleeps and this command may not start it: whoever asked learns that it needs a Start.
    if (!target) return { kind: 'unavailable', ...(initial.asleep ? { reason: 'managed_power_required' } : {}) };
    const finiteWake = resolveManagedFiniteWakeControllerV1(target);
    if (finiteWake.kind === 'unavailable') return await startHomeRunMachine(target, binding.accountId, input.signal) ?? finiteWake;
    if (!initial.controllerCustodianAccountId || !await isCurrent()) return { kind: 'unavailable' };
    const wakeTarget = target;
    const controllerBinding = finiteWake.controller;
    // Target admission owns requester power. This read selects that resource's
    // installed custodian transport; the signed original requester stays on the Action.
    const controllerCustodianAccountId = initial.controllerCustodianAccountId;
    // The guest opens its own carrier at dispatch. A controller serving its
    // own Account already has installed custody and only needs the signed wake.
    const { requesterAccountContext: _guestCustody, managedFiniteWake, ...wakeOrigin } = input.actionOrigin;
    const controllerResolution = await inReadSnapshot(async tx => {
        const admittedController = await resolveMachineAdmissionInTx(tx, { actorAccountId: controllerCustodianAccountId,
            machineId: controllerBinding.machineId, requiredRole: 'manage', requireOnline: true });
        const controllerAvailability = resolveManagedWakeAvailabilityV1(controllerBinding, admittedController.kind === 'admitted'
            ? { id: controllerBinding.machineId, installationId: admittedController.installationId, online: true } : undefined);
        if (controllerAvailability.kind === 'unavailable') return { kind: 'unavailable' as const, unavailable: controllerAvailability };
        if (admittedController.kind !== 'admitted') return { kind: 'unavailable' as const, unavailable: { kind: 'unavailable' as const } };
        if (managedFiniteWake?.requesterAccountContext && admittedController.custodianAccountId !== binding.accountId) {
            if (await readCurrentServerIdentityId(process.env, tx) !== binding.serverIdentityId) {
                return { kind: 'unavailable' as const, unavailable: { kind: 'unavailable' as const } };
            }
            const custody = await readVerifiedManagedFiniteWakeCustodyInTx(tx, {
                actionOrigin: input.actionOrigin,
                binding,
                target: wakeTarget,
                controller: admittedController,
            });
            if (!custody || custody.requesterAccountRefusal) {
                return {
                    kind: 'unavailable' as const,
                    unavailable: {
                        kind: 'unavailable' as const,
                        ...(custody?.requesterAccountRefusal ? { controllerErrorCode: custody.requesterAccountRefusal.errorCode } : {}),
                    },
                };
            }
        }
        return { kind: 'admitted' as const, controller: admittedController };
    });
    if (controllerResolution.kind === 'unavailable') return controllerResolution.unavailable;
    const controller = controllerResolution.controller;
    const controllerOrigin = {
        ...wakeOrigin,
        ...(managedFiniteWake ? { managedFiniteWake: {
            ...managedFiniteWake,
            requesterAccountContext: controller.custodianAccountId === binding.accountId
                ? undefined : managedFiniteWake.requesterAccountContext,
        } } : {}),
    };
    const exact = (candidate: RpcAckResponseEmitter) =>
        readMachineDaemonSocketIdentity(candidate.data)?.machineId === controllerBinding.machineId
        && readVerifiedMachineSocketInstallationIdFromSocketData(candidate.data) === controllerBinding.installationId;
    let targetSocketId: string | undefined;
    const requestId = `rpc_${randomUUID()}`;
    const cancel = () => { if (targetSocketId) input.io.to(targetSocketId).emit(SOCKET_RPC_EVENTS.CANCEL, { requestId }); };
    input.signal.addEventListener('abort', cancel, { once: true });
    let unknown = false;
    try {
        const callController = (observation?: Readonly<{ operationId?: string }>) => (input.forwardRpc ?? forwardRpcCall)({ io: input.io, targetUserId: controller.custodianAccountId,
            method: `${controllerBinding.machineId}:${MANAGED_FINITE_WAKE_RPC_METHOD}`,
            callParams: ManagedFiniteWakeRequestV1Schema.parse({ target: wakeTarget, actionOrigin: controllerOrigin,
                ...(observation ? { observation } : {}) }),
            authorization: ACTION_API_SERVER_ORIGIN,
            // The caller owns this observation; admitted native work retains
            // the existing host operation's independent cancellation lifetime.
            timeoutMs: null,
            cancellation: { targetRequestId: requestId, signal: input.signal, onTargetSelected: candidate => { targetSocketId = candidate.id; } },
            onSubmittedUnknown: () => { unknown = true; },
            targetGuard: {
                filterTargets: async candidates => await isCurrent() ? candidates.filter(exact) : [],
                runOperation: async ({ target: selected, readLatestTarget, operation }) => {
                    const latest = await readLatestTarget();
                    if (!exact(selected) || !latest || !exact(latest) || !await isCurrent()) return { status: 'unavailable' };
                    return { status: 'current', value: await operation() };
                },
            },
        });
        let result = await callController();
        if (input.signal.aborted) return { kind: 'unavailable' };
        const accepted = result.ok && result.result && typeof result.result === 'object'
            && 'ok' in result.result && result.result.ok === true && 'result' in result.result
            ? ActionOperationAcceptedResultSchema.safeParse(result.result.result) : null;
        if (accepted?.success) {
            if (accepted.data.machineId !== controllerBinding.machineId) return { kind: 'submitted-unknown' };
            result = await callController({ operationId: accepted.data.operationId });
        } else if (!result.ok && unknown) {
            // The write is never replayed. Its retained root identity locates
            // the already admitted operation when transport lost the first ACK.
            result = await callController({});
        }
        if (!result.ok) return { kind: unknown ? 'submitted-unknown' : 'unavailable' };
        const failure = ActionExecuteFailureSchema.safeParse(result.result);
        if (failure.success) return ['outcome_uncertain', 'native_intent_unconfirmed'].includes(failure.data.errorCode)
            ? { kind: 'submitted-unknown' } : { kind: 'unavailable', controllerErrorCode: failure.data.errorCode,
                ...(failure.data.failureCause ? { failureCause: failure.data.failureCause } : {}) };
        const output = result.result && typeof result.result === 'object' && 'ok' in result.result && result.result.ok === true
            && 'result' in result.result ? ManagedIntentResultSchema.safeParse(result.result.result) : null;
        if (!output?.success || output.data.kind !== 'accepted' || output.data.managedId !== wakeTarget.managedId) return { kind: 'submitted-unknown' };
        return await isCurrent() ? { kind: 'ready', isCurrent } : { kind: 'unavailable' };
    } catch { return { kind: unknown ? 'submitted-unknown' : 'unavailable' }; }
    finally { input.signal.removeEventListener('abort', cancel); }
}

type ManagedWakeTargetInput = Readonly<{
    actorAccountId: string; machineId: string; origin: ManagedWakeTargetV1['origin'];
    requireAcceptedInputWake?: boolean;
    /** Accepted input is kept for the wake that follows a power-off still in progress. */
    acceptWhilePoweringOff?: boolean;
    requireInspection?: boolean;
    /** Internal projection of the verified original finite Action, never request JSON. */
    finiteActionId?: string;
}>;

function projectManagedWakeTarget(input: ManagedWakeTargetInput,
    binding: Awaited<ReturnType<typeof readManagedWakeTargetBindingInTx>>): ManagedWakeTargetV1 | undefined {
    if (input.requireInspection && !(binding?.inspectionRequired || binding?.homeStarting
        && (input.finiteActionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1 || input.finiteActionId === SESSION_MESSAGE_SEND_ACTION_ID_V1))) return undefined;
    if (input.requireAcceptedInputWake && !(binding?.wakeOnAcceptedMessage
        && (binding.inspectionRequired || binding.homeStarting || input.acceptWhilePoweringOff && binding.poweringOff))) return undefined;
    return binding && hasManagedWakeAuthority(binding.controllerRole, binding.wakeOnAcceptedMessage, input.origin.kind, input.finiteActionId)
        ? ManagedWakeTargetV1Schema.parse({ ...binding.binding, origin: input.origin }) : undefined;
}

export async function resolveManagedWakeTargetInTx(tx: Tx, input: ManagedWakeTargetInput): Promise<ManagedWakeTargetV1 | undefined> {
    return projectManagedWakeTarget(input, await readManagedWakeTargetBindingInTx(tx, input));
}

/** Workflows recover or publish each origin from one set of current wake bindings. */
async function resolveManagedWakeTargetsInTx(tx: Tx, inputs: readonly ManagedWakeTargetInput[]) {
    const bindings = await readManagedWakeTargetBindingsInTx(tx, inputs);
    return inputs.flatMap((input, index) => {
        const binding = bindings[index];
        const target = projectManagedWakeTarget(input, binding);
        return target ? [{ target, controllerAccountId: binding?.controllerAccountId }] : [];
    });
}

/** Same binding and power-role owner as wake admission; this read cannot arm or start anything. */
export async function readManagedPendingActivationHoldReasonInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; machineId: string; homeId: string; resumeRequested: boolean;
    /** An Embed's visitor reads: they learn only that nobody can answer until somebody starts this computer. */
    forEmbedVisitor?: Readonly<{ sender: InputStartSender | undefined }>;
    /** The waiting start was refused to an Embed's visitor: with waking on, the owner's press is what starts it. */
    startRefused?: boolean;
}>): Promise<PendingActivationHoldReasonV1 | undefined> {
    const current = await readManagedWakeTargetBindingInTx(tx, input);
    if (!current?.inspectionRequired || current.binding.homeId !== input.homeId) return undefined;
    if (input.forEmbedVisitor) {
        return current.wakeState !== 'asleep' || input.resumeRequested && current.wakeOnAcceptedMessage
            && mayInputStartComputer(input.forEmbedVisitor.sender, current.owners) ? undefined : 'waits_for_person';
    }
    if (!hasManagedWakeAuthority(current.controllerRole, current.wakeOnAcceptedMessage, 'session-input')) {
        return current.memberStartEnded ? 'managed_preset_access_ended' : 'managed_power_required';
    }
    return input.resumeRequested && !(input.startRefused && current.wakeOnAcceptedMessage) ? undefined : 'resume_not_requested';
}

/**
 * An Embed visitor's input for a stopped computer that it doesn't start and about which nobody is asked: an installed
 * controller asks only while waking is on, and the Home has nobody to ask. The Session itself then tells its owner.
 */
export async function isEmbedVisitorStartRefusedInTx(tx: Tx, input: Readonly<{ actorAccountId: string; machineId: string; sender: InputStartSender }>): Promise<boolean> {
    if (!input.sender.sentByEmbedVisitor) return false;
    const current = await readManagedWakeTargetBindingInTx(tx, input);
    if (!current || !current.poweringOff && !(current.inspectionRequired && current.wakeState === 'asleep')) return false;
    return !current.wakeOnAcceptedMessage || !current.binding.controller && !mayInputStartComputer(input.sender, current.owners);
}

/** Accepted origins invalidate the same policy reader as managed resource changes. */
export async function publishManagedWakeChangeInTx(tx: Tx, target: ManagedWakeTargetV1, accountId: string): Promise<AccountChangePublication> {
    // Machine-row changes only retire controller currentness. Accepted work
    // must reach the existing policy classifier, including after a lost live hint.
    // A controllerless computer may be the Home's own to start; its worker reads the same accepted work.
    if (!target.controller) afterTx(tx, () => emitHostedPresetWake({ kind: 'machine', machineId: target.enrolledMachineId, acceptedWork: true }));
    return markAccountChanged(tx, { accountId, kind: 'account', entityId: target.managedId,
        hint: { managedMachinePolicy: true, ...(target.controller ? { machineId: target.controller.machineId } : {}) } });
}

export type AdmittedManagedPresetTarget =
    | Readonly<{
        homeId: string;
        presetId: string;
        controller: Readonly<{ machineId: string; installationId: string; custodianAccountId: string }>;
    }>
    | Readonly<{
        homeId: string;
        presetId: string;
        hostedAccountId: string;
    }>;

/** Publishes a census hint using the controller (or Home-owned hosted controller) admitted with the queued work. */
export async function publishManagedPresetAcquisitionWakeInTx(tx: Tx, target: AdmittedManagedPresetTarget, runId?: string): Promise<void> {
    if ('hostedAccountId' in target) {
        await markAccountChanged(tx, {
            accountId: target.hostedAccountId,
            kind: 'account',
            entityId: target.presetId,
            hint: { managedMachinePolicy: true, presetAcquisition: true },
        });
        afterTx(tx, () => emitHostedPresetWake(runId ? { kind: 'run', runId } : undefined));
        return;
    }
    await markAccountChanged(tx, {
        accountId: target.controller.custodianAccountId,
        kind: 'account',
        entityId: target.presetId,
        hint: { managedMachinePolicy: true, machineId: target.controller.machineId, presetAcquisition: true },
    });
}

const MANAGED_PRESET_BIND_AUTHORITY_SELECT = {
    homeId: true,
    custodianAccountId: true,
    controllerMachineId: true,
    controllerInstallationId: true,
    enrolledMachineId: true,
    admittedActionRequestId: true,
    presetId: true,
    creationState: true,
    archivedAt: true,
    allocation: true,
    desired: true,
    admittedInput: true,
} as const satisfies Prisma.ManagedMachineSelect;

const AUTOMATION_RUN_PRESET_BIND_SELECT = {
    id: true,
    accountId: true,
    automationId: true,
    state: true,
    scheduledAt: true,
    startedAt: true,
    finishedAt: true,
    updatedAt: true,
    claimedByMachineId: true,
    attempt: true,
    managedCreationId: true,
    revision: true,
    admittedPresetPlacement: true,
    assignments: { select: { machineId: true } },
    automation: { select: { templateCiphertext: true } },
} as const satisfies Prisma.AutomationRunSelect;

/**
 * Shared canonical authority guard for binding a newly enrolled preset sandbox
 * to an admitted target (Automation Run).
 * Supports both user-owned daemon controllers (`controller` set) and Home-owned
 * stateless `runtime_worker` jobs (`controller` omitted, zero fake user Machine).
 */
async function requireManagedPresetBindAuthorityInTx(tx: Tx, input: Readonly<{
    custodianAccountId: string;
    homeId: string;
    controller?: Readonly<{ machineId: string; installationId: string }>;
    requestId: string;
    expectedPresetId: string;
    requesterAccountId: string;
    managedId: string;
    enrolledMachineId: string;
}>) {
    if (await readCurrentServerIdentityId(process.env, tx) !== input.homeId) {
        throw new ManagedMachineError('admission_unavailable');
    }
    if (input.controller) {
        await requireManagedControllerInTx(tx, {
            homeId: input.homeId,
            custodianAccountId: input.custodianAccountId,
            controller: input.controller,
        });
    }
    const managed = await tx.managedMachine.findUnique({
        where: { id: input.managedId },
        select: MANAGED_PRESET_BIND_AUTHORITY_SELECT,
    });
    const controllerMatches = input.controller
        ? managed?.controllerMachineId === input.controller.machineId
            && managed?.controllerInstallationId === input.controller.installationId
        : managed?.controllerMachineId === null
            && managed?.controllerInstallationId === null
            && managed?.custodianAccountId === input.requesterAccountId;
    if (
        !managed
        || managed.homeId !== input.homeId
        || managed.custodianAccountId !== input.custodianAccountId
        || !controllerMatches
        || managed.enrolledMachineId !== input.enrolledMachineId
        || managed.admittedActionRequestId !== input.requestId
        || managed.presetId !== input.expectedPresetId
        || managed.creationState !== 'active'
        || managed.archivedAt !== null
        || managed.allocation !== 'bound'
    ) {
        throw new ManagedMachineError('admission_unavailable');
    }
    const guest = await tx.machine.findUnique({
        where: { id: input.enrolledMachineId },
        select: { id: true, accountId: true, installationId: true, accessClass: true, revokedAt: true, replacedByMachineId: true },
    });
    if (!guest || classifyMachineAvailabilityState(guest) !== 'available' || !guest.installationId) {
        throw new ManagedMachineError('enrollment_retired');
    }
    // Enforce requester-enrolled sandbox isolation (no custodian fallback).
    if (guest.accountId !== input.requesterAccountId) {
        throw new ManagedMachineError('permission_denied');
    }
    const guestAccess = await resolveMachineAdmissionInTx(tx, {
        actorAccountId: input.requesterAccountId,
        machineId: guest.id,
        requireOnline: false,
    });
    if (guestAccess.kind !== 'admitted' || guestAccess.installationId !== guest.installationId) {
        throw new ManagedMachineError('permission_denied');
    }
    return {
        guest,
        guestAccess,
        managed,
    };
}

/**
 * Atomically binds an enrolled sandbox Machine acquired for a preset-targeted
 * Automation Run so the sandbox daemon can claim and execute it. Idempotent
 * when replayed with the same `managedId` + `enrolledMachineId`.
 */
export async function bindPresetAcquiredMachineToAutomationRunInTx(tx: Tx, input: Readonly<{
    custodianAccountId: string;
    homeId: string;
    controller?: Readonly<{ machineId: string; installationId: string }>;
    runId: string;
    managedId: string;
    enrolledMachineId: string;
    hostedRunGrant?: unknown;
    expectedInstallationId?: string;
}>): Promise<Readonly<{ bound: boolean; alreadyBound?: boolean }>> {
    const run = await tx.automationRun.findUnique({
        where: { id: input.runId },
        select: AUTOMATION_RUN_PRESET_BIND_SELECT,
    });
    const placement = run && readAutomationRunPresetPlacement(run);
    if (!run || !placement || placement.homeId !== input.homeId
        || placement.controllerMachineId !== input.controller?.machineId
        || (placement.controllerInstallationId !== undefined
            && placement.controllerInstallationId !== input.controller?.installationId)) {
        throw new ManagedMachineError('admission_unavailable');
    }
    const { guest, guestAccess, managed } = await requireManagedPresetBindAuthorityInTx(tx, {
        custodianAccountId: input.custodianAccountId,
        homeId: input.homeId,
        controller: input.controller,
        requestId: input.runId,
        expectedPresetId: placement.presetId,
        requesterAccountId: run.accountId,
        managedId: input.managedId,
        enrolledMachineId: input.enrolledMachineId,
    });
    if (input.expectedInstallationId !== undefined
        && (guestAccess.installationId !== input.expectedInstallationId || managed.desired !== 'start')) {
        throw new ManagedMachineError('automation_rearm_required');
    }
    if (run.managedCreationId === input.managedId && run.assignments.some(a => a.machineId === input.enrolledMachineId)) {
        return { bound: true, alreadyBound: true };
    }
    if (run.state !== 'queued' || run.claimedByMachineId !== null || run.assignments.length > 0) {
        return { bound: false };
    }
    const privateGrant = readManagedAdmissionState(managed.admittedInput).privateProvisionBroker?.receipt?.hostedRunDelivery;
    const delivery = privateGrant ?? input.hostedRunGrant;
    const hostedRunGrant = delivery === undefined ? undefined : HostedRestrictedRunDeliveryV2Schema.safeParse(delivery);
    if (!input.controller && guest.accessClass === 'restricted') {
        if (!hostedRunGrant) throw new ManagedMachineError('no_trusted_machine_online');
        if (!hostedRunGrant.success || !guestAccess.installationId || !await verifyHostedRestrictedWorkflowRunGrantInTx(tx, {
            grant: hostedRunGrant.data,
            admittedInput: managed.admittedInput,
            target: {
                homeId: input.homeId, accountId: run.accountId, presetId: placement.presetId,
                runId: run.id, managedId: input.managedId, machineId: guest.id,
                installationId: guestAccess.installationId,
            },
            now: new Date(),
        })) throw new ManagedMachineError('automation_rearm_required');
    } else if (hostedRunGrant) {
        throw new ManagedMachineError('automation_rearm_required');
    }
    const updated = await tx.automationRun.updateMany({
        where: {
            id: run.id,
            state: 'queued',
            claimedByMachineId: null,
            revision: run.revision,
        },
        data: {
            managedCreationId: input.managedId,
            // It waits no longer for a computer.
            errorCode: null,
            revision: { increment: 1 },
        },
    });
    if (updated.count !== 1) return { bound: false };
    await tx.automationRunAssignment.create({
        data: {
            runId: run.id,
            machineId: input.enrolledMachineId,
            priority: 0,
            admittedMachineInstallationId: guestAccess.installationId,
            admittedMachineRole: guestAccess.role,
            ...(hostedRunGrant?.success ? { restrictedRunGrant: hostedRunGrant.data } : {}),
        },
    });
    await setRunWaitForPresetComputerInTx(tx, run);
    const runCursor = await markAccountChanged(tx, {
        accountId: run.accountId,
        kind: 'automation',
        entityId: run.id,
    });
    const machineCursor = guest.accountId === run.accountId
        ? runCursor
        : await markAccountChanged(tx, {
            accountId: guest.accountId,
            kind: 'automation',
            entityId: run.id,
        });
    afterTx(tx, () => emitAutomationRunUpdatedToMachineOnly({
        accountId: guest.accountId,
        machineId: input.enrolledMachineId,
        run,
        cursor: machineCursor.resolveCursor(),
    }));
    return { bound: true };
}

/** Admitted webhook deliveries wake parked managed targets when wake-on-accepted-message is enabled. */
export async function readManagedWebhookDeliveryWakeInTx(tx: Tx, input: Readonly<{
    accountId: string; machineId: string; deliveryId: string; endpointId: string; verifierKind: string;
}>) {
    const { binding, recipientAccountId } = await resolveManagedWebhookDeliveryWakeInTx(tx, input);
    return {
        managedId: binding?.binding.managedId ?? null,
        power: binding?.observedPower ?? null,
        eligibleForWake: recipientAccountId !== undefined,
    };
}

async function resolveManagedWebhookDeliveryWakeInTx(tx: Tx, input: Readonly<{
    accountId: string; machineId: string; deliveryId: string; endpointId: string; verifierKind: string;
}>) {
    const request: ManagedWakeTargetInput = {
        actorAccountId: input.accountId,
        machineId: input.machineId,
        requireAcceptedInputWake: true,
        acceptWhilePoweringOff: true,
        origin: { kind: 'webhook-delivery', deliveryId: input.deliveryId, endpointId: input.endpointId },
    };
    const binding = await readManagedWakeTargetBindingInTx(tx, request);
    const target = input.verifierKind === PLUGIN_WEBHOOK_UNPROVEN_SENDER_VERIFIER_KIND_V1 ? undefined
        : projectManagedWakeTarget(request, binding);
    const recipientAccountId = target === undefined ? undefined
        : target.controller ? binding?.controllerAccountId : input.accountId;
    return { binding, target, recipientAccountId };
}

export async function publishManagedWebhookDeliveryWakeInTx(tx: Tx, input: Readonly<{
    accountId: string; machineId: string; deliveryId: string; endpointId: string; verifierKind: string;
}>) {
    const { binding, target, recipientAccountId } = await resolveManagedWebhookDeliveryWakeInTx(tx, input);
    if (!target || !recipientAccountId) return null;
    await publishManagedWakeChangeInTx(tx, target, recipientAccountId);
    return { power: binding?.observedPower ?? null };
}

/** Automation session-start dispatch wakes a parked managed target when wake-on-accepted-message is enabled. */
export async function publishManagedSessionStartWakeInTx(tx: Tx, input: Readonly<{
    accountId: string; machineId: string; runId: string;
}>): Promise<boolean> {
    const request: ManagedWakeTargetInput = {
        actorAccountId: input.accountId,
        machineId: input.machineId,
        requireAcceptedInputWake: true,
        origin: {
            kind: 'workflow-assignment',
            runId: input.runId,
            revision: 0,
            assignment: { machineId: input.machineId },
        },
    };
    const binding = await readManagedWakeTargetBindingInTx(tx, request);
    const target = projectManagedWakeTarget(request, binding);
    const recipientAccountId = target === undefined ? undefined
        : target.controller ? binding?.controllerAccountId : input.accountId;
    if (!target || !recipientAccountId) return false;
    await publishManagedWakeChangeInTx(tx, target, recipientAccountId);
    return true;
}

/** Parked reply handoffs wake managed targets so they can deliver and stop again when idle. */
export async function publishManagedReplyHandoffWakeInTx(tx: Tx, input: Readonly<{
    accountId: string; machineId: string; runId: string; handoffId: string; revision: number;
}>): Promise<void> {
    const [resolved] = await resolveManagedWakeTargetsInTx(tx, [{
        actorAccountId: input.accountId,
        machineId: input.machineId,
        requireAcceptedInputWake: true,
        origin: { kind: 'reply-handoff', runId: input.runId, handoffId: input.handoffId, revision: input.revision },
    }]);
    if (!resolved) return;
    const recipientAccountId = resolved.target.controller
        ? resolved.controllerAccountId
        : input.accountId;
    if (!recipientAccountId) return;
    await publishManagedWakeChangeInTx(tx, resolved.target, recipientAccountId);
}

/** Real queued assignment is the durable origin; guest claims remain at the incumbent claim owner. */
export async function publishManagedRunWakeInTx(tx: Tx, input: Readonly<{
    accountId: string;
    runId: string;
    cursor: AccountChangePublication;
    prefetchedRun?: Readonly<{
        id: string;
        accountId: string;
        state: string;
        claimedByMachineId: string | null;
        revision: number;
        automationId: string | null;
        triggerId: string | null;
        causeKind: string | null;
        scheduledAt: Date;
        startedAt: Date | null;
        finishedAt: Date | null;
        updatedAt: Date;
        attempt: number;
        assignments: readonly Readonly<{ machineId: string }>[];
        admittedPresetPlacement?: unknown;
    }>;
}>): Promise<void> {
    const run = input.prefetchedRun ?? await tx.automationRun.findUnique({
        where: { id: input.runId },
        select: {
            id: true,
            accountId: true,
            state: true,
            claimedByMachineId: true,
            revision: true,
            automationId: true,
            scheduledAt: true,
            startedAt: true,
            finishedAt: true,
            updatedAt: true,
            attempt: true,
            assignments: { select: { machineId: true } },
            admittedPresetPlacement: true,
        },
    });
    if (!run || run.accountId !== input.accountId || run.state !== 'queued' || run.claimedByMachineId !== null) return;
    if (run.assignments.length === 0) {
        // Its computer isn't made or bound yet: whoever makes it goes on.
        const placement = readAutomationRunPresetPlacement({ admittedPresetPlacement: run.admittedPresetPlacement ?? null });
        const { controllerMachineId: machineId, controllerInstallationId: installationId } = placement ?? {};
        const controller = machineId === undefined ? null : await tx.machine.findUnique({ where: { id: machineId }, select: { accountId: true } });
        if (!placement || (machineId !== undefined && (!controller || installationId === undefined))) return;
        await publishManagedPresetAcquisitionWakeInTx(tx, { homeId: placement.homeId, presetId: placement.presetId,
            ...(controller && machineId !== undefined && installationId !== undefined
                ? { controller: { machineId, installationId, custodianAccountId: controller.accountId } }
                : { hostedAccountId: run.accountId }) }, run.id);
        return;
    }
    const targets = await resolveManagedWakeTargetsInTx(tx, run.assignments.map(({ machineId }) => ({
        actorAccountId: run.accountId, machineId,
        origin: { kind: 'workflow-assignment', runId: run.id, revision: run.revision, assignment: { machineId } },
    })));
    for (const { target, controllerAccountId } of targets) {
        if (!target.controller) {
            await publishManagedWakeChangeInTx(tx, target, run.accountId);
        } else if (controllerAccountId) {
            const cursor = await publishManagedWakeChangeInTx(tx, target, controllerAccountId);
            const { machineId } = target.controller;
            const queuedRun = { ...run, state: 'queued' as const };
            afterTx(tx, () => emitAutomationRunUpdatedToMachineOnly({ accountId: controllerAccountId,
                machineId, run: queuedRun, cursor: cursor.resolveCursor(), managedWakeTargetV1: target }));
        }
    }
}

function contextDeliveryWakeInput(placement: Readonly<{ accountId: string; homeId: string; machineId: string }>,
    sessionId: string, runId: string, revision: number): ManagedWakeTargetInput {
    return { actorAccountId: placement.accountId, machineId: placement.machineId,
        origin: { kind: 'context-delivery', session: { homeId: placement.homeId, sessionId },
            delivery: { runId, revision } } };
}

async function resolveSessionContextWakeTargetInTx(tx: Tx, input: Readonly<{
    accountId: string; sessionId: string; runId: string; revision: number;
}>): Promise<ManagedWakeTargetV1 | undefined> {
    const sessions = await readManagedWakeSessionsInTx(tx, [input.sessionId]);
    const placements = await readSessionContextWakePlacementsInTx(tx, sessions.filter(session => session.accountId === input.accountId));
    const placement = placements.get(input.sessionId);
    if (!placement) return undefined;
    const target = await resolveManagedWakeTargetInTx(tx,
        contextDeliveryWakeInput(placement, input.sessionId, input.runId, input.revision));
    return target && (placement.acceptedManagedId === undefined || target.managedId === placement.acceptedManagedId) ? target : undefined;
}

async function readManagedContextWakeInputsInTx(tx: Tx, scope: ContextWakePlacementScope, accountIds: readonly string[],
    isNewWork: (machineId: string, at: Date) => boolean): Promise<ManagedWakeTargetInput[]> {
    const originSessionIds = await readManagedWakeSessionIdsForGuestsInTx(tx, [...scope.managedIdByGuest.keys()], accountIds);
    const runs = await readWorkflowRunOriginWakeCandidatesInTx(tx, { accountIds, originSessionIds });
    const sessions = await readManagedWakeSessionsInTx(tx, runs.flatMap(run => run.originSessionId ? [run.originSessionId] : []));
    const placements = await readSessionContextWakePlacementsInTx(tx, sessions, scope);
    return runs.flatMap(run => {
        if (!run.originSessionId) return [];
        const placement = placements.get(run.originSessionId);
        return placement?.accountId === run.accountId && isNewWork(placement.machineId, run.finishedAt ?? run.updatedAt)
            ? [contextDeliveryWakeInput(placement, run.originSessionId, run.id, run.revision)] : [];
    });
}

export { readManagedWakePublicationAccountIdsInTx } from './managedWakePublicationAudience';

/** Committed delivery uses Session placement, never an initial Run assignment guess. */
export async function publishManagedContextWakeInTx(tx: Tx, input: Readonly<{ runId: string; originSessionId: string }>): Promise<void> {
    const [run] = await readWorkflowRunOriginWakeCandidatesInTx(tx, input);
    if (!run) return;
    const target = await resolveSessionContextWakeTargetInTx(tx, { accountId: run.accountId,
        sessionId: input.originSessionId, runId: run.id, revision: run.revision });
    if (!target) return;
    if (!target.controller) {
        await publishManagedWakeChangeInTx(tx, target, run.accountId);
        return;
    }
    const controllerBinding = target.controller;
    const row = await tx.managedMachine.findUniqueOrThrow({ where: { id: target.managedId } });
    try { await assertManagedWakeOriginCurrentInTx(tx, { row, target }); }
    catch (error) { if (error instanceof ManagedMachineError) return; throw error; }
    const controller = await tx.machine.findUniqueOrThrow({ where: { id: controllerBinding.machineId }, select: { accountId: true } });
    const cursor = await publishManagedWakeChangeInTx(tx, target, controller.accountId);
    afterTx(tx, () => emitAutomationRunUpdatedToMachineOnly({ accountId: controller.accountId,
        machineId: controllerBinding.machineId, run, cursor: cursor.resolveCursor(), managedWakeTargetV1: target }));
}

/**
 * Native policy admission can advance the row revision. The accepted origin is
 * therefore checked independently of the pre-admission intent revision; the
 * control owner binds that exact target in its admittedInput and checks its CAS.
 */
export async function assertManagedWakeOriginCurrentInTx(tx: Tx, input: Readonly<{
    row: StoredManagedMachine; target: ManagedWakeTargetV1;
    /** Supplied only from the existing verified external Action authority, never request JSON. */
    actionOrigin?: ExternalActionExecutionAuthorizationV1;
    /** Definite native refusal may itself establish unavailable storage. It never authorizes a native effect. */
    allowUnavailableObservation?: true;
}>): Promise<void> {
    await admitManagedWakeOriginInTx(tx, input);
}

type AdmittedManagedWakeOrigin = Readonly<{
    /** The Account that caused the work, or null when that isn't known. */
    causedByAccountId: string | null;
    /** The work starts the computer by itself, as its wake choice says. */
    acceptedWork: boolean;
}>;

export async function admitManagedWakeOriginInTx(tx: Tx, input: Parameters<typeof assertManagedWakeOriginCurrentInTx>[1]): Promise<AdmittedManagedWakeOrigin> {
    return await assertManagedWakeOriginCurrentInternalInTx(tx, input);
}

async function assertManagedWakeOriginCurrentInternalInTx(tx: Tx, input: Readonly<{
    row: StoredManagedMachine; target: ManagedWakeTargetV1;
    actionOrigin?: ExternalActionExecutionAuthorizationV1;
    allowUnavailableObservation?: true;
}>, verifiedBinding?: VerifiedExternalActionBinding): Promise<AdmittedManagedWakeOrigin> {
    const target = ManagedWakeTargetV1Schema.parse(input.target);
    const row = input.row;
    if (row.id !== target.managedId || row.homeId !== target.homeId || row.enrolledMachineId !== target.enrolledMachineId
        || !sameManagedInput(readManagedController(row), target.controller)
        || row.creationState !== 'active' || row.archivedAt !== null
        || !hasBoundManagedLifecycle(row) || row.desired === 'delete') throw new ManagedMachineError('admission_unavailable');
    await requireManagedControllerInTx(tx, { homeId: row.homeId, custodianAccountId: row.custodianAccountId, controller: target.controller });
    let projected;
    try { projected = projectManagedMachine(row); } catch { throw new ManagedMachineError('admission_unavailable'); }
    if (!input.allowUnavailableObservation
        && (projected.observation?.availability === 'absent' || projected.observation?.storage === 'lost')) throw new ManagedMachineError('admission_unavailable');
    let actorAccountId: string;
    let causedByAccountId: string | null | undefined;
    let finiteActionId: string | undefined;
    let startsByItself = true;
    const memberAccountId = readManagedEnrollmentAccountId(row);
    if (target.origin.kind === 'session-input') {
        const origin = target.origin;
        const session = await tx.session.findUnique({ where: { id: origin.session.sessionId }, select: {
            id: true, accountId: true, archivedAt: true, runtimeMachineTarget: true, pendingActivationStatus: true,
            pendingActivationRequestId: true, pendingActivationRequestedAt: true, pendingActivationManagedTarget: true,
        } });
        if (!session || origin.session.homeId !== row.homeId) throw new ManagedMachineError('admission_unavailable');
        const pending = await tx.sessionPendingMessage.findUnique({ where: { sessionId_localId: {
            sessionId: origin.session.sessionId, localId: origin.pendingRequestId }, targetExecutionRunId: null },
            select: { status: true, messageRole: true, authorAccountId: true, deliveryState: true, providerAction: true, inputAdmissionReceipt: true } });
        const admittedTarget = readPendingManagedWakeInputTarget(session, pending ?? undefined, target);
        if (!admittedTarget || !await isCurrentSessionInputMachineTargetInTx(tx, admittedTarget)) throw new ManagedMachineError('admission_unavailable');
        actorAccountId = session.accountId;
        // A followed Session's text is its source's. Input a computer passed on names its author only when Home verified one.
        const receipt = pending && readPendingSessionInputAdmission({ sessionId: session.id, accountId: session.accountId, pending });
        causedByAccountId = receipt && !receipt.followDeliveryV1 ? receipt.actorAccountId ?? null : null;
        startsByItself = mayInputStartComputer(receipt ?? undefined, { actorAccountId, custodianAccountId: row.custodianAccountId });
    } else if (target.origin.kind === 'workflow-assignment') {
        const origin = target.origin;
        const run = await tx.automationRun.findUnique({ where: { id: origin.runId }, select: {
            accountId: true, state: true, revision: true, claimedByMachineId: true, assignments: { select: { machineId: true } },
        } });
        if (!run || run.state !== 'queued' || run.claimedByMachineId !== null || run.revision !== origin.revision
            || origin.assignment.machineId !== row.enrolledMachineId
            || !run.assignments.some(assignment => assignment.machineId === origin.assignment.machineId)) throw new ManagedMachineError('admission_unavailable');
        actorAccountId = run.accountId;
    } else if (target.origin.kind === 'context-delivery') {
        const origin = target.origin;
        if (origin.session.homeId !== row.homeId) throw new ManagedMachineError('admission_unavailable');
        const [run] = await readWorkflowRunOriginWakeCandidatesInTx(tx, { originSessionId: origin.session.sessionId, runId: origin.delivery.runId });
        const current = run ? await resolveSessionContextWakeTargetInTx(tx, { accountId: run.accountId,
            sessionId: origin.session.sessionId, runId: run.id, revision: run.revision }) : undefined;
        if (!current || current.managedId !== target.managedId || current.enrolledMachineId !== target.enrolledMachineId
            || !run || run.revision !== origin.delivery.revision) throw new ManagedMachineError('admission_unavailable');
        actorAccountId = run.accountId;
    } else if (target.origin.kind === 'webhook-delivery') {
        const origin = target.origin;
        const delivery = await tx.pluginWebhookDelivery.findUnique({
            where: { id: origin.deliveryId },
            select: { accountId: true, endpointId: true, state: true, targetMachineId: true },
        });
        if (!delivery || delivery.state !== 'queued' || delivery.endpointId !== origin.endpointId
            || delivery.targetMachineId !== row.enrolledMachineId) throw new ManagedMachineError('admission_unavailable');
        actorAccountId = delivery.accountId;
        // The endpoint is this Account's; whoever called it isn't known.
        causedByAccountId = null;
    } else if (target.origin.kind === 'reply-handoff') {
        const origin = target.origin;
        const run = await tx.automationRun.findUnique({
            where: { id: origin.runId },
            select: {
                accountId: true, state: true, revision: true,
                replyHandoffId: true, replyHandoffState: true, replyHandoffTargetMachineId: true,
            },
        });
        if (!run || run.state !== 'succeeded' || run.replyHandoffState !== 'ready'
            || run.replyHandoffId !== origin.handoffId || run.revision !== origin.revision
            || run.replyHandoffTargetMachineId !== row.enrolledMachineId) throw new ManagedMachineError('admission_unavailable');
        actorAccountId = run.accountId;
    } else if (target.origin.kind === 'finite-command') {
        const supplied = input.actionOrigin;
        const binding = verifiedBinding ?? (supplied ? await auth.verifyExternalActionExecutionAuthorization(supplied.token) : null);
        if (!binding || !sameManagedInput(binding, supplied?.binding)
            || binding.requestId !== target.origin.actionRequestId || binding.serverIdentityId !== row.homeId
            || !isExternalActionManagedWakeRootV1(binding)
            || binding.machineId !== target.enrolledMachineId) throw new ManagedMachineError('admission_unavailable');
        const principal = await verifyCurrentExternalActionPrincipalInTx(tx, binding);
        if (!principal) throw new ManagedMachineError('admission_unavailable');
        const admitted = await resolveExternalActionExecutionMachineAdmissionInTx(tx, { actorAccountId: binding.accountId,
            machineId: binding.machineId, actionId: binding.actionId, executionBinding: binding });
        if (admitted.kind !== 'admitted' || admitted.installationId !== binding.installationId
            || admitted.custodianAccountId !== binding.custodianAccountId
            || binding.accountEncryptionMode === undefined) throw new ManagedMachineError('admission_unavailable');
        actorAccountId = binding.accountId;
        finiteActionId = binding.actionId;
        startsByItself = isManagedWakeMessageActionId(binding.actionId)
            ? mayInputStartComputer('embedConfig' in principal ? readEmbedVisitorSender(principal) : undefined,
                { actorAccountId: binding.accountId, custodianAccountId: row.custodianAccountId })
            : (principal.authority === 'present_user' || 'grant' in principal && !isApiTokenGrantRestrictedV1(principal.grant))
                && (binding.accountId === row.custodianAccountId || binding.accountId === memberAccountId)
                && isManagedWakeOwnPressActionId(binding.actionId);
    } else {
        // A finite Action needs its existing verified authority, never a request-body id.
        throw new ManagedMachineError('admission_unavailable');
    }
    const role = await resolveManagedMachineRoleInTx(tx, row, actorAccountId);
    const wakes = row.wakeOnAcceptedMessage && (role === 'manage' || await mayMemberStillStartInTx(tx, row));
    if (!hasManagedWakeAuthority(role, wakes, target.origin.kind, finiteActionId)
        || !await resolveEffectiveMachineRoleInTx(tx, { actorAccountId, machineId: target.enrolledMachineId })) throw new ManagedMachineError('permission_denied');
    const guest = await tx.machine.findUnique({ where: { id: target.enrolledMachineId }, select: { revokedAt: true, replacedByMachineId: true } });
    if (classifyMachineAvailabilityState(guest) !== 'available') throw new ManagedMachineError('enrollment_retired');
    // A computer made for a member starts by itself for that member's work. Anybody else's asks the computer's owner first.
    return { causedByAccountId: causedByAccountId === undefined ? actorAccountId : causedByAccountId,
        acceptedWork: wakes && startsByItself && (role === 'manage' || memberAccountId === row.custodianAccountId || memberAccountId === actorAccountId) };
}

export async function readPendingManagedWakeTargetInTx(tx: Tx, sessionId: string): Promise<ManagedWakeTargetV1 | undefined> {
    const sessions = await readManagedWakeSessionsInTx(tx, [sessionId]);
    return (await readPendingManagedWakeTargetsInTx(tx, sessions)).get(sessionId);
}

/** Reconnect reads existing activation/assignment custody, never a second queue. */
export async function readManagedWakeTargets(input: Readonly<{
    actorAccountId: string; request: ManagedWakeTargetsReadRequestV1; managedIds?: readonly string[];
}>) {
    return inReadSnapshot(async tx => {
        await requireManagedControllerInTx(tx, { ...input.request, custodianAccountId: input.actorAccountId });
        return readAdmittedManagedWakeTargetsInTx(tx, input);
    });
}

/** Every kind of accepted work waiting for these guests, in one read for the installed controller or the Home itself. */
async function readAcceptedWorkWakeTargetsInTx(tx: Tx, input: Readonly<{
    homeId: string;
    controller?: Readonly<{ machineId: string; installationId: string }>;
    managedIdByGuest: ReadonlyMap<string, string>;
    originAccountIds: readonly string[];
    settledWakeRevisions: ReadonlyMap<string, number>;
    /** By guest: leaves out work that was already there when its computer went to sleep. A message only ever waits for one that is off. */
    asleepSince?: ReadonlyMap<string, number>;
}>): Promise<ManagedWakeTargetV1[]> {
    const isNewWork = (machineId: string, at: Date) => at.getTime() >= (input.asleepSince?.get(machineId) ?? 0);
    const isServedController = (controller: ManagedWakeTargetV1['controller']) => !controller
        || controller.machineId === input.controller?.machineId && controller.installationId === input.controller.installationId;
    const candidateMachineIds = new Set(input.managedIdByGuest.keys());
    const managedIds = new Set(input.managedIdByGuest.values());
    const targets: ManagedWakeTargetV1[] = [];
    // Accepted origins retain their original controller. Select by immutable
    // managed identity; the current row remains the controller-custody authority.
    const waitingSessionIds: string[] = [];
    for (const ids of portableQueryChunks({ values: [...input.managedIdByGuest.values()],
        bindingsPerValue: input.settledWakeRevisions.size === 0 ? 2 : 4, fixedBindings: 4 })) {
        const sessions = await tx.session.findMany({ where: { pendingActivationStatus: 'waiting',
            pendingActivationRequestId: { not: null },
            AND: [{ pendingActivationManagedTarget: jsonPathEquals(['homeId'], input.homeId) }],
            OR: ids.map(id => {
                const pendingActivationManagedTarget = jsonPathEquals(['managedId'], id);
                const settledRevision = input.settledWakeRevisions.get(id);
                return settledRevision === undefined ? { pendingActivationManagedTarget } : { pendingActivationManagedTarget,
                    NOT: { pendingActivationManagedTarget: jsonPathEquals(['expectedIntentRevision'], settledRevision) } };
            }),
        }, select: { id: true } });
        for (const session of sessions) waitingSessionIds.push(session.id);
    }
    if (waitingSessionIds.length > 0) {
        const wakeSessions = await readManagedWakeSessionsInTx(tx, waitingSessionIds);
        // An installed controller asks its owner about input that may not start the computer. The Home has nobody to ask.
        const currentTargets = await readPendingManagedWakeTargetsInTx(tx, wakeSessions, { onlyStartingByItself: !input.controller });
        for (const sessionId of waitingSessionIds) {
            const current = currentTargets.get(sessionId);
            if (current && current.homeId === input.homeId
                && isServedController(current.controller)) {
                targets.push(current);
            }
        }
    }
    const contextInputs = input.managedIdByGuest.size > 0
        ? await readManagedContextWakeInputsInTx(tx, { homeId: input.homeId, managedIdByGuest: input.managedIdByGuest }, input.originAccountIds, isNewWork)
        : [];
    const readAssignedRuns = (accountIds: readonly string[], guestIds: readonly string[]) => tx.automationRun.findMany({
        where: { accountId: { in: [...accountIds] }, state: 'queued', claimedByMachineId: null,
            assignments: { some: { machineId: { in: [...guestIds] } } } },
        select: { id: true, accountId: true, revision: true, createdAt: true, assignments: { select: { machineId: true } } } });
    const runs = new Map<string, Awaited<ReturnType<typeof readAssignedRuns>>[number]>();
    // Reserve room for both IN sets, plus queued state and Prisma's offset.
    for (const guestIds of portableQueryChunks({ values: [...candidateMachineIds], bindingsPerValue: 2, fixedBindings: 2 })) {
        for (const accountIds of portableQueryChunks({ values: input.originAccountIds, bindingsPerValue: 1,
            fixedBindings: guestIds.length + 2 })) {
            for (const run of await readAssignedRuns(accountIds, guestIds)) runs.set(run.id, run);
        }
    }
    const assignments: ManagedWakeTargetInput[] = [];
    for (const run of runs.values()) for (const { machineId } of run.assignments) {
        if (!candidateMachineIds.has(machineId) || !isNewWork(machineId, run.createdAt)) continue;
        assignments.push({ actorAccountId: run.accountId, machineId,
            origin: { kind: 'workflow-assignment', runId: run.id, revision: run.revision, assignment: { machineId } } });
    }
    const webhookInputs: ManagedWakeTargetInput[] = [];
    const replyHandoffInputs: ManagedWakeTargetInput[] = [];
    for (const guestIds of portableQueryChunks({ values: [...candidateMachineIds], bindingsPerValue: 2, fixedBindings: 3 })) {
        for (const accountIds of portableQueryChunks({ values: input.originAccountIds, bindingsPerValue: 1,
            fixedBindings: guestIds.length + 3 })) {
            const queuedDeliveries = await tx.pluginWebhookDelivery.findMany({
                where: { accountId: { in: [...accountIds] }, state: 'queued', targetMachineId: { in: [...guestIds] },
                    endpoint: { route: { verifierKind: { not: PLUGIN_WEBHOOK_UNPROVEN_SENDER_VERIFIER_KIND_V1 } } } },
                select: { id: true, accountId: true, endpointId: true, targetMachineId: true, receivedAt: true },
            });
            for (const delivery of queuedDeliveries) {
                if (!delivery.targetMachineId || !isNewWork(delivery.targetMachineId, delivery.receivedAt)) continue;
                webhookInputs.push({
                    actorAccountId: delivery.accountId,
                    machineId: delivery.targetMachineId,
                    requireAcceptedInputWake: true,
                    origin: { kind: 'webhook-delivery', deliveryId: delivery.id, endpointId: delivery.endpointId },
                });
            }
            const readyHandoffs = await tx.automationRun.findMany({
                where: {
                    accountId: { in: [...accountIds] },
                    state: 'succeeded',
                    causeKind: 'conversation',
                    replyHandoffState: 'ready',
                    replyHandoffId: { not: null },
                    replyHandoffTargetMachineId: { in: [...guestIds] },
                },
                select: { id: true, accountId: true, revision: true, replyHandoffId: true, replyHandoffTargetMachineId: true,
                    finishedAt: true, updatedAt: true },
            });
            for (const handoff of readyHandoffs) {
                if (!handoff.replyHandoffId || !handoff.replyHandoffTargetMachineId
                    || !isNewWork(handoff.replyHandoffTargetMachineId, handoff.finishedAt ?? handoff.updatedAt)) continue;
                replyHandoffInputs.push({
                    actorAccountId: handoff.accountId,
                    machineId: handoff.replyHandoffTargetMachineId,
                    requireAcceptedInputWake: true,
                    origin: {
                        kind: 'reply-handoff',
                        runId: handoff.id,
                        handoffId: handoff.replyHandoffId,
                        revision: handoff.revision,
                    },
                });
            }
        }
    }
    // Resolve all four origin families through one batched wake-binding read.
    const allOriginInputs = [...contextInputs, ...assignments, ...webhookInputs, ...replyHandoffInputs];
    const allOriginBindings = allOriginInputs.length > 0 ? await readManagedWakeTargetBindingsInTx(tx, allOriginInputs) : [];
    const contextCount = contextInputs.length;
    const assignedTargets: ManagedWakeTargetV1[] = [];
    for (let index = 0; index < allOriginInputs.length; index++) {
        const target = projectManagedWakeTarget(allOriginInputs[index]!, allOriginBindings[index]);
        if (!target) continue;
        if (index < contextCount) {
            if (target.homeId === input.homeId
                && isServedController(target.controller)) {
                targets.push(target);
            }
        } else {
            assignedTargets.push(target);
        }
    }
    return [...targets, ...assignedTargets].filter(target => managedIds.has(target.managedId));
}

const homeWokenMachineWhere = { controllerMachineId: null, presetId: { not: null }, archivedAt: null, creationState: 'active', allocation: 'bound',
    desired: { not: 'delete' }, wakeOnAcceptedMessage: true } satisfies Prisma.ManagedMachineWhereInput;

/** The Home starts this computer again when its owner's work is due there, so that work needn't keep it on. */
export async function isWokenByHomeForOwnWork(client: Pick<Tx, 'managedMachine'>, machineId: string, accountId: string): Promise<boolean> {
    const row = await client.managedMachine.findFirst({ where: { ...homeWokenMachineWhere, enrolledMachineId: machineId, custodianAccountId: accountId } });
    return row !== null && canHomeStartManagedMachine(row);
}

async function readSleepingHomeMachinesInTx(tx: Tx, input: Readonly<{ homeId: string; machineIds?: readonly string[] }>) {
    const rows: StoredManagedMachine[] = [];
    const readRows = (enrolledMachineId: Prisma.ManagedMachineWhereInput['enrolledMachineId']) => tx.managedMachine.findMany({ where: {
        ...homeWokenMachineWhere, homeId: input.homeId, enrolledMachineId } });
    if (input.machineIds) for (const ids of portableQueryChunks({ values: input.machineIds, bindingsPerValue: 1, fixedBindings: 8 })) {
        rows.push(...await readRows({ in: [...ids] }));
    } else rows.push(...await readRows({ not: null }));
    return rows.filter(row => isManagedMachineObservedAsleep(row) && canHomeStartManagedMachine(row));
}

function asleepSince(row: StoredManagedMachine): number {
    return (row.observation as { observedAt: number }).observedAt;
}

/**
 * Sleeping computers the Home runs that have a Session waiting for a usage limit, with the first reset after `after`. A reset
 * from before the computer slept is left out: it was on then, and starting it for that again and again would never end.
 */
export async function readHomeUsageLimitResetsInTx(tx: Tx, input: Readonly<{ homeId: string; after: number; machineIds?: readonly string[] }>) {
    const asleep = await readSleepingHomeMachinesInTx(tx, input);
    if (asleep.length === 0) return [];
    const byGuest = new Map(asleep.map(row => [row.enrolledMachineId!, row]));
    const accountIds = [...new Set([...(await readMachineAudienceAccountIdsForMachinesInTx(tx, [...byGuest.keys()])).values()].flat())];
    const resets = new Map<string, number>();
    for (const ids of portableQueryChunks({ values: accountIds, bindingsPerValue: 1, fixedBindings: 2 })) {
        const waits = await tx.sessionUsageLimitWait.findMany({ where: { accountId: { in: [...ids] }, armed: true, dueAtMs: { gt: BigInt(input.after) } },
            select: { sessionId: true, dueAtMs: true } });
        for (const { sessionId, dueAtMs } of waits) resets.set(sessionId, Number(dueAtMs));
    }
    if (resets.size === 0) return [];
    const placements = await readSessionContextWakePlacementsInTx(tx, await readManagedWakeSessionsInTx(tx, [...resets.keys()]),
        { homeId: input.homeId, managedIdByGuest: new Map(asleep.map(row => [row.enrolledMachineId!, row.id])) });
    const waiting = [...placements].map(([sessionId, { accountId, machineId }]) => ({ actorAccountId: accountId, machineId, resetAt: resets.get(sessionId)! }));
    const bindings = await readManagedWakeTargetBindingsInTx(tx, waiting);
    const firstByGuest = new Map<string, number>();
    waiting.forEach(({ machineId, resetAt }, index) => {
        const binding = bindings[index];
        // Whoever may wake this computer with a message may have it continue their Session too.
        if (!binding || !hasManagedWakeAuthority(binding.controllerRole, binding.wakeOnAcceptedMessage, 'session-input')
            || resetAt < asleepSince(byGuest.get(machineId)!)) return;
        firstByGuest.set(machineId, Math.min(resetAt, firstByGuest.get(machineId) ?? resetAt));
    });
    return [...firstByGuest].map(([machineId, resetAt]) => ({ row: byGuest.get(machineId)!, resetAt }));
}

/**
 * Computers the Home runs that sleep while accepted work waits for them, one waiting origin of each kind and input.
 * Without `machineIds` the Home may have missed hints, so it reads all work that came while each computer was off. Older work
 * waited while the computer was on: starting it for that at every restart of the Home would never end.
 */
export async function readHomeStartWakeTargetsInTx(tx: Tx, input: Readonly<{ homeId: string; machineIds?: readonly string[] }>) {
    const asleep = await readSleepingHomeMachinesInTx(tx, input);
    if (asleep.length === 0) return [];
    const managedIdByGuest = new Map(asleep.map(row => [row.enrolledMachineId!, row.id]));
    const audiences = await readMachineAudienceAccountIdsForMachinesInTx(tx, [...managedIdByGuest.keys()]);
    const targets = await readAcceptedWorkWakeTargetsInTx(tx, { homeId: input.homeId, managedIdByGuest,
        originAccountIds: [...new Set([...audiences.values()].flat())], settledWakeRevisions: new Map(),
        ...(input.machineIds ? {} : { asleepSince: new Map(asleep.map(row => [row.enrolledMachineId!, asleepSince(row)])) }) });
    return asleep.flatMap(row => {
        const waiting = targets.filter(target => target.managedId === row.id);
        return waiting.length > 0 ? [{ row, targets: waiting }] : [];
    });
}

/** Whether this running computer got a message or other work since then. Its daemon, restarted meanwhile, may not have said so yet. */
export async function hasMachineWorkSinceInTx(tx: Tx, input: Readonly<{ homeId: string; managedId: string; enrolledMachineId: string; since: number }>): Promise<boolean> {
    const { homeId, enrolledMachineId, since } = input;
    if (await tx.session.findFirst({ where: { accessKeys: { some: { machineId: enrolledMachineId } }, pendingMessages: { some: { createdAt: { gte: new Date(since) } } } },
        select: { id: true } })) return true;
    const audiences = await readMachineAudienceAccountIdsForMachinesInTx(tx, [enrolledMachineId]);
    return (await readAcceptedWorkWakeTargetsInTx(tx, { homeId, managedIdByGuest: new Map([[enrolledMachineId, input.managedId]]),
        originAccountIds: [...new Set([...audiences.values()].flat())], settledWakeRevisions: new Map(),
        asleepSince: new Map([[enrolledMachineId, since]]) })).length > 0;
}

/** Consumes the installed controller's admission in this transaction. */
export async function readAdmittedManagedWakeTargetsInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; request: ManagedWakeTargetsReadRequestV1; managedIds?: readonly string[];
}>) {
    const { request } = input;
    const readRows = (ids?: readonly string[]) => tx.managedMachine.findMany({ where: { homeId: request.homeId,
        ...(ids ? { id: { in: [...ids] } } : {}),
        OR: [{ controllerMachineId: request.controller.machineId, controllerInstallationId: request.controller.installationId },
            { controllerMachineId: null }],
        custodianAccountId: input.actorAccountId, enrolledMachineId: { not: null }, archivedAt: null,
        creationState: 'active', allocation: 'bound', wakeOnAcceptedMessage: true },
        include: { enrolledMachine: { select: { active: true, lastActiveAt: true } } } });
    // Reserve the Home, controller, custody, policy predicates and pagination binds.
    let managedRows: Awaited<ReturnType<typeof readRows>>;
    if (input.managedIds) {
        managedRows = [];
        for (const chunk of portableQueryChunks({ values: input.managedIds, bindingsPerValue: 1, fixedBindings: 10 })) {
            managedRows.push(...await readRows(chunk));
        }
    } else {
        managedRows = await readRows();
    }
    // The Home starts its own computers itself.
    managedRows = managedRows.filter(row => !canHomeStartManagedMachine(row));
    const settledWakeRevisions = new Map<string, number>();
    const candidateIds = new Set(managedRows.flatMap(row => {
        const projected = projectManagedMachine(row);
        if (!row.enrolledMachineId || !projected.submittedNativeEffect
            && !resolveManagedMachineRuntimeV1(projected, row.enrolledMachineId,
                row.enrolledMachine !== null && isMachineReachableV1({ machine: serializeMachinePresence(row.enrolledMachine) })).inspectionRequired) {
            return [];
        }
        const admission = readManagedAdmissionState(row.admittedInput).currentAdmission;
        // The settled native wake covers the inputs already queued for its
        // prior intent revision while the enrolled daemon reconnects.
        if (admission?.kind === 'policy' && admission.wakeSettled
            && admission.request.purpose.kind === 'accepted-input-start'
            && row.intentRevision === admission.request.expectedIntentRevision + 1
            && !projected.submittedNativeEffect && resolveManagedMachineRuntimeV1(projected, null).ready
            && admission.request.purpose.target.enrolledMachineId === row.enrolledMachineId
            && sameManagedInput(admission.request.controller, request.controller)
            && sameManagedInput(admission.request.purpose.target.controller, projected.controller)) {
            settledWakeRevisions.set(row.id, admission.request.purpose.target.expectedIntentRevision);
        }
        return [row.id];
    }));
    if (input.managedIds && candidateIds.size === 0) {
        return { targets: [] };
    }
    const managedIdByGuest = new Map(managedRows.flatMap(row => row.enrolledMachineId && candidateIds.has(row.id)
        ? [[row.enrolledMachineId, row.id] as const] : []));
    const originAccountIds = await resolveCurrentMachineRecipientAccountIdsInTx(tx, request.controller.machineId);
    // A computer made for a Team member waits for that member's work too; they needn't have access to this controller.
    const enrolledAccountIds = managedRows.flatMap(row => candidateIds.has(row.id) ? [readManagedEnrollmentAccountId(row)] : []);
    const targets = await readAcceptedWorkWakeTargetsInTx(tx, { homeId: request.homeId, controller: request.controller,
        managedIdByGuest, originAccountIds: [...new Set([...originAccountIds, ...enrolledAccountIds])], settledWakeRevisions });
    const presetAcquisitionCandidates: ManagedPresetAcquisitionWakeV1[] = [];
    if (!input.managedIds) {
        const now = new Date();
        for (const accountIds of portableQueryChunks({ values: originAccountIds, bindingsPerValue: 1, fixedBindings: 16 })) {
            const queuedPresetRuns = await tx.automationRun.findMany({
                where: {
                    accountId: { in: [...accountIds] },
                    state: 'queued',
                    claimedByMachineId: null,
                    assignments: { none: {} },
                    automationId: { not: null },
                    automation: { is: { enabled: true, deletedAt: null } },
                },
                select: {
                    id: true,
                    accountId: true,
                    revision: true,
                    admittedPresetPlacement: true,
                    executionInputEnvelope: true,
                    automation: { select: { templateCiphertext: true } },
                },
            });
            for (const run of queuedPresetRuns) {
                const placement = readAutomationRunPresetPlacement(run);
                if (!placement || placement.homeId !== request.homeId
                    || placement.controllerMachineId !== request.controller.machineId
                    || (placement.controllerInstallationId !== undefined
                        && placement.controllerInstallationId !== request.controller.installationId)) continue;
                presetAcquisitionCandidates.push({
                    homeId: request.homeId,
                    presetId: placement.presetId,
                    ...(placement.poolId ? { poolId: placement.poolId } : {}),
                    runId: run.id,
                    runAccountId: run.accountId,
                    revision: run.revision,
                    controller: request.controller,
                    reason: 'admitted-work',
                    ...(run.executionInputEnvelope === null ? {} : { definitionEnvelope: run.executionInputEnvelope }),
                });
            }
        }
    }
    const candidateAccountIds = [...new Set(presetAcquisitionCandidates.map(candidate => candidate.runAccountId))];
    const admissions = candidateAccountIds.length > 0
        ? await resolveMachineTargetAdmissionsInTx(tx, candidateAccountIds.map(actorAccountId => ({
            actorAccountId, machineId: request.controller.machineId, requiredRole: 'manage', requireOnline: false,
        })))
        : [];
    const allowed = new Set(admissions.flatMap(admission =>
        admission.kind === 'admitted' && admission.installationId === request.controller.installationId ? [admission.actorAccountId] : []));
    const presetAcquisitions = presetAcquisitionCandidates.filter(candidate => allowed.has(candidate.runAccountId))
        .map(candidate => ManagedPresetAcquisitionWakeV1Schema.parse(candidate));
    return {
        targets,
        ...(presetAcquisitions.length > 0 ? { presetAcquisitions } : {}),
    };
}
