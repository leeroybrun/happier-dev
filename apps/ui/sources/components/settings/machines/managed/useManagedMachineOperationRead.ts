import { ActionOperationGetV1ResponseSchema, ActionOperationListV1ResponseSchema } from '@happier-dev/protocol/actions/operations/v1';
import { readActionErrorCodeV1, type ActionExecuteFailure, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { approveManagedMachineEnrollment } from '@happier-dev/protocol/machines/managed/installationResponse';
import type { ManagedMachineReadSnapshotV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import * as React from 'react';

import { useDestinationVisibility } from '@/components/appShell/workspace/destinationInstanceContext';
import { publishActionOperationObservation, reconcileActionOperationsOnce } from '@/sync/domains/actionOperations/actionOperationRuntime';
import { actionOperationSelectors } from '@/sync/domains/actionOperations/actionOperationSelectors';
import { actionOperationStore } from '@/sync/domains/actionOperations/actionOperationStore';
import { refreshActionOperationSnapshot } from '@/sync/domains/actionOperations/consumeActionOperationSnapshotPush';
import type { ServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import type { FrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { classifyHomeActionOutcome } from '@/sync/ops/home/homeActionOutcome';
import { isRuntimeActive, subscribeToRuntimeActiveChange } from '@/utils/runtime/isRuntimeActive';
import { currentManagedCreationOperation, readManagedInstallationPrompt } from './managedCreationPresentation';
import { isManagedMachineEnrollmentRequester } from './managedMachineCreation';

type EnrollmentAnswer = Parameters<Parameters<typeof approveManagedMachineEnrollment>[0]['respond']>[0];

/**
 * What is known of the work on a computer: not asked yet, answered (the operation store holds it, or there is none), or out
 * of reach. `signInOpen`: the answer to its sign-in question was refused, is left to the person or is held for approval, so the
 * question stands.
 */
export type ManagedMachineOperationRead = Readonly<{ kind: 'pending' }>
    | Readonly<{ kind: 'answered'; signInOpen?: Readonly<{ failure?: ActionExecuteFailure }> }> | Readonly<{ kind: 'unavailable'; code: string }>;

const PENDING: ManagedMachineOperationRead = { kind: 'pending' };

/**
 * Reads the work on one created computer into the operation store, for its page and for the New Session card that waits
 * for it. The managing computer pushes that work to its own Account only: whoever made the computer from another person's
 * preset reads it here, waits for its end while shown, and has their own sign-in to it answered.
 */
export function useManagedMachineOperationRead(input: Readonly<{
    machine: ManagedMachineReadSnapshotV1 | undefined;
    serverId: string;
    binding: ServerCredentialAccountScopeBinding | undefined;
    current: boolean;
    /** Its owner's own managing computer can be asked. */
    controllerAvailable: boolean;
    executeAction: FrontDoorActionExecute;
    /** Its result, or nothing where the caller shows a refusal itself. */
    respond: (answer: EnrollmentAnswer) => Promise<ActionExecuteResult | void>;
    /** An Action on this computer settled: its work is read again, through the Action that says so. */
    revision?: number;
    throughAction?: React.MutableRefObject<boolean>;
    /** The sign-in the person started here with "Give full access": that press answers its question once. */
    fullAccessOperationId?: { current: string | null };
}>): ManagedMachineOperationRead {
    const { machine, serverId, binding, executeAction, respond } = input;
    const creatorScoped = machine !== undefined && isManagedMachineEnrollmentRequester(machine, binding?.accountId);
    const destinationVisible = useDestinationVisibility();
    const runtimeActive = React.useSyncExternalStore(subscribeToRuntimeActiveChange, isRuntimeActive, isRuntimeActive);
    const observeCreator = creatorScoped && destinationVisible && runtimeActive;
    const controllerPair = machine?.controller;
    const subject = JSON.stringify([serverId, binding?.accountId, machine?.id, controllerPair?.machineId, controllerPair?.installationId]);
    const [answer, setAnswer] = React.useState<Readonly<{ subject: string; read: ManagedMachineOperationRead }> | null>(null);
    React.useEffect(() => {
        if (!machine || !input.current || !binding?.isCurrent()) return;
        if (creatorScoped && !observeCreator) return;
        let current = true;
        const abort = new AbortController();
        const retirement = binding.onRetire(() => { current = false; abort.abort(); });
        const shouldContinue = () => current && !abort.signal.aborted && binding.isCurrent();
        const settle = (read: ManagedMachineOperationRead) => { if (shouldContinue()) setAnswer({ subject, read }); };
        const unavailable = (scope: Readonly<{ serverId: string; accountId: string; machineId: string }>, error: unknown) => {
            if (!shouldContinue()) return;
            publishActionOperationObservation({ ...scope, observation: 'unavailable' });
            if (scope.machineId === controllerPair?.machineId) {
                settle({ kind: 'unavailable', code: readActionErrorCodeV1(error) ?? 'managed_request_failed' });
            }
        };
        if (creatorScoped && controllerPair) {
            const scope = { serverId, accountId: binding.accountId, machineId: controllerPair.machineId };
            const managed = { homeId: machine.homeId, managedId: machine.id };
            const context = { surface: 'ui' as const, authority: 'present_user' as const, serverId,
                expectedAccountId: binding.accountId, signal: abort.signal };
            void (async () => {
                await reconcileActionOperationsOnce({ scope, managedId: machine.id, shouldContinue, signal: abort.signal,
                    requireCurrentDomainFacts: true, list: async ({ request }) => {
                        const result = await executeAction('action.operations.list', { serverId,
                            machineId: controllerPair.machineId, managed, ...(request ?? {}) }, context);
                        if (!result.ok) throw Object.assign(new Error(result.error), { code: result.errorCode });
                        return ActionOperationListV1ResponseSchema.parse(result.result);
                    } });
                if (!shouldContinue()) return;
                settle({ kind: 'answered' });
                const observed = actionOperationSelectors.selectForManagedMachine(actionOperationStore.getSnapshot(), {
                    ...scope, homeId: machine.homeId, managedId: machine.id, enrolledMachineId: machine.enrolledMachineId, managedMachine: machine });
                const installation = currentManagedCreationOperation(machine, observed);
                if (!installation || installation.snapshot.state !== 'running') return;
                if (!readManagedInstallationPrompt(installation)) {
                    // The canonical runner waits on its store subscription, not a client timer or a second operation owner.
                    await refreshActionOperationSnapshot({ operation: installation, shouldContinue,
                        readSnapshot: async operationId => {
                            const result = await executeAction('action.operations.get', {
                                serverId, machineId: controllerPair.machineId, managed, operationId,
                                waitForTerminal: true, includeManagedPrompt: true,
                            }, context);
                            if (!result.ok) throw Object.assign(new Error(result.error), { code: result.errorCode });
                            return ActionOperationGetV1ResponseSchema.parse(result.result);
                        } });
                }
                if (!shouldContinue()) return;
                const latest = actionOperationSelectors.selectForManagedMachine(actionOperationStore.getSnapshot(), {
                    ...scope, homeId: machine.homeId, managedId: machine.id, enrolledMachineId: machine.enrolledMachineId, managedMachine: machine });
                const question = readManagedInstallationPrompt(currentManagedCreationOperation(machine, latest));
                if (question?.kind === 'auth.approveRemoteProvisioning' && latest) {
                    const { taskId, ...prompt } = question;
                    const fullAccess = latest.snapshot.operationId === input.fullAccessOperationId?.current;
                    // A computer that already works is asked again only for full access, which its person gives.
                    if (machine.enrolledMachineId && !fullAccess) return settle({ kind: 'answered', signInOpen: {} });
                    if (fullAccess && input.fullAccessOperationId) input.fullAccessOperationId.current = null;
                    const result = await approveManagedMachineEnrollment({ prompt, ...(fullAccess ? { fullAccess } : { unattended: true }),
                        correlation: { ...managed, serverId, operationId: latest.snapshot.operationId, taskId }, respond });
                    if (result && classifyHomeActionOutcome(result).kind !== 'completed') {
                        // Left to the person is a question, not a failure.
                        settle({ kind: 'answered', signInOpen: result.ok || result.errorCode === 'present_user_required' ? {} : { failure: result } });
                    }
                }
            })().catch(error => unavailable(scope, error));
        }
        const machineIds = [...new Set([...(input.controllerAvailable && !creatorScoped && controllerPair ? [controllerPair.machineId] : []),
            ...(machine.enrolledMachineId ? [machine.enrolledMachineId] : [])])];
        const throughAction = input.throughAction?.current === true;
        if (input.throughAction) input.throughAction.current = false;
        for (const machineId of machineIds) {
            const scope = { serverId, accountId: binding.accountId, machineId };
            const list = throughAction ? async ({ request }: Parameters<NonNullable<Parameters<typeof reconcileActionOperationsOnce>[0]['list']>>[0]) => {
                const result = await executeAction('action.operations.list', {
                    serverId, machineId, ...(request ?? {}),
                }, { surface: 'ui', authority: 'present_user', serverId, expectedAccountId: binding.accountId });
                if (!result.ok) throw Object.assign(new Error(result.error), { code: result.errorCode });
                return ActionOperationListV1ResponseSchema.parse(result.result);
            } : undefined;
            void reconcileActionOperationsOnce({ scope, shouldContinue, requireCurrentDomainFacts: true,
                ...(list ? { list } : {}) }).then(() => {
                if (machineId === controllerPair?.machineId) settle({ kind: 'answered' });
            }).catch(error => unavailable(scope, error));
        }
        return () => { current = false; abort.abort(); retirement.dispose(); };
    }, [binding, input.current, serverId, input.controllerAvailable, machine?.id,
        controllerPair?.machineId, controllerPair?.installationId, machine?.enrolledMachineId, input.revision,
        creatorScoped, observeCreator, machine?.homeId, machine?.intentRevision, machine?.allocation, machine?.resource]);
    return answer?.subject === subject ? answer.read : PENDING;
}
