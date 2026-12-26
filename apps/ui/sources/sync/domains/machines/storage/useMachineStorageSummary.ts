import * as React from 'react';
import type { MachineStorageKey } from './machineRpc';
import { machineStorageStore, type MachineStorageState } from './machineStorageStore';
import { selectStorageFailure, selectStorageStatus, selectStorageSummary, useMachineStorageDemand, useMachineStorageSelection, useMachineStorageTarget, type MachineStorageHookInput } from './useMachineStorage';
import { machineResourceStore } from '../resources/machineResourceStore';
import { useMachineDaemonRevisionObserver } from '../useMachineDaemonReadTarget';
import { useMachineResourceLiveDemand } from '../resources/useMachineResourceLiveDemand';

export type MachineStorageSummaryHookResult = MachineStorageState & Readonly<{
    key: MachineStorageKey;
    enabled: boolean;
    offline: boolean;
    agentSessionsAvailable: boolean | null;
    itemsRevision: number | null;
    retry: () => void;
    sizeAgain: () => Promise<MachineStorageState>;
}>;

export function useMachineStorageSummary(input: MachineStorageHookInput & Readonly<{ readOnce?: boolean }>): MachineStorageSummaryHookResult {
    const { key, enabled, offline } = useMachineStorageTarget(input);
    useMachineStorageDemand(key, enabled && !input.readOnce);
    React.useEffect(() => {
        if (enabled && input.readOnce) void machineStorageStore.readOnce(key);
    }, [enabled, input.readOnce, key]);
    useMachineDaemonRevisionObserver(key, React.useCallback(version => {
        machineResourceStore.daemonStateChanged(key, version);
    }, [key]));
    useMachineResourceLiveDemand([key], { detail: 'summary', enabled: enabled && !input.readOnce });
    const storedStatus = useMachineStorageSelection(key, selectStorageStatus);
    const storedSummary = useMachineStorageSelection(key, selectStorageSummary);
    const storedFailure = useMachineStorageSelection(key, selectStorageFailure);
    const agentSessionsAvailable = storedSummary === null ? null : storedSummary.agentSessionsAvailable === true;
    const itemsRevision = storedSummary?.itemsRevision ?? storedSummary?.revision ?? null;
    const measurement = storedSummary?.measurement;
    // Retain the raw progress cursor in the store so its ordinary watch stays
    // subscribed, while presentation never mistakes a cold result for zero.
    const unmeasured = measurement ? measurement.status !== 'ready' && !measurement.hasMeasured : storedSummary?.sizedAt === 0;
    const status = storedStatus === 'ready' && measurement?.status === 'failed' ? 'error'
        : storedStatus === 'ready' && unmeasured ? 'loading' : storedStatus;
    const failure = React.useMemo(() => storedFailure ?? (measurement?.status === 'failed'
        ? { ok: false as const, reason: 'request_failed' as const, error: measurement.error } : undefined), [storedFailure, measurement]);
    const summary = unmeasured ? null : storedSummary;
    const retry = React.useCallback(() => {
        if (!input.readOnce && measurement?.status === 'failed') void machineStorageStore.sizeAgain(key);
        else machineStorageStore.retry(key);
    }, [input.readOnce, key, measurement?.status]);
    const sizeAgain = React.useCallback(() => machineStorageStore.sizeAgain(key), [key]);
    return React.useMemo(() => ({ key, status, summary, failure, enabled, offline, agentSessionsAvailable, itemsRevision, retry, sizeAgain }),
        [key, status, summary, failure, enabled, offline, agentSessionsAvailable, itemsRevision, retry, sizeAgain]);
}
