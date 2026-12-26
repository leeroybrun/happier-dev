import { raceWithAbort } from '@happier-dev/cli-common/plugins/http';
import type { QualifiedConnectedAccountRef } from '@happier-dev/protocol';
import type { MachinePublishedQuotaAutomationStatusV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';

import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';

import { ConnectedServiceCurrentSourceHydrationConflictError } from './currentSourceHydration';

type PartialQuotaAutomationStatus = Extract<MachinePublishedQuotaAutomationStatusV1, { status: 'partial' }>;
type UnavailableQuotaAutomationStatus = Extract<MachinePublishedQuotaAutomationStatusV1, { status: 'unavailable' }>;

export async function activateConnectedServiceQuotaAutomationAfterProviderAccountUsageHydration<
  TCoordinator extends Readonly<{
    /** The live quota path's readable accounts; startup hydration restores exactly these. */
    listStatusReadAccounts: (signal?: AbortSignal) => Promise<readonly QualifiedConnectedAccountRef[]>;
  }>,
  TLoopHandle,
>(input: Readonly<{
  enabled: boolean;
  signal?: AbortSignal;
  isCurrent?: () => boolean;
  awaitReadiness: () => Promise<void>;
  subscribeInventoryChanges?: (coordinator: TCoordinator, listener: () => void) => () => void;
  hasStartupDemand?: () => boolean;
  retryIntervalMs?: number;
  hydrate: (input: Readonly<{ accounts: readonly QualifiedConnectedAccountRef[] }>) => Promise<Readonly<{
    skippedSourceReason?: PartialQuotaAutomationStatus['reason'];
  }>>;
  createCoordinator: () => TCoordinator;
  onCoordinatorReady?: (coordinator: TCoordinator) => void;
  startLoop: (coordinator: TCoordinator) => TLoopHandle;
  onHydrationRetry?: (error: unknown) => void;
  onActivationError: (error: unknown) => void;
}>): Promise<
  | Readonly<{ status: 'disabled' }>
  | Readonly<{ status: 'quota_policy_disabled'; error: unknown; automationStatus: UnavailableQuotaAutomationStatus }>
  | Readonly<{ status: 'active'; coordinator: TCoordinator; loopHandle: TLoopHandle; automationStatus: MachinePublishedQuotaAutomationStatusV1 | null }>
> {
  if (!input.enabled) return { status: 'disabled' };
  const assertCurrent = () => {
    if (input.signal?.aborted || input.isCurrent?.() === false) {
      throw Object.assign(new Error('Daemon is shutting down'), { code: 'daemon_shutting_down' });
    }
  };
  let reason: UnavailableQuotaAutomationStatus['reason'] = 'quota_start_failed';
  try {
    assertCurrent();
    const coordinator = input.createCoordinator();
    input.onCoordinatorReady?.(coordinator);
    reason = 'account_settings_unavailable';
    await input.awaitReadiness();
    reason = 'usage_hydration_failed';
    assertCurrent();
    let hydration: Awaited<ReturnType<typeof input.hydrate>> | undefined;
    let inventoryChange = Promise.withResolvers<void>();
    const unsubscribe = input.subscribeInventoryChanges?.(coordinator, () => inventoryChange.resolve());
    const waitForChange = async (retryMs?: number, retryAfterMs?: number) => {
      // A server-directed delay applies even if the Machine reconnects sooner.
      const wake = retryAfterMs ? Promise.withResolvers<void>() : inventoryChange;
      const delayMs = retryAfterMs || retryMs;
      const fallback = delayMs === undefined ? undefined : setTimeout(wake.resolve, delayMs);
      try {
        await raceWithAbort(wake.promise, input.signal);
      } finally {
        clearTimeout(fallback);
      }
      inventoryChange = Promise.withResolvers<void>();
    };
    try {
      while (!hydration) {
        assertCurrent();
        if (input.hasStartupDemand?.() === false) {
          await waitForChange();
          continue;
        }
        try {
          const accounts = await coordinator.listStatusReadAccounts(input.signal);
          assertCurrent();
          hydration = await input.hydrate({ accounts });
        } catch (error) {
          assertCurrent();
          if (error instanceof ConnectedServiceCurrentSourceHydrationConflictError
            && (unsubscribe || input.retryIntervalMs !== undefined)) {
            // A source link can settle without an inventory push. Use the quota loop's cadence.
            await waitForChange(input.retryIntervalMs);
            continue;
          }
          const failure = classifyServerEndpointError(error, { allowMessageHeuristics: false });
          // A timeout already waited for Home. Other failures can return immediately
          // while the Machine connection stays online, so reuse the quota cadence.
          const retryMs = failure.kind === 'timeout' ? undefined : input.retryIntervalMs;
          if (!failure.retryable || (!unsubscribe && retryMs === undefined && !failure.retryAfterMs)) {
            throw error;
          }
          input.onHydrationRetry?.(error);
          await waitForChange(retryMs, failure.retryAfterMs);
        }
      }
    } finally {
      unsubscribe?.();
    }
    assertCurrent();
    reason = 'quota_start_failed';
    const loopHandle = input.startLoop(coordinator);
    return {
      status: 'active',
      coordinator,
      loopHandle,
      automationStatus: hydration.skippedSourceReason ? { status: 'partial', reason: hydration.skippedSourceReason } : null,
    };
  } catch (error) {
    input.onActivationError(error);
    return { status: 'quota_policy_disabled', error, automationStatus: { status: 'unavailable', reason } };
  }
}

