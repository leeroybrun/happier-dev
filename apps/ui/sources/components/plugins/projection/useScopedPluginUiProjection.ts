import * as React from 'react';
import type { PluginMachineExecutionOriginV1 } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import { createAppShellPluginUiProjectionPublication,
    EMPTY_APP_SHELL_PLUGIN_UI_PROJECTION_SNAPSHOT,
    type AppShellPluginUiProjectionPublication } from '@/components/appShell/plugins/appShellPluginUiProjectionPublication';
import { getSyncSingleton } from '@/sync/runtime/getSyncSingleton';
import { useIsMachineListSettled } from '@/sync/store/hooks';
import { useMachinePresenceMembership } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { useServerProfilesGeneration } from '@/hooks/server/useServerProfilesGeneration';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { usePluginAccountUiProjectionInputs } from '@/sync/domains/plugins/availability/projection';
import {
    createInstalledPluginUiProjectionPublication,
    createPluginUiProjectionUnionPublication,
    projectPluginUiProjectionAvailability,
} from '@/sync/domains/plugins/ui/projectionUnion';
import {
    resolvePluginUiProjectionPlatform,
    usePluginUiProjectionCurrentness,
    type PluginUiProjectionCurrentness,
} from '@/sync/domains/plugins/ui/usePluginUiProjectionCurrentness';

export { PLUGIN_SEARCH_SECTIONS } from '@/sync/domains/plugins/ui/usePluginUiProjectionCurrentness';

export function useScopedPluginUiProjection(params: Readonly<{
    machineId?: string | null;
    serverId?: string | null;
    enabled?: boolean;
    includeConnectedAccountPurposes?: boolean;
    sections?: readonly string[];
    accountLifetime?: ServerAccountScopeLifetime | null;
    accountPluginIds?: readonly string[];
    addressedCensus?: boolean;
}>): PluginUiProjectionCurrentness {
    const machine = usePluginUiProjectionCurrentness(params);
    const enabled = params.enabled !== false;
    const serverId = params.serverId?.trim() || null;
    // Machine currentness already resolves its exact Home. A machine-less
    // surface borrows the same credential owner, never the AppShell fleet.
    const { binding } = useServerCredentialAccountScopeBinding(enabled && !machine.machineId && params.accountLifetime === undefined ? serverId : null);
    const accountLifetime = enabled ? params.accountLifetime !== undefined ? params.accountLifetime
        : machine.machineId ? machine.accountLifetime
        : serverId ? binding : captureActiveServerAccountScopeLifetime() : null;
    const hostBundledUiEnabled = useFeatureEnabled(enabled ? 'plugins.ui.reactNativeBundles' : null, {
        scopeKind: 'spawn', serverId: accountLifetime?.scope.serverId ?? serverId,
    });
    const availability = usePluginAccountUiProjectionInputs(accountLifetime?.scope ?? null, {
        enabled: enabled && (params.accountPluginIds === undefined || hostBundledUiEnabled),
        pluginIds: params.accountPluginIds, addressedCensus: params.addressedCensus,
    });
    // Purpose admission consumes the selected Machine's complete declaration and currentness.
    // The app-wide Account/UI union omits Machine catalogs and has independent readiness.
    const accountUiProjection = enabled && hostBundledUiEnabled && !params.includeConnectedAccountPurposes
        ? availability?.accountUiProjection ?? null : null;
    const machineUnionRef = React.useRef<ReturnType<typeof createPluginUiProjectionUnionPublication> | null>(null);
    const accountMergeRef = React.useRef<ReturnType<typeof createInstalledPluginUiProjectionPublication> | null>(null);
    // Stamp the exact Machine's retained/current rows before introducing an
    // independently current Account catalog. The aggregate interaction bit
    // cannot turn an offline Machine contribution into executable authority.
    // This surface already addresses a Machine. Its admitted occurrences
    // supply that Machine's Resources when portable Account UI is merged in.
    const packages = accountUiProjection && machine.machineId ? machine.pluginUiProjection?.installedPackagesById : undefined;
    const machineOrigins = React.useMemo(() => {
        if (!packages) return undefined;
        const origins = new Map<string, PluginMachineExecutionOriginV1>();
        for (const [pluginId, { executionOrigin }] of Object.entries(packages)) {
            if (executionOrigin) origins.set(pluginId, executionOrigin);
        }
        return origins;
    }, [packages]);
    let pluginUiProjection = machine.pluginUiProjection;
    if (enabled && (accountUiProjection || machine.pluginUiProjection)) {
        const stampedMachine = accountUiProjection && machine.machineId
            ? (machineUnionRef.current ??= createPluginUiProjectionUnionPublication()).publish([{
                machineId: machine.machineId, serverId: machine.serverId,
                projection: machine.pluginUiProjection, phase: machine.phase,
                interactionEnabled: machine.interactionEnabled, unavailableReasonCode: machine.unavailableReasonCode,
            }], machineOrigins)
            : null;
        pluginUiProjection = (accountMergeRef.current ??= createInstalledPluginUiProjectionPublication()).publish(
            accountUiProjection ? [accountUiProjection] : [],
            accountUiProjection ? (stampedMachine?.pluginUiProjection ?? null) : machine.pluginUiProjection,
        );
    }
    const { phase, interactionEnabled, unavailableReasonCode } = enabled
        ? projectPluginUiProjectionAvailability(machine, accountUiProjection)
        : machine;
    return React.useMemo(() => ({ ...machine, pluginUiProjection, accountLifetime, phase, interactionEnabled, unavailableReasonCode }),
        [accountLifetime, interactionEnabled, machine, phase, pluginUiProjection, unavailableReasonCode]);
}

