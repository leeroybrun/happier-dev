import { bindManagedRunStartV1, type ManagedAcquireRunStartV1 } from '@happier-dev/protocol/machines/managed/agentStartV1';
import { ManagedMachineActionOutputSchemasV1, unwrapManagedMachineReadV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { WorkflowRunStartRequestV1 } from '@happier-dev/protocol/workflows/actionsV1';
import { deriveWorkflowReplacementId } from '@happier-dev/protocol/workflows/workflowInvocationIdentityV1';
import { placeWorkflowPoolRunV1, type WorkflowPoolPlacementV1, type WorkflowProjectTargetV1, type WorkflowTriggerProjectV1 } from '@happier-dev/protocol/workflows/workflowWorkspaceV1';

import { randomUUID } from '@/platform/randomUUID';
import { MachinePoolActionError } from '@/sync/api/machines/machinePoolActions';
import { listMachinePoolComputerIds } from '@/components/machines/pools/machinePoolRowPresentation';
import { isManagedMachineAsleep, ManagedMachineReadError, readManagedMachineCreation, runManagedMachineCreation, settleEarlierManagedCreation, takesPoolWorkAfterFullAccess } from '@/components/settings/machines/managed/managedMachineCreation';
import type { ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { storage } from '@/sync/domains/state/storage';
import { createManagedMachineSelectionDraft, managedMachinePresetOrigin, type ManagedMachineAcquisitionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import type { WorkflowComputerRefusalDetails, WorkflowFullPoolDetails, WorkflowPresetBusyDetails } from '@/components/workflows/presentation/workflowProblemPresentation';
import { WorkflowActionError } from '@/sync/domains/workflows/workflowActionError';
import { buildWorkflowRunListFilter, listWorkflowRuns } from '@/sync/domains/workflows/workflowRunListActions';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { MachinePoolActionRefusedError, resolveMachinePool } from '@/sync/ops/machinePools';
import { createMachinePresetCollectionClient } from '@/sync/ops/machines/machinePresetCollectionClient';
import { t } from '@/text';

type PresetIdentity = Readonly<{ homeId: string; id: string }>;
type RunPreset = Awaited<ReturnType<typeof readRunPreset>>;

/** A computer one start asked for at one place, kept so that its next press goes on with it. */
type WorkflowRunComputer = Pick<ManagedMachineAcquisitionDraft, 'requestId' | 'managedId' | 'operation'>
    & Readonly<{ preset?: Readonly<{ id: string; revision: number }>;
        /** The Run that computer was asked to start by itself. It counts until its start is refused. */
        run?: ManagedAcquireRunStartV1 }>;
/** By place: a changed place has a computer of its own. The start's owner keeps this until its Run is accepted. */
export type WorkflowRunComputers = Map<string, WorkflowRunComputer>;
export type WorkflowRunComputerRequest = Readonly<{ runId: string; computers: WorkflowRunComputers;
    /** What this press starts. The Home keeps it for a computer it makes, so the Run starts there with this page closed. */
    start: Pick<ManagedAcquireRunStartV1, 'workflowRun' | 'originSessionId'>;
    /** So the start panel can say what happens to the computer this press now waits for. */
    onRequest: (computer: WorkflowRunPendingComputer) => void }>;
/** The request for a computer, and its setup's name when the App makes it itself: then the Run starts from this page only. */
export type WorkflowRunPendingComputer = Readonly<{ requestId: string; keepOpenFor?: string }>;
/** Where the Run goes. `input` is the start its computer was given: this page sends the same one, so both start one Run. */
export type WorkflowRunComputerPlacement = Readonly<{ project: WorkflowProjectTargetV1; input?: WorkflowRunStartRequestV1 }>;

function refuse(code: string, rawDetails?: unknown): never {
    throw new WorkflowActionError({ message: code, rawCode: code, rawDetails });
}

async function withRunSignal<T>(lifetime: ActiveServerAccountScopeLifetime, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const retired = new AbortController();
    const retirement = lifetime.onRetire(() => retired.abort());
    try { return await work(retired.signal); }
    finally { retirement.dispose(); }
}

async function readRunPreset({ homeId, id }: PresetIdentity, { scope }: ActiveServerAccountScopeLifetime) {
    const read = await createMachinePresetCollectionClient(scope, homeId).read('machines.presets.get', { homeId, id });
    if (read.kind !== 'succeeded') refuse(read.kind === 'failed' ? read.code : 'approval_required');
    if (read.value.kind !== 'found') refuse(read.value.code);
    return read.value.preset;
}

/** A placement owner's refusal under its own code. */
function toWorkflowRefusal(error: unknown): unknown {
    if (error instanceof WorkflowActionError) return error;
    if (error instanceof ManagedMachineReadError) return new WorkflowActionError({ message: error.code, rawCode: error.code, actionFailure: error.failure });
    const code = error instanceof MachinePoolActionRefusedError ? error.errorCode
        : error instanceof MachinePoolActionError ? error.detail?.code
            : error instanceof Error && 'code' in error && error.code === 'earlier_creation_not_ended' ? error.code : undefined;
    return code ? new WorkflowActionError({ message: code, rawCode: code }) : error;
}

type RunComputerPlace = Readonly<{ key: string; homeId: string; run: WorkflowRunComputerRequest; lifetime: ActiveServerAccountScopeLifetime }>;

function createRunComputerDraft(preset: RunPreset, pool?: Readonly<{ poolId: string; revision: number }>) {
    return createManagedMachineSelectionDraft({ deferredAuthorPreset: true,
        selection: { kind: 'preset', homeId: preset.homeId, id: preset.id, revision: pool?.revision ?? preset.revision, ...(pool ? { poolId: pool.poolId } : {}) },
        presetContentOverride: { content: preset.recipientProjection.content },
        presetOrigin: { ...managedMachinePresetOrigin(preset), name: preset.name } });
}

/**
 * The computer this start already asked for at this place, or the request for its first one. One that is over gives way to a
 * new request, and what is left of it goes first, as for a new Session, so a new try never leaves two.
 */
async function takeUpRunComputer({ key, homeId, run, lifetime }: RunComputerPlace): Promise<WorkflowRunComputer & Readonly<{ retryInstallation?: true }>> {
    const { scope } = lifetime;
    // Without that memory (a reopened App) only a Run that keeps its id, as a plan review does, asks for the same computer.
    const known = run.computers.get(key) ?? { requestId: deriveWorkflowReplacementId(['workflow.run.computer', run.runId, key]) };
    const execute = createFrontDoorActionExecute();
    return await withRunSignal(lifetime, async signal => {
        const context = { surface: 'ui' as const, authority: 'present_user' as const, serverId: scope.serverId, expectedAccountId: scope.accountId, signal };
        const earlier = await settleEarlierManagedCreation(execute, { ...known, selection: { homeId } }, context);
        if (earlier.kind === 'none') return known;
        const { managedId } = earlier;
        if (earlier.kind !== 'ended') {
            const preset = known.preset ?? (await readManagedMachineCreation(execute, { homeId, managedId }, context))?.preset;
            if (!preset) refuse('managed_not_found');
            if (earlier.kind !== 'leftover') return { ...known, managedId, preset: { id: preset.id, revision: preset.revision },
                ...(earlier.kind === 'installation' ? { retryInstallation: true as const } : {}) };
            const draft = createRunComputerDraft(await readRunPreset({ homeId, id: preset.id }, lifetime));
            const removed = await runManagedMachineCreation({ draft, acquisition: { requestId: known.requestId, managedId, selection: draft.selection },
                scope, signal, isCurrent: lifetime.isCurrent, setupRecovery: 'delete', reviewDelete: async () => true,
                onAcquisitionChange: () => {}, onProgress: () => {}, onApprovalPending: () => refuse('approval_required') });
            if (removed.kind !== 'delete_requested') refuse(removed.kind === 'failed' ? removed.code : 'earlier_creation_not_ended');
        }
        const next = { requestId: randomUUID() };
        run.computers.set(key, next);
        return next;
    });
}

function sameRunExceptId(left: ManagedAcquireRunStartV1, right: ManagedAcquireRunStartV1): boolean {
    return sameStrictJsonValue(left, { ...right, workflowRun: { ...right.workflowRun, runId: left.workflowRun.runId } });
}

/** This person's computers on the Home, as its list has them now. */
async function listComputers(homeId: string, { scope }: ActiveServerAccountScopeLifetime) {
    const listed = await createFrontDoorActionExecute()('machines.managed.list', { homeId },
        { surface: 'ui', authority: 'present_user', serverId: scope.serverId, expectedAccountId: scope.accountId });
    const read = listed.ok ? ManagedMachineActionOutputSchemasV1['machines.managed.list'].safeParse(listed.result) : null;
    return (read?.data?.machines ?? []).map(unwrapManagedMachineReadV1);
}

/** Whether a Pool that may start no more has computers that would take its work again with full access. */
async function hasRestrictedPoolComputers({ homeId, lifetime }: RunComputerPlace, poolId: string): Promise<boolean> {
    const { serverId, accountId } = lifetime.scope;
    const pool = storage.getState().machinePoolListByServerId[serverId]?.find(view => view.pool.id === poolId);
    const ids = new Set(pool ? listMachinePoolComputerIds(pool) : []);
    return ids.size > 0 && (await listComputers(homeId, lifetime)).some(machine => machine.enrolledMachineId !== undefined
        && ids.has(machine.enrolledMachineId) && takesPoolWorkAfterFullAccess(
            resolveServerScopedMachine(storage.getState(), serverId, machine.enrolledMachineId), machine, accountId));
}

/** The Preset has no free computer. Says which Run has the one it made, or that this one is still being made for the press before. */
async function refuseFullPreset({ homeId, lifetime }: RunComputerPlace, presetId: string): Promise<never> {
    const { scope } = lifetime;
    const machines = (await listComputers(homeId, lifetime)).filter(machine => machine.preset?.id === presetId && machine.archivedAt === undefined);
    if (machines.some(machine => machine.homeCreation?.pending && !machine.enrolledMachineId)) refuse('computer_still_being_made');
    const busy = (run?: WorkflowPresetBusyDetails['run']): never => refuse('preset_limit_reached', { serverId: scope.serverId, ...(run ? { run } : {}) } satisfies WorkflowPresetBusyDetails);
    for (const { homeCreation, enrolledMachineId } of machines) {
        // It was woken or made for that Run and has yet to start it.
        if (homeCreation?.pending && homeCreation.run) busy({ id: homeCreation.run.runId, title: homeCreation.run.title ?? t('workflows.run.untitled'), exists: false });
        if (!enrolledMachineId) continue;
        // Why this press is refused is already known, so a list that can't be read only leaves the name out.
        const page = await listWorkflowRuns({ filter: buildWorkflowRunListFilter(`machine:${enrolledMachineId}`), limit: 1, accountLifetime: lifetime }).catch(() => null);
        const run = page?.runs[0];
        const metadata = run && page.metadataByRunId[run.id];
        if (run) busy({ id: run.id, title: metadata?.kind === 'available' ? metadata.value.title : t('workflows.run.untitled'), exists: true });
    }
    return busy();
}

/** Asks for the Run's computer, so asking again finds the same one, and waits until it is ready. */
async function makeRunComputer(preset: RunPreset, pool: Readonly<{ poolId: string; revision: number }> | undefined,
    placement: Pick<WorkflowPoolPlacementV1, 'projectFiles' | 'projectFilesSource'>, computer: Awaited<ReturnType<typeof takeUpRunComputer>>,
    place: RunComputerPlace): Promise<WorkflowRunComputerPlacement> {
    const { key, homeId, run, lifetime } = place;
    const draft = createRunComputerDraft(preset, pool);
    const { requestId, managedId, operation, retryInstallation } = computer;
    const { projectFiles, projectFilesSource } = placement;
    const asked: ManagedAcquireRunStartV1 = { ...run.start, ...(projectFiles ? { projectFiles } : {}), ...(projectFilesSource ? { projectFilesSource } : {}) };
    // The computer may have started the Run of the press before, so asking for the same again joins that one.
    const start = computer.run && sameRunExceptId(computer.run, asked) ? computer.run : asked;
    const handed = draft.presetOrigin?.homeCreates && !managedId ? start : computer.run;
    const keep = (made: Pick<ManagedMachineAcquisitionDraft, 'managedId' | 'operation'>) => run.computers.set(key,
        { requestId, managedId: made.managedId, operation: made.operation, preset: { id: preset.id, revision: draft.selection.revision },
            ...(handed ? { run: handed } : {}) });
    keep({ managedId, operation });
    run.onRequest({ requestId, ...(draft.presetOrigin?.homeCreates ? {} : { keepOpenFor: preset.name }) });
    const made = await withRunSignal(lifetime, async signal => await runManagedMachineCreation({ draft, ...(pool ? {} : { reuse: true }),
        ...(handed && !managedId ? { agentStart: handed } : {}), scope: lifetime.scope, signal, isCurrent: lifetime.isCurrent, retryInstallation,
        acquisition: { requestId, selection: draft.selection, ...(managedId ? { managedId } : {}), ...(operation ? { operation } : {}) },
        onAcquisitionChange: keep, onProgress: () => {}, onApprovalPending: () => refuse('approval_required') }));
    if (made.kind !== 'enrolled') {
        const code = made.kind === 'failed' ? made.code : 'computer_still_being_made';
        if (code === 'preset_limit_reached') await refuseFullPreset(place, preset.id);
        refuse(code, made.kind === 'failed' && made.startsWithoutAccountKey ? { startsWithoutAccountKey: true } satisfies WorkflowComputerRefusalDetails : undefined);
    }
    // The Home kept nothing of the Run, so a computer that is still off is woken from this page.
    if (handed && !made.machine.homeCreation && isManagedMachineAsleep(made.machine)) run.onRequest({ requestId, keepOpenFor: preset.name });
    return bindManagedRunStartV1(start, { homeId, managedId: made.machine.id, machineId: made.machine.enrolledMachineId });
}

/**
 * A Run started by hand on a Preset the Home creates from goes to a computer the Home gives it, like a scheduled one: the
 * Preset's own free computer, or a new one. Asking again for the same start finds the same computer. A Preset with a
 * controller keeps its placement: that computer takes the Run and makes the cloud computer itself, so without one there
 * is nowhere to start.
 */
export async function resolveWorkflowRunPresetMachine(project: WorkflowTriggerProjectV1, run: WorkflowRunComputerRequest,
    lifetime: ActiveServerAccountScopeLifetime): Promise<WorkflowRunComputerPlacement> {
    const placement = project.sessionPlacement;
    const asPlaced = () => project.machineId === undefined ? refuse('target_unavailable') : { project };
    if (placement?.kind !== 'preset' || placement.homeId !== getServerProfileById(lifetime.scope.serverId)?.serverIdentityId) return asPlaced();
    const { homeId } = placement;
    const preset = await readRunPreset({ homeId, id: placement.presetId }, lifetime);
    if (!managedMachinePresetOrigin(preset).homeCreates) return asPlaced();
    // A changed setup makes another computer than the one asked for before.
    const place = { key: JSON.stringify(['preset', homeId, preset.id, preset.revision]), homeId, run, lifetime };
    try {
        return await makeRunComputer(preset, undefined, { ...placement, projectFiles: placement.projectFiles ?? preset.projectFiles },
            await takeUpRunComputer(place), place);
    } catch (error) { throw toWorkflowRefusal(error); }
}

/**
 * A Run started by hand on a Machine Pool goes where the Pool says: a computer it has, or a new one from the saved setup
 * it names, which then counts toward that Pool. A start that already asked for a computer goes on with that one, also when
 * it filled the Pool.
 */
export async function resolveWorkflowRunPoolMachine(placement: WorkflowPoolPlacementV1, run: WorkflowRunComputerRequest,
    lifetime: ActiveServerAccountScopeLifetime): Promise<WorkflowRunComputerPlacement> {
    const { scope } = lifetime;
    const { homeId, poolId } = placement;
    if (homeId !== getServerProfileById(scope.serverId)?.serverIdentityId) refuse('target_unavailable');
    const place = { key: JSON.stringify(['pool', homeId, poolId]), homeId, run, lifetime };
    try {
        const computer = await takeUpRunComputer(place);
        let start = computer.managedId ? computer.preset : undefined;
        if (!start) {
            const resolved = await resolveMachinePool(scope.serverId, { poolId, requestKey: computer.requestId, purpose: 'session' },
                { expectedAccountId: scope.accountId });
            if (resolved.kind === 'resolved') return { project: placeWorkflowPoolRunV1({ serverId: scope.serverId, machineId: resolved.machineId }, placement) };
            if (resolved.kind === 'unavailable' && resolved.reason === 'maximum_reached' && await hasRestrictedPoolComputers(place, poolId))
                refuse('maximum_reached', { restrictedComputers: true } satisfies WorkflowFullPoolDetails);
            if (resolved.kind === 'unavailable') refuse('target_unavailable', resolved);
            start = resolved.preset;
        }
        const preset = await readRunPreset({ homeId, id: start.id }, lifetime);
        return await makeRunComputer(preset, { poolId, revision: start.revision }, placement, computer, place);
    } catch (error) { throw toWorkflowRefusal(error); }
}
