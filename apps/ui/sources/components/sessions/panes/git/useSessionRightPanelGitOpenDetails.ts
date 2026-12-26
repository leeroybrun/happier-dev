import * as React from 'react';
import type { FileChangesScope } from '@happier-dev/protocol/scm';

import { createSessionCommitDetailsTab } from '../details/sessionDetailsTabBuilders';
import type { useAppPaneScope } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { useWorkspaceFileOpener } from '@/components/workspaces/files/useWorkspaceFileOpener';

export type OpenGitChangedFile = (fullPath: string, changesScope?: FileChangesScope) => void;

type PaneLike = Pick<ReturnType<typeof useAppPaneScope>, 'openDetailsTab'>;

export function useSessionRightPanelGitOpenDetails(pane: PaneLike, address: Readonly<{ sessionId: string; serverId?: string }>): Readonly<{
    openFileInDetails: OpenGitChangedFile;
    openFileInDetailsPinned: OpenGitChangedFile;
    openCommitInDetails: (sha: string) => void;
}> {
    const openDetailsTab = pane.openDetailsTab;
    const { open: openWorkspaceFile } = useWorkspaceFileOpener();

    const openFileInDetails = React.useCallback<OpenGitChangedFile>((fullPath, changesScope) => {
        if (!address.serverId) return;
        void openWorkspaceFile({ kind: 'session', ...address, path: fullPath }, { view: 'changes', changesScope });
    }, [address.serverId, address.sessionId, openWorkspaceFile]);

    const openFileInDetailsPinned = React.useCallback<OpenGitChangedFile>((fullPath, changesScope) => {
        if (!address.serverId) return;
        void openWorkspaceFile({ kind: 'session', ...address, path: fullPath }, { intent: 'pinned', view: 'changes', changesScope });
    }, [address.serverId, address.sessionId, openWorkspaceFile]);

    const openCommitInDetails = React.useCallback((sha: string) => {
        const tab = createSessionCommitDetailsTab(sha);
        if (!tab) return;
        openDetailsTab(tab);
    }, [openDetailsTab]);

    return { openFileInDetails, openFileInDetailsPinned, openCommitInDetails };
}
