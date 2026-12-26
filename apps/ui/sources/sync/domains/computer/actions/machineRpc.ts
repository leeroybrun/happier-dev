import { isActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import {
    DaemonComputerActionExecuteRequestV1Schema,
    DaemonComputerActionExecuteResponseV1Schema,
} from '@happier-dev/protocol/computer/v1';
import type { MachineAccessRoleV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { isRpcMethodNotFoundResult, RPC_METHODS } from '@happier-dev/protocol/rpc';
import { isMachineRpcTimeoutError, MACHINE_RPC_TIMEOUT_ERROR_CODE } from '@happier-dev/protocol/rpcErrors';

import { machineRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { resolveMachineRpcTargetServerId } from '@/sync/runtime/orchestration/serverScopedRpc/resolveMachineRpcTargetServerId';
import { requireMachineTransportRow } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcPool';
import { readRegisteredStorageState } from '@/sync/domains/state/storageStateReaderBridge';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { projectMachineActionRpcFailure } from '@/sync/domains/machines/machineDaemonRpcErrors';
import { resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { readMachineRows } from '@/sync/api/machines/machineRowsApi';
import { serverFetch } from '@/sync/http/client';

import type { ComputerMachineRpc } from './runtimeActionExecutor';

function readComputerMachine(input: Readonly<{ machineId: string; serverId?: string | null }>) {
    const state = readRegisteredStorageState();
    return state ? resolveServerScopedMachine(state, input.serverId, input.machineId) : null;
}

/** Use the loaded Machine row for picker copy. */
export function resolveComputerOwnDesktopOnly(input: Readonly<{ machineId: string; serverId?: string | null }>): boolean {
    return readComputerMachine(input)?.access?.role === 'use';
}

function computerActionMethod(role?: MachineAccessRoleV1) {
    return role === 'use' ? RPC_METHODS.DAEMON_COMPUTER_PERSONAL_ACTION_EXECUTE : RPC_METHODS.DAEMON_COMPUTER_ACTION_EXECUTE;
}

function refuse(code: string) {
    return { ok: false, errorCode: code, error: code } as const;
}

/**
 * UI→daemon transport for the person's computer controls through the daemon's Computer owner.
 * Shared Use requests name its personal-desktop entry point. The result is the Action's payload or the
 * owner's refusal envelope; the front door validates the payload against the Action's output schema.
 */
export const executeComputerActionViaMachineRpc: ComputerMachineRpc = async (input) => {
    const payload = DaemonComputerActionExecuteRequestV1Schema.safeParse({
        sessionId: input.sessionId,
        actionId: input.actionId,
        input: input.input,
    });
    if (!payload.success) return refuse('invalid_parameters');
    let raw: unknown;
    try {
        const serverId = resolveMachineRpcTargetServerId(input.serverId);
        const machine = readComputerMachine({ machineId: input.machineId, serverId });
        const request = {
            machineId: input.machineId,
            ...(serverId ? { serverId } : {}),
            ...(input.accountId ? { accountId: input.accountId } : {}),
            payload: payload.data,
            ...(input.signal ? { signal: input.signal } : {}),
        };
        if (machine) {
            raw = await machineRpcWithServerScope({ ...request, method: computerActionMethod(machine.access?.role) });
        } else {
            const scopeServerId = resolveServerProfileScopeIdForIdentifier(serverId);
            if (!scopeServerId) return refuse('computer_unavailable');
            raw = await runWithServerRequestAuthorityForServerAccountScope({
                ...(input.accountId ? { scope: { serverId: scopeServerId, accountId: input.accountId } } : { serverId: scopeServerId }),
                activeRequest: serverFetch,
                signal: input.signal,
            }, async authority => {
                // An Ask can open before inventory sync. Reuse the exact Home row when opening the RPC transport.
                const rows = await readMachineRows({ request: authority.request, readTransport: authority.readTransport,
                    machineIds: [input.machineId], signal: input.signal });
                const row = requireMachineTransportRow(rows.get(input.machineId));
                const access = requireMachineTransportRow(row.access);
                return await machineRpcWithServerScope({
                    ...request, ...authority.scope, method: computerActionMethod(access.role),
                    exactHomeMachineAdmission: {
                        credentials: authority.context.credentials ?? { token: authority.context.token },
                        readRow: async () => row,
                        onRejected: () => {},
                    },
                });
            });
        }
    } catch (error) {
        if (input.signal?.aborted) throw error;
        return projectMachineActionRpcFailure(error)
            ?? refuse(isMachineRpcTimeoutError(error) ? MACHINE_RPC_TIMEOUT_ERROR_CODE : 'action_failed');
    }
    if (isRpcMethodNotFoundResult(raw) && !isActionExecuteFailure(raw)) return refuse('computer_unavailable');
    const refusal = projectMachineActionRpcFailure(raw);
    if (refusal) return refusal;
    const parsed = DaemonComputerActionExecuteResponseV1Schema.safeParse(raw);
    return parsed.success ? parsed.data.result : projectMachineActionRpcFailure(raw) ?? refuse('invalid_action_output');
};
