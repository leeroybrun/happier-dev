import { listConnectedAccountActionFormOptions,
    type ConnectedAccountPurposeTargetSource } from '@happier-dev/cli-common/connectedAccounts';
import type { ConnectedAccountRef } from '@happier-dev/plugin-sdk/connected-accounts';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { readUiAccountConnectedServiceDeclarations } from '@/sync/domains/connectedServices/accountDeclarations';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import { getQualifiedConnectedAccountGroupV4, listQualifiedConnectedAccountsV4 } from '@/sync/api/account/apiQualifiedConnectedAccountsV4';
import type { LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import type { ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { createPrivateLabelClientForActionAccountContext } from '@/sync/ops/privateLabels/privateLabelClient';
import { teamCredentialDisplayNameBinding } from '@/sync/ops/teams/teamCredentialLabels';
import { readEntitledTeamCredentialCatalog } from '@/sync/ops/teams/teamCredentialOperations';

/** The metadata adapter shared by selected forms and Account Action purposes. */
export function createUiConnectedAccountMetadataSource(account: LazyActionAccountContext,
    actionContext?: Pick<ActionExecutorContext, 'surface' | 'authority' | 'actionCaller'>):
    Pick<ConnectedAccountPurposeTargetSource, 'available' | 'resolveService' | 'listAccounts' | 'listTeamResources' | 'readGroup'> {
    return {
        available: true,
        async resolveService(service, signal) {
            signal.throwIfAborted();
            // A consuming Action can belong to another plugin. Demand only
            // this selected provider, as the authentication host already does.
            const selected = await readPluginAccountAvailability(account.accountLifetime.scope)
                .ensureCurrentAccountExecution(service.pluginId);
            signal.throwIfAborted();
            if (selected.kind !== 'available') return null;
            const declaration = readUiAccountConnectedServiceDeclarations(account.accountLifetime)
                .find(candidate => candidate.service.pluginId === service.pluginId
                && candidate.service.localId === service.localId);
            return declaration ? { service, authentication: declaration.descriptor.authentication } : null;
        },
        async listAccounts(service, signal) {
            return (await listQualifiedConnectedAccountsV4(account.credentials, { service, request: account.request,
                signal, retry: 'none' })).accounts;
        },
        async readGroup(group, signal) {
            return (await getQualifiedConnectedAccountGroupV4(account.credentials,
                { group, request: account.request, signal, retry: 'none' })).group;
        },
        async listTeamResources(signal) {
            const resources = await readEntitledTeamCredentialCatalog({
                scope: account.accountLifetime.scope, actionContext, signal,
                shouldContinue: () => account.accountLifetime.isCurrent(),
                assertCurrent: () => account.assertCurrent(),
            });
            const labels = createPrivateLabelClientForActionAccountContext(account);
            return await Promise.all(resources.map(async resource => ({
                ...resource,
                displayName: await labels.open({
                    binding: teamCredentialDisplayNameBinding(resource.id), label: resource.displayName,
                    readPolicy: { kind: 'team-resource' }, signal,
                }),
            })));
        },
    };
}

/** Selected forms share the Action purpose owner's metadata projection. */
export async function readUiConnectedAccountActionFormOptions(account: LazyActionAccountContext,
    serviceRefs: readonly ConnectedAccountRef['service'][], signal: AbortSignal,
    actionContext?: Pick<ActionExecutorContext, 'surface' | 'authority' | 'actionCaller'>) {
    const options = await listConnectedAccountActionFormOptions(createUiConnectedAccountMetadataSource(account, actionContext), { serviceRefs, signal });
    account.assertCurrent();
    return options;
}

/** Read options for a form that selects credentials from its requesting Account. */
export async function readScopedConnectedAccountActionFormOptions(
    lifetime: ActiveServerAccountScopeLifetime, service: ConnectedAccountRef['service'], signal: AbortSignal,
) {
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const account = await captureLazyActionAccountContext(lifetime.scope.serverId, signal, undefined, lifetime.scope);
    try {
        return await readUiConnectedAccountActionFormOptions(account, [service], signal);
    } finally {
        account.dispose();
    }
}
