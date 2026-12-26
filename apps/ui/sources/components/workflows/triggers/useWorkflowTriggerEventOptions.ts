import * as React from 'react';
import { useEventCallback } from '@/hooks/ui/useEventCallback';

import { acquireDaemonMergedWorkflowEventCatalog } from '@/agents/backendCatalog/loadDaemonMergedProjectionInputs';
import type { WorkflowEventsListOutputV1 } from '@happier-dev/protocol/actions/specs/workflowEvents';
import { arePluginMachineMaterializationRefsEqual } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import type { PluginMachineMaterializationRefV1 } from '@happier-dev/protocol/plugins/availability/materializationRefV1';
import {
  readEligibleEventPluginName,
  readEligibleEventPresentation,
} from '@/components/automations/editor/pluginEventAutomationEventPresentation';
import { EVENT_OBSERVER_BINDING_UNAVAILABLE, readMissingPluginEventCatalogFailure } from '@/components/automations/editor/pluginEventAutomationObservationBinding';
import { arePluginContributionIdentitiesEqual } from '@/sync/domains/automations/pluginEventAutomationCurrentness';
import { HappyError } from '@/utils/errors/errors';
import { usePluginLocalizedTextResolver } from '@/sync/domains/plugins/ui/i18n';
import { WORKFLOW_TRIGGER_EVENT_CATALOG_SECTIONS } from '@/sync/domains/plugins/ui/projectionSections';

import { useWorkflowCatalogProjection, type WorkflowCatalogScope } from '../presentation/useWorkflowCatalogProjection';
import { formatDeclaredEventSentenceTitle } from './formatTriggerSummary';
import type { WorkflowTriggerEventOption } from './workflowTriggerStarts';

type EventCatalogFailure = Readonly<{ code: string; reason: string; details?: unknown }>;

type CatalogEventOption = WorkflowTriggerEventOption & Readonly<{ watcherMaterialization?: PluginMachineMaterializationRefV1 }>;

const NO_EVENTS: readonly CatalogEventOption[] = Object.freeze([]);

/**
 * The plugin-declared Events a trigger can start on, read from the Machine's trigger-event catalog
 * through workflow.events.list, named as the Event editor names them. Read only
 * while `enabled`: a closed menu with no plugin trigger issues no Machine read.
 */
export function useWorkflowTriggerEventOptions(params: WorkflowCatalogScope) {
  const catalog = useWorkflowCatalogProjection(params, WORKFLOW_TRIGGER_EVENT_CATALOG_SECTIONS);
  return useProjectedWorkflowTriggerEventOptions(params, catalog);
}

export function useProjectedWorkflowTriggerEventOptions(
  params: Pick<WorkflowCatalogScope, 'machineId' | 'enabled'>,
  { projection, entry: target, refreshKey, refresh }: ReturnType<typeof useWorkflowCatalogProjection>,
): Readonly<{
  status: 'idle' | 'loading' | 'ready' | 'unavailable';
  events: readonly WorkflowTriggerEventOption[];
  readSelectedEvent(eventRef: WorkflowTriggerEventOption['eventRef'], watcher?: PluginMachineMaterializationRefV1): Readonly<{
    option: WorkflowTriggerEventOption | null;
    failure: EventCatalogFailure | null;
    missingInstallation?: true;
  }>;
  retry(): void;
}> {
  const ready = projection.phase === 'ready' ? projection.inputs : null;
  const [catalog, setCatalog] = React.useState<Readonly<{
    target: typeof target;
    refreshKey: number;
    status: 'ready' | 'unavailable';
    events: WorkflowEventsListOutputV1['events'];
    failure?: EventCatalogFailure;
  }> | null>(null);
  React.useEffect(() => {
    if (target?.kind !== 'ready' || !params.machineId) return;
    const read = acquireDaemonMergedWorkflowEventCatalog(target, params.machineId);
    let mounted = true;
    void read.promise.then(events => {
      if (mounted) setCatalog({ target, refreshKey, status: 'ready', events });
    }, (error: unknown) => {
      if (!mounted) return;
      const cause = error instanceof HappyError ? error.failureCause : undefined;
      const code = error instanceof HappyError ? error.code : undefined;
      const failure = code ? {
        code,
        reason: (cause && 'nativeErrorReason' in cause ? cause.nativeErrorReason : undefined) ?? cause?.errorCode ?? code,
        details: error instanceof HappyError ? error.details : undefined,
      } : undefined;
      setCatalog({ target, refreshKey, status: 'unavailable', events: [], failure });
    });
    return () => { mounted = false; read.release(); };
  }, [target, params.machineId, refreshKey]);
  const retry = useEventCallback(() => {
    if (!params.enabled || params.machineId === null) return;
    refresh();
  });
  const admitted = catalog?.target === target && catalog.refreshKey === refreshKey ? catalog : null;
  const localize = usePluginLocalizedTextResolver({
    projection: ready?.pluginUiProjection ?? null,
    enabled: params.enabled && params.machineId !== null,
  });
  const events = React.useMemo(() => {
    const eligible = admitted?.events;
    if (!eligible || eligible.length === 0) return NO_EVENTS;
    return eligible.map((entry) => {
      const { title, description } = readEligibleEventPresentation(entry, localize);
      return {
        eventRef: {
          pluginId: entry.event.identity.pluginId,
          localId: entry.event.identity.localId,
        },
        title,
        sentenceTitle: formatDeclaredEventSentenceTitle(entry, title),
        description: description ?? undefined,
        automation: entry.event.automation,
        payloadSchema: entry.event.payloadSchema,
        pluginName: readEligibleEventPluginName(ready, entry.event.identity.pluginId),
        watcherMaterialization: entry.observationBinding?.materializationRef,
      };
    });
  }, [localize, ready, admitted]);
  const status =
    !params.enabled || params.machineId === null
      ? 'idle'
      : projection.phase === 'ready'
        ? admitted?.status ?? 'loading'
        : projection.phase === 'loading' || projection.phase === 'idle'
          ? 'loading'
          : 'unavailable';
  const readSelectedEvent = (eventRef: WorkflowTriggerEventOption['eventRef'], watcher?: PluginMachineMaterializationRefV1) => {
    const option = events.find(event => arePluginContributionIdentitiesEqual(event.eventRef, eventRef)) ?? null;
    if (status === 'ready' && option === null) {
      const plugin = ready?.pluginProjectionById[eventRef.pluginId];
      return { option, failure: readMissingPluginEventCatalogFailure(plugin),
        ...(plugin === undefined && { missingInstallation: true as const }) };
    }
    if (status === 'ready' && watcher && option?.watcherMaterialization
      && !arePluginMachineMaterializationRefsEqual(watcher, option.watcherMaterialization)) {
      return { option, failure: EVENT_OBSERVER_BINDING_UNAVAILABLE };
    }
    const reason = projection.failureReason;
    const failure = status === 'unavailable' ? admitted?.failure ?? (reason ? { code: reason, reason } : null) : null;
    return { option, failure };
  };
  return { status, events, readSelectedEvent, retry };
}
