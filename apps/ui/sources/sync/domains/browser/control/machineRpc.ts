import { DaemonBrowserControlDispatchRequestV1Schema, DaemonBrowserControlDispatchResponseV1Schema, DaemonBrowserViewListRequestV1Schema, DaemonBrowserViewListResponseV1Schema, DaemonBrowserViewWatchRequestV1Schema, type BrowserDaemonViewV1, type BrowserCommandDispatchResultV1, type BrowserCommandV1 } from '@happier-dev/protocol/browser/control/v1';
import type { BrowserEventV1 } from '@happier-dev/protocol/browser/events/v1';
import { isRpcMethodNotFoundResult, RPC_METHODS } from '@happier-dev/protocol/rpc';
import { isRpcMethodNotFoundError } from '@happier-dev/protocol/rpcErrors';
import { BrowserBridgeStatusResultV1Schema, BrowserBridgeStatusWatchRequestV1Schema,
    type BrowserBridgeStatusResultV1 } from '@happier-dev/protocol/actions/browserBridgeActions';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';

import { createMachineRpcReadAdmission, type MachineRpcReadAdmission } from '@/sync/runtime/orchestration/serverScopedRpc/machineRpcReadAdmission';
import { machineRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc';
import { projectMachineActionRpcFailure, readMachineDaemonRpcFailureEnvelope,
    type MachineDaemonRpcFailure } from '@/sync/domains/machines/machineDaemonRpcErrors';
import { sessionRpcWithServerScope, sessionRpcWithServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc';

/**
 * UI→daemon BrowserCommandV1 transport (W2-A-1 / A3).
 *
 * A daemon-authoritative view (`chromiumSidecar`/`streamedBrowserSurface`) is owned by the daemon
 * control broker, so its navigate/reload/stop/close/setTarget commands cannot be applied locally —
 * the control reducer emits a `daemonCommand` effect and calls `sendDaemonCommand`. This module is
 * that transport: it uses the caller's admitted Machine or Session RPC scope to reach the same
 * `createBrowserDaemonControlRoutes` broker the agent execution-run path uses. The user-initiated
 * `ui` path is never approval-floored;
 * the agent path stays floored at the action surface.
 */

export type BrowserDaemonControlDispatchClientInput = Readonly<{
    machineId?: string;
    sessionId?: string;
    serverId: string;
    command: BrowserCommandV1;
    signal?: AbortSignal;
}>;

export type BrowserDaemonControlDispatchClientResult =
    | Readonly<{ ok: true; result: BrowserCommandDispatchResultV1 }>
    | BrowserDaemonControlFailure;

type BrowserDaemonControlFailure = Readonly<{ ok: false; reason: BrowserDaemonControlFailureReason }>
    & Omit<MachineDaemonRpcFailure, 'reason'> & Readonly<{ error?: string }>;

type BrowserDaemonControlFailureReason = 'managed_package_missing' | 'unavailable' | 'invalid_response' | 'request_failed';

function readControlFailure(value: unknown): BrowserDaemonControlFailure | null {
    const failure = projectMachineActionRpcFailure(value);
    if (isRpcMethodNotFoundError(value) || isRpcMethodNotFoundResult(value)) {
        return { ok: false, ...failure, reason: 'unavailable' };
    }
    return failure && { ...failure, reason: failure.errorCode === 'managed_package_missing'
        ? 'managed_package_missing' : 'request_failed' };
}

/** The caller supplies its admitted transport scope; a discovered Machine id grants no Machine authority. */
async function browserRpc<R, A>(input: Readonly<{
    machineId?: string; sessionId?: string; serverId: string; accountId?: string;
    /** Machine RPC: caller cancellation owns the admitted operation (the same contract as `machineRpcWithServerScope`). */
    method: string; payload: A; signal?: AbortSignal; operationTimeoutMs?: null; readAdmission?: MachineRpcReadAdmission;
}>): Promise<R> {
    if (input.sessionId) {
        const request = { sessionId: input.sessionId, method: input.method, payload: input.payload, signal: input.signal };
        return input.accountId
            ? sessionRpcWithServerAccountScope<R, A>({ ...request, scope: { serverId: input.serverId, accountId: input.accountId } })
            : sessionRpcWithServerScope<R, A>({ ...request, serverId: input.serverId });
    }
    if (!input.machineId) throw new Error('browser_control_route_unavailable');
    return machineRpcWithServerScope<R, A>({ ...input, machineId: input.machineId });
}

/** Personal Chrome status stays on the Machine route, even when opened from a Session. */
export async function watchBrowserBridgeStatusViaMachineRpc(input: Readonly<{
    machineId: string; serverId: string; browserSessionId?: string; known: BrowserBridgeStatusResultV1; signal: AbortSignal;
}>): Promise<Readonly<{ kind: 'status'; status: BrowserBridgeStatusResultV1 }>
    | Readonly<{ kind: 'failure'; failure: ActionExecuteFailure | null }>> {
    try {
        const { machineId, serverId, browserSessionId, known, signal } = input;
        const payload = BrowserBridgeStatusWatchRequestV1Schema.parse({ machineId, browserSessionId, known });
        const raw = await browserRpc<unknown, typeof payload>({ machineId, serverId, signal, payload,
            method: RPC_METHODS.DAEMON_BROWSER_BRIDGE_STATUS_WATCH, operationTimeoutMs: null });
        const parsed = BrowserBridgeStatusResultV1Schema.safeParse(raw);
        return parsed.success ? { kind: 'status', status: parsed.data } : { kind: 'failure', failure: readMachineDaemonRpcFailureEnvelope(raw) };
    } catch (error) {
        return { kind: 'failure', failure: readMachineDaemonRpcFailureEnvelope(error) };
    }
}

/** Session-filtered discovery from the same daemon owner as navigation and automation. */
export async function listBrowserDaemonViewsViaMachineRpc(input: Readonly<{
    machineId?: string; sessionId?: string; serverId: string; accountId?: string; browserSessionId: string; signal?: AbortSignal;
}>): Promise<Readonly<{ ok: true; views: readonly BrowserDaemonViewV1[]; machineId?: string }>
    | BrowserDaemonControlFailure> {
    if (input.signal?.aborted) return { ok: false, reason: 'request_failed' };
    try {
        const payload = DaemonBrowserViewListRequestV1Schema.parse({ machineId: input.machineId,
            browserSessionId: input.browserSessionId });
        const raw = await browserRpc<unknown, typeof payload>({ machineId: input.machineId, sessionId: input.sessionId,
            serverId: input.serverId, accountId: input.accountId, method: RPC_METHODS.DAEMON_BROWSER_VIEW_LIST, payload,
            ...(input.signal ? { signal: input.signal } : {}),
            ...(!input.sessionId && input.machineId ? {
                readAdmission: createMachineRpcReadAdmission([
                    RPC_METHODS.DAEMON_BROWSER_VIEW_LIST,
                    input.machineId,
                    input.serverId,
                    input.accountId ?? null,
                    input.browserSessionId,
                ]),
            } : {}) });
        const failure = readControlFailure(raw);
        if (failure) return failure;
        const parsed = DaemonBrowserViewListResponseV1Schema.safeParse(raw);
        return parsed.success ? { ok: true, views: parsed.data.views, ...(parsed.data.machineId ? { machineId: parsed.data.machineId } : {}) } : { ok: false, reason: 'invalid_response' };
    } catch (error) { return readControlFailure(error) ?? { ok: false, reason: 'request_failed' }; }
}

/** The broker parks this read until the Session's native view membership changes. */
export async function watchBrowserDaemonViewsViaMachineRpc(input: Readonly<{
    machineId?: string; sessionId?: string; serverId: string; accountId: string; browserSessionId: string;
    knownViewIds: readonly string[]; signal: AbortSignal;
}>): ReturnType<typeof listBrowserDaemonViewsViaMachineRpc> {
    if (input.signal.aborted) return { ok: false, reason: 'request_failed' };
    try {
        const payload = DaemonBrowserViewWatchRequestV1Schema.parse({ machineId: input.machineId,
            browserSessionId: input.browserSessionId, knownViewIds: input.knownViewIds });
        const raw = await browserRpc<unknown, typeof payload>({ machineId: input.machineId, sessionId: input.sessionId,
            serverId: input.serverId, accountId: input.accountId, method: RPC_METHODS.DAEMON_BROWSER_VIEW_WATCH,
            payload, signal: input.signal, operationTimeoutMs: null });
        const failure = readControlFailure(raw);
        if (failure) return failure;
        const parsed = DaemonBrowserViewListResponseV1Schema.safeParse(raw);
        return parsed.success ? { ok: true, views: parsed.data.views, ...(parsed.data.machineId ? { machineId: parsed.data.machineId } : {}) } : { ok: false, reason: 'invalid_response' };
    } catch (error) { return readControlFailure(error) ?? { ok: false, reason: 'request_failed' }; }
}

export async function dispatchBrowserDaemonControlCommandViaMachineRpc(
    input: BrowserDaemonControlDispatchClientInput,
): Promise<BrowserDaemonControlDispatchClientResult> {
    if (input.signal?.aborted) {
        return { ok: false, reason: 'request_failed' };
    }
    try {
        const payload = DaemonBrowserControlDispatchRequestV1Schema.parse({
            machineId: input.machineId,
            command: input.command,
        });
        const raw = await browserRpc<unknown, typeof payload>({
            machineId: input.machineId, sessionId: input.sessionId,
            serverId: input.serverId,
            method: RPC_METHODS.DAEMON_BROWSER_CONTROL_DISPATCH,
            payload,
            ...(input.signal ? { signal: input.signal } : {}),
        });
        const failure = readControlFailure(raw);
        if (failure) return failure;
        const parsed = DaemonBrowserControlDispatchResponseV1Schema.safeParse(raw);
        return parsed.success
            ? { ok: true, result: parsed.data.result }
            : { ok: false, reason: 'invalid_response' };
    } catch (error) {
        return readControlFailure(error) ?? { ok: false, reason: 'request_failed' };
    }
}

/**
 * Build the result-bearing `sendDaemonCommand` the control adapter consumes. The daemon applies the
 * command. Its validated authoritative response events feed the surface's canonical event reducer;
 * the optional `onResult` sink remains observability only.
 */
export type BrowserDaemonControlCommandSender = (
    command: BrowserCommandV1,
    onEvents?: (events: readonly BrowserEventV1[]) => void,
) => Promise<BrowserDaemonControlDispatchClientResult>;

export function createBrowserDaemonControlCommandSender(
    input: Readonly<{
        machineId?: string;
        sessionId?: string;
        serverId: string;
        signal?: AbortSignal;
        onResult?: (result: BrowserDaemonControlDispatchClientResult) => void;
    }>,
): BrowserDaemonControlCommandSender {
    return async (command, onEvents) => {
        const result = await dispatchBrowserDaemonControlCommandViaMachineRpc({
            machineId: input.machineId, sessionId: input.sessionId,
            serverId: input.serverId,
            command,
            signal: input.signal,
        });
        if (result.ok && result.result.status === 'dispatched') onEvents?.(result.result.events);
        input.onResult?.(result);
        return result;
    };
}
