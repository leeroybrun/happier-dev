import * as React from 'react';

import type { OpenGitChangedFile } from '@/components/sessions/panes/git/useSessionRightPanelGitOpenDetails';
import { SessionRightPanelGitView } from '@/components/sessions/panes/git/SessionRightPanelGitView';

export const SessionGitSurface = React.memo((props: Readonly<{
    sessionId: string;
    serverId?: string;
    scopeId: string;
    onOpenFile?: OpenGitChangedFile;
    onOpenFilePinned?: OpenGitChangedFile;
    onOpenCommit?: (sha: string) => void;
    onOpenReviewAllChanges?: () => void;
    onOpenStashDetails?: () => void;
}>) => {
    return (
        <SessionRightPanelGitView
            sessionId={props.sessionId}
            serverId={props.serverId}
            scopeId={props.scopeId}
            onOpenFile={props.onOpenFile}
            onOpenFilePinned={props.onOpenFilePinned}
            onOpenCommit={props.onOpenCommit}
            onOpenReviewAllChanges={props.onOpenReviewAllChanges}
            onOpenStashDetails={props.onOpenStashDetails}
        />
    );
});
