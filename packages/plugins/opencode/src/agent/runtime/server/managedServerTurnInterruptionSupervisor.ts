import type { ManagedServiceSnapshot } from '@happier-dev/plugin-sdk/managed-services';

import { hasOpenCodeManagedProcessExited } from './managedServerState.js';
import type { OpenCodeRuntimeContext } from './runtimeContext.js';

export const OPENCODE_SERVER_RESTARTED_DURING_TURN_ISSUE_CODE = 'opencode_server_restarted_during_turn';

export const MANAGED_SERVER_RESTARTED_DURING_TURN_PREVIEW =
  "OpenCode's managed service became unavailable while a provider turn had in-flight tool work. "
  + 'The turn was marked failed instead of being left stuck.';

export type OpenCodeManagedServerTurnInterruptionAction =
  | 'continued_after_reconcile'
  | 'failed_turn_interrupted'
  | 'cleared_no_active_turn';

type ManagedServiceTerminalSource = 'agent_process_exit' | 'agent_session_error';

export type OpenCodeManagedServerTurnInterruptionDeps = Readonly<{
  logger: OpenCodeRuntimeContext['logger'];
  readActiveTurnSignal: () => AbortSignal | null;
  readManagedServiceSnapshot: () => ManagedServiceSnapshot | null;
  failTurnForTerminalService: (snapshot: ManagedServiceSnapshot, source: ManagedServiceTerminalSource) => Promise<void>;
  reconcileLiveKnownToolStateFromHistory: (signal: AbortSignal) => Promise<void>;
  hasUnreconciledActiveLiveKnownToolWork: () => boolean;
  failActiveTurnDueToManagedServiceLoss: (input: Readonly<{ sanitizedPreview: string }>) => Promise<void>;
  resetProviderWorkForInterruptedTurn: () => void;
  clearOrphanedProviderWork: () => void;
  describeActiveProviderWorkForLog: () => Record<string, unknown>;
  getProviderSessionId: () => string | null;
}>;

export type OpenCodeManagedServerTurnInterruptionSupervisor = Readonly<{
  captureTurnStartSnapshot: () => void;
  observeManagedServiceSnapshot: (input?: Readonly<{
    snapshot?: ManagedServiceSnapshot;
    statusRequestFailed?: boolean;
  }>) => Promise<void>;
}>;

function hasManagedServiceBeenLost(
  snapshot: ManagedServiceSnapshot | null,
): boolean {
  if (!snapshot) return true;
  return snapshot.state === 'stopping'
    || snapshot.state === 'stopped'
    || snapshot.state === 'failed';
}

function describeSnapshot(snapshot: ManagedServiceSnapshot | null): Record<string, unknown> | null {
  if (!snapshot) return null;
  return {
    id: snapshot.id,
    state: snapshot.state,
    mode: snapshot.mode,
  };
}

export function createOpenCodeManagedServerTurnInterruptionSupervisor(
  deps: OpenCodeManagedServerTurnInterruptionDeps,
): OpenCodeManagedServerTurnInterruptionSupervisor {
  let turnStartSnapshot: ManagedServiceSnapshot | null = null;
  let lossHandled = false;
  let reconciliationInFlight: Promise<void> | null = null;

  const buildDiagnostics = (
    current: ManagedServiceSnapshot | null,
    action: OpenCodeManagedServerTurnInterruptionAction,
  ): Record<string, unknown> => ({
    action,
    turnStart: describeSnapshot(turnStartSnapshot),
    current: describeSnapshot(current),
    providerSessionId: deps.getProviderSessionId(),
    providerWork: deps.describeActiveProviderWorkForLog(),
  });

  const captureTurnStartSnapshot = (): void => {
    turnStartSnapshot = deps.readManagedServiceSnapshot();
    lossHandled = false;
    reconciliationInFlight = null;
  };

  const runReconciliationAndMaybeFail = async (
    current: ManagedServiceSnapshot | null,
    signal: AbortSignal,
  ): Promise<void> => {
    await deps.reconcileLiveKnownToolStateFromHistory(signal).catch((error) => {
      if (!signal.aborted) deps.logger.debug('[OpenCodeServer] managed-service-loss reconciliation failed (non-fatal)', { error });
    });
    if (signal.aborted) return;
    if (!deps.hasUnreconciledActiveLiveKnownToolWork()) {
      deps.logger.debug(
        '[OpenCodeServer] managed service was lost mid-turn; reconciled terminal work',
        buildDiagnostics(current, 'continued_after_reconcile'),
      );
      return;
    }
    deps.logger.debug(
      '[OpenCodeServer] managed service was lost with unreconciled tool work; failing turn',
      buildDiagnostics(current, 'failed_turn_interrupted'),
    );
    deps.resetProviderWorkForInterruptedTurn();
    await deps.failActiveTurnDueToManagedServiceLoss({
      sanitizedPreview: MANAGED_SERVER_RESTARTED_DURING_TURN_PREVIEW,
    });
  };

  const observeManagedServiceSnapshot: OpenCodeManagedServerTurnInterruptionSupervisor['observeManagedServiceSnapshot'] = (input) => {
    const current = input?.snapshot ?? deps.readManagedServiceSnapshot();
    if (current) {
      // The managed process owner publishes a confirmed exit as unhealthy.
      // Settle from this proof even if the provider can no longer answer.
      const terminal = current.state === 'failed' || current.state === 'stopped';
      const processExited = hasOpenCodeManagedProcessExited(current);
      if (processExited || (terminal && input?.statusRequestFailed)) {
        return deps.failTurnForTerminalService(current, processExited ? 'agent_process_exit' : 'agent_session_error')
          .catch(error => {
            deps.logger.debug('[OpenCodeServer] managed-service terminal publication failed', { error });
          });
      }
    }
    // Nonterminal pushes should not start a provider history read. Existing
    // consumers reconcile ambiguous service loss when observing the turn.
    if (input?.snapshot) return Promise.resolve();
    if (!turnStartSnapshot) {
      turnStartSnapshot = current;
      return Promise.resolve();
    }
    if (
      !lossHandled
      && !hasManagedServiceBeenLost(current)
    ) {
      return reconciliationInFlight ?? Promise.resolve();
    }
    if (lossHandled) return reconciliationInFlight ?? Promise.resolve();
    lossHandled = true;
    const signal = deps.readActiveTurnSignal();
    if (!signal) {
      deps.clearOrphanedProviderWork();
      deps.logger.debug(
        '[OpenCodeServer] managed service was lost with no active turn',
        buildDiagnostics(current, 'cleared_no_active_turn'),
      );
      return Promise.resolve();
    }
    const pending = runReconciliationAndMaybeFail(current, signal)
      .catch((error) => {
        deps.logger.debug('[OpenCodeServer] managed-service-loss supervision failed (non-fatal)', { error });
      })
      .finally(() => {
        if (reconciliationInFlight === pending) reconciliationInFlight = null;
      });
    reconciliationInFlight = pending;
    return pending;
  };

  return {
    captureTurnStartSnapshot,
    observeManagedServiceSnapshot,
  };
}
