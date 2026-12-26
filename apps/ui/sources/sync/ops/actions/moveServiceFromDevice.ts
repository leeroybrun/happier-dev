import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { isPresentUserHostInvocation } from '@happier-dev/protocol/actions/invocationAuthority';
import { projectActionOperationFailure } from '@happier-dev/protocol/actions/operations/actionOperationFailure';
import { ProjectWorkerStatusResultV1Schema } from '@happier-dev/protocol/actions/specs/projectWorkers';
import { WorkspaceSyncRelationshipFlushActionOutputV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { createProjectServiceMoveChildPorts, createProjectServiceRelocation, refuseProjectServiceMove } from '@happier-dev/protocol/workspaces/projectServiceRelocationCoordinatorV1';
import { projectServiceMoveInspectionInput, projectServiceMoveStartInput, projectServiceMoveStatusInput, type ProjectServiceRelocateInputV1 } from '@happier-dev/protocol/workspaces/projectServiceRelocationV1';
import type { ProjectSetupConsentFailureDetailsV1 } from '@happier-dev/protocol/actions/projectSetupConsentFailure';
import { isManagedWorkspaceRefV2 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { workspaceAddressFromRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { prepareWorkspaceSyncBetween, resolveWorkspaceSyncWorkerTarget } from '@happier-dev/protocol/workspaces/workspaceSyncWorkerPreparationV1';
import { createUiProjectAccountRowsClient } from '@/sync/api/projects/projectAccountRowsClient';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import type { LazyActionAccountContext } from './actionAccountContext';
import { isUiAccountActionForeignMachine } from './accountActionDeps';
import { readUiWorkspaceSyncChildMachineFacts } from '../workspaceSyncChildMachineFacts';

/** Another person's computer can't read an encrypted person's folder links, so this device takes the steps of their Move. */
export async function movesServiceFromDevice(account: LazyActionAccountContext, move: Pick<ProjectServiceRelocateInputV1, 'sourceMachineId'> & Readonly<{
    currentTarget: Readonly<{ machineId: string }>;
    selectedTarget: Readonly<{ machineId: string }>;
}>, context: ActionExecutorContext): Promise<boolean> {
    return isPresentUserHostInvocation(context)
        && [move.sourceMachineId, move.currentTarget.machineId, move.selectedTarget.machineId]
            .some(machineId => machineId !== undefined && isUiAccountActionForeignMachine(account, machineId))
        && await account.resolveAccountMode(context.signal) === 'e2ee';
}

export type ReviewProjectServiceMoveSetup = (review: Readonly<{
    workspace: ReturnType<typeof workspaceAddressFromRefV1>;
    targetId: string;
    consent: ProjectSetupConsentFailureDetailsV1;
    signal?: AbortSignal;
}>) => Promise<boolean>;

/** Each step is a request the person can already make; each computer receives only its own folder rows. */
export async function moveServiceFromDevice(account: LazyActionAccountContext, move: ProjectServiceRelocateInputV1,
    context: ActionExecutorContext, reviewSetupConsent?: ReviewProjectServiceMoveSetup) {
    const { createDefaultActionExecutor } = await import('./defaultActionExecutor');
    // The Move's own rule has asked the person or let it start, and covers each step it consists of, as on a computer that does it.
    const execute = (actionId: ActionId, input: unknown) => createDefaultActionExecutor().executeConfirmed(actionId, input,
        { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: account.serverId, expectedAccountId: account.accountId });
    let rows: ReturnType<typeof readRows> | undefined;
    const readRows = async (signal?: AbortSignal) => {
        const read = await createUiProjectAccountRowsClient(account).read(signal);
        if (read.status !== 'ready' || read.coverage !== 'complete') {
            throw Object.assign(new Error('workspace_refs_unavailable'), { code: 'workspace_refs_unavailable' });
        }
        const { serverId } = move.workspace;
        const workspaceRefs = read.workspaceRefs.filter(ref => areServerProfileIdentifiersEquivalent(ref.serverId, serverId)).map(ref => ({ ...ref, serverId }));
        const machineIds = workspaceRefs.flatMap(ref => !isManagedWorkspaceRefV2(ref)
            && (ref.id === move.workspace.refId || ref.machineId === move.selectedTarget.machineId) ? [ref.machineId] : []);
        const childMachines = await (await readUiWorkspaceSyncChildMachineFacts(account, signal)).readChildMachines(machineIds);
        return { workspaceRefs, relationships: read.relationships, childMachines: childMachines.map(fact => ({ ...fact, serverId })) };
    };
    const readOnce = (signal?: AbortSignal) => rows ??= readRows(signal);
    const copy = async (targetWorkspaceRefId: string, signal?: AbortSignal) => prepareWorkspaceSyncBetween({
        serverId: move.workspace.serverId, sourceWorkspaceRefId: move.workspace.refId, targetWorkspaceRefId,
        readCurrent: () => readOnce(signal),
        flush: async (relationshipId, _signal, { relationship }) => {
            const result = await execute('workspace.sync.relationship.flush', { controllerMachineId: relationship.controllerMachineId, relationshipId });
            if (!result.ok) throw Object.assign(new Error(result.error ?? result.errorCode), { code: result.errorCode });
            return WorkspaceSyncRelationshipFlushActionOutputV1Schema.parse(result.result).status;
        },
        ...(signal ? { signal } : {}),
    });
    // Leaving the page ends a Move that hasn't stopped anything yet. After that it runs to its end.
    const leaving = new AbortController();
    const leave = () => leaving.abort();
    if (context.signal?.aborted) leave();
    else context.signal?.addEventListener('abort', leave, { once: true });
    let stopped = false;
    const relocate = createProjectServiceRelocation({
        ...createProjectServiceMoveChildPorts(move, execute, {
            readIncumbentWorkspace: async signal => (await readOnce(signal)).workspaceRefs.find(ref =>
                ref.machineId === move.currentTarget.machineId && ref.id === move.currentTarget.workspaceId),
            readSetupInspectionInput: async (_signal, destination) => projectServiceMoveInspectionInput(destination, true),
            ...(reviewSetupConsent ? { reviewSetupConsent: (destination, consent, signal) =>
                reviewSetupConsent({
                    workspace: workspaceAddressFromRefV1(destination),
                    targetId: projectServiceMoveStartInput(move, destination).targetId,
                    consent, signal,
                }) } : {}),
        }),
        resolveDestination: async (_request, signal) => {
            try {
                const target = resolveWorkspaceSyncWorkerTarget({ serverId: move.workspace.serverId, sourceWorkspaceRefId: move.workspace.refId,
                    targetMachineId: move.selectedTarget.machineId, ...await readOnce(signal) });
                if (!target.ok) return refuseProjectServiceMove(target.errorCode);
                const selected = { status: 'resolved' as const, workspace: target.target };
                if (selected.workspace.machineId === move.currentTarget.machineId && selected.workspace.id === move.currentTarget.workspaceId) return selected;
                // The other person's computer answers this for its own Account only; its Start decides for the guest.
                if (!isUiAccountActionForeignMachine(account, move.selectedTarget.machineId)) {
                    const result = await execute('projects.worker.status', projectServiceMoveStatusInput(move, move.selectedTarget.machineId));
                    if (!result.ok) return refuseProjectServiceMove(result.errorCode, result.error, result.failureCause);
                    const status = ProjectWorkerStatusResultV1Schema.safeParse(result.result);
                    if (!status.success) return refuseProjectServiceMove('project_worker_status_unavailable');
                    if (!status.data.eligible) return refuseProjectServiceMove(`project_worker_${status.data.explanation}`);
                }
                // While the service still runs, this tells a conflict, a pause or an unreachable computer, and leaves little to copy after Stop.
                const prepared = await copy(selected.workspace.id, signal);
                return prepared.ok ? selected : refuseProjectServiceMove(prepared.errorCode);
            } catch (error) {
                signal?.throwIfAborted();
                const failure = projectActionOperationFailure(error, 'workspace_sync_source_unavailable');
                return refuseProjectServiceMove(failure.errorCode, failure.error, failure.failureCause);
            }
        },
        handoffPrepareBetween: ({ targetWorkspaceRefId }, signal) => copy(targetWorkspaceRefId, signal),
    });
    try {
        const outcome = await relocate(move, { signal: leaving.signal, updateProgress: ({ phase }) => {
            if (phase === 'stopping') context.signal?.removeEventListener('abort', leave);
            if (phase === 'stopped') stopped = true;
        } });
        if (outcome.ok) return outcome.result;
        return stopped ? { ...outcome, details: { ...asRecord(outcome.details), serviceStopped: true } } satisfies ActionExecuteFailure : outcome;
    } finally {
        context.signal?.removeEventListener('abort', leave);
    }
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : {};
}
