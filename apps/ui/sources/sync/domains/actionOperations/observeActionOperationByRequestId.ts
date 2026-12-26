import type { ActionOperationListV2Request, ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import { MACHINE_RPC_UNREACHABLE_ERROR_CODE, RPC_ERROR_CODES, readRpcErrorCode } from '@happier-dev/protocol/rpc/errors';
import { getActionOperation, listActionOperations, listRequesterActionOperations } from '@/sync/ops/actionOperations';
import { isMachineRequestReachabilityFailure } from '@/sync/domains/machines/reachability/machineReachability';
import { isMachineStoppedAnsweringError } from '@/sync/runtime/orchestration/serverScopedRpc/machineRpcTimeoutError';
import { subscribeMachineRpcRecovery } from '@/sync/runtime/orchestration/serverScopedRpc/subscribeMachineRpcRecovery';
import { subscribeActionOperation } from './subscribeActionOperationByRequestId';
import { actionOperationStore, isActionOperationTerminal } from './actionOperationStore';

type OperationObservation = Readonly<{
    serverId: string;
    accountId: string;
    machineId: string;
    signal?: AbortSignal;
    /** Present owner progress while this same observer joins the terminal result. */
    onUpdate?: (operation: ActionOperationSnapshotV1) => void;
    /** A typed owner read refusal, distinct from a recoverable connection loss. */
    onUnavailable?: (errorCode: string) => void;
}>;

type RequestIdentity = NonNullable<ActionOperationListV2Request['requestIdentity']>;
type RequestObservation = Readonly<{
    requestIdentity: RequestIdentity;
    /** A scoped Action carrier can place the request on a Machine the requester cannot access directly. */
    requesterScopedLookup?: true;
    /** Keep following an issued request after its exact lookup returns no operation. */
    waitForPublication?: boolean;
    operationId?: never;
    actionId?: never;
}>;

export function observeActionOperationByRequestId(input: OperationObservation & RequestObservation): Promise<ActionOperationSnapshotV1 | null> {
    return observeActionOperation(input);
}

/** Follow an issued request or accepted operation through reconnect, then join its existing finite runner. */
export function observeActionOperation(input: OperationObservation & (
    RequestObservation
    | Readonly<{ operationId: string; actionId: string; requestIdentity?: never }>
)): Promise<ActionOperationSnapshotV1 | null> {
    return new Promise(resolve => {
        let finished = false;
        let reading = false;
        let activeWaitOperationId: string | null = null;
        let changedWhileReading = false;
        let retained: ActionOperationSnapshotV1 | null = null;
        let retainedComplete = false;
        const readController = new AbortController();
        const releases: Array<() => void> = [];
        const matches = (operation: ActionOperationSnapshotV1) => (input.requestIdentity
            ? operation.actionId === input.requestIdentity.actionId && operation.requestId === input.requestIdentity.requestId
            : operation.operationId === input.operationId && operation.actionId === input.actionId)
            && operation.scope.accountId === input.accountId
            && operation.scope.machineId === input.machineId;
        const finish = (operation: ActionOperationSnapshotV1 | null) => {
            if (finished) return;
            finished = true;
            releases.splice(0).forEach(release => release());
            readController.abort();
            // The finite owner may answer before its push reaches this client.
            // Publish that same complete result before a continuation consumes it.
            if (operation) actionOperationStore.mergeSnapshots({ serverId: input.serverId,
                snapshots: [operation], snapshotComplete: true });
            resolve(operation);
        };
        const read = async () => {
            if (finished) return;
            // Full reconciled records settle even failures without a result.
            // List summaries still need the owner read, including at the same revision.
            if (retained && retainedComplete && isActionOperationTerminal(retained.state)) {
                finish(retained);
                return;
            }
            if (reading) { changedWhileReading = true; return; }
            reading = true;
            try {
                if (!retained && input.requestIdentity) {
                    const page = await (input.requesterScopedLookup
                        ? listRequesterActionOperations({ ...input, requestIdentity: input.requestIdentity, signal: readController.signal })
                        : listActionOperations({ ...input, signal: readController.signal, request: { requestIdentity: input.requestIdentity } }));
                    if (finished) return;
                    // A push may have located this request while the list was in flight.
                    retained ??= page.items.find(matches) ?? null;
                    if (retained) input.onUpdate?.(retained);
                    if (finished) return;
                    // A missing operation leaves the outcome unknown. Discovery-only callers can present recovery now.
                    if (!retained && (page.items.length > 0 || input.waitForPublication === false)) {
                        finish(null);
                        return;
                    }
                }
                const selected = retained;
                const operationId = selected?.operationId ?? input.operationId;
                if (!operationId) return; // Publication or reconnect wakes this same observer; absence is not failure.
                activeWaitOperationId = operationId;
                const read = await getActionOperation({ ...input, signal: readController.signal,
                    operationId, waitForTerminal: true });
                if (finished) return;
                if (read.kind === 'not_found') {
                    actionOperationStore.markOperationUnavailable({ serverId: input.serverId, accountId: input.accountId,
                        machineId: input.machineId, operationId,
                        actionId: input.requestIdentity ? input.requestIdentity.actionId : input.actionId,
                        expectedRevision: selected?.revision });
                    if (retained?.revision === selected?.revision) { retained = null; retainedComplete = false; }
                    return;
                }
                if (!matches(read.operation) || read.operation.operationId !== operationId) { finish(null); return; }
                if (read.operation.revision < (retained?.revision ?? 0)) { changedWhileReading = true; return; }
                input.onUpdate?.(read.operation);
                finish(read.operation);
            } catch (error) {
                if (finished) return;
                const code = readRpcErrorCode(error);
                // The existing connection owner supplies the wake; never replay the effect or start a timer.
                if (!isMachineRequestReachabilityFailure(error) && !isMachineStoppedAnsweringError(error)
                    && code !== MACHINE_RPC_UNREACHABLE_ERROR_CODE && code !== RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE
                    && code !== RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE) {
                    if (code) input.onUnavailable?.(code);
                    finish(null);
                }
            } finally {
                reading = false;
                activeWaitOperationId = null;
                if (changedWhileReading) { changedWhileReading = false; void read(); }
            }
        };
        const abort = () => finish(null);
        input.signal?.addEventListener('abort', abort, { once: true });
        releases.push(() => input.signal?.removeEventListener('abort', abort));
        if (input.signal?.aborted) { finish(null); return; }
        const releaseObservation = subscribeActionOperation({ serverId: input.serverId, accountId: input.accountId,
            ...(input.requestIdentity ? { requestId: input.requestIdentity.requestId } : { operationId: input.operationId }),
            onUpdate: (operation, complete) => {
                if (!matches(operation)) return;
                retained = operation;
                retainedComplete = complete;
                input.onUpdate?.(operation);
                if (reading && activeWaitOperationId === operation.operationId
                    && !(complete && isActionOperationTerminal(operation.state))) return;
                void read();
            } });
        // Subscription immediately publishes a retained result when one exists.
        if (finished) { releaseObservation(); return; }
        releases.push(releaseObservation);
        releases.push(subscribeMachineRpcRecovery({ ...input, expectedAccountId: input.accountId }, () => { void read(); }));
        if (!reading && !finished) void read();
    });
}
