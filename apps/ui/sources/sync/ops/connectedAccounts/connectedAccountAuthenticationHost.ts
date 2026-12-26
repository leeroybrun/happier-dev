import { QuotaFetchError } from '@happier-dev/plugin-sdk/connected-accounts';
import { buildConnectedAccountListDescriptionCommand } from '@happier-dev/protocol/connect/connectedAccountDaemonRpcV1';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { projectConnectedAccountFailure } from '@happier-dev/cli-common/connectedAccounts';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { QualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import { buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS } from '@happier-dev/protocol/connect/account-usage-primitives';
import { sealProviderAccountUsageSnapshot } from '@happier-dev/protocol/connect/accountUsage';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { publishQualifiedAccountQuotaObservation } from '@/sync/api/account/apiProviderAccountUsage';
import { readQualifiedAccountQuotaConsent } from './connectedAccountQuotaConsent';
import type { LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { readConnectedAccountModePlacement, readConnectedAccountSignInMachineSupport } from '@/sync/domains/connectedServices/connectedAccountBrowserSignInMachineSupport';
import { readUiAccountConnectedServiceDeclarations, type AccountConnectedServiceDeclaration } from '@/sync/domains/connectedServices/accountDeclarations';
import { getConnectedAccountAuthentication, getConnectedServiceRegistrySnapshot } from '@/sync/domains/connectedServices/connectedServiceRegistry';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import { resolvePluginUiClientExecutablePlatform } from '@/sync/domains/plugins/ui/projection';
import { resolvePluginUiAccountConnectedAccountRegistration } from '@/components/plugins/reactNative/clientExecutableContributions';
import { listQualifiedConnectedAccountsV4 } from '@/sync/api/account/apiQualifiedConnectedAccountsV4';
import { createUiConnectedAccountAttemptTransactionApi } from './connectedAccountAttemptTransactions';
import { createUiConnectedAccountCredentialPersistence } from './connectedAccountCredentialPersistence';
import { createUiConnectedAccountAuthenticationRuntime, type UiConnectedAccountAuthenticationRuntime } from './connectedAccountAuthenticationRuntime';
import { createUiConnectedAccountNativeConfigurationReadAdmission } from './connectedAccountNativeConfigurationRead';
import { readRuntimeFetchHost } from '@/utils/system/runtimeFetch';
import { getStorage } from '@/sync/domains/state/storageStore';
import { resolveMachineForActiveServerFromState } from '@/sync/store/domains/machines/resolveMachinesForActiveServerFromState';
import { runConnectedAccountAuthenticationCommand, runConnectedAccountControlCommand,
    type ConnectedAccountDaemonCommand, type ConnectedAccountAttemptResponse,
    type ConnectedAccountDaemonControlCommand, type ConnectedAccountDaemonControlResponse } from './connectedAccountDaemon';

type Service = AccountConnectedServiceDeclaration['service'];
export type UiConnectedAccountAuthenticationModes =
    | Readonly<{ status: 'available'; modeIds: readonly string[];
        machineRequiredModeIds?: readonly string[]; browserRequiredModeIds?: readonly string[]; machineUnavailableCode?: string }>
    | Readonly<{ status: 'unavailable'; code: string }>;
export type UiConnectedAccountAuthenticationHost = Readonly<{
    authenticationCommand(machineId: string | undefined, command: ConnectedAccountDaemonCommand): Promise<ConnectedAccountAttemptResponse>;
    controlCommand(machineId: string | undefined, command: ConnectedAccountDaemonControlCommand): Promise<ConnectedAccountDaemonControlResponse>;
    refreshAccountQuota(ref: QualifiedConnectedAccountRef, onTransportIssued: () => void): Promise<Readonly<{ applied: true }> | ActionExecuteFailure>;
    materialize: UiConnectedAccountAuthenticationRuntime['materialize'];
    readAccountAuthenticationModes(service: Service): Promise<UiConnectedAccountAuthenticationModes>;
    describeService(service: Service, machineId?: string): Promise<Readonly<{
        description: ConnectedAccountDaemonControlResponse | null;
        accountAuthenticationModes: UiConnectedAccountAuthenticationModes;
    }>>;
}>;

function unavailable(code: string, attemptId?: string) {
    return { status: 'unavailable' as const, code, ...(attemptId ? { attemptId } : {}) };
}
/** The same connected-account failure projection as the CLI host: typed code plus the redacted cause. */
function unavailableFrom(error: unknown, attemptId?: string) {
    const { code, diagnostic } = projectConnectedAccountFailure(error, {
        code: { fallback: 'connected_account_service_unavailable' }, phase: 'connected_account.host' });
    return { ...unavailable(code, attemptId), ...(diagnostic ? { diagnostic } : {}) };
}
function quotaFailure(code: string): ActionExecuteFailure {
    return { ok: false, errorCode: code, error: code };
}
function fail(code: string): never { throw Object.assign(new Error(code), { code }); }

/** Finite Action transport; the registration, not this wrapper, owns attempts. */
export function createUiConnectedAccountAuthenticationHost(account: LazyActionAccountContext, signal?: AbortSignal, requestId?: string): UiConnectedAccountAuthenticationHost {
    const api = createUiConnectedAccountAttemptTransactionApi(account, signal);
    const persistence = createUiConnectedAccountCredentialPersistence(account, signal);
    const declaration = (service: Service) => readUiAccountConnectedServiceDeclarations(account.accountLifetime)
        .find(value => value.service.pluginId === service.pluginId && value.service.localId === service.localId) ?? null;
    const projectedDeclaration = (service: Service) => readPluginAccountAvailability(account.accountLifetime.scope)
        .readAccountUiProjection()?.connectedAccountDescriptorsById?.[buildQualifiedPluginContributionKey(service)];
    const authenticationDeclaration = (service: Service, machineId?: string) => declaration(service)?.descriptor.authentication
        ?? projectedDeclaration(service)?.definition.authentication
        // A bundled hint can identify an Account readiness failure. An explicit Machine
        // route without Account evidence uses that Machine's own declaration.
        ?? (machineId ? undefined : getConnectedAccountAuthentication(service, getConnectedServiceRegistrySnapshot(account.accountLifetime.scope)));
    const selection = async (service: Service) => {
        const known = declaration(service);
        const authentication = authenticationDeclaration(service);
        // A native declaration describes the draft; its Machine admits execution on submission.
        if (authentication && !authentication.account) return { declaration: known, selected: null };
        const admitted = await readPluginAccountAvailability(account.accountLifetime.scope)
            .ensureCurrentAccountExecution(service.pluginId);
        if (admitted.kind === 'unavailable') return fail(admitted.code);
        const declared = declaration(service);
        if (!declared) return fail('connected_account_app_service_unavailable');
        if (!declared.descriptor.authentication.account) return { declaration: declared, selected: null };
        const projected = projectedDeclaration(service);
        if (!projected) return fail('connected_account_app_service_unavailable');
        const selected = await resolvePluginUiAccountConnectedAccountRegistration({ descriptor: projected,
            platform: resolvePluginUiClientExecutablePlatform(), signal });
        if (!selected) return fail('connected_account_app_service_unavailable');
        return { declaration: declared, selected };
    };
    const runtime = async (selected: Awaited<ReturnType<typeof selection>>) => {
        const slot = selected.selected?.registration.connectedAccountAuthentication;
        const declared = selected.declaration;
        if (!selected.selected || !declared || !slot) return fail('connected_account_authentication_mode_unavailable');
        const registered = selected.selected;
        return slot.acquire(() => createUiConnectedAccountAuthenticationRuntime({ selected: registered,
            declaration: declared }));
    };
    // This is the one placement policy for presentation and start. Once begun,
    // the addressed attempt record, rather than the current platform, routes work.
    const modePlacement = async (authentication: ReturnType<typeof authenticationDeclaration>,
        operation: 'authentication' | 'testConnection' = 'authentication') => {
        const modes = authentication?.account ? authentication.modes : [];
        const browser = modes.length > 0 && await readRuntimeFetchHost(account.endpointUrl) === 'browser';
        return readConnectedAccountModePlacement(modes, browser, operation);
    };
    const readAccountAuthenticationModes = async (service: Service): Promise<UiConnectedAccountAuthenticationModes> => {
        try {
            if (!declaration(service) && projectedDeclaration(service)?.definition.authentication.account) {
                const admitted = await readPluginAccountAvailability(account.accountLifetime.scope).ensureCurrentAccountExecution(service.pluginId);
                if (admitted.kind === 'unavailable') return { status: 'unavailable', code: admitted.code };
            }
            return await modePlacement(authenticationDeclaration(service));
        } catch (error) { return { status: 'unavailable', code: unavailableFrom(error).code }; }
    };
    const nativeControl = (machineId: string, command: ConnectedAccountDaemonControlCommand) =>
        runConnectedAccountControlCommand({ serverId: account.serverId, machineId, command, signal, requestId,
            assertCurrent: account.assertCurrent,
            readAdmission: createUiConnectedAccountNativeConfigurationReadAdmission(account, machineId, command) });
    const readSignInMachineSupport = (machineId: string, browserRequired: boolean) => {
        account.assertCurrent();
        const machine = resolveMachineForActiveServerFromState(getStorage().getState(), machineId, account.accountLifetime.scope);
        return readConnectedAccountSignInMachineSupport(machine, browserRequired);
    };
    const describeService = async (service: Service, machineId?: string): Promise<Readonly<{
        description: ConnectedAccountDaemonControlResponse | null;
        accountAuthenticationModes: UiConnectedAccountAuthenticationModes;
    }>> => {
        const accountAuthenticationModes = await readAccountAuthenticationModes(service);
        const known = declaration(service);
        const nativeDeclaration = authenticationDeclaration(service);
        // Only a declared native draft may wait for its Machine. Unknown or
        // conflicting services settle through the existing unavailable result.
        if (!known && !machineId && nativeDeclaration && !nativeDeclaration.account
            && accountAuthenticationModes.status === 'available' && !accountAuthenticationModes.modeIds.length) {
            return { description: null, accountAuthenticationModes };
        }
        if (machineId && (!known && !projectedDeclaration(service)?.definition.authentication.account
            || accountAuthenticationModes.status === 'available' && !accountAuthenticationModes.modeIds.length)) {
            if (accountAuthenticationModes.status === 'available' && accountAuthenticationModes.machineRequiredModeIds?.length) {
                const requiresBrowser = Boolean(accountAuthenticationModes.browserRequiredModeIds?.length);
                const support = readSignInMachineSupport(machineId, requiresBrowser);
                if (support !== 'supported') return { description: unavailable(support), accountAuthenticationModes };
            }
            const description = await nativeControl(machineId, buildConnectedAccountListDescriptionCommand(service));
            return { description, accountAuthenticationModes: description.status === 'described'
                && !description.descriptor.authentication.account
                ? { status: 'available', modeIds: Object.freeze([]) } : accountAuthenticationModes };
        }
        if (!known || accountAuthenticationModes.status === 'unavailable') return {
            description: unavailable(accountAuthenticationModes.status === 'unavailable'
                ? accountAuthenticationModes.code : 'connected_account_service_unavailable'), accountAuthenticationModes };
        try {
            const listed = await listQualifiedConnectedAccountsV4(account.credentials, { service, request: account.request,
                signal, requestPurpose: 'connected-accounts:persistence', retry: 'none' });
            return { description: { status: 'described', service, descriptor: known.descriptor,
                occurrenceId: known.occurrenceId, sourceCustody: known.sourceCustody, accounts: listed.accounts },
            accountAuthenticationModes };
        } catch (error) { return { description: unavailableFrom(error), accountAuthenticationModes }; }
    };
    const authenticationCommand = async (machineId: string | undefined,
        command: ConnectedAccountDaemonCommand): Promise<ConnectedAccountAttemptResponse> => {
        try {
            if (command.operation === 'beginConnect' || command.operation === 'beginReconnect') {
                const service = command.operation === 'beginConnect' ? command.service : command.account.service;
                const authentication = authenticationDeclaration(service, machineId);
                if (!authentication?.account) {
                    if (!machineId) return unavailable('connected_account_authentication_mode_unavailable');
                    const support = readSignInMachineSupport(machineId, false);
                    if (support !== 'supported') return unavailable(support);
                    return runConnectedAccountAuthenticationCommand({ serverId: account.serverId,
                        accountId: account.accountId, machineId, command, signal, requestId, assertCurrent: account.assertCurrent });
                }
                const modeId = command.operation === 'beginConnect' ? command.modeId
                    : (await persistence.accounts.readExact(command.account))?.authenticationModeId;
                const placement = await modePlacement(authentication);
                if (modeId && placement.machineRequiredModeIds?.includes(modeId)) {
                    if (machineId) {
                        const support = readSignInMachineSupport(machineId, placement.browserRequiredModeIds?.includes(modeId) === true);
                        if (support !== 'supported') return unavailable(support);
                    }
                    return machineId ? runConnectedAccountAuthenticationCommand({ serverId: account.serverId,
                        accountId: account.accountId, machineId, command, signal, requestId, assertCurrent: account.assertCurrent })
                        : unavailable(placement.machineUnavailableCode ?? 'connected_account_authentication_mode_unavailable');
                }
                if (modeId && placement.modeIds.includes(modeId)) {
                    return (await runtime(await selection(service))).execute(command, signal);
                }
                return machineId ? runConnectedAccountAuthenticationCommand({ serverId: account.serverId,
                    accountId: account.accountId, machineId, command, signal, requestId, assertCurrent: account.assertCurrent })
                    : unavailable('connected_account_authentication_mode_unavailable');
            }
            // The addressed record is the router for every continuation. Its
            // Machine address is usable without opening native opaque content.
            const record = await api.read({ attemptId: command.attemptId });
            if (!record) return unavailable('connected_account_attempt_not_found', command.attemptId);
            if (record.scope.machineId) return runConnectedAccountAuthenticationCommand({ serverId: account.serverId,
                accountId: account.accountId, machineId: record.scope.machineId, command, signal, requestId, assertCurrent: account.assertCurrent });
            const selected = await selection(record.scope.service);
            return (await runtime(selected)).execute(command, signal, record);
        } catch (error) { return unavailableFrom(error, 'attemptId' in command ? command.attemptId : undefined); }
    };
    const controlCommand = async (machineId: string | undefined,
        command: ConnectedAccountDaemonControlCommand): Promise<ConnectedAccountDaemonControlResponse> => {
        if (command.operation === 'testConnection') {
            const service = command.account.service;
            const authentication = authenticationDeclaration(service, machineId);
            if (!authentication?.account) return machineId ? nativeControl(machineId, command)
                : unavailable('connected_account_authentication_mode_unavailable');
            const saved = await persistence.accounts.readExact(command.account);
            if (!saved) return unavailable('connected_account_not_found');
            const placement = await modePlacement(authentication, 'testConnection');
            if (!saved.authenticationModeId || !placement.modeIds.includes(saved.authenticationModeId)) {
                return machineId ? nativeControl(machineId, command)
                    : unavailable(placement.machineUnavailableCode ?? 'connected_account_authentication_mode_unavailable');
            }
            return { status: 'connectionTested', result: await (await runtime(await selection(service)))
                .testConnection({ account: command.account, signal }) };
        }
        if (command.operation === 'listPendingAttempts') {
            if (machineId) return nativeControl(machineId, command);
            const pending = await api.listPending({ service: command.service });
            return { status: 'pendingAttempts', attempts: pending.length === 0 ? pending
                : await (await runtime(await selection(command.service))).attempts.selectResumableAttempts(pending) };
        }
        if (command.operation === 'describeService') {
            // Operation admission belongs to the selected Machine; an authentication
            // description cannot replace the Action's requested operation.
            if (machineId && command.requiredOperation) return nativeControl(machineId, command);
            return (await describeService(command.service, machineId)).description
                ?? unavailable('connected_account_service_unavailable');
        }
        if (command.operation === 'readConfiguration' || command.operation === 'replaceConfiguration') {
            try {
                const requested = command.target;
                if (requested.kind === 'attempt') {
                    const record = await api.read({ attemptId: requested.attemptId });
                    if (!record) return unavailable('connected_account_attempt_not_found');
                    if (record.scope.machineId) return nativeControl(record.scope.machineId, command);
                    const retained = await runtime(await selection(record.scope.service));
                    const basis = await retained.attempts.resolveConfigurationControlTarget({ attemptId: requested.attemptId });
                    if (!basis) return unavailable('connected_account_configuration_target_unavailable');
                    if (command.operation === 'readConfiguration') {
                        const { mode, ...configuration } = await retained.configuration.inspect(basis);
                        return { status: 'configuration', ...basis, mode, configuration };
                    }
                    const replacement = await retained.configuration.replaceForControl({ ...basis,
                        expectedRevision: command.expectedRevision, values: command.values,
                        secretValues: command.secretValues });
                    if (replacement.status !== 'committed') return replacement;
                    const { mode, ...configuration } = replacement.configuration;
                    return { status: 'configurationCommitted', ...basis, mode, configuration };
                }
                const service = requested.kind === 'account' ? requested.account.service : requested.service;
                const authentication = authenticationDeclaration(service, machineId);
                if (!authentication?.account) return machineId
                    ? nativeControl(machineId, command) : unavailable('connected_account_configuration_target_unavailable');
                const modeId = requested.kind === 'account'
                    ? (await persistence.accounts.readExact(requested.account))?.authenticationModeId : requested.modeId;
                const placement = await modePlacement(authentication);
                if (modeId && placement.machineRequiredModeIds?.includes(modeId)) return machineId
                    ? nativeControl(machineId, command) : unavailable('connected_account_configuration_target_unavailable');
                const selected = await selection(service);
                const known = selected.declaration;
                const mode = known?.descriptor.authentication.modes.find(candidate => candidate.id === modeId);
                if (!known || !mode || !selected.selected?.runtime.authentication.modes[mode.id]) return machineId
                    ? nativeControl(machineId, command) : unavailable('connected_account_configuration_target_unavailable');
                const retained = await runtime(selected);
                const basis = { target: { ...requested, modeId: mode.id }, mode,
                    occurrenceId: known.occurrenceId, sourceCustody: known.sourceCustody };
                if (command.operation === 'readConfiguration') {
                    const { mode: effectiveMode, ...configuration } = await retained.configuration.inspect(basis);
                    return { status: 'configuration', ...basis, mode: effectiveMode, configuration };
                }
                const replacement = await retained.configuration.replaceForControl({ ...basis,
                    expectedRevision: command.expectedRevision, values: command.values, secretValues: command.secretValues,
                    prepareScopeChange: request => retained.prepareScopeChange(request, signal) });
                if (replacement.status !== 'committed') return replacement;
                const { mode: effectiveMode, ...configuration } = replacement.configuration;
                return { status: 'configurationCommitted', ...basis, mode: effectiveMode, configuration };
            } catch (error) { return unavailableFrom(error); }
        }
        if (machineId) return nativeControl(machineId, command);
        return unavailable('connected_account_configuration_unavailable');
    };
    const refreshAccountQuota: UiConnectedAccountAuthenticationHost['refreshAccountQuota'] = async (ref, onTransportIssued) => {
        let admitted;
        let observation;
        try {
            admitted = await selection(ref.service);
            if (!admitted.declaration?.descriptor.accountQuota) return quotaFailure('unsupported_action');
            const retained = await runtime(admitted);
            if (!await readQualifiedAccountQuotaConsent(account, ref, admitted.declaration.descriptor, signal)) {
                return quotaFailure('quota_fetch_disabled');
            }
            observation = await retained.observeQuota({ account: ref, signal });
        } catch (error) {
            signal?.throwIfAborted();
            const failure = unavailableFrom(error);
            return quotaFailure(QuotaFetchError.readCode(error) ?? failure.code);
        }
        const { result, basis } = observation;
        if (!result) return quotaFailure('unsupported_action');
        const snapshot = buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota({
            profile: { ref, providerIdentity: basis.credentialProviderIdentity, displayName: basis.credentialDisplayName },
            quota: result, usageIdentity: admitted.declaration.descriptor.usageIdentity,
            staleAfterMs: DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS,
        });
        const storage = await persistence.content.readStorage('fresh-authority');
        if (!basis.isCurrent()) return quotaFailure('stale_context');
        const outcome = await publishQualifiedAccountQuotaObservation(account, {
            source: { ref, bindingKind: 'account' },
            expectedCredentialRevision: basis.credentialRevision,
            expectedConfigurationRevision: basis.credentialConfigurationRevision,
            recordId: snapshot.recordId, recordKey: snapshot.recordKey, status: 'ok',
            fetchedAt: snapshot.fetchedAtMs, staleAfterMs: snapshot.staleAfterMs,
            ...(storage.mode === 'plain' ? { payloadMode: 'plain_json_v1', snapshot } : {
                payloadMode: 'sealed_account_scoped_v1',
                sealedPayload: sealProviderAccountUsageSnapshot({
                    material: storage.material, writePolicy: storage.writePolicy, snapshot, randomBytes: getRandomBytes,
                }),
            }),
        }, { signal, onTransportIssued });
        return outcome.source?.status === 'skipped' ? quotaFailure(outcome.source.reason) : { applied: true };
    };
    const materialize: UiConnectedAccountAuthenticationHost['materialize'] = async request => {
        const selected = await selection(request.account.service);
        return (await runtime(selected)).materialize(request);
    };
    return { authenticationCommand, controlCommand, readAccountAuthenticationModes, describeService, refreshAccountQuota, materialize };
}
