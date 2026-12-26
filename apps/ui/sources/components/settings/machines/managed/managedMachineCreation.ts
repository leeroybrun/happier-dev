import {
    ManagedAcquireInputV1Schema,
    ManagedMachineActionOutputSchemasV1,
    ManagedMachineBirthResultV1Schema,
    type ManagedAcceptedV1,
    type ManagedAcquireInputV1,
    type ManagedMachineActionIdV1,
    type ManagedMachineActionInputV1,
} from '@happier-dev/protocol/machines/managed/actionsV1';
import { isManagedMachineCreationEnded } from '@happier-dev/protocol/machines/managed/homeCreationV1';
import type { MachineReferenceCensusV1 } from '@happier-dev/protocol/machines/machineReferenceCensusV1';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { isActionOutcomeUnknownErrorCodeV1, projectActionFailureCauseV1, readActionErrorCodeV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { isManagedHomeOwnedControlV1, type ManagedMachineReadSnapshotV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { readManagedAcquireSessionStartV1, type ManagedAcquireStartV1 } from '@happier-dev/protocol/machines/managed/agentStartV1';
import type { SessionProjectFilesV1 } from '@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1';
import type { SessionAgentUpdateNoticeV1, SessionSpawnNewResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { ActionOperationGetV1ResponseSchema, type ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import { approveManagedMachineEnrollment } from '@happier-dev/protocol/machines/managed/installationResponse';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';

import {
    isDeferredManagedMachineAuthorPresetDraft,
    type ManagedMachineAcquisitionDraft,
    type ManagedMachineCreationIntent,
} from '@/sync/domains/state/newSessionManagedMachineDraft';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { readObservedMachineDaemonStateVersion } from '@/sync/domains/machines/resolveServerScopedMachines';
import { storage } from '@/sync/domains/state/storage';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { subscribeHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { createFrontDoorActionExecute, type FrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { openManagedMachineReadSnapshots, readManagedMachinePresetProjectFiles } from '@/sync/ops/machines/machinePresetCollectionClient';
import { classifyHomeActionOutcome } from '@/sync/ops/home/homeActionOutcome';
import { homeDomainFailureCode, homeDomainFailureFromActionFailure } from '@/sync/api/home/homeDomainActions';
import { randomUUID } from '@/platform/randomUUID';
import { awaitActionApprovalResult, createActionApprovalContinuation, type ActionApprovalRegistration } from '@/components/approvals/actionApprovalContinuation';
import type { ActionOperationObservation } from '@/sync/domains/actionOperations/actionOperationStore';
import { buildManagedInstallationRetryInput, canRetryManagedInstallation, managedCreationSetup } from '@/components/settings/machines/managed/managedCreationPresentation';
import { buildManagedMachineDeleteInput, isManagedMachineGone, qualifyManagedMachineDeleteReview, readManagedMachineDeleteRefusal, readManagedMachineDeleteSubject, sendAnsweredManagedMachineDelete } from '@/components/settings/machines/managed/managedMachineDeleteReview';
import { supportedMachineRetentionEffectsV1 } from '@happier-dev/protocol/machines/managed/resolveMachineRetentionPolicyV1';
import { readStartsWithoutAccountKey } from './cloudMachineDefaultAccess';
import { prepareMachineSetupPresetApplyInput } from './machineSetupApply';
import type { UiActionSentRequest } from '@/sync/api/externalActionAccountTransport';
import { managedMachineOperationMatchesResource, readManagedInstallationPromptSnapshot, readManagedMachineBootstrapObservation } from '@/sync/domains/actionOperations/managedMachineOperation';
import { answerManagedCreationEstablish, answerManagedCreationPrompt } from './managedCreationPrompt';
import { describeManagedActionFailureDiagnostic, describeManagedObservationDiagnostic } from './managedNativeFailurePresentation';

/** Asking again sends the Start as it first went out; what the person changed since stays a draft. */
type KeepsEdits = Readonly<{ keepsEdits?: true }>;

export type ManagedMachineCreationProgress =
    | Readonly<{ kind: 'idle' }>
    | Readonly<{ kind: 'approval' }>
    | Readonly<{ kind: 'session_starting';
        operationAddress: NonNullable<Extract<SessionSpawnNewResultV1, { type: 'pending' }>['operation']>;
        operation?: ActionOperationSnapshotV1; operationObservation?: ActionOperationObservation }>
    | KeepsEdits & Readonly<{ kind: 'acquiring'; /** The person cancelled; the work is being stopped where it runs. */ stopping?: true; /** Its Delete is confirmed and still runs. */ removing?: true; managedId?: string; operation?: ActionOperationSnapshotV1; operationObservation?: ActionOperationObservation;
        /** It waits for the person's sign-in, and this page's answer did not go through: refused, or held for their approval. */
        signInOpen?: Readonly<{ failure?: ActionExecuteFailure }> }>
    | Readonly<{ kind: 'enrollment_pending'; managedId: string;
        /** The computer signed in; it now sets itself up and installs the Agent. */ joined?: true }>
    | Readonly<{ kind: 'setup_pending'; managedId: string; machineId: string; state: 'pending' | 'running';
        machineSetup: NonNullable<ManagedMachineReadSnapshotV1['machineSetup']>; operation?: ActionOperationSnapshotV1 }>
    | Readonly<{ kind: 'ready'; managedId: string; machineId: string }>
    | KeepsEdits & Readonly<{ kind: 'failed'; code: string; failureCause?: ActionExecuteFailure['failureCause']; diagnosticDetail?: string;
        managedId?: string; operation?: ActionOperationSnapshotV1;
        /** The accepted creation could not be read, so nothing is known of its outcome. */
        stateUnread?: true;
        /** The person stopped this start and kept its computer. */
        stoppedByPerson?: true;
        /** Its Delete was accepted, but the computer is still there. */
        removalFailed?: true;
        /** Refused because this Preset's computer starts without the Account's key, which its page can give it later. */
        startsWithoutAccountKey?: true;
        operationObservation?: ActionOperationObservation; retryInstallationAvailable?: boolean;
        machineSetup?: NonNullable<ManagedMachineReadSnapshotV1['machineSetup']>; retrySetupAvailable?: boolean;
        /** Only an optional setup stage failed: the joined machine is usable without it. */
        continueWithoutSetupAvailable?: boolean }>;

/** Home-owned starts are admitted from Presets and have no daemon acquisition operation. */
export function usesManagedHomeCreationRow(acquisition: ManagedMachineAcquisitionDraft | null | undefined): acquisition is ManagedMachineAcquisitionDraft & {
    selection: Extract<ManagedMachineAcquisitionDraft['selection'], { kind: 'preset' }>;
    operation?: undefined;
} {
    return acquisition?.selection.kind === 'preset' && acquisition.operation === undefined;
}

export function matchesManagedCreationRequest(machine: ManagedMachineReadSnapshotV1, acquisition: ManagedMachineAcquisitionDraft): boolean {
    return machine.homeId === acquisition.selection.homeId
        && (acquisition.managedId ? machine.id === acquisition.managedId : machine.creationRequestId === acquisition.requestId);
}

function isManagedHomeCreationPending(machine: ManagedMachineReadSnapshotV1): boolean {
    return Boolean(machine.homeCreation?.pending) && !isManagedMachineCreationEnded(machine);
}

function managedHomeEnrollmentProgress(machine: ManagedMachineReadSnapshotV1): Extract<ManagedMachineCreationProgress, { kind: 'enrollment_pending' }> {
    return { kind: 'enrollment_pending', managedId: machine.id, ...(machine.enrolledMachineId ? { joined: true } : {}) };
}

/** Project the same Home-owned work after its sending App has gone away. */
export function readManagedHomeCreationProgress(machine?: ManagedMachineReadSnapshotV1): Extract<ManagedMachineCreationProgress, {
    kind: 'enrollment_pending' | 'failed' | 'ready';
}> | undefined {
    if (!machine?.homeCreation || machine.archivedAt !== undefined || machine.desired === 'delete' && machine.desiredWhen === 'now') return;
    if (isManagedHomeCreationPending(machine)) return managedHomeEnrollmentProgress(machine);
    const code = machine.homeCreation.errorCode;
    if (code) return code === 'creation_canceled' ? undefined : { kind: 'failed', managedId: machine.id, code };
    if (!isManagedMachineCreationEnded(machine) && machine.enrolledMachineId) {
        return { kind: 'ready', managedId: machine.id, machineId: machine.enrolledMachineId };
    }
}

/** A throw keeps its owner's typed code; only a codeless one settles as the generic code, its first cause in the private diagnostic. */
export type ManagedMachineCreationRetryAction = 'setup' | 'installation' | 'creation';

/** Selects the single recovery continuation for a failed creation progress snapshot. */
export function selectManagedMachineCreationRetryAction(
    progress: ManagedMachineCreationProgress | undefined,
): ManagedMachineCreationRetryAction {
    if (progress?.kind === 'failed') {
        if (progress.retrySetupAvailable === true) return 'setup';
        if (progress.retryInstallationAvailable === true) return 'installation';
    }
    return 'creation';
}

export function managedCreationThrownFailure(error: unknown): Extract<ManagedMachineCreationProgress, { kind: 'failed' }> {
    const code = readActionErrorCodeV1(error) ?? 'managed_creation_failed';
    const failureCause = projectActionFailureCauseV1(error);
    return { kind: 'failed', code, failureCause, diagnosticDetail: describeManagedActionFailureDiagnostic(code, undefined, undefined, failureCause) };
}

export type ManagedMachineCreationResult =
    | Readonly<{ kind: 'enrolled'; machine: ManagedMachineReadSnapshotV1 & { enrolledMachineId: string }; childSessionId?: string; agentUpdate?: SessionAgentUpdateNoticeV1;
        /** Files the Preset supplies when the Start names none itself. */
        projectFiles?: SessionProjectFilesV1 }>
    | Readonly<{ kind: 'pending'; managedId: string }>
    /** Without an id, Home holds no computer for the request. */
    | Readonly<{ kind: 'delete_requested'; managedId?: string }>
    | Readonly<{ kind: 'failed'; code: string; failureCause?: ActionExecuteFailure['failureCause']; startsWithoutAccountKey?: true; agentStartFailure?: Extract<
        NonNullable<NonNullable<ActionOperationSnapshotV1['error']>['details']>, { kind: 'managedAgentStart' }
    > }>;

type ManagedMachineCreationDraft = ManagedMachineCreationIntent & Readonly<{
    archiveEffect?: 'keep' | 'stop' | 'delete';
}>;

/** Receipt fields disclose consequences; only the strict reviewed effect enters admission. */
export function buildManagedMachineAcquireInput(
    draft: ManagedMachineCreationDraft,
    agentStart?: ManagedAcquireStartV1,
    reuse?: true,
): ManagedAcquireInputV1 | null {
    const common = {
        ...(draft.archiveEffect && draft.archiveEffect !== 'keep' ? { creationScopeRetention: { effect: draft.archiveEffect } } : {}),
        ...(agentStart ? { agentStart } : {}),
        ...(reuse ? { reuse } : {}),
    };
    const candidate = isDeferredManagedMachineAuthorPresetDraft(draft)
        ? { ...common, selection: draft.selection, controller: draft.presetOrigin.controller,
            ...(draft.presetOrigin.retention ? { retention: draft.presetOrigin.retention } : {}),
            ...(draft.presetOrigin.wakeOnAcceptedMessage !== undefined ? { wakeOnAcceptedMessage: draft.presetOrigin.wakeOnAcceptedMessage } : {}),
            presetContentOverride: draft.presetContentOverride }
        : draft.selection.kind === 'one-off'
            ? draft.enrollmentIdentity ? { ...common, selection: draft.selection, reviewedFacts: draft.receipt,
                enrollmentIdentity: draft.enrollmentIdentity } : null
            : draft.presetContentOverride ? { ...common, selection: draft.selection, controller: draft.receipt.controller,
                retention: draft.receipt.retention, wakeOnAcceptedMessage: draft.receipt.wakeOnAcceptedMessage,
                presetContentOverride: draft.presetContentOverride } : null;
    const parsed = candidate && ManagedAcquireInputV1Schema.safeParse(candidate);
    return parsed?.success ? parsed.data : null;
}

export function isManagedMachineEnrollmentRequester(
    machine: Pick<ManagedMachineReadSnapshotV1, 'enrollmentAccountId' | 'custodianAccountId'>,
    accountId: string | undefined,
): boolean {
    return accountId !== undefined && machine.enrollmentAccountId === accountId && machine.custodianAccountId !== accountId;
}

/** Whether this person's own restricted computer takes a Pool's work again once its page gave it full access. */
export function takesPoolWorkAfterFullAccess(machine: Pick<Machine, 'accessClass'> | null | undefined,
    managed: ManagedMachineReadSnapshotV1 | undefined, accountId: string): boolean {
    return machine?.accessClass === 'restricted' && managed?.controller !== undefined && isManagedMachineEnrollmentRequester(managed, accountId);
}

export function isManagedMachineAsleep(machine: ManagedMachineReadSnapshotV1): boolean {
    return machine.enrolledMachineId !== undefined && (machine.observation?.power === 'stopped' || machine.observation?.power === 'suspended');
}

type ManagedMachineReadContext = NonNullable<Parameters<FrontDoorActionExecute>[2]> & Readonly<{ serverId: string; expectedAccountId: string }>;

/**
 * Why the Home's own creation left no computer to work on. One that never came online can't take a Start. One that did
 * handed it back, and this app sends it, also after it went to sleep. A sleeping one that the person stopped, or that did
 * not come back when the Home woke it, handed nothing back.
 */
function homeCreationFailure(machine: ManagedMachineReadSnapshotV1, serverId: string): string | undefined {
    const errorCode = machine.homeCreation?.errorCode;
    if (!errorCode || !machine.enrolledMachineId || machine.startRefusal || errorCode === 'creation_canceled' || errorCode === 'daemon_not_running') return errorCode;
    const joined = resolveServerScopedMachine(storage.getState(), serverId, machine.enrolledMachineId);
    return joined && !joined.active && !readObservedMachineDaemonStateVersion(joined) ? errorCode : undefined;
}

export class ManagedMachineReadError extends Error {
    constructor(readonly code: string, readonly failure?: ActionExecuteFailure) { super(code); }
}

/**
 * Reads and opens one creation's row, by its request where no answer named the machine. That lookup never allocates:
 * null says Home holds none. A row this Account cannot open is still that computer, without its sealed facts.
 */
export async function readManagedMachineCreation(
    execute: FrontDoorActionExecute,
    target: ManagedMachineActionInputV1<'machines.managed.get'>,
    context: ManagedMachineReadContext,
): Promise<ManagedMachineReadSnapshotV1 | null> {
    const result = await execute('machines.managed.get', target, context);
    const outcome = classifyHomeActionOutcome(result);
    if (outcome.kind !== 'completed') {
        const code = outcome.kind === 'failed' ? homeDomainFailureCode(outcome.failure) : 'approval_required';
        if ('creationRequestId' in target && code === 'managed_not_found') return null;
        throw new ManagedMachineReadError(code, result.ok ? undefined : result);
    }
    const [machine] = await openManagedMachineReadSnapshots({ serverId: context.serverId, accountId: context.expectedAccountId },
        [ManagedMachineActionOutputSchemasV1['machines.managed.get'].parse(outcome.result)], context.signal);
    if (!machine || machine.homeId !== target.homeId || ('managedId' in target && machine.id !== target.managedId)) {
        throw new ManagedMachineReadError('managed_response_invalid');
    }
    return machine;
}

/**
 * What an earlier try of one creation left, asked before every repeated Send or Retry.
 * 'none' and 'ended': no computer to go on with, so this is a new start. 'installation': the made computer is not joined and nothing
 * works on it, so it is installed again. 'start': the computer joined and its creation is over, so only the Session is
 * left to start; `refused` says that the earlier start certainly made none. 'continues': the same start goes on.
 * 'leftover': the creation is over, but its computer never joined or its removal did not finish, so it goes before a new start.
 * A row whose request never reached a provider is no computer either; it is cancelled here, and a failed Cancel throws,
 * so a second request never goes out beside it.
 */
export async function settleEarlierManagedCreation(
    execute: FrontDoorActionExecute,
    acquisition: Pick<ManagedMachineAcquisitionDraft, 'requestId' | 'managedId' | 'operation'> & Readonly<{ selection: Readonly<{ homeId: string }> }>,
    context: ManagedMachineReadContext,
): Promise<Readonly<{ kind: 'none' }> | Readonly<{ kind: 'ended' | 'leftover' | 'installation' | 'continues'; managedId: string }>
    | Readonly<{ kind: 'start'; managedId: string; refused: boolean }>> {
    const { homeId } = acquisition.selection;
    let machine: ManagedMachineReadSnapshotV1 | null;
    try {
        machine = await readManagedMachineCreation(execute, acquisition.managedId
            ? { homeId, managedId: acquisition.managedId } : { homeId, creationRequestId: acquisition.requestId }, context);
    } catch (error) {
        // The start that goes on says itself that an accepted computer's state cannot be read.
        if (acquisition.managedId) return { kind: 'continues', managedId: acquisition.managedId };
        throw error;
    }
    if (!machine) return { kind: 'none' };
    const managedId = machine.id;
    if (isManagedMachineGone(machine)) return { kind: 'ended', managedId };
    // Retry removes only a computer that was made for this person.
    const own = (machine.enrollmentAccountId ?? machine.custodianAccountId) === context.expectedAccountId;
    if (isManagedMachineCreationEnded(machine)) return { kind: own ? 'leftover' : 'continues', managedId };
    // The Home is making this one now.
    if (machine.homeCreation?.pending) return { kind: 'continues', managedId };
    const unsubmitted = machine.allocation === 'unsubmitted';
    const installs = !unsubmitted && canRetryManagedInstallation(machine);
    // The Home gave this one up, so it never gets ready by waiting for it again. One that signed in stays: this app's list
    // can be old, and somebody may use it from another device.
    if (!unsubmitted && !installs && own && homeCreationFailure(machine, context.serverId)) {
        return { kind: machine.enrolledMachineId ? 'ended' : 'leftover', managedId };
    }
    const unjoined = machine.allocation === 'may-exist' && !machine.enrolledMachineId;
    if (!unsubmitted && !installs && !machine.enrolledMachineId
        && !(unjoined && own && machine.controller && acquisition.operation)) return { kind: 'continues', managedId };
    let refused = false;
    if (machine.controller && acquisition.operation) {
        const outcome = classifyHomeActionOutcome(await execute('action.operations.get', { serverId: context.serverId,
            machineId: machine.controller.machineId, ...acquisition.operation,
            ...(isManagedMachineEnrollmentRequester(machine, context.expectedAccountId) ? { managed: { homeId, managedId } } : {}) }, context));
        const read = outcome.kind === 'completed' ? ActionOperationGetV1ResponseSchema.parse(outcome.result) : null;
        // Only an answer says that nothing works on it. One that just succeeded is ahead of the row read before it.
        const over = read?.kind === 'not_found' || read?.kind === 'found' && ['failed', 'cancelled'].includes(read.operation.state);
        if (!over) return { kind: 'continues', managedId };
        const ended = read.kind === 'found' ? read.operation : null;
        const details = ended?.error?.details;
        refused = ended?.state === 'cancelled' || Boolean(details && 'kind' in details && details.kind === 'managedAgentStart'
            && !isActionOutcomeUnknownErrorCodeV1(ended?.error?.errorCode));
    }
    if (installs) return { kind: 'installation', managedId };
    if (unjoined) return { kind: 'leftover', managedId };
    if (!unsubmitted) return { kind: 'start', managedId, refused };
    let refusal: unknown;
    try {
        const cancelled = await execute.confirmed('machines.managed.cancel', { homeId, managedId, expectedIntentRevision: machine.intentRevision }, context);
        if (classifyHomeActionOutcome(cancelled).kind === 'completed') return { kind: 'ended', managedId };
        refusal = cancelled;
    } catch (error) { refusal = error; }
    throw Object.assign(new Error('earlier_creation_not_ended'), { code: 'earlier_creation_not_ended',
        failureCause: projectActionFailureCauseV1(refusal, 'machines.managed.cancel') });
}

type ManagedMachineCreationRun = Readonly<{
    draft: ManagedMachineCreationDraft;
    acquisition: ManagedMachineAcquisitionDraft;
    agentStart?: ManagedAcquireStartV1;
    /** Kept with that Start: its sealed request, for asking again. */
    sentRequest?: UiActionSentRequest;
    /** For a Run: the Preset's own free computer before a new one. */
    reuse?: true;
    acquireOnly?: true;
    reviewEnrolledDelete?: true;
    teamCredentialPresentation?: ActionExecutorContext['teamCredentialPresentation'];
    scope: ServerAccountScope;
    signal: AbortSignal;
    isCurrent: () => boolean;
    retryInstallation?: boolean;
    setupRecovery?: 'retry' | 'skip' | 'delete';
    reviewDelete?: (census: MachineReferenceCensusV1, machine: ManagedMachineReadSnapshotV1) => Promise<boolean>;
    onAcquisitionChange: (value: ManagedMachineAcquisitionDraft) => void;
    onProgress: (value: ManagedMachineCreationProgress) => void;
    onApprovalPending: (value: ActionApprovalRegistration) => void;
    executeAction?: FrontDoorActionExecute;
}>;

/**
 * Explicit Run/Send joins managed creation, then reads the actual enrolled target.
 * `cancelRequested` is the person's Cancel: it ends in the same reviewed Delete as the Cancel of a failed creation.
 */
export async function runManagedMachineCreation(input: ManagedMachineCreationRun & Readonly<{
    cancelRequested?: AbortSignal;
}>): Promise<ManagedMachineCreationResult> {
    const { cancelRequested: cancel, ...run } = input;
    if (!cancel) return await continueManagedMachineCreation(run);
    const { draft } = input;
    const controller = isDeferredManagedMachineAuthorPresetDraft(draft) ? draft.presetOrigin.controller : draft.receipt.controller;
    let acquisition = input.acquisition;
    // A controller or the Home goes on without this app, so its acceptance is awaited: only that names the work to stop.
    let awaitsAcceptance = Boolean(controller && (!acquisition.managedId || input.retryInstallation || input.agentStart)
        || draft.presetOrigin?.homeCreates && !acquisition.managedId);
    const wait = new AbortController();
    const cancelled = new Promise<null>(resolve => wait.signal.addEventListener('abort', () => resolve(null), { once: true }));
    const stopping = () => input.onProgress({ kind: 'acquiring', stopping: true, ...(acquisition.managedId ? { managedId: acquisition.managedId } : {}) });
    const onCancel = () => { stopping(); if (!awaitsAcceptance) wait.abort(); };
    if (!cancel.aborted) try {
        cancel.addEventListener('abort', onCancel, { once: true });
        const result = await Promise.race([cancelled, continueManagedMachineCreation({ ...run, signal: AbortSignal.any([input.signal, wait.signal]),
            isCurrent: () => input.isCurrent() && !wait.signal.aborted,
            onAcquisitionChange: value => {
                acquisition = value;
                awaitsAcceptance = false;
                input.onAcquisitionChange(value);
                if (cancel.aborted) wait.abort();
            },
            onProgress: value => { if (!cancel.aborted) input.onProgress(value); },
            onApprovalPending: value => {
                input.onApprovalPending(value);
                awaitsAcceptance = false;
                if (cancel.aborted) wait.abort();
            } })]);
        if (result && !cancel.aborted) return result;
    } finally { cancel.removeEventListener('abort', onCancel); }
    if (!input.isCurrent() || input.signal.aborted) return { kind: 'failed', code: 'continuation_retired' };
    return await continueManagedMachineCreation({ ...run, acquisition, agentStart: undefined, retryInstallation: undefined, setupRecovery: 'delete',
        onProgress: value => input.onProgress(value.kind === 'acquiring' ? { ...value, stopping: true } : value) });
}

async function continueManagedMachineCreation(input: ManagedMachineCreationRun): Promise<ManagedMachineCreationResult> {
    const execute = input.executeAction ?? createFrontDoorActionExecute();
    let acquisition = input.acquisition;
    let observedOperation: ActionOperationSnapshotV1 | undefined;
    let agentUpdate: SessionAgentUpdateNoticeV1 | undefined;
    let childSessionId: string | undefined;
    let setupMachine: ManagedMachineReadSnapshotV1 | undefined;
    const fail = (code: string, retryInstallationAvailable?: boolean, diagnosticDetail?: string, failure?: ActionExecuteFailure,
        fact?: 'stateUnread' | 'stoppedByPerson' | 'removalFailed' | 'startsWithoutAccountKey'): ManagedMachineCreationResult => {
        const error = failure ?? (observedOperation?.error?.errorCode === code ? observedOperation.error : undefined);
        diagnosticDetail ??= error ? describeManagedActionFailureDiagnostic(code, error.details, error.requestId, error.failureCause) : undefined;
        const setup = setupMachine ? managedCreationSetup(setupMachine) : null;
        if (input.isCurrent()) input.onProgress({ kind: 'failed', code,
            ...(error?.failureCause ? { failureCause: error.failureCause } : {}),
            ...(diagnosticDetail ? { diagnosticDetail } : {}),
            ...(acquisition.managedId ? { managedId: acquisition.managedId } : {}),
            ...(observedOperation ? { operation: observedOperation } : {}),
            ...(fact ? { [fact]: true as const } : {}),
            ...(retryInstallationAvailable !== undefined ? { retryInstallationAvailable } : {}),
            ...(setup ? { machineSetup: setupMachine!.machineSetup,
                retrySetupAvailable: setup.recoveryActions.includes('retrySetup'),
                continueWithoutSetupAvailable: setup.recoveryActions.includes('continueWithoutSetup') } : {}),
        });
        const details = observedOperation?.error?.details;
        return { kind: 'failed', code,
            ...(error?.failureCause ? { failureCause: error.failureCause } : {}),
            ...(fact === 'startsWithoutAccountKey' ? { startsWithoutAccountKey: true as const } : {}),
            ...(details && 'kind' in details && details.kind === 'managedAgentStart' ? { agentStartFailure: details } : {}),
        };
    };
    /** Home answered nothing about an accepted creation; that it holds no such computer is an answer. */
    const unread = (code: string, failure?: ActionExecuteFailure) =>
        fail(code, undefined, undefined, failure, code === 'managed_not_found' ? undefined : 'stateUnread');
    const current = () => input.isCurrent() && !input.signal.aborted;
    if (!current()) return fail('continuation_retired');
    if (!sameStrictJsonValue(acquisition.selection, input.draft.selection)) return fail('request_conflict');
    const deferredAuthorPreset = isDeferredManagedMachineAuthorPresetDraft(input.draft);
    if (!deferredAuthorPreset) {
        if (input.draft.archiveEffect && input.draft.archiveEffect !== 'keep'
            && !supportedMachineRetentionEffectsV1(input.draft.receipt.retentionCapabilities.supportedIntents).includes(input.draft.archiveEffect)) {
            return fail('native_intent_unsupported');
        }
        if (!acquisition.managedId && (input.draft.receipt.optionStatus !== 'current'
            || input.draft.receipt.prerequisites.some(item => item.status === 'unavailable'))) return fail('review_required');
    }
    const context = { surface: 'ui' as const, authority: 'present_user' as const,
        teamCredentialPresentation: input.teamCredentialPresentation,
        serverId: input.scope.serverId, expectedAccountId: input.scope.accountId, signal: input.signal };
    let controller = deferredAuthorPreset ? input.draft.presetOrigin.controller : input.draft.receipt.controller;
    /** Everything sent here follows a press, and that press is the answer to an "Ask". */
    const executeConfirmed = async (actionId: ManagedMachineActionIdV1 | 'machines.managed.bootstrap.respond' | 'action.operations.cancel', actionInput: unknown, nativeTarget?: string, actionRequestId?: string) =>
        awaitActionApprovalResult<unknown, { kind: 'completed'; value: unknown } | { kind: 'failed'; code: string; failure?: ActionExecuteFailure }>({
            signal: input.signal,
            execute: async callbacks => {
                const result = await execute.confirmed(actionId, actionInput, {
                    ...context, ...(nativeTarget ? { executionRunTargetMachineId: nativeTarget } : {}), ...(actionRequestId ? { actionRequestId } : {}),
                });
                const outcome = classifyHomeActionOutcome(result);
                if (outcome.kind === 'failed') return { kind: 'failed' as const, code: homeDomainFailureCode(outcome.failure),
                    ...(result.ok ? {} : { failure: result }) };
                if (outcome.kind === 'approval_pending') {
                    input.onApprovalPending(createActionApprovalContinuation<unknown, typeof actionId>({
                        artifactId: outcome.artifactId, actionId, scope: input.scope, expectedInput: actionInput,
                        signal: input.signal, onSucceeded: callbacks.onApprovalSucceeded, onFailed: callbacks.onApprovalFailed,
                    }));
                    return { approvalPending: true };
                }
                return { kind: 'completed' as const, value: outcome.result };
            },
            succeeded: value => ({ kind: 'completed', value }), failed: (code, failure) => ({ kind: 'failed', code, ...(failure ? { failure } : {}) }),
            aborted: () => ({ kind: 'failed', code: 'continuation_retired' }),
        });
    let readFailureCode = 'managed_read_failed';
    let readFailure: ActionExecuteFailure | undefined;
    const read = async (target: ManagedMachineActionInputV1<'machines.managed.get'> | undefined = acquisition.managedId
        ? { homeId: acquisition.selection.homeId, managedId: acquisition.managedId } : undefined): Promise<ManagedMachineReadSnapshotV1 | null> => {
        if (!target || !current()) return null;
        readFailure = undefined;
        try {
            const machine = await readManagedMachineCreation(execute, target, context);
            if (!current()) return null;
            if (controller && !sameStrictJsonValue(machine?.controller, controller)) throw new ManagedMachineReadError('managed_response_invalid');
            return machine;
        } catch (error) {
            if (!current()) return null;
            if (!(error instanceof ManagedMachineReadError)) throw error;
            readFailureCode = error.code;
            readFailure = error.failure;
            return null;
        }
    };
    /** The Home works on a row by itself, so this app only follows the row's changes. Null: it could no longer be read. */
    const followHomeWork = async (row: ManagedMachineReadSnapshotV1, works: (row: ManagedMachineReadSnapshotV1) => boolean,
        progress: (row: ManagedMachineReadSnapshotV1) => ManagedMachineCreationProgress): Promise<ManagedMachineReadSnapshotV1 | null> => {
        const { id } = row;
        let changed = () => {};
        const unsubscribe = subscribeHomeAccountChange(event => {
            if (event.managedMachineChangedIds ? event.managedMachineChangedIds.includes(id) : event.managedMachineInventoryAffect !== false) changed();
        }, { serverIds: [input.scope.serverId] });
        const retired = () => changed();
        input.signal.addEventListener('abort', retired, { once: true });
        try {
            while (works(row)) {
                // Listening starts before the read, so a change between the two is not missed.
                const next = new Promise<void>(resolve => { changed = resolve; });
                input.onProgress(progress(row));
                const latest = await read();
                if (!latest) return null;
                row = latest;
                if (works(row)) {
                    input.onProgress(progress(row));
                    await next;
                }
                if (!current()) return null;
            }
            return row;
        } finally {
            input.signal.removeEventListener('abort', retired);
            unsubscribe();
        }
    };
    const deletes = input.reviewEnrolledDelete || input.setupRecovery === 'delete';
    const cancelByRequest = deletes && !acquisition.managedId;
    if (cancelByRequest) readFailureCode = 'managed_not_found';
    const alreadyAdmitted = cancelByRequest
        ? await read({ homeId: acquisition.selection.homeId, creationRequestId: acquisition.requestId })
        : acquisition.managedId ? await read() : null;
    if (!current()) return fail('continuation_retired');
    const alreadyDeleted = (machineId?: string): ManagedMachineCreationResult => {
        input.onProgress({ kind: 'idle' });
        return { kind: 'delete_requested', ...(machineId ? { managedId: machineId } : {}) };
    };
    if (cancelByRequest && !alreadyAdmitted && readFailureCode === 'managed_not_found') return alreadyDeleted();
    if ((acquisition.managedId || deletes) && !alreadyAdmitted) return unread(readFailureCode, readFailure);
    if (cancelByRequest && alreadyAdmitted) {
        acquisition = { ...acquisition, managedId: alreadyAdmitted.id };
        input.onAcquisitionChange(acquisition);
    }
    if (deletes && alreadyAdmitted && isManagedMachineGone(alreadyAdmitted)) return alreadyDeleted(alreadyAdmitted.id);
    if (!deletes && alreadyAdmitted?.creationState !== undefined && alreadyAdmitted.creationState !== 'active') return fail('enrollment_retired');
    if (!acquisition.managedId || input.retryInstallation) {
        if (input.retryInstallation && (!alreadyAdmitted?.resource || alreadyAdmitted.allocation !== 'bound')) return fail('installation_retry_unavailable');
        const actionId = input.retryInstallation ? 'machines.managed.bootstrap.retry' as const : 'machines.managed.acquire' as const;
        const actionInput = input.retryInstallation && alreadyAdmitted
            ? buildManagedInstallationRetryInput(alreadyAdmitted)
            : buildManagedMachineAcquireInput(input.draft, input.agentStart, input.reuse);
        if (!actionInput) return fail('content_unavailable');
        const accepted = await awaitActionApprovalResult<ManagedAcceptedV1, { kind: 'accepted'; value: ManagedAcceptedV1 }
            | { kind: 'failed'; code: string; diagnosticDetail?: string; failure?: ActionExecuteFailure }>({
            signal: input.signal,
            execute: async callbacks => {
                input.onProgress({ kind: 'acquiring', ...(acquisition.managedId ? { managedId: acquisition.managedId } : {}) });
                // Send/Run confirms the creation draft, and the failure's Retry continues that same reviewed computer.
                const result = await execute.confirmed(actionId, actionInput, {
                    ...context, actionRequestId: input.retryInstallation ? `${acquisition.requestId}:bootstrap:${alreadyAdmitted?.intentRevision}` : acquisition.requestId,
                    ...(actionId === 'machines.managed.acquire' && input.sentRequest ? { managedAcquireSentRequest: input.sentRequest } : {}),
                    ...(actionId === 'machines.managed.acquire' && input.draft.presetOrigin
                        ? { managedPresetOrigin: input.draft.presetOrigin } : {}),
                    ...(controller ? { executionRunTargetMachineId: controller.machineId } : {}),
                });
                const outcome = classifyHomeActionOutcome(result);
                if (outcome.kind === 'failed') {
                    const code = homeDomainFailureCode(outcome.failure);
                    const failure = result.ok ? undefined : result;
                    return { kind: 'failed' as const, code, failure, diagnosticDetail: describeManagedActionFailureDiagnostic(code,
                        failure?.details, failure?.requestId ?? acquisition.requestId, failure?.failureCause) };
                }
                if (outcome.kind === 'approval_pending') {
                    input.onProgress({ kind: 'approval' });
                    input.onApprovalPending(createActionApprovalContinuation<ManagedAcceptedV1, typeof actionId>({
                        artifactId: outcome.artifactId, actionId, scope: input.scope, expectedInput: actionInput,
                        signal: input.signal, onSucceeded: callbacks.onApprovalSucceeded, onFailed: callbacks.onApprovalFailed,
                    }));
                    return { approvalPending: true };
                }
                return { kind: 'accepted' as const, value: ManagedMachineActionOutputSchemasV1[actionId].parse(outcome.result) };
            },
            succeeded: value => ({ kind: 'accepted', value }), failed: (code, failure) => ({ kind: 'failed', code, failure,
                diagnosticDetail: describeManagedActionFailureDiagnostic(code, failure?.details, failure?.requestId ?? acquisition.requestId, failure?.failureCause) }),
            aborted: () => ({ kind: 'failed', code: 'continuation_retired' }),
        });
        if (accepted.kind === 'failed') {
            // A failed installation leaves the computer there to try once more.
            const kept = input.retryInstallation ? await read() : null;
            const withoutKey = accepted.code === 'full_access_required' && input.draft.presetOrigin
                && await readStartsWithoutAccountKey(input.scope, input.draft.presetOrigin, input.signal);
            return fail(accepted.code, kept ? canRetryManagedInstallation(kept) : undefined, accepted.diagnosticDetail, accepted.failure,
                withoutKey ? 'startsWithoutAccountKey' : undefined);
        }
        if (acquisition.managedId && acquisition.managedId !== accepted.value.managedId) return fail('resource_mismatch');
        acquisition = { ...acquisition, managedId: accepted.value.managedId, operation: accepted.value.operation };
        // A retired draft must not write the accepted row into its replacement.
        // The admitted Account row remains the paid-resource recovery authority.
        if (current()) input.onAcquisitionChange(acquisition);
        if (input.acquireOnly) return { kind: 'pending', managedId: accepted.value.managedId };
    }
    if (!current()) return fail('continuation_retired');
    // Pool selection binds the controller at admission. Continue from that exact
    // admitted row rather than selecting again or requiring a controller grant.
    const scopedMachine = alreadyAdmitted ?? (acquisition.operation && acquisition.selection.kind === 'preset' ? await read() : null);
    if (!current()) return fail('continuation_retired');
    if (acquisition.operation && acquisition.selection.kind === 'preset' && !scopedMachine) return unread(readFailureCode, readFailure);
    controller ??= scopedMachine?.controller;
    let machine: ManagedMachineReadSnapshotV1 | null = null;
    let stopped = false;
    // Enrollment can precede the child Start's settlement. Reopening consumes
    // the same operation receipt, including its already-created Session.
    if (controller && acquisition.operation) {
        let promptMachine = scopedMachine && isManagedMachineEnrollmentRequester(scopedMachine, input.scope.accountId) ? scopedMachine : null;
        input.onProgress({ kind: 'acquiring', managedId: acquisition.managedId });
        const stops = input.setupRecovery === 'delete';
        while (current()) {
            const result = await execute('action.operations.get', { serverId: input.scope.serverId, machineId: controller.machineId,
                ...(promptMachine && isManagedMachineEnrollmentRequester(promptMachine, input.scope.accountId)
                    ? { managed: { homeId: promptMachine.homeId, managedId: promptMachine.id } } : {}),
                ...acquisition.operation, ...(stops && !stopped ? {} : { waitForTerminal: true as const, ...(stops ? {} : { includeManagedPrompt: true as const }) }) }, context);
            if (!current()) return fail('continuation_retired');
            const outcome = classifyHomeActionOutcome(result);
            if (outcome.kind !== 'completed') return unread(outcome.kind === 'failed' ? homeDomainFailureCode(outcome.failure) : 'approval_required',
                result.ok ? undefined : result);
            const found = ActionOperationGetV1ResponseSchema.parse(outcome.result);
            if (found.kind === 'not_found') return fail('operation_not_found');
            if (found.operation.operationId !== acquisition.operation.operationId || found.operation.scope.machineId !== controller.machineId
                || found.operation.scope.accountId !== input.scope.accountId) return fail('operation_scope_mismatch');
            const question = readManagedInstallationPromptSnapshot(found.operation);
            if (promptMachine || question) {
                // Allocation can advance while the operation waits. Correlate its
                // resource with the current row, not the row read at admission.
                machine = await read();
                if (!current()) return fail('continuation_retired');
                if (!machine) return unread(readFailureCode, readFailure);
                if (!managedMachineOperationMatchesResource(machine, found.operation)) return fail('operation_scope_mismatch');
                promptMachine = machine;
            }
            observedOperation = found.operation;
            if (found.operation.domainRef?.kind === 'managedMachine') {
                agentUpdate = found.operation.domainRef.agentUpdate;
                childSessionId = found.operation.domainRef.childSessionId;
            }
            input.onProgress({ kind: 'acquiring', managedId: acquisition.managedId, operation: found.operation });
            if (stops && (found.operation.state === 'accepted' || found.operation.state === 'running')) {
                // Work its controller lost sight of settles no more; the reviewed Delete is what is left.
                if (stopped) break;
                const stop = await executeConfirmed('action.operations.cancel', { serverId: input.scope.serverId,
                    machineId: controller.machineId, operationId: found.operation.operationId });
                if (!current()) return fail('continuation_retired');
                if (stop.kind === 'failed') return fail(stop.code, undefined, undefined, stop.failure);
                stopped = true;
                continue;
            }
            if (promptMachine && question && !stops) {
                const { taskId, ...prompt } = question;
                const resource = { homeId: promptMachine.homeId, managedId: promptMachine.id };
                const expectedIntentRevision = promptMachine.intentRevision;
                const correlation = { ...resource, serverId: input.scope.serverId, operationId: found.operation.operationId, taskId };
                const answered = prompt.kind === 'administrator.establish'
                    ? await answerManagedCreationEstablish({ prompt, isCurrent: current,
                        respond: password => executeConfirmed('machines.managed.bootstrap.respond', {
                            ...correlation, purpose: 'establish', promptId: prompt.promptId, password }),
                        // No answer means no administrator, so the paid creation is cancelled through its own Action.
                        decline: () => executeConfirmed('machines.managed.cancel', { ...resource,
                            expectedIntentRevision }),
                    })
                    : prompt.kind === 'auth.approveRemoteProvisioning' && isManagedMachineEnrollmentRequester(promptMachine, input.scope.accountId)
                    ? await approveManagedMachineEnrollment({ prompt, correlation,
                        respond: answer => executeConfirmed('machines.managed.bootstrap.respond', answer) })
                    : await answerManagedCreationPrompt({ prompt, isCurrent: current,
                        respond: approved => executeConfirmed('machines.managed.bootstrap.respond', {
                            ...correlation, purpose: 'approve', prompt, approved }),
                    });
                if (!current()) return fail('continuation_retired');
                if (answered.kind === 'failed') return fail(answered.code, undefined, undefined, answered.failure);
                // Only a delivered answer advances the existing event-backed wait.
                continue;
            }
            if (found.operation.state === 'accepted' || found.operation.state === 'running') {
                return acquisition.managedId ? { kind: 'pending', managedId: acquisition.managedId } : fail('managed_response_invalid');
            }
            break;
        }
    }
    machine ??= await read();
    if (!current()) return fail('continuation_retired');
    if (!machine) return unread(readFailureCode, readFailure);
    const operationError = observedOperation?.state === 'failed' ? observedOperation.error : undefined;
    if (deletes && isManagedMachineGone(machine)) return alreadyDeleted(machine.id);
    if (!deletes && machine.creationState !== 'active' || machine.allocation === 'confirmed-absent') {
        return fail(operationError?.errorCode ?? 'enrollment_retired');
    }
    // The Home makes this one itself and the computer starts the Session, so this app only follows the row.
    if (machine.homeCreation?.pending && !deletes) {
        machine = await followHomeWork(machine, isManagedHomeCreationPending, managedHomeEnrollmentProgress);
        if (!current()) return fail('continuation_retired');
        if (!machine) return unread(readFailureCode, readFailure);
        if (isManagedMachineCreationEnded(machine)) return fail(machine.homeCreation?.errorCode ?? 'enrollment_retired');
    }
    const unmade = deletes ? undefined : homeCreationFailure(machine, input.scope.serverId);
    if (unmade) return fail(unmade);
    setupMachine = machine;
    const bootstrapFailure = readManagedMachineBootstrapObservation(machine);
    const bootstrapFailureCode = bootstrapFailure ? bootstrapFailure.reason?.slice('bootstrap.'.length) || 'installation_failed' : undefined;
    let setup = managedCreationSetup(machine);
    // The stop came too late: its Session was started and works there, so the computer stays.
    if (deletes && childSessionId && machine.enrolledMachineId && observedOperation?.state === 'succeeded') {
        input.onProgress({ kind: 'ready', managedId: machine.id, machineId: machine.enrolledMachineId });
        return { kind: 'enrolled', machine: { ...machine, enrolledMachineId: machine.enrolledMachineId }, childSessionId,
            ...(agentUpdate ? { agentUpdate } : {}) };
    }
    if (deletes) {
        if (input.reviewEnrolledDelete && !machine.enrolledMachineId) return fail('intent_changed');
        // Cancel removes what the creation allocated (owner ruling 2026-12-05); one that joined only once the person says so.
        let answered: ReturnType<typeof readManagedMachineDeleteSubject> | undefined;
        let currentMachine = machine;
        let deleted: Awaited<ReturnType<typeof executeConfirmed>>;
        while (true) {
            const sent = await sendAnsweredManagedMachineDelete({ scope: input.scope, answered, machine: currentMachine, read,
                send: async (row, requestId) => {
                    const value = await executeConfirmed('machines.managed.delete', buildManagedMachineDeleteInput(row), row.controller?.machineId, requestId);
                    return { value, refusal: value.kind === 'failed' ? value.code : readManagedMachineDeleteRefusal(value.value) };
                } });
            if (!current()) return fail('continuation_retired');
            if (sent.kind === 'gone') return alreadyDeleted(machine.id);
            currentMachine = sent.machine;
            if (sent.kind === 'sent') { deleted = sent.value; break; }
            const subject = readManagedMachineDeleteSubject(input.scope, currentMachine);
            // Nothing ran on a computer that never joined, so the press is the answer.
            if (!subject.enrolledMachineId) { answered = subject; continue; }
            const census = await executeConfirmed('machines.managed.references.get', { homeId: machine.homeId, managedId: machine.id });
            if (!current()) return fail('continuation_retired');
            if (census.kind === 'failed') return fail(census.code, undefined, undefined, census.failure);
            const review = qualifyManagedMachineDeleteReview(currentMachine, census.value);
            if (!review) return fail('managed_response_invalid');
            if (!input.reviewDelete) return fail('review_required');
            const confirmed = await input.reviewDelete(review.census, currentMachine);
            if (!current()) return fail('continuation_retired');
            if (!confirmed) {
                // The person stopped work that ran; only work that had failed before keeps its own cause.
                const failedBefore = stopped ? undefined : setup?.errorCode ?? bootstrapFailureCode ?? operationError?.errorCode;
                return fail(failedBefore ?? 'creation_canceled', canRetryManagedInstallation(currentMachine), undefined, undefined,
                    failedBefore ? undefined : 'stoppedByPerson');
            }
            answered = subject;
            const latest = await read();
            if (!current()) return fail('continuation_retired');
            if (!latest) return unread(readFailureCode, readFailure);
            if (isManagedMachineGone(latest)) return alreadyDeleted(machine.id);
            currentMachine = latest;
        }
        if (deleted.kind === 'failed') return fail(deleted.code, undefined, undefined, deleted.failure);
        const result = ManagedMachineActionOutputSchemasV1['machines.managed.delete'].parse(deleted.value);
        if (result.kind === 'conflict') return fail('intent_changed');
        if (result.kind === 'refused') return fail(result.code);
        if (result.managedId !== machine.id) return fail('managed_response_invalid');
        // Accepted is not removed: the controller or the Home still works on it, and the computer may still cost money.
        const removing = { kind: 'acquiring' as const, stopping: true as const, removing: true as const, managedId: machine.id };
        let waitFailure: ActionExecuteFailure | undefined;
        if (currentMachine.controller && result.operation) {
            input.onProgress(removing);
            const answer = await execute('action.operations.get', { serverId: input.scope.serverId, machineId: currentMachine.controller.machineId,
                ...(isManagedMachineEnrollmentRequester(currentMachine, input.scope.accountId)
                    ? { managed: { homeId: currentMachine.homeId, managedId: currentMachine.id } } : {}),
                ...result.operation, waitForTerminal: true }, context);
            if (!current()) return fail('continuation_retired');
            const outcome = classifyHomeActionOutcome(answer);
            const found = outcome.kind === 'completed' ? ActionOperationGetV1ResponseSchema.parse(outcome.result) : null;
            observedOperation = found?.kind === 'found' ? found.operation : undefined;
            if (!answer.ok) waitFailure = answer;
        }
        let left = await read();
        if (left && isManagedHomeOwnedControlV1(currentMachine, 'machines.managed.delete', {})) {
            left = await followHomeWork(left, row => !isManagedMachineGone(row) && row.cleanup?.disposition !== 'unavailable', () => removing);
        }
        if (!current()) return fail('continuation_retired');
        if (!left) return unread(readFailureCode, readFailure);
        if (isManagedMachineGone(left)) return alreadyDeleted(machine.id);
        if (waitFailure) return fail(homeDomainFailureCode(homeDomainFailureFromActionFailure(waitFailure)), undefined, undefined, waitFailure, 'removalFailed');
        return fail(observedOperation?.error?.errorCode
            ?? (left.cleanup?.disposition === 'unavailable' ? left.cleanup.reason : 'native_intent_unconfirmed'), undefined, undefined, undefined, 'removalFailed');
    }
    const operationFailure = observedOperation?.state === 'failed' ? operationError?.errorCode ?? 'installation_failed'
        // A kept computer that joined before its creation was cancelled is ready for a Session the app starts itself.
        : observedOperation?.state === 'cancelled' && !machine.enrolledMachineId ? 'creation_canceled' : null;
    const canRecoverSetup = input.setupRecovery !== undefined
        && setup?.recoveryActions.includes(input.setupRecovery === 'retry' ? 'retrySetup' : 'continueWithoutSetup');
    // Once the enrolled Machine offers Setup recovery, an explicit recovery can outlive the failed Create.
    if (operationFailure && !(observedOperation?.state === 'failed' && canRecoverSetup)) {
        return fail(machine.machineSetup?.state === 'failed' ? machine.machineSetup.errorCode ?? operationFailure : operationFailure,
            canRetryManagedInstallation(machine));
    }
    if (bootstrapFailureCode) return fail(bootstrapFailureCode, canRetryManagedInstallation(machine),
        bootstrapFailure ? describeManagedObservationDiagnostic(bootstrapFailure) : undefined);
    if (!machine.enrolledMachineId) {
        input.onProgress({ kind: 'enrollment_pending', managedId: machine.id });
        return { kind: 'pending', managedId: machine.id };
    }
    const enrolledMachineId = machine.enrolledMachineId;
    if (input.setupRecovery) {
        if (!canRecoverSetup) return fail('setup_recovery_unavailable');
        const actionId = input.setupRecovery === 'retry' ? 'machines.setup.apply' as const : 'machines.managed.setup.skip' as const;
        let actionInput: unknown = { homeId: machine.homeId, managedId: machine.id, expectedIntentRevision: machine.intentRevision };
        if (input.setupRecovery === 'retry') {
            if (!machine.preset || !machine.machineSetup) return fail('setup_recovery_unavailable');
            const prepared = await prepareMachineSetupPresetApplyInput({ executeAction: execute, context,
                homeId: machine.homeId, machineId: enrolledMachineId,
                preset: { ...machine.preset, setup: 'setup' in machine.machineSetup ? machine.machineSetup.setup : undefined }, isCurrent: current });
            if (!current()) return fail('continuation_retired');
            if (!prepared) {
                input.onProgress({ kind: 'idle' });
                return { kind: 'pending', managedId: machine.id };
            }
            if (!prepared.ok) return fail(homeDomainFailureCode(homeDomainFailureFromActionFailure(prepared)), undefined, undefined, prepared);
            actionInput = prepared.input;
        }
        const result = await executeConfirmed(actionId, actionInput);
        if (!current()) return fail('continuation_retired');
        if (result.kind === 'failed') return fail(result.code, undefined, undefined, result.failure);
        const setupResult = ManagedMachineActionOutputSchemasV1[actionId].parse(result.value);
        if ('operationId' in setupResult) {
            const acceptedOperation = { operationId: setupResult.operationId };
            const observed = await read();
            if (!current()) return fail('continuation_retired');
            if (!observed) return unread(readFailureCode, readFailure);
            if (observed.creationState !== 'active' || observed.allocation === 'confirmed-absent'
                || observed.enrolledMachineId !== enrolledMachineId) return fail('enrollment_retired');
            machine = observed;
            setupMachine = machine;
            const observedSetup = managedCreationSetup(machine);
            if (!observedSetup) return fail('managed_response_invalid');
            // The accepted reference selects the wait; only the actual row establishes its stage.
            setup = { ...observedSetup, operation: acceptedOperation };
        }
    }
    if (setup?.operation && setup.state !== 'succeeded' && setup.state !== 'skipped'
        && (setup.state !== 'failed' || input.setupRecovery === 'retry')) {
        if (setup.state === 'pending' || setup.state === 'running') {
            input.onProgress({ kind: 'setup_pending', managedId: machine.id, machineId: enrolledMachineId,
                state: setup.state, machineSetup: machine.machineSetup! });
        }
        const result = await execute('action.operations.get', {
            serverId: input.scope.serverId, machineId: enrolledMachineId, ...setup.operation, waitForTerminal: true,
        }, context);
        const outcome = classifyHomeActionOutcome(result);
        if (!current()) return fail('continuation_retired');
        if (outcome.kind !== 'completed') return unread(outcome.kind === 'failed' ? homeDomainFailureCode(outcome.failure) : 'approval_required',
            result.ok ? undefined : result);
        const found = ActionOperationGetV1ResponseSchema.parse(outcome.result);
        if (found.kind === 'not_found') return fail('operation_not_found');
        if (found.operation.operationId !== setup.operation.operationId || found.operation.scope.machineId !== enrolledMachineId
            || found.operation.scope.accountId !== input.scope.accountId) return fail('operation_scope_mismatch');
        observedOperation = found.operation;
    }
    if (input.setupRecovery || setup?.operation) {
        machine = await read();
        if (!current()) return fail('continuation_retired');
        if (!machine) return unread(readFailureCode, readFailure);
        if (machine.creationState !== 'active' || machine.allocation === 'confirmed-absent'
            || machine.enrolledMachineId !== enrolledMachineId) return fail('enrollment_retired');
        setupMachine = machine;
        setup = managedCreationSetup(machine);
    }
    if (setup?.state === 'failed') return fail(setup.errorCode ?? 'setup_failed');
    if (setup?.state === 'pending' || setup?.state === 'running') {
        input.onProgress({ kind: 'setup_pending', managedId: machine.id, machineId: enrolledMachineId,
            state: setup.state, machineSetup: machine.machineSetup!, ...(observedOperation ? { operation: observedOperation } : {}) });
        return { kind: 'pending', managedId: machine.id };
    }
    // The computer started the Session itself, unless it handed the Start back: then this app sends it. A computer this
    // app made without a controller got its Start inside the creation, and only its birth names that Session.
    if (machine.homeCreation ? !machine.homeCreation.errorCode : readManagedAcquireSessionStartV1(input.agentStart) && !machine.controller) {
        const outcome = classifyHomeActionOutcome(await execute('machines.managed.birth.get', { homeId: machine.homeId, managedId: machine.id }, context));
        if (!current()) return fail('continuation_retired');
        if (outcome.kind !== 'completed') return unread(outcome.kind === 'failed' ? homeDomainFailureCode(outcome.failure) : 'approval_required');
        const { source } = ManagedMachineBirthResultV1Schema.parse(outcome.result);
        if (source?.kind === 'session') childSessionId = source.sessionId;
    }
    input.onProgress({ kind: 'ready', managedId: machine.id, machineId: enrolledMachineId });
    const projectFiles = readManagedMachinePresetProjectFiles(machine);
    return { kind: 'enrolled', machine: { ...machine, enrolledMachineId }, ...(projectFiles ? { projectFiles } : {}),
        ...(childSessionId ? { childSessionId } : {}), ...(agentUpdate ? { agentUpdate } : {}) };
}
