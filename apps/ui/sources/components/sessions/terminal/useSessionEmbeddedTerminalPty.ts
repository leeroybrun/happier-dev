import * as React from 'react';
import type { SessionTerminalTargetV1 } from '@happier-dev/protocol/terminal/workspace';
import { useMachinePresenceSummary } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';

import { useSessionMachineReachability } from '@/components/sessions/model/useSessionMachineReachability';
import { useSessionMachineDisplayTarget, useSessionMachineTarget } from '@/components/sessions/model/useSessionMachineTarget';
import type { EmbeddedTerminalRendererHandle } from '@/components/terminal/embedded/embeddedTerminalRendererHandle';
import { useMachineTerminalSession } from '@/hooks/machine/useMachineTerminalSession';
import type { SessionTerminalMode } from './sessionTerminalMode';
import { isTerminalTargetReadOnly } from './terminalAttachment';

export function readExplicitSessionTerminalMachineId(target?: SessionTerminalTargetV1): string | null {
    return target?.kind === 'machine_shell' || target?.kind === 'terminal_view' ? target.machineId : null;
}

export function useSessionEmbeddedTerminalPty(params: Readonly<{
    sessionId: string;
    serverId?: string | null;
    terminalKey: string;
    scopeId?: string;
    memberId?: string;
    terminalMode: SessionTerminalMode;
    terminalTarget?: SessionTerminalTargetV1;
    available?: boolean;
    terminalRef: React.MutableRefObject<EmbeddedTerminalRendererHandle | null>;
}>) {
    const target = params.terminalTarget;
    const explicitMachineId = readExplicitSessionTerminalMachineId(target);
    const needsSessionTarget = explicitMachineId === null;
    const sessionTargetSessionId = needsSessionTarget ? params.sessionId : '';
    const machineTarget = useSessionMachineTarget(needsSessionTarget ? params.sessionId : null, params.serverId);
    const machineDisplayTarget = useSessionMachineDisplayTarget(sessionTargetSessionId, params.serverId);
    const { machineReachable, machineReachability, machineRpcTargetAvailable } = useSessionMachineReachability(sessionTargetSessionId, params.serverId);
    const kind = target?.kind ?? params.terminalMode;
    const sessionTarget = machineTarget ?? machineDisplayTarget;
    const machinePresence = useMachinePresenceSummary(params.serverId, explicitMachineId ?? sessionTarget?.machineId ?? null);
    const launch = React.useMemo(
        () => kind === 'session_attach'
            ? { kind: 'session_attach' as const, sessionId: params.sessionId }
            : target?.kind === 'workspace_shell' || target?.kind === 'machine_shell' ? target.launch ?? null : null,
        [params.sessionId, kind, target],
    );

    const machineId = params.available === false ? null : explicitMachineId ?? sessionTarget?.machineId ?? null;
    const controller = useMachineTerminalSession({
        serverId: params.serverId,
        machineId,
        cwd: target?.kind === 'machine_shell' || target?.kind === 'terminal_view' ? target.cwd : kind === 'workspace_shell' ? sessionTarget?.basePath ?? null : null,
        launch,
        attachedTerminalId: target?.kind === 'terminal_view' ? target.terminalId : undefined,
        readOnly: isTerminalTargetReadOnly(target),
        workspace: target?.kind === 'terminal_view' ? target.workspace : undefined,
        sessionId: params.sessionId,
        machineReachable: explicitMachineId
            ? machinePresence.reachability === 'unknown' ? null : machinePresence.reachability === 'reachable'
            : machineReachability === 'unknown' ? null : machineReachable,
        machineAsleep: machinePresence.nativeState === 'asleep',
        machineRpcTargetAvailable: explicitMachineId ? true : machineRpcTargetAvailable,
        terminalKey: params.terminalKey,
        scopeId: params.scopeId,
        memberId: params.memberId,
        terminalRef: params.terminalRef,
    });
    return { ...controller, machineId };
}
