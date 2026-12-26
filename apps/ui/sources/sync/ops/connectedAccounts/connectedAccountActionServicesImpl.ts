import { createConnectedAccountPurposePort, projectConnectedAccountHostAccessScopes,
    readConnectedAccountListLimit, readDeclaredConnectedAccountActionSelection,
    type ConnectedAccountInvocationPurposeBinding } from '@happier-dev/cli-common/connectedAccounts';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import type { ConnectedAccountsService, ConnectedAccountBindingSummary, ConnectedAccountRef,
    ConnectedAccountMaterialization } from '@happier-dev/plugin-sdk/connected-accounts';
import { ConnectedAccountMaterializationRequestSchema } from '@happier-dev/protocol/connect/connected-account-purposes';
import { QualifiedConnectedAccountRefSchema, sameQualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import { resolvePluginContributionHostAccessRequestsV2 } from '@happier-dev/protocol/plugins/manifest/v2';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import type { ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { readConnectedAccountCatalogForMutationInContext } from '@/sync/api/account/apiConnectedAccountCatalog';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { mergeAbortSignals } from '@/utils/runtime/abortSignals';
import { resolveUiConnectedAccountAppRuntime } from './connectedAccountAppRuntime';
import { createUiConnectedAccountMetadataSource } from './connectedAccountFormOptions';
import type { UiConnectedAccountActionServicesInput } from './connectedAccountActionServices';

type PurposePort = ReturnType<typeof createConnectedAccountPurposePort<ConnectedAccountMaterialization>>;

export function createUiConnectedAccountActionServicesImpl(
    input: UiConnectedAccountActionServicesInput,
    captured: ConnectedAccountInvocationPurposeBinding | undefined,
): Required<Pick<ConnectedAccountsService, 'resolveSelection'>> & Pick<ConnectedAccountsService, 'getBinding' | 'materialize' | 'listAccounts' | 'materializeListedAccount'> {
    const unavailable = (): never => { throw new PluginError({ code: 'plugin_connected_account_binding_unavailable' }); };
    const read = async <T>(purpose: string, options: Readonly<{ signal?: AbortSignal; expectedAccount?: ConnectedAccountRef }>,
        invoke: (binding: Awaited<ReturnType<PurposePort['bind']>>) => Promise<T>) => {
        const cancellation = mergeAbortSignals([input.signal, options.signal]);
        let account: Awaited<ReturnType<typeof captureLazyActionAccountContext>> | undefined;
        try {
            cancellation.signal.throwIfAborted();
            if (!input.isCurrent() || !input.accountLifetime.isCurrent() || captured && !captured.isCurrent()) return unavailable();
            const availability = readPluginAccountAvailability(input.accountLifetime.scope);
            const selected = availability.readCurrentAccountExecution(input.pluginId);
            if (selected.kind !== 'available' || selected.custodyId !== input.occurrenceId) return unavailable();
            const action = selected.manifest.contributes.actions?.find(candidate => candidate.id === input.actionId);
            const requests = action ? resolvePluginContributionHostAccessRequestsV2({ manifest: selected.manifest,
                pluginId: input.pluginId, contribution: { family: 'actions', localId: action.id }, requestIds: action.hostAccess ?? [] }) : [];
            const scope = projectConnectedAccountHostAccessScopes(input.pluginId, requests).find(candidate => candidate.purpose === purpose);
            if (!scope || !action) throw new PluginError({ code: 'plugin_connected_account_purpose_undeclared' });
            account = await captureLazyActionAccountContext(input.accountLifetime.scope.serverId, cancellation.signal);
            if (account.accountId !== input.accountLifetime.scope.accountId) return unavailable();
            let purposeBindings = captured?.purposeBindings;
            if (!captured) {
                const mapping = action.connectedAccountPurposeBindings?.find(mapping => mapping.purpose === purpose);
                const selection = mapping
                    ? readDeclaredConnectedAccountActionSelection(input.actionInput, mapping, scope.serviceRefs)
                    : { kind: 'inherit' as const };
                if (selection.kind === 'invalid') throw new PluginError({ code: 'plugin_connected_account_binding_out_of_scope' });
                if (selection.kind === 'inherit') {
                    const catalog = await readConnectedAccountCatalogForMutationInContext(account, 'purposes', cancellation.signal);
                    if (catalog.status !== 'ready' || catalog.record.key !== 'purposes') return unavailable();
                    purposeBindings = catalog.record.value;
                } else {
                    purposeBindings = { v: 1, bindings: selection.kind === 'account' ? [{
                        purpose: { consumer: { pluginId: input.pluginId, localId: action.id }, purpose },
                        target: { kind: 'account', account: selection.account },
                    }] : [] };
                }
            }
            if (!purposeBindings) return unavailable();
            const accountContext = account;
            const acquireRuntime = async (account: ConnectedAccountRef, signal: AbortSignal) => {
                const runtime = await resolveUiConnectedAccountAppRuntime(input.accountLifetime, account.service, signal);
                return runtime ? runtime.acquire() : unavailable();
            };
            const port = createConnectedAccountPurposePort({ ...createUiConnectedAccountMetadataSource(accountContext),
                async resolveConnectedAccountEndpoints(request) {
                    return (await acquireRuntime(request.account, request.signal)).readConfiguredEndpoints(request);
                },
                async materializeAccount(request) {
                    const runtime = await acquireRuntime(request.account, request.signal);
                    const retained = captured?.managedOperation?.credentialConfigurations?.find(entry =>
                        sameQualifiedConnectedAccountRef(entry.account, request.account));
                    return runtime.materialize({ ...request,
                        ...(retained === undefined ? {} : { expectedConfigurationRevision: retained.revision }),
                        registerRawForRedaction: input.registerRawForRedaction });
                },
            });
            const binding = await port.bind({ purpose: { consumer: { pluginId: input.pluginId, localId: action.id }, purpose },
                serviceRefs: scope.serviceRefs, purposeBindings, signal: cancellation.signal,
                ...(options.expectedAccount ? { expectedAccount: options.expectedAccount } : {}) });
            return await invoke(binding);
        } finally { account?.dispose(); cancellation.dispose(); }
    };
    const readBinding = (purpose: string, options: Readonly<{ signal?: AbortSignal; observation?: true }>) =>
                read(purpose, options, async ({ binding }): Promise<ConnectedAccountBindingSummary> => {
                    const profile = options.observation ? binding.observation.profiles.find(profile =>
                        sameQualifiedConnectedAccountRef(profile.ref, binding.account)) : undefined;
                    return { purpose, account: binding.account, service: binding.account.service,
                        target: { kind: binding.group ? 'group' : 'account', displayName: binding.displayName },
                        ...(options.observation ? {
                            ...(profile ? { credentialRevision: profile.credentialRevision,
                                configurationRevision: profile.configurationRevision } : {}),
                            ...(binding.group ? { group: binding.group } : {}),
                        } : {}),
                    };
                });
    return {
        async resolveSelection(purpose, options = {}) {
            try {
                return { credentialSource: 'connectedAccount', binding: await readBinding(purpose, options) };
            } catch (error) {
                const { code, details } = error instanceof PluginError ? error : { code: undefined, details: undefined };
                if (code !== 'plugin_connected_account_binding_unavailable') throw error;
                const reason = details && typeof details === 'object' ? Reflect.get(details, 'reasonCode') : undefined;
                if (reason === 'unselected') return { credentialSource: 'machineLogin' };
                // Without a reason the choices themselves could not be read; that says nothing about the account.
                if (reason === undefined) throw new PluginError({ code: 'plugin_connected_account_settings_unavailable', retryable: true });
                throw error;
            }
        },
        async getBinding(purpose, options = {}) {
            try {
                return await readBinding(purpose, options);
            } catch (error) {
                if (error instanceof PluginError && error.code === 'plugin_connected_account_binding_unavailable') return null;
                throw error;
            }
        },
        async materialize(purpose, request, options = {}) {
            if (options.nativeService) throw new PluginError({ code: 'plugin_connected_account_binding_out_of_scope' });
            const parsed = ConnectedAccountMaterializationRequestSchema.parse(request);
            return read(purpose, { ...options,
                ...(options.expectedAccount ? { expectedAccount: QualifiedConnectedAccountRefSchema.parse(options.expectedAccount) } : {}) },
                binding => binding.materialize(parsed));
        },
        async listAccounts(request, options = {}) {
            const limit = readConnectedAccountListLimit(request.limit);
            return read(request.purpose, options, binding => binding.listAccounts({ ...(limit === undefined ? {} : { limit }) }));
        },
        async materializeListedAccount(request, options = {}) {
            const account = QualifiedConnectedAccountRefSchema.parse(request.account);
            const materialization = ConnectedAccountMaterializationRequestSchema.parse(request.materialization);
            return read(request.purpose, options, binding => binding.materializeListedAccount(account, materialization));
        },
    };
}
