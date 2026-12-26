import { classifyManagedMachineAllocationV1, isManagedHomeOwnedControlV1, readManagedBootstrapRetryRefusalV1, type ManagedMachineReadSnapshotV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import type { ProviderObservationV1 } from '@happier-dev/protocol/machines/managed/managedResourceDependencyV1';
import { resolveManagedConfigurationCost } from '@happier-dev/protocol/machines/managed/managedConfigurationV1';
import { resolveProviderDeletionNoticeV1, type RetentionCapabilitiesV1 } from '@happier-dev/protocol/machines/managed/providerFactsV1';
import { t } from '@/text';
import { describeManagedLifecycleState, type ManagedLifecycleState } from './managedLifecyclePresentation';
import type { ActionOperationProjection } from '@/sync/domains/actionOperations/actionOperationSelectors';
import { canStartAsleepManagedMachine, type ManagedAsleepWake } from '@/sync/domains/pending/managedWakeProjection';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { doesManagingComputerFinishDeleteV1, isManagedMachineDeleteUnstartedV1, resolveMachineWakeNativeIntentV1, resolveManagedMachinePendingPowerIntentV1 } from '@happier-dev/protocol/machines/managed/resolveMachineRetentionPolicyV1';
import { resolveSystemTaskFailureMessage } from '@/components/systemTasks/resolveSystemTaskFailureMessage';
import { describeManagedAcquisitionRefusal } from '@/sync/ops/actions/managedAcquisitionFailureCopy';
import { resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { isManagedInstallNotedOnConnectedGuest, isManagedMachineBootstrapIncomplete, isManagedMachineRetentionWaitOperation, managedMachineOperationMatchesResource, readManagedInstallationPromptSnapshot } from '@/sync/domains/actionOperations/managedMachineOperation';
import { readManagedMachineIncludedHours } from '@/sync/ops/machines/managedMachineReadBasis';
import { MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1, MANAGED_DELETE_ACTION_ID_V1, MANAGED_POWER_SET_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { managedMachineSandboxController } from './hostMachineSandboxes';
import { describeManagedProvisionerKind, readManagedProvisionerDescriptor } from './managedProvisionerKind';
import { isManagedMachineResourceAbsent } from './managedMachineResource';
export { isManagedMachineResourceAbsent } from './managedMachineResource';

export function canPresentManagedMachineControl(
    accountId: string | undefined,
    machine: Pick<ManagedMachineReadSnapshotV1, 'custodianAccountId'>,
    controller: Readonly<{ access?: Readonly<{ role: string; accessState: string }> }> | null,
): boolean {
    return accountId === machine.custodianAccountId
        || (controller?.access?.role === 'manage' && controller.access.accessState === 'ready');
}

/**
 * Whoever may use a computer its owner lets messages start can press Start as well; the Home decides the same. One
 * nobody but the owner's own App could start (no computer manages it, the Home doesn't either) offers them none, and
 * neither does one that a Team preset made for somebody else.
 */
export function canStartManagedMachine(
    accountId: string | undefined,
    machine: Pick<ManagedMachineReadSnapshotV1, 'custodianAccountId' | 'enrollmentAccountId' | 'guestActivityRole' | 'wakeOnAcceptedMessage' | 'desired' | 'controller' | 'homePower' | 'homeStop'>,
    controller: Parameters<typeof canPresentManagedMachineControl>[2],
): boolean {
    return canPresentManagedMachineControl(accountId, machine, controller)
        || (machine.guestActivityRole !== undefined && machine.wakeOnAcceptedMessage && machine.desired !== 'delete'
            && [undefined, machine.custodianAccountId, accountId].includes(machine.enrollmentAccountId)
            && Boolean(machine.controller || machine.homePower || machine.homeStop));
}

const BOOTSTRAP_FAILURE_PREFIX = 'bootstrap.';

/** A creation's failure code in the app's words. A Home with no CLI to install reads as it does on Add machine. */
export function describeManagedCreationFailureCode(
    error: Pick<Parameters<typeof resolveSystemTaskFailureMessage>[0], 'code' | 'details'>,
): string | undefined {
    if (error.code === 'dedicated_identity_unsupported') return t('managedMachines.creation.serverImageUnsupported');
    if (error.code === 'machine_registration_unconfirmed') return t('managedMachines.creation.registrationUnconfirmed');
    if (error.code === 'guest_payload_missing') return t('managedMachines.creation.homeFilesMissing');
    if (error.code === 'plan_changed') return t('managedMachines.creation.setupChanged');
    if (error.code === 'resource_absent_under_current_key') return t('managedMachines.creation.absentUnderCurrentKey', {});
    if (error.code === 'resource_absent') return t('managedPower.resourceAbsent');
    if (error.code === 'earlier_creation_not_ended') return t('managedMachines.creation.earlierNotEnded');
    if (error.code === 'daemon_not_running') return t('machineDetailPage.recovery.daemonDown');
    if (error.code === 'computer_still_being_made') return t('managedMachines.creation.stillBeingMade');
    return resolveSystemTaskFailureMessage(error);
}

/**
 * The short cause the page says for a failed install, in the app's words.
 * Bootstrap retains the producer's code on the Machine even when the operation cannot be read.
 */
export function describeManagedInstallationFailure(
    error: ActionOperationProjection['snapshot']['error'],
    progress: ActionOperationProjection['snapshot']['progress'],
    observation?: Pick<ProviderObservationV1, 'reason'>,
): string | null {
    const reason = observation?.reason;
    if (observation && !reason?.startsWith(BOOTSTRAP_FAILURE_PREFIX)) {
        return resolveSystemTaskFailureMessage({ code: reason }) ?? null;
    }

    const observedCode = reason?.slice(BOOTSTRAP_FAILURE_PREFIX.length);
    // Refusals outside the typed controller codes can arrive as action_failed with the cause as the message.
    const operationCode = error?.errorCode === 'action_failed' ? error.error : error?.errorCode;
    const cause = error?.failureCause;
    const receipt = observedCode === undefined || observedCode === operationCode
        || cause && 'errorCode' in cause && observedCode === cause.errorCode ? error : undefined;
    const errorCode = observedCode ?? receipt?.errorCode;
    if (errorCode === undefined) return null;

    const details = receipt?.details;
    const request = details && 'kind' in details && details.kind === 'managedControllerRequest' ? details : undefined;
    if (errorCode === 'database_connection_unavailable' || errorCode === 'database_transaction_conflict_exhausted'
        || errorCode === 'database_transaction_timeout'
        || request?.category === 'status' && (request.status ?? 0) >= 500) {
        return t('managedMachines.creation.homeRequestFailed');
    }
    if (errorCode === 'provider_unavailable' && receipt && progress?.kind === 'phase'
        && progress.phase === 'ssh.auth.wait') return t('managedMachines.creation.enrollmentUnavailable');
    if (errorCode === 'auth_request_expired') return t('machineSignIn.expired');
    // The raw installer message stays behind Details.
    const code = observedCode ?? operationCode;
    return resolveActionExecutionFailureMessage({ ok: false, errorCode, details, failureCause: receipt?.failureCause },
        (code && describeManagedAcquisitionRefusal(code)) ?? describeManagedCreationFailureCode({ code, details }) ?? '') || null;
}

/** Setup is observed on the admitted row; Join alone cannot complete this stage. */
export function managedCreationSetup(machine: ManagedMachineReadSnapshotV1, operation?: ActionOperationProjection | null) {
    const setup = machine.machineSetup;
    if (!setup || !machine.enrolledMachineId) return null;
    const canRecover = machine.creationState === 'active' && machine.allocation === 'bound'
        && Boolean(machine.resource) && !machine.cleanup && machine.archivedAt === undefined && machine.desired !== 'delete';
    const controllerOperation = operation?.snapshot;
    const activeCreation = controllerOperation
        && (controllerOperation.actionId === 'machines.managed.acquire' || controllerOperation.actionId === 'machines.managed.bootstrap.retry')
        && (controllerOperation.state === 'accepted' || controllerOperation.state === 'running')
        && !operation?.isUnavailableProjection
        && !(controllerOperation.progress?.kind === 'phase' && controllerOperation.progress.phase === 'machineSetup');
    // Machine details can finish interrupted creation through the guest's own Setup action, which plans,
    // reviews and signs on the current installation; the Controller's own continuation stays refused after a replacement.
    // The guest's existing Setup report admits the operation on the retained row before its effects.
    const retryPending = operation !== undefined && setup.state === 'pending' && !setup.operation && !activeCreation;
    const recoveryActions: readonly ('retrySetup' | 'continueWithoutSetup' | 'delete')[] = !canRecover ? []
        : setup.state === 'failed' ? ['retrySetup', 'continueWithoutSetup', 'delete'] : retryPending ? ['retrySetup'] : [];
    return { ...setup, recoveryActions };
}

/**
 * The one step a stopped Setup leads with. Setup runs on the machine itself, so it can only be retried where the machine
 * answers; until then finishing its installation is the only thing that helps. `null`: Setup isn't waiting.
 */
export function resolveManagedSetupMainStep(setup: ReturnType<typeof managedCreationSetup>,
    installation: Readonly<{ canRetry: boolean; guestOnline: boolean | undefined }>): 'setup' | 'installation' | null {
    if (!setup?.recoveryActions.includes('retrySetup')) return null;
    return installation.canRetry && installation.guestOnline !== true ? 'installation' : 'setup';
}

/** What the page knows beside the row: the controller's name and presence, and the provider's display name. */
export type ManagedCreationContext = Readonly<{
    controller?: Readonly<{ name: string; online: boolean }>;
    enrolledMachine?: Readonly<{ machineId: string; installationId: string; online: boolean; serviceManaged: boolean; activeAt?: number }>;
    provider?: string;
    providerAvailable?: boolean;
    operation?: ActionOperationProjection | null;
    /** The controller has a newer guest payload than the enrolled guest reports. */
    guestPayloadStale?: boolean;
    /** Canonical presence supplied by the enrolled Machine page; null is unanswered. */
    guestOnline?: boolean | null;
    /** What starts this machine again once asleep (the wake owner's answer), said on its state row. */
    asleepWake?: ManagedAsleepWake;
    /** A Start is already waiting for the person (`useOpenManagedMachineStartApprovalId`): asleep says so, never asks again. */
    startWaiting?: boolean;
}>;

/** Compare the two identities already published by the controller and enrolled guest. */
export function isManagedGuestPayloadStale(input: Readonly<{ installedVersion?: string | null; payloadVersion?: string | null }>): boolean {
    const installed = typeof input.installedVersion === 'string' ? input.installedVersion.trim() : '';
    const payload = typeof input.payloadVersion === 'string' ? input.payloadVersion.trim() : '';
    return Boolean(installed && payload && installed !== payload);
}

/** A request canceled before any resource was bound never made anything: it did not end, it never began. */
export function isManagedCreationCanceledBeforeMade(machine: Pick<ManagedMachineReadSnapshotV1, 'allocation' | 'creationState' | 'resource'>): boolean {
    return machine.allocation === 'confirmed-absent' && managedConfirmedAbsenceState(machine).kind === 'creationCanceled';
}

/** A machine whose key Happier no longer has can only be ended at its provider, so this names both once they are known. */
export function describeManagedComputerKeyUnavailable(machine: Partial<Pick<ManagedMachineReadSnapshotV1, 'launch'>>, provider: string | undefined): string {
    return machine.launch && provider ? t('managedMachines.creation.computerKeyUnavailableNamed', { name: machine.launch.name, provider })
        : t('managedMachines.creation.computerKeyUnavailable');
}

/** Refusals that stay until the person acts. In the first two their provider account can be connected again. */
const UNENDED_REASONS = new Set(['credential_unavailable', 'connected_service_credential_reconnect_required', 'computer_key_unavailable', 'computer_unreadable',
    'automation_resource_consent_required', 'automation_rearm_required', 'resource_absent_under_current_key']);

/** A machine the Home could not turn off or delete may still cost money, and says what ends that. Undefined for a passing fault. */
function describeUnendedManagedMachine(machine: Partial<Pick<ManagedMachineReadSnapshotV1, 'launch'>>, code: string | undefined, provider: string | undefined): string | undefined {
    if (code === undefined || !UNENDED_REASONS.has(code)) return undefined;
    if (code === 'resource_absent_under_current_key') return t('managedMachines.creation.absentUnderCurrentKey', { provider });
    return machine.launch && provider ? t('managedMachines.creation.unendedNamed', { name: machine.launch.name, provider,
        reconnect: code === 'credential_unavailable' || code === 'connected_service_credential_reconnect_required' })
        : describeManagedAcquisitionRefusal(code) ?? t('managedMachines.creation.computerKeyUnavailable');
}

/** Why the Home could not start this machine, or never got it ready: in the app's words, never as a code. */
function managedStartRefusal(machine: Partial<Pick<ManagedMachineReadSnapshotV1, 'startRefusal' | 'homeCreation' | 'enrolledMachineId' | 'launch'>>, provider?: string): string | undefined {
    // A machine that joined may have worked since; how its creation went says nothing about why it is off now.
    const code = machine.startRefusal ?? (machine.enrolledMachineId ? undefined : machine.homeCreation?.errorCode);
    if (code === 'computer_key_unavailable') return describeManagedComputerKeyUnavailable(machine, provider);
    return code === undefined ? undefined : describeManagedAcquisitionRefusal(code) ?? describeManagedCreationFailureCode({ code })
        ?? t('managedMachines.creation.startFailed', { name: machine.launch?.name ?? t('common.machine') });
}

/** Confirmed absence keeps the distinction between a retained native identity and a never-bound creation. */
export function managedConfirmedAbsenceState(machine: Pick<ManagedMachineReadSnapshotV1, 'resource'>
    & Partial<Pick<ManagedMachineReadSnapshotV1, 'creationState' | 'enrolledMachineId' | 'desired' | 'observation' | 'startRefusal' | 'homeCreation' | 'launch'>>): ManagedLifecycleState {
    const refusal = managedStartRefusal(machine);
    // A preset's machine never carries its native identity: that it joined, or that its Delete saw it gone, says it was made.
    const deletedAt = machine.creationState !== 'canceled' && machine.desired === 'delete' && machine.observation?.availability === 'absent'
        ? machine.observation.observedAt : undefined;
    return machine.resource || machine.enrolledMachineId || deletedAt !== undefined
        ? { kind: 'absent', ...(deletedAt === undefined ? {} : { deletedAt }) } : machine.creationState === 'canceled'
            ? { kind: 'creationCanceled', ...(refusal ? { refusal } : {}) } : { kind: 'notCreated', ...(refusal ? { refusal } : {}) };
}

function managedBilling(machine: ManagedMachineReadSnapshotV1) {
    return machine.reviewedFacts?.billing ?? (machine.launch ? readManagedProvisionerDescriptor(machine.launch.provider)?.billing : undefined);
}

/**
 * Its provider answered that it doesn't have it, and nothing confirmed its end. With another account's key it says so of
 * a computer that still runs and costs money, so this is no end. On the person's own computer there is no other account.
 */
export function isManagedMachineNotFound(machine: ManagedMachineReadSnapshotV1): boolean {
    return machine.allocation !== 'confirmed-absent' && isManagedMachineResourceAbsent(machine) && managedBilling(machine)?.location !== 'local';
}

/** A computer that runs in a cloud: the plan's included hours pay for it, or its provider bills an account. */
export function isManagedCloudComputer(machine: ManagedMachineReadSnapshotV1): boolean {
    if (readManagedMachineIncludedHours(machine)) return true;
    return managedBilling(machine)?.location === 'cloud';
}

/**
 * The row keeps saying that a Delete is pending when its controller gave up on it: only the machine's last operation says
 * that nothing deletes it anymore. A later check that settled leaves the same machine unconfirmed.
 */
function managedDeletionStopped(machine: ManagedMachineReadSnapshotV1, context: ManagedCreationContext): ManagedLifecycleState | null {
    const operation = context.operation?.observation === 'available' && !context.operation.isUnavailableProjection
        ? context.operation.snapshot : undefined;
    if (machine.desired !== 'delete' || machine.cleanup?.disposition !== 'pending' || !operation || operation.state === 'accepted' || operation.state === 'running') return null;
    const failed = operation.actionId === MANAGED_DELETE_ACTION_ID_V1 && operation.state !== 'succeeded';
    if (!failed && !(operation.actionId === 'machines.managed.inspect' && machine.cleanup.reason === 'native_effect_unknown')) return null;
    const reason = failed ? describeManagedInstallationFailure(operation.error, operation.progress) : null;
    return { kind: 'cleanupPending', cost: resolveManagedConfigurationCost({ ...machine.reviewedFacts, provider: context.provider ?? null }),
        ...(failed ? { failedName: machine.launch?.name ?? t('common.machine') } : {}), ...(reason ? { reason } : {}) };
}

function isManagedDeleteRunning({ operation }: ManagedCreationContext): boolean {
    return operation?.observation === 'available' && operation.snapshot.actionId === MANAGED_DELETE_ACTION_ID_V1
        && (operation.snapshot.state === 'accepted' || operation.snapshot.state === 'running');
}

/** Allocation/enrollment facts are independent from the install task's observed stages. */
export function managedCreationState(machine: ManagedMachineReadSnapshotV1, context: ManagedCreationContext = {}): ManagedLifecycleState {
    const name = machine.launch?.name ?? t('common.machine');
    if (machine.allocation === 'confirmed-absent') {
        const ended = managedConfirmedAbsenceState(machine);
        return ended.kind === 'absent' && machine.desired !== 'delete' && !machine.workspaceAttachment && isManagedCloudComputer(machine)
            ? { ...ended, deletable: true } : ended;
    }
    // The Home pays for the computer it provides and removes it by itself; the person only needs to know why.
    if (readManagedMachineIncludedHours(machine) && machine.creationState === 'canceled' && machine.cleanup?.disposition === 'pending') {
        const refusal = managedStartRefusal(machine);
        return { kind: 'deleting', ...(refusal ? { refusal } : {}) };
    }
    const stopped = managedDeletionStopped(machine, context);
    if (stopped) return stopped;
    if (machine.cleanup) return machine.creationState === 'canceled' && machine.cleanup.disposition === 'pending'
        ? { kind: 'creationCanceledCleanup', cost: resolveManagedConfigurationCost({ ...machine.reviewedFacts, provider: context.provider ?? null }) }
        : machine.cleanup.disposition === 'pending' ? { kind: 'deleting',
            // Recorded, but nobody asked the provider yet, and no request that would do it is known to run. The Home deletes its own.
            ...(isManagedMachineDeleteUnstartedV1(machine) && !isManagedHomeOwnedControlV1(machine, MANAGED_DELETE_ACTION_ID_V1, {}) && !isManagedDeleteRunning(context)
                ? { notStarted: doesManagingComputerFinishDeleteV1(machine) ? 'manager' as const : 'person' as const } : {}) }
        : machine.cleanup.reason === 'manual_responsibility' ? { kind: 'cleanupManual', ...(context.provider ? { provider: context.provider } : {}) }
            : machine.cleanup.reason === 'computer_key_unavailable' ? { kind: 'cleanupUnknown', keyUnavailable: describeManagedComputerKeyUnavailable(machine, context.provider) }
            : machine.cleanup.reason === 'connected_service_credential_reconnect_required' ? { kind: 'cleanupUnknown', keyUnavailable: t('managedMachines.creation.signInEnded') }
            : machine.cleanup.reason === 'resource_absent_under_current_key' ? { kind: 'cleanupUnknown', keyMayHaveChanged: true }
            : { kind: 'cleanupUnknown', keyUnavailable: describeUnendedManagedMachine(machine, machine.cleanup.reason, context.provider) };
    if (machine.allocation === 'may-exist') {
        const operation = currentManagedCreationOperation(machine, context.operation, context);
        const acquire = operation?.observation === 'available' && !operation.isUnavailableProjection
            ? operation.snapshot : undefined;
        return classifyManagedMachineAllocationV1(machine, acquire) === 'creating'
            ? { kind: 'creating', name } : { kind: 'mayExist', name };
    }
    const operation = currentManagedCreationOperation(machine, context.operation, context);
    const observedOperation = operation?.observation === 'available' && !operation.isUnavailableProjection ? operation.snapshot : null;
    const credentialRefused = observedOperation?.state === 'failed' && observedOperation.error?.errorCode === 'credential_unavailable';
    if (machine.observation?.availability === 'unavailable'
        && !isManagedInstallNotedOnConnectedGuest(machine, context.enrolledMachine?.online)) {
        // Bootstrap retains its typed failure on the resource when operation history is unavailable.
        // A newer native read failure still owns the unavailable state.
        if (isManagedMachineBootstrapIncomplete(machine)) {
            if (context.providerAvailable === false) return { kind: 'providerRemoved', provider: context.provider ?? t('common.machine') };
            if (credentialRefused || !observedOperation && 'reason' in machine.observation
                && machine.observation.reason === 'bootstrap.credential_unavailable') {
                return { kind: 'credentialRefused' };
            }
        }
        return { kind: 'observationUnavailable' };
    }
    if (isManagedMachineNotFound(machine)) {
        const provider = context.provider ?? (machine.launch ? describeManagedProvisionerKind(machine.launch.provider)?.provider : undefined);
        return { kind: 'notFound', ...(provider ? { provider } : {}) };
    }
    if (isManagedMachineResourceAbsent(machine)) return { kind: 'absent' };
    if (machine.observation?.storage === 'lost') return { kind: 'volumeLost' };
    if (context.providerAvailable === false) return { kind: 'providerRemoved', provider: context.provider ?? t('common.machine') };
    if (credentialRefused) return { kind: 'credentialRefused' };
    if (observedOperation?.state === 'running') {
        switch (observedOperation.progress?.kind === 'phase' ? observedOperation.progress.phase : undefined) {
            case 'managed.intent.busy': return { kind: 'busy' };
            case 'managed.intent.activity-unknown': return { kind: 'activityUnknown' };
            case 'managed.intent.draining': return { kind: 'draining' };
        }
    }
    if (machine.submittedNativeEffect?.intent === 'delete') return { kind: 'cleanupPending',
        cost: resolveManagedConfigurationCost({ ...machine.reviewedFacts, provider: context.provider ?? null }) };
    // On a machine that is on, the refusal is of its stop. The Home goes on trying meanwhile.
    const stopRefusal = machine.observation?.power === 'running' && machine.desired !== 'delete'
        ? describeUnendedManagedMachine(machine, machine.startRefusal, context.provider) : undefined;
    if (stopRefusal) return { kind: 'stopRefused', cause: stopRefusal };
    const pendingIntent = resolveManagedMachinePendingPowerIntentV1(machine);
    if (pendingIntent === 'stop') return { kind: 'stopPending' };
    if (pendingIntent) {
        return { kind: 'powerPending', name, state: t(`managedMachines.actions.${pendingIntent}`) };
    }
    // Nothing was created here, so its state is only its power; a stopped one keeps its Start below.
    if (machine.workspaceAttachment && machine.observation?.availability === 'present' && machine.observation.power !== 'stopped') {
        return { kind: 'resourceReady', observedPower: machine.observation.power ?? 'unknown' };
    }
    if (machine.observation?.power === 'stopped') {
        // The Home keeps the files of a machine it will delete until that date, whatever its last read said about storage,
        // and starts it before a provider would delete them earlier.
        const deleteAt = machine.hostedLifecycle?.deleteAt ?? undefined;
        const refusal = machine.desired === 'stop' ? managedStartRefusal(machine, context.provider) : undefined;
        const diskDeletionAt = deleteAt !== undefined ? undefined : resolveProviderDeletionNoticeV1({
            observation: 'deletionNotices' in machine.observation
                ? { deletionNotices: machine.observation.deletionNotices }
                : undefined,
            retentionCapabilities: machine.reviewedFacts?.retentionCapabilities,
        })?.at;
        return machine.observation.storage === 'retained' || deleteAt !== undefined
            ? { kind: 'stoppedStorage', ...(context.asleepWake ? { wake: context.asleepWake } : {}),
                ...(context.startWaiting ? { startWaiting: true } : {}),
                ...(refusal ? { refusal } : {}),
                ...(diskDeletionAt === undefined ? {} : { diskDeletionAt }),
                ...(deleteAt === undefined ? {} : { deleteAt }) } : { kind: 'storageUnknown' };
    }
    if (machine.allocation !== 'unsubmitted') return { kind: 'resourceReady', ...(managedMachineSandboxController(machine) ? { sandbox: true as const } : {}) };
    // Provider calls run where the account lives: an offline controller is what nothing waits on but the user.
    return context.controller && !context.controller.online && context.provider
        ? { kind: 'controllerWaiting', name, controller: context.controller.name, provider: context.provider }
        : { kind: 'creationWaiting', name };
}

export function describeManagedCreation(machine: ManagedMachineReadSnapshotV1, context?: ManagedCreationContext) {
    return describeManagedLifecycleState(managedCreationState(machine, context));
}

/**
 * Whether a created machine belongs in the Machines list's Archive group: archived by the person, or ended in the
 * lifecycle owner's words (gone, never made, canceled before anything was made); plan 52: ended rows leave the
 * active list. A list disposition only; it writes nothing, and a row whose cleanup is still open stays live.
 */
export function isManagedMachineListArchived(machine: ManagedMachineReadSnapshotV1): boolean {
    if (machine.archivedAt !== undefined) return true;
    const kind = managedCreationState(machine).kind;
    return kind === 'absent' || kind === 'notCreated' || kind === 'creationCanceled';
}

/** Enrollment is historical; the ordinary detail exists only after the canonical Machine projection arrives. */
export function managedMachineEnrolledDetailId(machine: ManagedMachineReadSnapshotV1, enrolledMachinePresent: boolean): string | undefined {
    return enrolledMachinePresent && machine.archivedAt === undefined && !isManagedMachineResourceAbsent(machine) ? machine.enrolledMachineId : undefined;
}

/**
 * Enrolled healthy or stopped resources use the observation row instead of repeating their state: the page header's
 * presence line already says Stopped or Asleep in the Machines rail's word (`managedMachineHeaderPresence`).
 */
export function isManagedCreationStateRowVisible(machine: Pick<ManagedMachineReadSnapshotV1, 'enrolledMachineId'>, state: ManagedLifecycleState,
    options?: Readonly<{ offersStart?: boolean }>): boolean {
    // The header says "Asleep" for a joined machine; the row carries Start or its known deletion date.
    // So does one whose wake waits for its offline controller: nothing else on the page says why it can't start.
    // A Start already waiting for the person is said here with its Review: it is what will wake the machine.
    if (state.kind === 'stoppedStorage' && (state.refusal !== undefined || state.diskDeletionAt !== undefined || state.deleteAt !== undefined || options?.offersStart === true || state.startWaiting === true
        || state.wake?.kind === 'waitsForController' || !canStartAsleepManagedMachine(state.wake))) return true;
    return !machine.enrolledMachineId || state.kind !== 'resourceReady' && state.kind !== 'stoppedStorage'
        && state.kind !== 'powerPending' && state.kind !== 'stopPending';
}

/** Its Delete is still to be done. One that couldn't be done says so (`unavailable`), and its person may start it again. */
export function isManagedMachineBeingDeleted(machine: Pick<ManagedMachineReadSnapshotV1, 'desired' | 'cleanup'>): boolean {
    return machine.desired === 'delete' && machine.cleanup?.disposition === 'pending';
}

/**
 * The power actions a created machine's receipt offers: the one its observed power allows, never Start beside Stop.
 * Power that is unknown, unreported or not yet observed offers none; the state row's Check now reads it first, and
 * settlement stays the power owner's (POWER-UNKNOWN). A submitted wake that has not reached native power yet
 * is withdrawn by Stop alone. Running offers its parking verbs (Stop, or Suspend where declared). One that is being
 * deleted offers none.
 */
export function managedReceiptPowerIntents(machine: Pick<ManagedMachineReadSnapshotV1, 'observation' | 'desired' | 'cleanup' | 'enrolledMachineId' | 'submittedNativeEffect'>,
    supportedIntents: RetentionCapabilitiesV1['supportedIntents'],
    enrolledMachine?: Readonly<{ machineId: string; online: boolean }>): ('start' | 'stop' | 'suspend' | 'resume')[] {
    if (isManagedMachineBeingDeleted(machine)) return [];
    // Presence can outlive a native Stop. Use it only while native power is unanswered.
    const observedPower = machine.observation?.power;
    const power = observedPower && observedPower !== 'unknown' ? observedPower
        : enrolledMachine?.machineId === machine.enrolledMachineId && enrolledMachine?.online ? 'running' : observedPower;
    if (power !== 'running' && power !== 'stopped' && power !== 'suspended') return [];
    const declared = supportedIntents.filter((intent): intent is 'start' | 'stop' | 'suspend' | 'resume' =>
        intent === 'start' || intent === 'stop' || intent === 'suspend' || intent === 'resume');
    if (power === 'running') return declared.filter(intent => intent === 'stop' || intent === 'suspend');
    const pendingIntent = resolveManagedMachinePendingPowerIntentV1(machine);
    const wakePending = pendingIntent === 'start' || pendingIntent === 'resume';
    if (wakePending) return declared.filter(intent => intent === 'stop');
    const wake = resolveMachineWakeNativeIntentV1(power, supportedIntents);
    return wake ? [wake] : [];
}

/** Retained resources whose installation is incomplete remain recoverable when controller history is lost. */
export type ManagedInstallationRecoveryKind = 'retryInstallation' | 'update' | 'restartDaemon';
type InstallationRecoveryContext = Pick<ManagedCreationContext, 'providerAvailable' | 'enrolledMachine' | 'guestPayloadStale' | 'guestOnline'>;

export function resolveManagedInstallationRecovery(machine: ManagedMachineReadSnapshotV1, operation?: ActionOperationProjection | null,
    context: InstallationRecoveryContext = {}): ManagedInstallationRecoveryKind | null {
    // Nothing of Happier's is ever installed as a machine there; on a computer the Home provides, the Home installs it.
    if (machine.workspaceAttachment || !machine.enrolledMachineId && readManagedMachineIncludedHours(machine) || readManagedBootstrapRetryRefusalV1(machine.observation)) return null;
    const lifecycle = managedCreationState(machine, { ...context, operation });
    if (context.providerAvailable === false || machine.creationState !== 'active' || machine.archivedAt !== undefined || machine.desired === 'delete'
        || machine.allocation !== 'bound' || machine.cleanup
        || lifecycle.kind === 'cleanupPending' || lifecycle.kind === 'absent' || lifecycle.kind === 'notFound' || lifecycle.kind === 'volumeLost'
        || lifecycle.kind === 'credentialRefused') return null;
    const guestOnline = context.guestOnline ?? context.enrolledMachine?.online;
    const recovery: ManagedInstallationRecoveryKind | null = !machine.enrolledMachineId || isManagedMachineBootstrapIncomplete(machine)
        ? 'retryInstallation' : guestOnline === false && machine.observation?.power === 'running' && (lifecycle.kind === 'resourceReady' || lifecycle.kind === 'stopRefused')
            // The Broker of a computer with included hours only turns it on and off.
            ? machine.homeStop ? null : 'restartDaemon' : context.guestPayloadStale === true ? 'update' : null;
    // The Home keeps the provider's own record of a computer it runs: it installs there itself, and only starts Happier again when asked.
    // On an encrypted Account's computer it doesn't: its key there is only for turning it on and off.
    if (!machine.resource && !(machine.homePower === true && recovery === 'restartDaemon' && machine.preset?.contentEncryptionMode !== 'e2ee')) return null;
    if (!operation) return recovery;
    operation = currentManagedCreationOperation(machine, operation, context);
    if (!operation) return null;
    const snapshot = operation.snapshot;
    if (snapshot.error?.errorCode === 'credential_unavailable') return null;
    // A newer inspect or power receipt must not hide an unfinished installation.
    if (snapshot.actionId !== 'machines.managed.acquire'
        && snapshot.actionId !== 'machines.managed.bootstrap.retry') return recovery;
    if (operation.observation !== 'available' || operation.isUnavailableProjection
        || snapshot.domainRef?.kind !== 'managedMachine' || snapshot.domainRef.id !== machine.id) return null;
    // A failed install of this resource is retried even once it enrolled (a boot step after enrollment can fail).
    if (snapshot.state === 'failed') return recovery ?? 'retryInstallation';
    return snapshot.state === 'succeeded' && (context.guestPayloadStale === true || recovery === 'restartDaemon') ? recovery : null;
}

export function canRetryManagedInstallation(machine: ManagedMachineReadSnapshotV1, operation?: ActionOperationProjection | null,
    context: InstallationRecoveryContext = {}): boolean {
    return resolveManagedInstallationRecovery(machine, operation, context) !== null;
}

/** The UI retry, Machine recovery and Updates surfaces share the retained revision operand. */
export function buildManagedInstallationRetryInput(machine: Pick<ManagedMachineReadSnapshotV1, 'homeId' | 'id' | 'intentRevision'>,
    options: Readonly<{ signInAgain?: true }> = {}) {
    return { homeId: machine.homeId, managedId: machine.id, expectedIntentRevision: machine.intentRevision, ...options };
}

/** What the recovery's press asks for. The Home brings Happier back on a computer it runs with its own Start; it was never prepared by a device. */
export function resolveManagedRecoveryAction(machine: Pick<ManagedMachineReadSnapshotV1, 'homeId' | 'id' | 'intentRevision' | 'homePower'>, kind: ManagedInstallationRecoveryKind) {
    return kind === 'restartDaemon' && machine.homePower
        ? { actionId: MANAGED_POWER_SET_ACTION_ID_V1, input: { homeId: machine.homeId, managedId: machine.id, intent: 'start', when: 'now',
            expectedRevision: machine.intentRevision } } as const
        : { actionId: MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1, input: buildManagedInstallationRetryInput(machine) } as const;
}

/**
 * "Setup interrupted" (58b L4): the provider made the resource, it never joined, and nothing is installing it now.
 * Recorded facts only, for a creation with no operation to report (the app did the work and was closed, or its
 * history is gone): leaving the app is never read as a pause, and an observed failure stays "install failed".
 * Continue setup acts on this same resource, which `canRetryManagedInstallation` already admits.
 */
export function isManagedCreationInterrupted(machine: ManagedMachineReadSnapshotV1): boolean {
    return !machine.enrolledMachineId && canRetryManagedInstallation(machine);
}

export type ManagedCreationStage = Readonly<{
    id: 'create' | 'install' | 'join';
    state: 'done' | 'running' | 'upcoming';
    /** What the row cannot confirm once nothing runs it: an unrecorded install, or a join that never came. */
    note?: 'notConfirmed' | 'notJoined';
}>;

/**
 * Create, Install and Join from the row's recorded facts (58B-U1): a bound resource is created,
 * `bootstrapInstalled` (or a join) proves the install, `enrolledMachineId` the join. A step is current
 * only while this device runs the recipe; otherwise a missing fact stays unknown, never guessed.
 */
export function managedCreationStages(
    machine: Pick<ManagedMachineReadSnapshotV1, 'allocation' | 'resource' | 'bootstrapInstalled' | 'enrolledMachineId'> | undefined,
    running: boolean,
): readonly ManagedCreationStage[] {
    const created = machine?.allocation === 'bound' && Boolean(machine.resource);
    const joined = Boolean(machine?.enrolledMachineId);
    const installed = joined || machine?.bootstrapInstalled === true;
    return [
        { id: 'create', state: created ? 'done' : running ? 'running' : 'upcoming' },
        installed ? { id: 'install', state: 'done' } : !created ? { id: 'install', state: 'upcoming' }
            : running ? { id: 'install', state: 'running' } : { id: 'install', state: 'upcoming', note: 'notConfirmed' },
        joined ? { id: 'join', state: 'done' } : !installed ? { id: 'join', state: 'upcoming' }
            : running ? { id: 'join', state: 'running' } : { id: 'join', state: 'upcoming', note: 'notJoined' },
    ];
}

/** A replaced resource or installation cannot borrow a previous operation's observations. */
export function currentManagedCreationOperation(machine: ManagedMachineReadSnapshotV1, operation?: ActionOperationProjection | null,
    context: Pick<ManagedCreationContext, 'enrolledMachine'> = {}): ActionOperationProjection | null {
    if (!operation) return null;
    const snapshot = operation.snapshot;
    // Keep's idle wait is not an installation. Failed retention work still carries its diagnostic.
    if (snapshot.actionId === 'machines.managed.power.set' && snapshot.state === 'running'
        && snapshot.progress?.kind === 'phase' && snapshot.progress.phase === 'managed.intent.waiting-idle') return null;
    const failedIdleObservation = snapshot.state === 'failed' && isManagedMachineRetentionWaitOperation(snapshot)
        && ['managed_controller_request_failed', 'ECONNABORTED', 'admission_unavailable',
            'RPC_TRANSPORT_UNAVAILABLE', 'RPC_CLIENT_NOT_AVAILABLE',
            // The idle reconciler could not read the guest's activity, so nothing was stopped.
            'activity_unknown'].includes(snapshot.error?.errorCode ?? '');
    // Confirmed removal supersedes an earlier failed request on this resource.
    // A superseded operation can fail after Delete observed absence. Compare
    // request admission, not settlement. A passive idle failure is obsolete
    // even if it raced the absence report; later actionable requests still
    // need attention. Cancellation before submission confirms only that nothing
    // was made; the failed creation remains its diagnostic authority.
    if (machine.desired === 'delete' && machine.allocation === 'confirmed-absent'
        && snapshot.state === 'failed'
        && machine.observation?.availability === 'absent'
        && (snapshot.createdAt <= machine.observation.observedAt || failedIdleObservation)) return null;
    if (snapshot.domainRef?.kind === 'machineSetup') {
        const reference = snapshot.domainRef;
        const scopeMatches = snapshot.actionId === 'machines.setup.apply' && snapshot.scope.machineId === machine.enrolledMachineId
            || (snapshot.actionId === 'machines.managed.acquire' || snapshot.actionId === 'machines.managed.bootstrap.retry')
                && machine.controller !== undefined && snapshot.scope.machineId === machine.controller.machineId;
        return scopeMatches && reference.serverId === machine.homeId && reference.machineId === machine.enrolledMachineId
            && reference.managedId === machine.id && sameStrictJsonValue(reference.preset, machine.preset) ? operation : null;
    }
    if (!managedMachineOperationMatchesResource(machine, snapshot)) return null;
    // A power receipt can settle after a newer native observation. Its Cancelled
    // label belongs in Activity once this enrolled guest is observed running again.
    if (snapshot.actionId === 'machines.managed.power.set' && snapshot.state === 'cancelled'
        && operation.observation === 'available' && !operation.isUnavailableProjection
        && machine.enrolledMachineId && machine.observation?.availability === 'present'
        && machine.observation.power === 'running' && machine.observation.observedAt >= snapshot.createdAt
        && !resolveManagedMachinePendingPowerIntentV1(machine)) return null;
    const guest = context.enrolledMachine;
    const healthyEnrollment = !isManagedMachineBootstrapIncomplete(machine) && machine.creationState === 'active' && machine.allocation === 'bound' && !machine.cleanup
        && machine.archivedAt === undefined && machine.desired !== 'delete'
        && guest && guest.machineId === machine.enrolledMachineId && guest.installationId && guest.online && guest.serviceManaged;
    const failureDetails = snapshot.error?.details;
    const controllerRequest = failureDetails && 'kind' in failureDetails && failureDetails.kind === 'managedControllerRequest'
        ? failureDetails : undefined;
    const failedAcquireConfirmation = snapshot.state === 'failed' && snapshot.actionId === 'machines.managed.acquire'
        && snapshot.error?.errorCode === 'managed_controller_request_failed'
        && controllerRequest?.path === '/v1/machines/managed/controller/current';
    // A failed inactivity read never admitted Stop/Delete. A newer connection
    // from this enrolled service supersedes that observation on the creation
    // card; Activity retains the actual failure. Explicit or submitted power
    // effects, credential failures and unavailable history remain actionable.
    if (healthyEnrollment && !machine.submittedNativeEffect && (machine.desired === 'start' || machine.desired === 'resume')
        && machine.observation?.availability !== 'absent' && machine.observation?.availability !== 'unavailable'
        && machine.observation?.storage !== 'lost' && machine.observation?.power !== 'stopped' && machine.observation?.power !== 'suspended'
        && operation.observation === 'available' && !operation.isUnavailableProjection && failedIdleObservation
        && snapshot.settledAt !== undefined && guest.activeAt !== undefined && guest.activeAt > snapshot.settledAt) return null;
    // Acquire owns initial enrollment. Once its exact bound service is online,
    // that live fact supersedes only a late controller-current confirmation
    // failure; bootstrap retries and genuine setup failures remain actionable.
    if (healthyEnrollment && operation.observation === 'available' && !operation.isUnavailableProjection
        && failedAcquireConfirmation) return null;
    // Existing 0.3 installation operations stored this CLI activation refusal as
    // action_failed. The enrolled guest's current connection resolves only that
    // readiness failure; unrelated bootstrap/setup failures remain actionable.
    if (healthyEnrollment
        && operation.observation === 'available' && !operation.isUnavailableProjection && snapshot.state === 'failed'
        && (snapshot.actionId === 'machines.managed.acquire' || snapshot.actionId === 'machines.managed.bootstrap.retry')
        && snapshot.error?.errorCode === 'action_failed'
        && snapshot.error.error.startsWith('Background service install completed, but the expected background service did not become the active daemon for the selected Home within ')) return null;
    return operation;
}

/** The installer task's open sign-in consent, while its operation still runs; the add flow asks the same task kind the same way. */
export function readManagedInstallationPrompt(operation: ActionOperationProjection | null | undefined) {
    const snapshot = operation?.snapshot;
    if (!snapshot || operation.observation !== 'available' || operation.isUnavailableProjection) return null;
    return readManagedInstallationPromptSnapshot(snapshot);
}
