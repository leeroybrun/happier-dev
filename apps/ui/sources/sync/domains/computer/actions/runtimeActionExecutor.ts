import { readComputerInstallHint } from '../targets';
import { projectMachineActionRpcFailure } from '@/sync/domains/machines/machineDaemonRpcErrors';
import { COMPUTER_PRESENT_USER_ACTION_IDS } from '@happier-dev/protocol/computer/v1';
import { isComputerRuntimeActionId } from '@happier-dev/protocol/actions/executor/computer';
import type { RuntimeActionExecute } from '@happier-dev/protocol/actions/executor/types';

import { executeComputerActionViaMachineRpc } from './machineRpc';
import { publishComputerActionAnswer } from '../computerControlClient';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';

export type ComputerMachineRpc = (input: Readonly<{
    serverId?: string;
    /** Existing front-door Account admission, pinned by the scoped transport. */
    accountId?: string;
    machineId: string;
    sessionId?: string;
    actionId: string;
    input: unknown;
    signal?: AbortSignal;
}>) => Promise<unknown>;

const PRESENT_USER_ACTION_IDS: ReadonlySet<string> = new Set(COMPUTER_PRESENT_USER_ACTION_IDS);

function refuse(code: string) {
    return { ok: false, errorCode: code, error: code } as const;
}

function readMachineId(input: unknown): string | null {
    if (!input || typeof input !== 'object') return null;
    const machineId = (input as Readonly<{ machineId?: unknown }>).machineId;
    return typeof machineId === 'string' && machineId.trim() ? machineId.trim() : null;
}

/**
 * The front door has applied Actions settings. Person controls (choose, look, stop, hand back,
 * permission pane) use the named Machine's direct RPC, which stamps present-user authority.
 * Agent proposals use the Account Action transport, retaining their caller, Session context
 * and automation authority, including target reads while preparing an approval.
 */
export function createComputerRuntimeActionExecutor(input: Readonly<{
    executeOnMachine?: ComputerMachineRpc;
    executeAgentAction?: RuntimeActionExecute;
    fallback: RuntimeActionExecute;
    /** The invoking Account owns publication, never the effect's returned acknowledgement. */
    accountLifetime?: ServerAccountScopeLifetime;
}>): RuntimeActionExecute {
    const executeOnMachine = input.executeOnMachine ?? executeComputerActionViaMachineRpc;
    return async (args) => {
        if (!isComputerRuntimeActionId(args.actionId)) return await input.fallback(args);
        if (args.context.authority !== 'present_user') {
            if (!input.executeAgentAction) return refuse('present_user_required');
            const machineId = readMachineId(args.input);
            if (!machineId) return refuse('invalid_parameters');
            // computer.target.get stays off voice, so voice's own consent read crosses as ui.
            // Every other caller, an Agent above all, keeps the surface it asked from.
            const surface = args.hostInternal === true && args.actionId === 'computer.target.get'
                && args.context.surface === 'voice' ? 'ui' : args.context.surface;
            return await input.executeAgentAction({ ...args, context: { ...args.context,
                surface, externalActionTarget: { kind: 'machine', machineId } } });
        }
        if (!PRESENT_USER_ACTION_IDS.has(args.actionId)) {
            return refuse('present_user_required');
        }
        const sessionId = typeof args.context.defaultSessionId === 'string' ? args.context.defaultSessionId.trim() : '';
        const personId = args.context.runtimeAccountId ?? input.accountLifetime?.scope.accountId;
        if (!sessionId && !personId) return refuse('computer_session_required');
        const machineId = readMachineId(args.input);
        if (!machineId) return refuse('invalid_parameters');
        const machineResult = await executeOnMachine({
            ...(args.context.serverId ? { serverId: args.context.serverId } : {}),
            ...(personId ? { accountId: personId } : {}),
            machineId,
            ...(sessionId ? { sessionId } : {}),
            actionId: args.actionId,
            input: args.input,
            ...(args.context.signal ? { signal: args.context.signal } : {}),
        });
        const failure = projectMachineActionRpcFailure(machineResult);
        const installHint = readComputerInstallHint(machineResult);
        const result = failure
            ? { ...failure, ...(installHint ? { details: { installHint } } : {}) } : machineResult;
        if (!input.accountLifetime || input.accountLifetime.isCurrent()) {
            const sourceScope = sessionId ? { sessionId } : { source: { kind: 'machine-person' as const, personId: personId! } };
            publishComputerActionAnswer({ ...sourceScope, machineId, serverId: args.context.serverId ?? null }, args.actionId, result);
        }
        return result;
    };
}
