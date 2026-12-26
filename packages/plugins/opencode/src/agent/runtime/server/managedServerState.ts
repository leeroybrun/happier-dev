import type { ManagedServiceSnapshot } from '@happier-dev/plugin-sdk/managed-services';

export function hasOpenCodeManagedProcessExited(snapshot: ManagedServiceSnapshot): boolean {
  return (snapshot.state === 'unhealthy' || snapshot.state === 'failed' || snapshot.state === 'stopped')
    && snapshot.diagnostics.some(({ code }) => code === 'plugin_managed_server_process_exited'
      || code === 'plugin_managed_server_process_failed');
}

/**
 * Stable Connected Services selection identity retained solely to keep one
 * isolated OpenCode auth selection bound to its managed-service launch.
 */
export const OPENCODE_CONNECTED_SERVICE_SELECTION_IDENTITY_ENV =
  'HAPPIER_OPENCODE_CONNECTED_SERVICE_SELECTION_IDENTITY';
