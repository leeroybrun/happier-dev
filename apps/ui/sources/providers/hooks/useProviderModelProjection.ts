import type { QualifiedConnectedAccountPurposeV1 } from '@happier-dev/protocol/connect/connected-account-purposes';
import type { ConnectedServiceBindingsV2 } from '@happier-dev/protocol/connect/connected-service-bindings';
import * as React from 'react';
import { useProviderReadOnOpen } from './useProviderReadOnOpen';
import type { ProviderBoundModelRef } from '@happier-dev/protocol/providers/selection/v1';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1 } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import type { DaemonProviderModelProjectionResponseV1 } from '@happier-dev/protocol/rpc';
import type { TeamCredentialResourceCatalogEntryV1 } from '@happier-dev/protocol/teams';

import { isActionApprovalDeclinedErrorCode } from '@happier-dev/protocol/actions/actionExecutionResult';
import { providerErrorFromRpcFailure } from '@/providers/actions/client';
import { useProviderActionClient } from '@/providers/actions/useProviderActionClient';
import { subscribeMachineRpcRecovery } from '@/sync/runtime/orchestration/serverScopedRpc/subscribeMachineRpcRecovery';
import { serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';
import { sessionModelSelectionKey, type SessionModelPickerOptionValue } from '@/components/sessions/modelPicker/sessionModelSelectionKey';
import { modelProjectionScopeKey } from './modelProjectionScopeKey';
import { useProviderModelQueryRetention } from './useProviderModelQueryRetention';
import { beginProviderModelProjectionRead, getProviderCatalogSnapshot, getProviderModelProjectionSnapshot, readProviderCatalogSourceProjectionInput, subscribeProviderModelProjectionSnapshot, type ProviderCatalogSnapshot } from '@/sync/store/settings/providerCatalogSnapshot';
import { useProviderCatalogSelection } from '@/sync/store/useProviderCatalog';
import { useServerScopedMachineRecordSelection } from '@/sync/store/hooks';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import {
    captureActiveServerAccountScopeLifetime,
    type ActiveServerAccountScopeLifetime,
} from '@/sync/domains/scope/activeServerAccountScope';

type ProjectionError = Extract<DaemonProviderModelProjectionResponseV1, { status: 'error' }>['error'];
type ProjectionSuccess = Extract<DaemonProviderModelProjectionResponseV1, { status: 'success' }>;

const EMPTY_REFRESH_FAILURES: Readonly<NonNullable<ProjectionSuccess['refreshFailures']>> = Object.freeze([]);
const selectCatalogContent = (snapshot: ProviderCatalogSnapshot | null) => snapshot?.data ?? DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1;

function projectionCarriesSelectionRecovery(data: ProjectionSuccess): boolean {
    if (data.currentSelectionRecovery !== null) return true;
    return data.groups.some(group => group.rows.some(row => (
        row.visibility === 'hidden_current_selection'
        || (row.catalog.stale && row.catalog.observedAt === undefined && row.catalog.staleAt === undefined)
    )));
}

function projectionContainsVisibleSelection(data: ProjectionSuccess, selectionKey: string): boolean {
    const matchesSelection = (row: ProjectionSuccess['groups'][number]['rows'][number]) => (
        row.visibility === 'visible'
        && !(row.catalog.stale && row.catalog.observedAt === undefined && row.catalog.staleAt === undefined)
        && sessionModelSelectionKey(row.ref) === selectionKey
    );
    return data.groups.some(group => group.rows.some(matchesSelection))
        || data.hiddenSources?.some(source => source.browsableGroup?.rows.some(matchesSelection)) === true;
}

export type ProviderModelProjectionStatus = 'disabled' | 'pending' | 'error' | 'success';

type ProjectionState = Readonly<{
    scopeKey: string | null;
    accountLifetime: ActiveServerAccountScopeLifetime | null;
    error: ProjectionError | null;
    loading: boolean;
}>;

/** Presentation consumes the settled Machine inventory without loading Machine content. */
export function useProviderPickerMachineIsShared(serverId: string | null | undefined, machineId: string | null | undefined) {
    const targets = React.useMemo(() => machineId ? [{ serverId, machineId }] : [], [serverId, machineId]);
    return useServerScopedMachineRecordSelection(targets,
        state => machineId ? resolveServerScopedMachine(state, serverId, machineId)?.isShared === true : false);
}

export function useProviderModelProjection(query: Readonly<{
    enabled: boolean;
    active?: boolean;
    /** When a retained panel closes, its next logical open reads again. */
    open?: boolean;
    /** A source pane with an existing picker result only reads again on Refresh. */
    readOnOpen?: false;
    /** A completed upstream revalidation supplies new read demand for the same query. */
    readOnOpenKey?: object;
    machineId: string | null;
    serverId: string | null;
    agentTargetKey: string | null;
    mode?: 'picker' | 'management';
    currentSelection?: Exclude<SessionModelPickerOptionValue, null>;
    /** Browsing a source is local picker state; it never changes the selected model. */
    sourceConnectionId?: string;
    connectedServices?: ConnectedServiceBindingsV2;
    /** One picker read returns managed sources alongside saved Provider connections. */
    includeSavedConnections?: true;
    /** A picker without a running Machine can open the saved connection's Account reader. */
    observeSavedCatalogs?: true;
    connectedAccountSourcePurpose?: QualifiedConnectedAccountPurposeV1;
    favoriteSelections?: readonly ProviderBoundModelRef[];
    /** One gathered Home catalog; only the exact execution Machine resolves delivery. */
    teamCredentialResources?: readonly TeamCredentialResourceCatalogEntryV1[];
}>) {
    const sharedMachine = useProviderPickerMachineIsShared(query.serverId, query.enabled ? query.machineId : null);
    // The person's accounts stay off somebody else's computer: a whole picker there reads only the chosen Provider.
    const input = sharedMachine && query.includeSavedConnections
        ? { ...query, connectedServices: undefined, includeSavedConnections: undefined } : query;
    const combinedProjectionRequested = input.includeSavedConnections === true;
    const observeSavedCatalogs = input.observeSavedCatalogs === true;
    // Provider projection accepts Account/native refs. A Team source is already
    // represented by its resource catalog; it must never become a native tuple.
    const currentSelection = input.currentSelection;
    const providerSelection = currentSelection && 'providerConnectionId' in currentSelection
        ? currentSelection : undefined;
    const personalProjection = input.connectedServices === undefined && input.teamCredentialResources === undefined;
    const guestPersonalProjection = sharedMachine && personalProjection;
    const sourceConnectionId = input.sourceConnectionId ?? (guestPersonalProjection
        && providerSelection && !('source' in providerSelection) ? providerSelection.providerConnectionId ?? undefined : undefined);
    const requestedSelection = (guestPersonalProjection && providerSelection?.providerConnectionId !== sourceConnectionId)
        || (observeSavedCatalogs && providerSelection?.providerConnectionId === null)
        ? undefined : providerSelection;
    const requestedFavorites = guestPersonalProjection
        ? input.favoriteSelections?.filter(ref => ref.providerConnectionId === sourceConnectionId)
        : input.favoriteSelections;
    const emptyConnectedSources = input.connectedServices !== undefined
        && Object.keys(input.connectedServices.bindingsByServiceId).length === 0;
    const unselectedGuestSources = sharedMachine && ((personalProjection && !sourceConnectionId) || emptyConnectedSources);
    const scopeEnabled = Boolean(input.enabled && input.agentTargetKey && !unselectedGuestSources);
    const { describeProviderModels, ready, pendingApproval, accountScope: { resolution, binding } } = useProviderActionClient(scopeEnabled ? input.serverId : []);
    const accountLifetime = captureActiveServerAccountScopeLifetime();
    const [state, setState] = React.useState<ProjectionState>({
        scopeKey: null,
        accountLifetime: null,
        error: null,
        loading: false,
    });
    const generation = React.useRef(0);
    const pendingRead = React.useRef<AbortController | null>(null);
    const active = input.active !== false && input.open !== false;
    const selectCatalogContentForQuery = React.useCallback((snapshot: ProviderCatalogSnapshot | null) =>
        observeSavedCatalogs ? null
            : sourceConnectionId ? readProviderCatalogSourceProjectionInput(snapshot?.scope, sourceConnectionId)
                : selectCatalogContent(snapshot), [observeSavedCatalogs, sourceConnectionId]);
    const catalogContent = useProviderCatalogSelection(selectCatalogContentForQuery, binding?.scope ?? null, {
        enabled: scopeEnabled && active && ready && !observeSavedCatalogs,
    });
    const readKey = React.useMemo(() => ({ catalogContent, upstream: input.readOnOpenKey }), [catalogContent, input.readOnOpenKey]);
    const activeRef = React.useRef(active);
    activeRef.current = active;
    const selectionKey = requestedSelection ? sessionModelSelectionKey(requestedSelection) : '';
    const favoriteKeys = requestedFavorites?.map(sessionModelSelectionKey) ?? [];
    const accountScopeKey = resolution.kind === 'bound' ? serverAccountScopeKeySuffix(resolution.scope) : input.serverId;
    const credentialKey = binding?.credentialKey ?? null;
    const baseScopeKey = modelProjectionScopeKey({ ...input, sourceConnectionId, selectionKey: '', favoriteKeys, accountScopeKey, credentialKey });
    const retainedSelectionRef = React.useRef<{ baseScopeKey: string; selectionKey: string; scopeKey: string } | null>(null);
    let effectiveSelectionKey = selectionKey;
    if (scopeEnabled && binding?.credentialKey && binding.isCurrent() && (accountLifetime?.isCurrent() ?? true)
        && retainedSelectionRef.current?.baseScopeKey === baseScopeKey
        && retainedSelectionRef.current.selectionKey !== selectionKey) {
        const retainedData = getProviderModelProjectionSnapshot(binding.scope, binding.credentialKey, retainedSelectionRef.current.scopeKey);
        if (retainedData && !projectionCarriesSelectionRecovery(retainedData)
            && (selectionKey === '' || projectionContainsVisibleSelection(retainedData, selectionKey))) {
            effectiveSelectionKey = retainedSelectionRef.current.selectionKey;
        }
    }
    const scopeKey = modelProjectionScopeKey({ ...input, sourceConnectionId, selectionKey: effectiveSelectionKey, favoriteKeys, accountScopeKey, credentialKey });
    retainedSelectionRef.current = { baseScopeKey, selectionKey: effectiveSelectionKey, scopeKey };
    const stateMatchesScope = state.scopeKey === scopeKey
        && state.accountLifetime === accountLifetime;
    const readSnapshot = React.useCallback(() => scopeEnabled && binding?.credentialKey && binding.isCurrent()
        && (accountLifetime?.isCurrent() ?? true)
        ? getProviderModelProjectionSnapshot(binding.scope, binding.credentialKey, scopeKey) : null,
    [accountLifetime, binding, scopeEnabled, scopeKey]);
    const subscribeSnapshot = React.useCallback((listener: () => void) => scopeEnabled && active && binding?.credentialKey && binding.isCurrent()
        ? subscribeProviderModelProjectionSnapshot(binding.scope, binding.credentialKey, scopeKey, listener) : () => {},
    [binding, active, scopeEnabled, scopeKey]);
    const data = React.useSyncExternalStore(subscribeSnapshot, readSnapshot, readSnapshot);
    useProviderModelQueryRetention(scopeEnabled ? binding?.scope ?? null : null, binding?.credentialKey ?? null, scopeKey);
    const error = stateMatchesScope ? state.error : null;
    // Choosing a model of a connected account also asks for that account's list. Until it answers, the rows the
    // model was picked from stay in view; `data` and `status` keep saying that this question has no answer yet.
    const askedKey = modelProjectionScopeKey({ ...input, connectedServices: undefined, sourceConnectionId, selectionKey: '', favoriteKeys, accountScopeKey, credentialKey });
    const lastAnswerRef = React.useRef<{ askedKey: string; data: ProjectionSuccess } | null>(null);
    if (!scopeEnabled || lastAnswerRef.current?.askedKey !== askedKey) lastAnswerRef.current = null;
    if (scopeEnabled && data) lastAnswerRef.current = { askedKey, data };
    const lastAnswer = lastAnswerRef.current?.data ?? null;
    const shownData = data ?? (scopeEnabled && !error && lastAnswer && currentSelection
        && projectionContainsVisibleSelection(lastAnswer, sessionModelSelectionKey(currentSelection)) ? lastAnswer : null);
    const loading = active && scopeEnabled
        && (resolution.kind === 'resolving' || resolution.kind === 'bound')
        && (!ready || !stateMatchesScope || state.loading);
    const status: ProviderModelProjectionStatus = !scopeEnabled
        ? 'disabled'
        : data
            ? 'success'
            : error
                ? 'error'
                : 'pending';
    const currentAccountLifetimeRef = React.useRef(accountLifetime);
    currentAccountLifetimeRef.current = accountLifetime;

    React.useEffect(() => {
        const registration = accountLifetime?.onRetire(() => {
            if (currentAccountLifetimeRef.current !== accountLifetime) return;
            generation.current += 1;
            setState((current) => current.accountLifetime === accountLifetime
                ? { scopeKey: null, accountLifetime: null, error: null, loading: false }
                : current);
        });
        return () => registration?.dispose();
    }, [accountLifetime]);

    const startRead = React.useCallback(async (forceRefresh: boolean = true) => {
        if (!activeRef.current) return null;
        const requestGeneration = ++generation.current;
        if (!scopeEnabled || !input.agentTargetKey) {
            setState({ scopeKey, accountLifetime, error: null, loading: false });
            return null;
        }
        const requestStillCurrent = (): boolean => (
            currentAccountLifetimeRef.current === accountLifetime
            && (accountLifetime?.isCurrent() ?? true)
            && binding?.isCurrent() === true
        );
        if (!requestStillCurrent()) return null;
        if (!ready || !binding?.credentialKey) return null;
        pendingRead.current?.abort();
        const controller = new AbortController();
        pendingRead.current = controller;
        setState((current) => current.scopeKey === scopeKey
            && current.accountLifetime === accountLifetime
            ? { ...current, loading: true }
            : { scopeKey, accountLifetime, error: null, loading: true });
        const publish = beginProviderModelProjectionRead(binding.scope, binding.credentialKey, scopeKey);
        try {
            const result = await describeProviderModels({
                // Keep the refresh discriminator correlated with its required machine.
                ...(forceRefresh && input.machineId
                    ? { machineId: input.machineId, forceRefresh: true as const }
                    : input.machineId ? { machineId: input.machineId } : {}),
                serverId: input.serverId,
                agentTargetKey: input.agentTargetKey,
                ...(input.mode ? { mode: input.mode } : {}),
                ...(requestedSelection ? { currentSelection: requestedSelection } : {}),
                ...(sourceConnectionId ? { sourceConnectionId } : {}),
                ...(input.connectedServices ? { connectedServices: input.connectedServices } : {}),
                ...(input.includeSavedConnections ? { includeSavedConnections: true as const } : {}),
                ...(observeSavedCatalogs ? { observeSavedCatalogs: true as const } : {}),
                ...(input.connectedAccountSourcePurpose ? { connectedAccountSourcePurpose: input.connectedAccountSourcePurpose } : {}),
                ...(requestedFavorites ? { favoriteSelections: [...requestedFavorites] } : {}),
                ...(input.teamCredentialResources ? { teamCredentialResources: [...input.teamCredentialResources] } : {}),
            }, { signal: controller.signal });
            if (requestGeneration !== generation.current || !requestStillCurrent()) return null;
            if (input.includeSavedConnections && result.status === 'success' && !result.combinedProjection) {
                throw createProviderErrorV1('provider_rpc_response_invalid');
            }
            if (result.status === 'success') {
                publish(result);
                setState({
                    scopeKey, accountLifetime,
                    error: null,
                    loading: true,
                });
            } else {
                setState({
                    scopeKey,
                    accountLifetime,
                    error: result.error,
                    loading: true,
                });
            }
            return result;
        } catch (caught) {
            if (requestGeneration !== generation.current || !requestStillCurrent()) return null;
            // A rejected or canceled approval is the person's own decision: nothing ran, nothing failed.
            if (isActionApprovalDeclinedErrorCode((caught as { code?: unknown } | null)?.code)) {
                setState({ scopeKey, accountLifetime, error: null, loading: true });
                return null;
            }
            const providerError = providerErrorFromRpcFailure(caught, {
                ...(input.machineId ? { machineId: input.machineId } : {}),
                ...(providerSelection?.providerConnectionId
                    ? { connectionId: providerSelection.providerConnectionId }
                    : {}),
            });
            setState({
                scopeKey,
                accountLifetime,
                error: providerError,
                loading: true,
            });
            return { status: 'error' as const, error: providerError };
        } finally {
            if (pendingRead.current === controller) pendingRead.current = null;
            if (requestGeneration === generation.current && requestStillCurrent()) {
                setState((current) => current.scopeKey === scopeKey
                    && current.accountLifetime === accountLifetime
                    ? { ...current, loading: false }
                    : current);
            }
        }
    }, [
        accountLifetime,
        binding,
        describeProviderModels,
        ready,
        input.agentTargetKey,
        scopeEnabled,
        guestPersonalProjection,
        sourceConnectionId,
        input.machineId,
        input.mode,
        input.serverId,
        observeSavedCatalogs,
        scopeKey,
        effectiveSelectionKey,
    ]);

    // The newest read, with the catalog content it began after: a content-change reread it already covers joins it.
    const latestRead = React.useRef<{ scopeKey: string; content: unknown; upstream: unknown; result: ReturnType<typeof startRead> } | null>(null);
    const readKeyRef = React.useRef(readKey);
    readKeyRef.current = readKey;
    const refreshWithResult = React.useCallback((forceRefresh: boolean = true) => {
        const result = startRead(forceRefresh);
        latestRead.current = { scopeKey, result, upstream: readKeyRef.current.upstream,
            content: selectCatalogContentForQuery(getProviderCatalogSnapshot(binding?.scope ?? null)) };
        return result;
    }, [binding, scopeKey, selectCatalogContentForQuery, startRead]);

    const refresh = React.useCallback(async (): Promise<void> => {
        await refreshWithResult();
    }, [refreshWithResult]);

    const readOnOpen = React.useCallback(async () => {
        if (input.readOnOpen === false) return false;
        const latest = latestRead.current;
        if (latest?.scopeKey === scopeKey && latest.upstream === readKeyRef.current.upstream) {
            if (latest.content === readKeyRef.current.catalogContent) {
                return (await latest.result)?.status === 'success';
            }
            // The first Home publication can describe the same catalog that the
            // concurrent Machine open already used. A newer revision still reprojects.
            if (input.includeSavedConnections && latest.content === DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1
                && getProviderCatalogSnapshot(binding?.scope)?.catalog.status === 'ready') {
                const result = await latest.result;
                if (latestRead.current !== latest) {
                    const successor = latestRead.current;
                    return successor?.scopeKey === scopeKey && (await successor.result)?.status === 'success';
                }
                if (latest.upstream !== readKeyRef.current.upstream) return false;
                const current = getProviderCatalogSnapshot(binding?.scope)?.catalog;
                const saved = result?.status === 'success' ? result.combinedProjection?.savedConnections : undefined;
                if (current?.status === 'ready' && typeof current.revision === 'number'
                    && current.catalog === readKeyRef.current.catalogContent
                    && saved?.status === 'success' && saved.catalogRevision === current.revision) {
                    latest.content = current.catalog;
                    return true;
                }
            }
        }
        return (await refreshWithResult(false))?.status === 'success';
    }, [binding, input.includeSavedConnections, input.readOnOpen, refreshWithResult, scopeKey]);
    const cancelRead = React.useCallback(() => {
        generation.current += 1;
        latestRead.current = null;
        const interrupted = pendingRead.current !== null;
        pendingRead.current?.abort();
        pendingRead.current = null;
        return interrupted;
    }, []);
    useProviderReadOnOpen(scopeEnabled && input.open !== false, active, readOnOpen, cancelRead, readKey);

    // Cold reads can reach a Home before its Machine transport reconnects.
    // Retry the same scoped read when that transport reports recovery.
    React.useEffect(() => {
        if (!scopeEnabled || !active || !input.machineId || !binding
            || error?.code !== 'provider_machine_unavailable') return;
        return subscribeMachineRpcRecovery({
            machineId: input.machineId, serverId: binding.scope.serverId, expectedAccountId: binding.scope.accountId,
        }, () => { if (!pendingRead.current) void refreshWithResult(false); });
    }, [binding, error?.code, active, input.machineId, refreshWithResult, scopeEnabled]);

    return React.useMemo(() => ({
        data, error,
        /** `data`, or while a picked account's own list is still read the rows it was picked from. Display only. */
        shownData,
        refreshFailures: data?.refreshFailures ?? EMPTY_REFRESH_FAILURES,
        combinedProjectionRequested,
        loading, status, refresh, refreshWithResult,
        pendingApproval,
    }), [data, shownData, error, combinedProjectionRequested, loading, status, refresh, refreshWithResult, pendingApproval]);
}
