import * as React from 'react';
import type { SessionTerminalWorkspaceV1 } from '@happier-dev/protocol/terminal/workspace';
import { useOpenTerminalUrl } from '@/components/terminal/embedded/useOpenTerminalUrl';
import { useSessionViewerSourceAccountLifetime } from '@/components/sessions/viewer/SessionViewerSourceAccountScope';
import { useSessionMachineDisplayTarget } from '@/components/sessions/model/useSessionMachineTarget';
import { readExplicitSessionTerminalMachineId } from './useSessionEmbeddedTerminalPty';

export function useOpenSessionTerminalUrl(
    scopeId: string,
    sessionId: string,
    serverId: string | null,
    workspace: SessionTerminalWorkspaceV1,
    sessionMachineId: string | null,
) {
    const displayTarget = useSessionMachineDisplayTarget(sessionMachineId ? '' : sessionId, serverId);
    const openTerminalUrl = useOpenTerminalUrl(scopeId, useSessionViewerSourceAccountLifetime());
    return React.useCallback((url: string, terminalId: string) => {
        const member = workspace.tabs.flatMap(tab => tab.terminals).find(candidate => candidate.id === terminalId);
        const machineId = member ? readExplicitSessionTerminalMachineId(member.target)
            ?? sessionMachineId ?? displayTarget?.machineId : null;
        void openTerminalUrl(url, machineId);
    }, [displayTarget?.machineId, openTerminalUrl, sessionMachineId, workspace.tabs]);
}
