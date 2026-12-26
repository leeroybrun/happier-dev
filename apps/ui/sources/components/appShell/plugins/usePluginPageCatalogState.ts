import { usePluginAccountAvailabilityReader, usePluginAccountInstallationCensus } from '@/sync/domains/plugins/availability/projection';
import { mountedPluginUiSections } from '@/sync/domains/plugins/ui/projectionSections';
import { isPluginSurfaceSelectionOffline } from '@/components/plugins/shared/pluginSurfaceInteractionAvailability';
import { usePluginSurfaceExecutionOrigin } from '@/components/plugins/surfaces/pluginSurfaceExecutionOrigin';
import { useAppShellPluginUiProjection } from './AppShellPluginUiProjection';
import { isAppShellPluginCatalogPending } from './projectionAvailability';

/**
 * What the catalog can still say about a page address it does not list. A page asks only the Machines its own
 * plugin is installed on, so another Machine nobody has read never keeps it waiting.
 *
 * - `pending`: the Account's installed plugins, or a Machine that has this plugin, has not answered yet.
 * - `absent`: nothing knows the plugin: no Machine installation, no Account intent, no plugin the app ships.
 * - `offline`: Administration has settled that the installed plugin's Machine is offline.
 * - `settled`: the plugin is installed or discovery failed; the page cannot be shown.
 */
export function usePluginPageCatalogState(
    pluginId: string,
    enabled: boolean,
    contextualTarget?: Parameters<typeof usePluginSurfaceExecutionOrigin>[0]['contextualTarget'],
): 'pending' | 'absent' | 'offline' | 'settled' {
    const { accountScope, catalogPending, censusPending, awaitsPlugin, refused, projected } = useAppShellPluginUiProjection(value => ({
        accountScope: value.accountLifetime?.scope ?? null,
        catalogPending: isAppShellPluginCatalogPending(value),
        censusPending: value.accountCensusPending === true,
        awaitsPlugin: value.establishingExecutionTargetsByPluginId?.[pluginId] !== undefined,
        refused: value.unavailableReasonCode !== undefined,
        projected: value.pluginUiProjection?.installedPackagesById[pluginId] !== undefined,
    }), enabled);
    const census = usePluginAccountInstallationCensus(accountScope, enabled);
    const account = usePluginAccountAvailabilityReader(accountScope, pluginId, { enabled, observeOnly: true });
    const pending = catalogPending && (censusPending || !census?.complete || awaitsPlugin);
    const installed = census?.pluginIds.has(pluginId) === true;
    const { selection } = usePluginSurfaceExecutionOrigin({
        pluginId, projection: null, contextualTarget,
        enabled: enabled && installed && !pending && !refused,
        sections: mountedPluginUiSections(pluginId),
    });
    if (pending) return 'pending';
    if (installed && !refused && isPluginSurfaceSelectionOffline(selection)) return 'offline';
    if (refused || projected || census?.complete !== true || installed) return 'settled';
    // A plugin the app ships needs no Machine: the Account's intent or its own UI projection knows it, on or off.
    // An intent the reader cannot answer yet (undefined) is not proof of absence either.
    const knownToAccount = !account || account.readCurrentAccountIntent(pluginId) !== null
        || account.readAccountUiProjection()?.installedPackagesById[pluginId] !== undefined;
    return knownToAccount ? 'settled' : 'absent';
}