type ScopedPluginUiPublication = Readonly<{
    accountLifetime: ServerAccountScopeLifetime;
    publication: AppShellPluginUiProjectionPublication;
}>;

export const ScopedPluginUiOriginPublicationContext = React.createContext<ScopedPluginUiPublication | null>(null);

/** What a mounted addressed Home publishes, for a surface inside that Home's page. */
export function useScopedPluginUiPublicationProjection({ accountLifetime, publication }: ScopedPluginUiPublication) {
    const snapshot = React.useSyncExternalStore(publication.subscribe, publication.getSnapshot, publication.getSnapshot);
    const catalog = snapshot.accountLifetime === accountLifetime && accountLifetime.isCurrent()
        ? snapshot : EMPTY_APP_SHELL_PLUGIN_UI_PROJECTION_SNAPSHOT;
    return { targets: catalog.projectionTargets, projection: {
        ...projectPluginUiProjectionAvailability(catalog.projectionUnion, catalog.accountUiProjection),
        pluginUiProjection: catalog.pluginUiProjection,
        // Browser targets belong to a single Machine and cannot be merged.
        pluginBrowserProjection: catalog.projectionUnion.machineId
            ? catalog.currentnessForActiveAccountByMachineId.get(catalog.projectionUnion.machineId)?.pluginBrowserProjection ?? null
            : null,
        accountLifetime, machineId: catalog.projectionUnion.machineId, serverId: accountLifetime.scope.serverId,
        platform: resolvePluginUiProjectionPlatform(),
        hasEstablishingMembers: catalog.accountCensusPending || catalog.projectionUnion.hasEstablishingMembers,
    } };
}

/** The same declarative union as the shell, scoped to an admitted addressed Home. */
export function useScopedPluginAccountUiProjection(accountLifetime: ServerAccountScopeLifetime) {
    const { serverId } = accountLifetime.scope;
    const presented = useLayoutPresentationActive();
    const hostBundledUiEnabled = useFeatureEnabled('plugins.ui.reactNativeBundles', { scopeKind: 'spawn', serverId });
    const availabilityInputs = usePluginAccountUiProjectionInputs(accountLifetime.scope, {
        addressedCensus: true, observeOnly: !presented,
    });
    const activeInventoryLoaded = useIsMachineListSettled(serverId);
    const { onlineMachineIds, selectableMachineIds } = useMachinePresenceMembership(serverId, accountLifetime);
    const serverProfilesGeneration = useServerProfilesGeneration();
    const publication = React.useMemo(() => createAppShellPluginUiProjectionPublication(), [accountLifetime]);
    const binding = React.useMemo(() => ({ accountLifetime, publication }), [accountLifetime, publication]);
    const published = useScopedPluginUiPublicationProjection(binding);
    React.useLayoutEffect(() => {
        publication.publishSources({ accountLifetime, availabilityInputs, activeServerId: serverId,
            serverProfilesGeneration, hostBundledUiEnabled, activeInventoryLoaded, onlineMachineIds, selectableMachineIds });
    }, [accountLifetime, activeInventoryLoaded, availabilityInputs, hostBundledUiEnabled, onlineMachineIds,
        publication, selectableMachineIds, serverId, serverProfilesGeneration]);
    React.useEffect(() => () => publication.dispose(), [publication]);
    React.useEffect(() => {
        if (presented && accountLifetime.isCurrent() && !activeInventoryLoaded) {
            void getSyncSingleton().refreshMachines({ serverId }).catch(() => undefined);
        }
    }, [accountLifetime, activeInventoryLoaded, presented, serverId]);
    return { binding, ...published };
}
