import * as React from 'react';
import { isActionTurnedOffErrorCode } from '@happier-dev/protocol/actions/actionExecutionResult';
import { usePaneRegion } from '@/components/appShell/panes/paneRegionContext';
import { requestWorkspaceBrowserOpen } from '@/components/browser/surfaces/openBrowserTargetInWorkspace';
import { resolveExternalUrlTargetFromInput, readBrowserLoopbackAddressPort } from '@/sync/domains/browser/shell/address';
import { resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { Modal } from '@/modal';
import { t } from '@/text';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { requestOpenExternalUrl } from '@/utils/url/requestOpenExternalUrl';

/** Open the address reported by a workspace terminal, using its Machine for loopback. */
export function useOpenTerminalUrl(scopeId: string, accountLifetime: ServerAccountScopeLifetime | null) {
    const paneRegion = usePaneRegion();
    return React.useCallback(async (url: string, machineId: string | null | undefined) => {
        if (machineId && accountLifetime?.isCurrent()) {
            const target = readBrowserLoopbackAddressPort(url) ? resolveExternalUrlTargetFromInput(url) : null;
            if (target) {
                const result = await requestWorkspaceBrowserOpen({
                    scopeId, accountLifetime, target, machineId, engineOverride: 'managed',
                    region: paneRegion === 'main' || paneRegion === 'side' ? paneRegion : null,
                });
                if (result.ok) return;
                if (!isActionTurnedOffErrorCode(result.errorCode)) {
                    Modal.alert(t('common.error'), resolveActionExecutionFailureMessage(result, t('common.requestFailed')) ?? undefined);
                    return;
                }
            }
        }
        await requestOpenExternalUrl(url);
    }, [accountLifetime, paneRegion, scopeId]);
}
