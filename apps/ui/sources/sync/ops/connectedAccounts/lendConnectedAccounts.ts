import { readQualifiedConnectedAccountConfigurationMaterial, readQualifiedConnectedAccountCredentialMaterial } from '@happier-dev/cli-common/connectedAccounts';
import type { ReadKeptWorkflowSignInsV1 } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { AgentExecutionTargetV1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import type { ConnectedServiceBindingsV2 } from '@happier-dev/protocol/connect/connected-service-bindings';
import type { QualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualifiedConnectedAccountPersistence';
import { resolveConnectedAccountExportDeclarationV1 } from '@happier-dev/protocol/connect/plugin-connected-account-authentication-v2';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { projectConnectedServiceSessionGrantContentV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { createOwnAgentVersionSourceV1, readKeptAccountVersionV1, type OwnAgentVersionSourceV1 } from '@happier-dev/protocol/workflows/armedWorkflowCopyV1';
import { prepareKeptOwnAgentsV1, prepareRunOwnAgentsV1 } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import { lendRunProviderKeysV1, listRunProviderKeyRefsV1, readRunProvidersV1 } from '@happier-dev/protocol/workflows/workflowRunProvidersV1';
import { listBackgroundRunOwnAgentTargetsV1, listWorkflowRunLentAccountsV1, readArmedWorkflowSignInNeedsV1, readBackgroundRunSignInNeedsV1, readBackgroundRunSignInRefusalV1, readWorkflowRunPoolAccountsV1, type readWorkflowRunSignInNeedsV1, withRunOwnAgentsV1, type WorkflowRunSignInsV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';

import { readConnectedAccountCatalogForMutationInContext } from '@/sync/api/account/apiConnectedAccountCatalog';
import { getQualifiedConnectedAccountGroupV4 } from '@/sync/api/account/apiQualifiedConnectedAccountsV4';
import { readAccountProviderDeclarations } from '@/providers/catalog/accountProviderDeclarations';
import { readProviderCatalogInContext } from '@/sync/api/account/apiProviderCatalog';
import { readAcpCatalogInContext } from '@/sync/api/account/apiAcpCatalog';
import { createSavedSecretComputerInContext, readSavedSecretCatalogMetadataInContext, readSavedSecretReferenceInContext, readSavedSecretValuesInContext } from '@/sync/api/account/apiSavedSecretCatalog';
import { readUiAccountConnectedServiceDeclarations } from '@/sync/domains/connectedServices/accountDeclarations';
import { selectAgentConnectedAccountPurposesForSessionSource } from '@happier-dev/protocol/connect/connected-account-purposes';
import { resolveAgentConnectedServicesDefaultBindings } from '@/sync/domains/connectedServices/resolveAgentConnectedServicesDefaultBindings';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import type { LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { HappyError } from '@/utils/errors/errors';

import { createUiConnectedAccountCredentialPersistence } from './connectedAccountCredentialPersistence';

type LentAccount = Readonly<{ account: QualifiedConnectedAccountRef; credentialRevision: string | null;
    result: ReturnType<typeof projectConnectedServiceSessionGrantContentV1> }>;

/** Each account read once as this person and cut to what its mode may lend, before anything starts on the other Machine. */
export async function lendConnectedAccountsInContext(account: LazyActionAccountContext,
    accounts: readonly QualifiedConnectedAccountRef[], signal?: AbortSignal): Promise<LentAccount[]> {
    if (accounts.length === 0) return [];
    const persistence = createUiConnectedAccountCredentialPersistence(account, signal);
    // The app lists a bundled plugin before it loads its declaration, which says what a sign-in may lend.
    const availability = readPluginAccountAvailability(account.accountLifetime.scope);
    await Promise.all([...new Set(accounts.map(({ service }) => service.pluginId))]
        .map(pluginId => availability.ensureCurrentAccountExecution(pluginId)));
    const declarations = readUiAccountConnectedServiceDeclarations(account.accountLifetime);
    const lent: LentAccount[] = [];
    for (const { service, accountId } of accounts) {
        const material = await readQualifiedConnectedAccountCredentialMaterial({
            account: { service, accountId },
            getAccountEncryptionMode: () => persistence.content.resolveAccountMode(),
            readCredential: ({ ref }) => persistence.readCredential(ref),
            openCredentialContent: (mode, envelope) => persistence.content.open('credential', mode, envelope),
            // A key the credential holds by reference goes to the Machine as its value only.
            secrets: { async admit() {}, async read(reference) {
                const secret = await readSavedSecretReferenceInContext(account, reference, signal);
                return secret.ok ? secret.value : null;
            } },
            signal,
        });
        const mode = material && declarations.find(declaration => declaration.service.pluginId === service.pluginId
            && declaration.service.localId === service.localId)?.descriptor.authentication.modes
            .find(candidate => candidate.id === material.snapshot.authenticationModeId);
        lent.push({ account: { service, accountId }, credentialRevision: readKeptAccountVersionV1(material?.snapshot), result: material && mode
            ? projectConnectedServiceSessionGrantContentV1({ ...resolveConnectedAccountExportDeclarationV1(mode, material.snapshot.metadata.kind),
                authenticationModeId: material.snapshot.authenticationModeId, credentialRevision: material.snapshot.credentialRevision,
                credential: material.credential, nowMs: Date.now(),
                // Settings such as the region decide where the account's key is good.
                configuration: await readQualifiedConnectedAccountConfigurationMaterial({ material, readConfiguration: persistence.readConfiguration,
                    openConfigurationContent: (accountMode, envelope) => persistence.content.open('configuration', accountMode, envelope) }) })
            : { ok: false, code: 'connected_account_not_lendable' } });
    }
    return lent;
}

/** The account a Pool of this person uses now, or null when it has none or no longer exists. */
async function readPoolAccountInContext(account: LazyActionAccountContext,
    group: Parameters<typeof getQualifiedConnectedAccountGroupV4>[1]['group'], signal?: AbortSignal): Promise<string | null> {
    try {
        return (await getQualifiedConnectedAccountGroupV4(account.credentials, { group, request: account.request, signal, retry: 'none' }))
            .group.activeConnectedAccountId ?? null;
    } catch (error) {
        if (error instanceof HappyError && error.status === 404) return null;
        throw error;
    }
}

/** This person's default accounts for each Agent, by its target key. */
export async function readAgentSignInDefaultsInContext(account: LazyActionAccountContext, agentTargets: Iterable<AgentExecutionTargetV1>,
    machineId: string, signal?: AbortSignal, sessionSource: 'local' | 'cloud' = 'local'): Promise<Record<string, ConnectedServiceBindingsV2>> {
    const defaultsByAgentTargetKey: Record<string, ConnectedServiceBindingsV2> = {};
    const [{ resolveSpawnConnectedServicesSelectionInContext }, { resolveBundledAgentIdFromContributionIdentity }] = await Promise.all([
        import('@/sync/ops/actions/agentInventoryActionDeps'), import('@/agents/catalog/catalog')]);
    // A person who never chose a default has no saved row yet; this reader creates it instead of refusing the start.
    const catalog = await readConnectedAccountCatalogForMutationInContext(account, 'purposes', signal);
    if (catalog.status !== 'ready' || catalog.record.key !== 'purposes') throw createActionExecuteFailureError({
        ok: false, errorCode: 'connected_services_default_unavailable', error: 'connected_services_default_unavailable', effectAttempted: false });
    const purposeBindings = catalog.record.value;
    for (const target of agentTargets) {
        // Without a saved choice for this Agent there is nothing to ask the Machine about; it may be asleep.
        const consumer = buildQualifiedPluginContributionKey(target.identity);
        if (![...purposeBindings.bindings, ...purposeBindings.teamResourceSelections ?? []]
            .some(saved => buildQualifiedPluginContributionKey(saved.purpose.consumer) === consumer)) continue;
        const key = buildBackendTargetKeyV2(target);
        const agent = await resolveSpawnConnectedServicesSelectionInContext(account, {
            agentId: resolveBundledAgentIdFromContributionIdentity(target.identity) ?? undefined,
            backendTargetKey: key, machineId, serverId: account.serverId, signal });
        if (!agent) continue;
        const { v, bindingsByServiceId } = resolveAgentConnectedServicesDefaultBindings({ consumer: target.identity,
            declarations: selectAgentConnectedAccountPurposesForSessionSource(agent.projectedConnectedAccounts, sessionSource), purposeBindings });
        if (Object.keys(bindingsByServiceId).length > 0) defaultsByAgentTargetKey[key] = { v, bindingsByServiceId };
    }
    return defaultsByAgentTargetKey;
}

/** Which accounts a Run uses, by name: those it names, and this person's default for each Agent it names. */
export async function readSignInChoicesInContext(account: LazyActionAccountContext,
    { agentTargets, connectedServices }: Pick<ReturnType<typeof readArmedWorkflowSignInNeedsV1>, 'agentTargets' | 'connectedServices'>, machineId: string, signal?: AbortSignal) {
    if (agentTargets.size === 0 && connectedServices.length === 0) return undefined;
    const defaultsByAgentTargetKey = agentTargets.size > 0
        ? await readAgentSignInDefaultsInContext(account, agentTargets.values(), machineId, signal) : {};
    const choices = [...connectedServices, ...Object.values(defaultsByAgentTargetKey)];
    const pools = await readWorkflowRunPoolAccountsV1(choices, pool => readPoolAccountInContext(account, pool, signal));
    return { signIns: { defaultsByAgentTargetKey, ...(pools.length > 0 ? { pools } : {}) }, accounts: listWorkflowRunLentAccountsV1(choices, pools) };
}

/** Another person's computer: which one, and whose. */
type OtherComputer = Readonly<{ machineId: string; custodianAccountId: string }>;

/** What one Run on another person's Machine needs: those accounts and the Provider connections its steps name, read now. */
async function readSignInsInContext(account: LazyActionAccountContext,
    needs: ReturnType<typeof readArmedWorkflowSignInNeedsV1>, { machineId, custodianAccountId }: OtherComputer, signal?: AbortSignal):
    ReturnType<ReadKeptWorkflowSignInsV1> {
    const chosen = await readSignInChoicesInContext(account, needs, machineId, signal);
    const { providerConnectionIds } = needs;
    const providers = providerConnectionIds.size > 0 ? readRunProvidersV1(providerConnectionIds,
        { snapshot: await readProviderCatalogInContext(account, signal),
            definitions: readAccountProviderDeclarations({ kind: 'account' }), computer: { kind: 'machine', machineId } }) : undefined;
    const lentProviders = providers ? { providers, providerKeys: await lendRunProviderKeysV1(listRunProviderKeyRefsV1(providers, { machineId, own: false }),
        refs => readSavedSecretValuesInContext(account, refs, createSavedSecretComputerInContext(account, custodianAccountId, signal), signal)) } : {};
    if (!chosen) return { accounts: [], ...(providers ? { signIns: { defaultsByAgentTargetKey: {}, accounts: [], ...lentProviders } } : {}) };
    const lent = await lendConnectedAccountsInContext(account, chosen.accounts, signal);
    return { accounts: lent.map(({ account, credentialRevision }) => ({ account, credentialRevision })),
        signIns: { ...chosen.signIns, accounts: lent.map(entry => ({ account: entry.account,
            content: entry.result.ok ? entry.result.content : { refusal: entry.result.code } })), ...lentProviders } };
}

/**
 * What a start names that this person's Home holds for them: the accounts and Provider connections of its steps, and the
 * saved keys those connections use. It holds no account and no key, and there is no computer to ask yet.
 */
export async function readHeldSignInChoicesInContext(account: LazyActionAccountContext,
    needs: ReturnType<typeof readArmedWorkflowSignInNeedsV1>, signal?: AbortSignal) {
    const chosen = await readSignInChoicesInContext(account, needs, '', signal);
    const { providerConnectionIds } = needs;
    const providers = providerConnectionIds.size > 0 ? readRunProvidersV1(providerConnectionIds, { snapshot: await readProviderCatalogInContext(account, signal),
        definitions: readAccountProviderDeclarations({ kind: 'account' }), computer: { kind: 'new-own' } }) : undefined;
    if (!chosen && !providers) return undefined;
    const signIns: Pick<WorkflowRunSignInsV1, 'defaultsByAgentTargetKey' | 'pools' | 'providers'> = {
        defaultsByAgentTargetKey: {}, ...chosen?.signIns, ...(providers ? { providers } : {}) };
    return { accounts: chosen?.accounts ?? [], signIns, providerKeyRefs: listRunProviderKeyRefsV1(providers ?? [], { machineId: 'new', own: true }) };
}

/** The Home reads only the person's own keys that are saved here: not one linked to a vault, nor one somebody else shared. */
export async function readKeysHomeCannotHoldInContext(account: LazyActionAccountContext, refs: readonly string[], signal?: AbortSignal): Promise<string[]> {
    const own = refs.length > 0 ? await readSavedSecretValuesInContext(account, refs, undefined, signal) : new Map<string, never>();
    return refs.filter(ref => !own.has(ref) || !own.get(ref)!.sendable);
}

/** This person's own Agents and which version of each saved key they have now. Unreadable is not "deleted", so it fails. */
export async function readOwnAgentVersionSourceInContext(account: LazyActionAccountContext, signal?: AbortSignal): Promise<OwnAgentVersionSourceV1> {
    const [{ catalog }, secrets] = await Promise.all([readAcpCatalogInContext(account, signal), readSavedSecretCatalogMetadataInContext(account, signal)]);
    if (catalog.status !== 'ready' || !secrets.ok) throw createActionExecuteFailureError({
        ok: false, errorCode: 'ACP_CATALOG_UNAVAILABLE', error: 'ACP_CATALOG_UNAVAILABLE', effectAttempted: false });
    return createOwnAgentVersionSourceV1(catalog.record.definitions, secrets.resources.filter(secret => 'ref' in secret));
}

/** The accounts and own Agents themselves, for a saved start that another person's computer keeps, and which version of each that is. */
export async function readKeptWorkflowSignInsInContext(account: LazyActionAccountContext,
    start: Parameters<typeof readArmedWorkflowSignInNeedsV1>[0], computer: OtherComputer, signal?: AbortSignal): ReturnType<ReadKeptWorkflowSignInsV1> {
    const needs = readArmedWorkflowSignInNeedsV1(start);
    const { signIns, accounts } = await readSignInsInContext(account, needs, computer, signal);
    const own = await prepareKeptOwnAgentsV1(needs.agentTargets.values(), {
        readOwnAgentVersionSource: () => readOwnAgentVersionSourceInContext(account, signal),
        readSavedSecretValues: refs => readSavedSecretValuesInContext(account, refs,
            createSavedSecretComputerInContext(account, computer.custodianAccountId, signal), signal) });
    if (!own.ok) throw createActionExecuteFailureError(own);
    return { signIns: withRunOwnAgentsV1(signIns, own.ownAgents), accounts, ownAgents: own.versions };
}

/** The person's own Agents a Run uses, which that computer can't read, added to its accounts. */
async function withOwnAgentsInContext(account: LazyActionAccountContext, signIns: WorkflowRunSignInsV1 | undefined,
    agentTargets: Iterable<AgentExecutionTargetV1>, required: boolean, { custodianAccountId }: OtherComputer, signal?: AbortSignal): Promise<WorkflowRunSignInsV1 | undefined> {
    const own = await prepareRunOwnAgentsV1(agentTargets, { required,
        readAgentDefinition: async definitionId => {
            const { catalog } = await readAcpCatalogInContext(account, signal);
            return catalog.status === 'ready' ? catalog.record.definitions.find(definition => definition.id === definitionId) ?? null : null;
        },
        readSavedSecretValues: refs => readSavedSecretValuesInContext(account, refs,
            createSavedSecretComputerInContext(account, custodianAccountId, signal), signal),
    });
    if (!own.ok) throw createActionExecuteFailureError(own);
    return withRunOwnAgentsV1(signIns, own.ownAgents);
}

export async function readWorkflowRunSignInsInContext(account: LazyActionAccountContext,
    needs: ReturnType<typeof readWorkflowRunSignInNeedsV1>, computer: OtherComputer, signal?: AbortSignal): Promise<WorkflowRunSignInsV1 | undefined> {
    return await withOwnAgentsInContext(account, (await readSignInsInContext(account, needs, computer, signal)).signIns, needs.agentTargets.values(), false, computer, signal);
}

/** The same for one background Run. An account that can't be lent stops the start here, by its reason. */
export async function readBackgroundRunSignInsInContext(account: LazyActionAccountContext,
    input: unknown, computer: OtherComputer, signal?: AbortSignal): Promise<WorkflowRunSignInsV1 | undefined> {
    const { signIns } = await readSignInsInContext(account, readBackgroundRunSignInNeedsV1(input), computer, signal);
    const refusal = readBackgroundRunSignInRefusalV1(input, signIns);
    if (refusal) throw createActionExecuteFailureError({ ok: false, errorCode: refusal, error: refusal, effectAttempted: false });
    return await withOwnAgentsInContext(account, signIns, listBackgroundRunOwnAgentTargetsV1(input), true, computer, signal);
}
