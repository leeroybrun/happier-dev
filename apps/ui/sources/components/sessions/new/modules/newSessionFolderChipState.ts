import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';

import type { AgentInputFolderChipState } from '@/components/sessions/agentInput/definitions/AgentInputFolderChip';
import { formatSessionPath } from '@/utils/sessions/formatPathRelativeToHome';

/**
 * The new-session composer's folder chip, from the directory-intent owner and the machine's
 * availability. A folder intent can wait for a Machine selection or for the selected Machine's
 * folder to resolve. An unavailable machine keeps showing the current value and its reason.
 */
export function resolveNewSessionFolderChipState(params: Readonly<{
    directoryKind: 'path' | 'managed';
    /** The effective folder (`''` while none is resolved, or with no folder). */
    selectedPath: string;
    /** Presentation only while the current folder resolves; never launch intent. */
    lastKnownPath?: string | null;
    machineHomeDir?: string | null;
    /** A local Machine still needs to be selected before the folder can resolve. */
    machineRequired?: boolean;
    /** The machine's own reason when it cannot start a session now, else null. */
    machineUnavailableReason: string | null;
    /** The requester-directory owner's settled failure; the composer owns Retry. */
    directoryReadFailure?: string | null;
    /** The directory owner says deliberate launch will prepare this requester. */
    launchPreparable?: boolean;
    /** What a computer that is created for this session brings along: a repository, a folder, or nothing yet. */
    broughtCode?: Readonly<{ repository?: string; folder?: string }>;
}>): AgentInputFolderChipState {
    if (params.broughtCode) {
        const { repository, folder } = params.broughtCode;
        return repository ? { kind: 'code', repository } : folder ? { kind: 'folder', path: folder } : { kind: 'none' };
    }
    const path = formatSessionPath(readWorkspacePathSpellingV1(params.selectedPath) ?? '', params.machineHomeDir ?? undefined);
    const lastKnownPath = formatSessionPath(readWorkspacePathSpellingV1(params.lastKnownPath) ?? '', params.machineHomeDir ?? undefined);
    if (params.machineUnavailableReason !== null) {
        const displayedPath = path || lastKnownPath;
        return {
            kind: 'machine_unavailable',
            label: params.directoryKind === 'managed' || !displayedPath ? { kind: 'none' } : { kind: 'folder', path: displayedPath },
            reason: params.machineUnavailableReason,
        };
    }
    if (params.directoryKind === 'managed') return { kind: 'none' };
    if (params.launchPreparable) return { kind: 'launch_preparable' };
    if (!path && params.directoryReadFailure) return { kind: 'failed', reason: params.directoryReadFailure };
    if (!path && params.machineRequired) return { kind: 'machine_required' };
    return path ? { kind: 'folder', path } : { kind: 'resolving',
        lastKnownPath: lastKnownPath || null };
}
