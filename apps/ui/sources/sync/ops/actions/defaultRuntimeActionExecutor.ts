import { createUnavailableRuntimeActionExecutor } from '@happier-dev/protocol/actions/executor/dispatch';
import { isPeerMediationRuntimeActionId } from '@happier-dev/protocol/actions/executor/peerMediation';
import type { RuntimeActionExecute, RuntimeActionExecuteArgs } from '@happier-dev/protocol/actions/executor/types';

import {
    createBrowserRuntimeActionExecutor,
    type BrowserRuntimeAutomationAdapter,
    type BrowserRuntimeControlAdapter,
} from '@/sync/domains/browser/actions/runtimeActionExecutor';
import {
    readRegisteredBrowserRuntimeAutomationAdapter,
    readRegisteredBrowserRuntimeControlAdapter,
    readRegisteredBrowserRuntimeDiagnosticsAdapter,
} from '@/sync/domains/browser/actions/runtimeControlRegistry';
import { readRegisteredBrowserContextAnnotationAdapter } from '@/sync/domains/browser/context/runtimeAnnotationRegistry';
import { createSimulatorPreviewRuntimeActionExecutor } from '@/sync/domains/devices/simulator/actions/runtimeActionExecutor';
import { createComputerRuntimeActionExecutor } from '@/sync/domains/computer/actions/runtimeActionExecutor';
import {
    createLocalServicesRuntimeActionExecutor,
    type CreateLocalServicesRuntimeActionExecutorInput,
} from '@/sync/domains/local/services/actions/runtimeActionExecutor';
import { fetchLocalServiceInventorySnapshotViaMachineRpc } from '@/sync/domains/local/services/inventory/machineRpc';
import {
    fetchLocalServiceLauncherSnapshotViaMachineRpc,
    startLocalServiceLauncherTargetViaMachineRpc,
} from '@/sync/domains/local/services/launch/machineRpc';
import { fetchLocalServicePreviewSnapshotViaMachineRpc } from '@/sync/domains/local/services/preview/machineRpc';
import {
    copyLocalServicePublicPreviewUrlViaMachineRpc,
    createLocalServicePublicPreviewExposureViaMachineRpc,
    fetchLocalServicePublicPreviewStatusViaMachineRpc,
    revokeLocalServicePublicPreviewExposureViaMachineRpc,
} from '@/sync/domains/local/services/publicPreview/machineRpc';
import { readMachineControlTargetForSession } from '@/sync/ops/sessionMachineTarget';
import { readRegisteredStorageState } from '@/sync/domains/state/storageStateReaderBridge';
import { readCurrentProjectAccountRows, readProjectWorkspaceRefs } from '@/sync/store/domains/projectAccountRows';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';

export type CreateDefaultRuntimeActionExecutorInput = Readonly<{
    browserControl?: BrowserRuntimeControlAdapter;
    browserAutomation?: BrowserRuntimeAutomationAdapter;
    localServices?: Omit<
        CreateLocalServicesRuntimeActionExecutorInput,
        | 'fallback'
        | 'executeOnMachine'
        | 'resolveMachineId'
        | 'fetchPreviewSnapshot'
        | 'fetchPublicPreviewStatus'
        | 'createPublicPreviewExposure'
        | 'revokePublicPreviewExposure'
        | 'copyPublicPreviewUrl'
    >;
}>;

function normalizeNonEmptyString(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function resolveSessionMachineId(args: RuntimeActionExecuteArgs): string | null {
    const sessionId = normalizeNonEmptyString(args.context.defaultSessionId);
    if (!sessionId) return null;
    return normalizeNonEmptyString(readMachineControlTargetForSession(sessionId)?.machineId);
}

export function createDefaultRuntimeActionExecutor(
    input: CreateDefaultRuntimeActionExecutorInput = {},
    accountLifetime?: ServerAccountScopeLifetime,
    executeOnMachine?: RuntimeActionExecute,
) {
    const fallback = createUnavailableRuntimeActionExecutor();
    // The daemon owns observability availability and scope; reuse the captured-Account
    // Machine Action transport and preserve its result for every member of the family.
    const peerMediation: RuntimeActionExecute = async (args) =>
        isPeerMediationRuntimeActionId(args.actionId) && executeOnMachine
            ? await executeOnMachine(args)
            : await fallback(args);
    const simulator = createSimulatorPreviewRuntimeActionExecutor({
        resolveMachineId: resolveSessionMachineId,
        executeOnMachine,
        fallback: peerMediation,
    });
    // The person's computer controls (choose a window, stop, hand back) go to the machine they name.
    const computer = createComputerRuntimeActionExecutor({
        executeAgentAction: executeOnMachine,
        fallback: simulator,
        accountLifetime,
    });
    const localServices = createLocalServicesRuntimeActionExecutor({
        ...input.localServices,
        executeOnMachine,
        readWorkspaceRefs: input.localServices?.readWorkspaceRefs ?? (() => {
            const state = readRegisteredStorageState();
            if (!state) return null;
            const current = readCurrentProjectAccountRows(state);
            return current?.status === 'ready'
                ? { ...current.scope, refs: readProjectWorkspaceRefs(state) }
                : null;
        }),
        resolveMachineId: resolveSessionMachineId,
        fetchInventorySnapshot: input.localServices?.fetchInventorySnapshot ?? fetchLocalServiceInventorySnapshotViaMachineRpc,
        fetchLauncherSnapshot: input.localServices?.fetchLauncherSnapshot ?? fetchLocalServiceLauncherSnapshotViaMachineRpc,
        startLauncherTarget: input.localServices?.startLauncherTarget ?? startLocalServiceLauncherTargetViaMachineRpc,
        fetchPreviewSnapshot: fetchLocalServicePreviewSnapshotViaMachineRpc,
        fetchPublicPreviewStatus: fetchLocalServicePublicPreviewStatusViaMachineRpc,
        createPublicPreviewExposure: createLocalServicePublicPreviewExposureViaMachineRpc,
        revokePublicPreviewExposure: revokeLocalServicePublicPreviewExposureViaMachineRpc,
        copyPublicPreviewUrl: copyLocalServicePublicPreviewUrlViaMachineRpc,
        fallback: computer,
    });
    return createBrowserRuntimeActionExecutor({
        executeOnMachine,
        ...(input.browserControl ? { control: input.browserControl } : {}),
        ...(!input.browserControl
            ? {
                resolveControl: (command, scope) => {
                    const browserSessionId = normalizeNonEmptyString(command.browserSessionId);
                    return browserSessionId ? readRegisteredBrowserRuntimeControlAdapter(browserSessionId,
                        command.kind === 'openView' ? undefined : command.viewId, scope) : null;
                },
            }
            : {}),
        ...(input.browserAutomation ? { automation: input.browserAutomation } : {}),
        ...(!input.browserAutomation ? { resolveAutomation: (request, scope) =>
            readRegisteredBrowserRuntimeAutomationAdapter(request.browserSessionId, request.viewId, scope) } : {}),
        resolveDiagnostics: (request) => readRegisteredBrowserRuntimeDiagnosticsAdapter(request.browserSessionId, request.viewId),
        // Phase 4.2 annotation family: resolve the registered in-app annotation owner (the
        // BrowserShell host) so every `browser.context.annotation.*` action dispatches a real
        // state mutation through the front door (fail-closed when no host is mounted).
        resolveAnnotation: (input) => readRegisteredBrowserContextAnnotationAdapter(input),
        fallback: localServices,
    });
}
