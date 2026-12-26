import * as React from 'react';

import { useNewSessionDraftProjections } from '@/components/sessions/new/hooks/useNewSessionDraftProjections';
import { serverAccountScopeKeySuffix, type ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import type { NewSessionDraftProjection } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import { useNewSessionLaunchRecovery } from './useNewSessionActionOperationReconciliation';

const NewSessionLaunchRecovery = React.memo(function NewSessionLaunchRecovery({ scope, draft }: Readonly<{
    scope: ServerAccountScope;
    draft: NewSessionDraftProjection;
}>) {
    useNewSessionLaunchRecovery({
        draftScope: scope,
        draftId: draft.draftId,
        requestId: draft.localSupplement.launchUserAttemptId ?? null,
        managedMachineAcquisition: draft.localSupplement.newSessionLocalState?.managedMachineAcquisition,
        recoveryRole: 'runtime',
    });
    return null;
});

export function NewSessionLaunchRecoveryRuntime({ scope }: Readonly<{ scope: ServerAccountScope }>) {
    const drafts = useNewSessionDraftProjections(scope);
    return <>{drafts.map(draft => draft.localSupplement.launchCurrentnessCapture ? (
        <NewSessionLaunchRecovery key={`${serverAccountScopeKeySuffix(scope)}:${draft.draftId}`} scope={scope} draft={draft} />
    ) : null)}</>;
}
