import { RPC_ERROR_CODES, RPC_ERROR_MESSAGES } from '@happier-dev/protocol/rpc';
import { MACHINE_RPC_TIMEOUT_ERROR_CODE, MACHINE_RPC_UNREACHABLE_ERROR_CODE } from '@happier-dev/protocol/rpcErrors';

import { t } from '@/text';
import { resolveSshSignInFailureCopy } from '@/sync/domains/machines/sshSignInFailureCopy';

// Retrying cannot repair machine-owner setup; all other listing failures keep their existing recovery.
export function isFilesystemErrorRetryable(error: string | null | undefined): boolean {
    return error !== 'agent_isolation_unavailable';
}

/**
 * The one sentence a filesystem listing failure gives as its cause, for the tree's root state and for a
 * folder inside it. The raw error stays on the diagnostic channel; it is never the sentence. A cause the
 * app cannot name adds no sentence ("Operation failed" says nothing): the title stands alone over Details.
 */
export function resolveFilesystemErrorReason(error: string | null | undefined): string | undefined {
    if (error === RPC_ERROR_MESSAGES.METHOD_NOT_AVAILABLE || error === RPC_ERROR_CODES.METHOD_NOT_AVAILABLE) return t('errors.daemonUnavailableBody');
    if (error === 'EACCES' || error === 'EPERM' || error === RPC_ERROR_CODES.FORBIDDEN) return t('errors.permissionDenied');
    if (error === MACHINE_RPC_TIMEOUT_ERROR_CODE) return t('errors.connectionTimeout');
    if (error === MACHINE_RPC_UNREACHABLE_ERROR_CODE) return t('errors.networkError');
    if (error === 'workspace_target_unavailable') return t('files.pane.workspaceUnavailableReason');
    if (error === 'daemon_upgrade_required') return t('machine.lockedReason.upgradeRequired');
    if (error === 'not_authenticated' || error === RPC_ERROR_CODES.TEAM_AUTHENTICATION_REQUIRED) return t('errors.authenticationFailed');
    if (error === 'agent_isolation_unavailable') return t('errors.agentIsolationUnavailable');
    if (error === 'MACHINE_RPC_INVALID_RESPONSE') return t('errors.invalidFormat');
    if (error === 'ENOENT') return t('errors.fileNotFound');
    if (error === 'root_not_found') return t('errors.workspaceFolderMissing');
    // The Machine's Happier does not serve this Action yet (an older daemon): updating it is the recovery.
    if (error === 'unsupported_action') return t('errors.machineActionUnsupported');
    return resolveSshSignInFailureCopy(error);
}
