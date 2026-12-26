import { matchesQualifiedConnectedAccountDescriptorV1 } from '@happier-dev/protocol/connect/connectedAccountUiProjectionV1';
import type { ConnectedAccountRef } from '@happier-dev/plugin-sdk/connected-accounts';
import { resolvePluginUiAccountConnectedAccountRegistration } from '@/components/plugins/reactNative/clientExecutableContributions';
import { readUiAccountConnectedServiceDeclarations } from '@/sync/domains/connectedServices/accountDeclarations';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import { resolvePluginUiClientExecutablePlatform } from '@/sync/domains/plugins/ui/projection';
import type { ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { createUiConnectedAccountAuthenticationRuntime } from './connectedAccountAuthenticationRuntime';

export async function resolveUiConnectedAccountAppRuntime(
    lifetime: ActiveServerAccountScopeLifetime,
    service: ConnectedAccountRef['service'],
    signal: AbortSignal,
) {
    const projection = readPluginAccountAvailability(lifetime.scope).readAccountUiProjection();
    const descriptor = Object.values(projection?.connectedAccountDescriptorsById ?? {}).find(candidate =>
        matchesQualifiedConnectedAccountDescriptorV1(candidate, service));
    const declaration = readUiAccountConnectedServiceDeclarations(lifetime).find(candidate =>
        candidate.service.pluginId === service.pluginId && candidate.service.localId === service.localId);
    if (!descriptor || !declaration) return null;
    const selected = await resolvePluginUiAccountConnectedAccountRegistration({
        descriptor, platform: resolvePluginUiClientExecutablePlatform(), signal,
    });
    const holder = selected?.registration.connectedAccountAuthentication;
    if (!selected || !holder) return null;
    return {
        canMaterialize: selected.runtime.materialize !== undefined,
        acquire: () => holder.acquire(() => createUiConnectedAccountAuthenticationRuntime({ selected, declaration })),
    };
}
