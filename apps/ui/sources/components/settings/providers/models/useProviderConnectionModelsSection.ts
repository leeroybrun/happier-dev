import type { ProviderDeclarationContext } from '@/providers/catalog/accountProviderDeclarations';
import * as React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { createProviderErrorV1, type ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { isActionApprovalDeclinedErrorCode } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol/providers/ids';
import { parseProviderManualModelInput } from '@happier-dev/protocol/providers/manualModelInput';
import { readOwnRecordValue } from '@happier-dev/protocol/providers/ownRecordValue';
import { projectProviderModelGenerationSettings } from '@happier-dev/protocol/models/descriptor';
import { parseProviderModelContextWindow } from '../ProviderModelContextWindowField';
import type { ProviderReasoningEffortLevelV1 } from '@happier-dev/protocol/providers/catalog/reasoningEffort';
import type { ModelVisibilityRefV1 } from '@happier-dev/protocol/providers/model-selection';
import type { DaemonProviderConnectionViewV1 } from '@happier-dev/protocol/rpc';

import type { TextInput } from '@/components/ui/text/Text';
import { useProviderConnectionModels } from '@/providers/hooks/useProviderConnectionModels';
import { useProviderConnectionCatalogCount } from '@/providers/hooks/useProviderCatalogCounts';
import { useProviderModelLoadAction } from '@/providers/hooks/useProviderModelLoadAction';
import { useProviderModelGenerationSettings } from '@/providers/hooks/useProviderModelGenerationSettings';
import { useRetireProviderStateOnAccountChange } from '@/providers/hooks/accountLifetimeRetirement';
import {
    buildProviderModelVisibilityChanges,
    type ProviderModelManagerGroup,
} from '@/providers/models/ProviderModelManager';
import { providerErrorFromRpcFailure } from '@/providers/actions/client';
import { useProviderActionClient } from '@/providers/actions/useProviderActionClient';
import {
    providerModelLoadRecoveryForError,
    providerRetryRecoveryForError,
} from '@/providers/connection/recovery';
import { isFileEditorAiSuggestionModel } from '@/providers/models/fileEditorAiSuggestionModel';
import { useProviderCatalogForServer } from '@/sync/store/useProviderCatalog';
import { readProviderCatalogConnection, type ProviderCatalogSnapshot } from '@/sync/store/settings/providerCatalogSnapshot';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';

type ProviderSettingsExecutionTarget = Readonly<{ machineId: string; serverId: string }>;

type OperationError = Readonly<{
    error: ProviderErrorV1;
    retry?: () => Promise<void>;
    loadModel?: () => Promise<void>;
    reviewCurrentState?: () => Promise<void>;
}>;

/**
 * Everything the connection's Models section needs: the catalog, visibility writes (settled
 * in issue order), bulk actions, model loading, catalog refresh and the manual-model draft. The
 * Models screen hosts it and integrates its draft with the unsaved-changes guard.
 */
export function useProviderConnectionModelsSection(input: Readonly<{
    declarationContext: ProviderDeclarationContext;
    connectionId: string;
    connection: (Pick<DaemonProviderConnectionViewV1, 'providerName' | 'displayName' | 'role' | 'displayNameMode' | 'probeCapability'>
        & Partial<Pick<DaemonProviderConnectionViewV1, 'runtime'>>) | null;
    enabled: boolean;
    active?: boolean;
    machineId: string | null;
    serverId: string | null;
    initiatingLifetime?: ServerAccountScopeLifetime | null;
    resolveCurrentTarget: () => ProviderSettingsExecutionTarget | null;
    startAdding?: boolean;
    /** Open with this model's generation settings editor open (a link from a surface that needs its allowance). */
    startEditingGenerationOf?: string;
}>) {
    const { connectionId, connection, enabled, machineId, serverId, resolveCurrentTarget } = input;
    const { mutateProviderModelSettings, probeProviderConnection, unloadProviderModel, pendingApproval, accountScope: { resolution } } = useProviderActionClient(serverId, input.initiatingLifetime);
    const addressedScope = input.initiatingLifetime !== null && resolution.kind === 'bound' ? resolution.scope : null;
    const catalog = useProviderConnectionModels({ enabled, active: input.active, machineId, serverId, connectionId });
    const catalogCount = useProviderConnectionCatalogCount({
        serverId, declarationContext: input.declarationContext, connectionId, enabled: enabled && input.active !== false,
        models: catalog.models, retainedModelCount: connection?.runtime?.modelCount,
    });
    const [showHidden, setShowHidden] = React.useState(false);
    const [editorOpen, setEditorOpen] = React.useState(input.startAdding === true);
    const [manualModelText, setManualModelText] = React.useState('');
    const [manualContextWindowText, setManualContextWindowText] = React.useState('');
    // Tiers the models being added declare; none declares none.
    const [manualEffortLevels, setManualEffortLevels] = React.useState<readonly ProviderReasoningEffortLevelV1[]>([]);
    // The one manual model being edited; null while adding new models.
    const [editingModelId, setEditingModelId] = React.useState<string | null>(null);
    // The one model whose generation settings the editor is changing, and the allowance as typed.
    const [generationModelId, setGenerationModelId] = React.useState<string | null>(input.startEditingGenerationOf ?? null);
    const [outputAllowanceText, setOutputAllowanceText] = React.useState<string | null>(null);
    const declaredConnectionId = ProviderConnectionIdSchema.safeParse(connectionId);
    const [savedConnection, declaredManualModels] = useProviderCatalogForServer(serverId,
        useShallow((snapshot: ProviderCatalogSnapshot | null) => [
            readProviderCatalogConnection(snapshot?.scope, connectionId),
            declaredConnectionId.success
                ? readOwnRecordValue(snapshot?.data?.manualModelsByConnectionId, declaredConnectionId.data) : undefined,
        ] as const), { enabled: enabled && input.active !== false });
    const refreshGenerationSettings = React.useCallback(async () => { await catalog.refresh(); }, [catalog.refresh]);
    const generationSettings = useProviderModelGenerationSettings({
        connection: savedConnection,
        modelId: generationModelId,
        resolveTarget: resolveCurrentTarget,
        serverId,
        initiatingLifetime: input.initiatingLifetime,
        refresh: refreshGenerationSettings,
    });
    const [editorError, setEditorError] = React.useState<string | null>(null);
    // An unreadable context window is said once, under its own field; the models draft above it stays valid.
    const [contextWindowError, setContextWindowError] = React.useState<string | null>(null);
    const [savingManualModels, setSavingManualModels] = React.useState(false);
    const [refreshingCatalog, setRefreshingCatalog] = React.useState(false);
    const [operationError, setOperationError] = React.useState<OperationError | null>(null);
    const manualModelsRef = React.useRef<React.ElementRef<typeof TextInput>>(null);
    const modelSettingsQueue = React.useRef<Promise<unknown>>(Promise.resolve());
    const manualDraftDirtyRef = React.useRef(false);
    const pendingProbe = React.useRef<AbortController | null>(null);

    React.useEffect(() => {
        setRefreshingCatalog(false);
        return () => {
            pendingProbe.current?.abort();
            pendingProbe.current = null;
        };
    }, [connectionId, input.active, machineId, serverId]);

    const discardManualModelDraft = React.useCallback(() => {
        setManualModelText('');
        setManualContextWindowText('');
        setManualEffortLevels([]);
        setEditingModelId(null);
        setGenerationModelId(null);
        setOutputAllowanceText(null);
        setEditorError(null);
        setContextWindowError(null);
        setEditorOpen(input.startAdding === true);
        manualDraftDirtyRef.current = false;
    }, [input.startAdding]);

    // The manual-model editor buffer, its inline validation state, and the
    // pending flags it drives are Account-derived authoring state: the catalog
    // they were typed against belongs to the Account that mounted this page,
    // and that Account's lifetime retires them when Account B takes over, while
    // the catalog hook clears Account A's rows through the same lifetime.
    const discardAccountScopedManualModelState = React.useCallback(() => {
        discardManualModelDraft();
        setShowHidden(false);
        setSavingManualModels(false);
        setRefreshingCatalog(false);
        setOperationError(null);
        modelSettingsQueue.current = Promise.resolve();
    }, [discardManualModelDraft]);
    // Local buffers retire with both active UI interest and their addressed
    // Account. The Action client retains exact peer callback/currentness custody.
    const accountLifetime = useRetireProviderStateOnAccountChange(discardAccountScopedManualModelState, addressedScope);
    const accountStillCurrent = React.useCallback(
        () => accountLifetime?.isCurrent() ?? true, [accountLifetime]);

    const groups = React.useMemo<readonly ProviderModelManagerGroup[]>(() => connection ? [{
        connectionId,
        providerName: connection.providerName,
        connectionName: connection.displayName,
        connectionRole: connection.role,
        connectionDisplayNameMode: connection.displayNameMode,
        modelLoadAction: catalog.modelLoadAction ?? 'descriptor_absent',
        rows: catalog.models.map((model) => ({
            ref: { modelId: model.id },
            descriptor: {
                id: model.id,
                name: model.name ?? model.id,
                ...(model.descriptor?.description ? { description: model.descriptor.description } : {}),
                // The tiers a model declares: the manager names them from the shared descriptor.
                ...(model.descriptor?.capabilities ? { capabilities: model.descriptor.capabilities } : {}),
                ...(model.descriptor?.modelOptions ? { modelOptions: model.descriptor.modelOptions } : {}),
                ...(model.descriptor?.apiCapabilities ? { apiCapabilities: model.descriptor.apiCapabilities } : {}),
                ...(model.descriptor?.maxOutputTokens === undefined ? {} : { maxOutputTokens: model.descriptor.maxOutputTokens }),
                ...(model.descriptor?.requestProtocols ? { requestProtocols: model.descriptor.requestProtocols } : {}),
            },
            sources: {
                manual: model.source === 'manual',
                static: model.source === 'static',
                probe: model.source === 'probe',
            },
            catalog: { stale: model.stale },
            loadState: model.loadState,
            unloadInstanceId: model.unloadInstanceId,
            visibility: model.visibility,
        })),
    }] : [], [
        catalog.modelLoadAction,
        catalog.models,
        connection?.displayName,
        connection?.displayNameMode,
        connection?.providerName,
        connection?.role,
        connection !== null,
        connectionId,
    ]);

    const showError = React.useCallback((
        error: ProviderErrorV1,
        recovery: Omit<OperationError, 'error'> = {},
    ) => {
        if (accountStillCurrent()) setOperationError({ error, ...recovery });
    }, [accountStillCurrent]);
    const reviewCurrentState = React.useCallback(async (): Promise<void> => {
        if (!accountStillCurrent()) return;
        await catalog.reviewCurrentState();
    }, [accountStillCurrent, catalog.reviewCurrentState]);
    const showTransportError = React.useCallback((
        caught: unknown,
        retry: () => Promise<void>,
    ) => showError(providerErrorFromRpcFailure(caught, {
        connectionId,
        ...(machineId ? { machineId } : {}),
    }), { retry }), [connectionId, machineId, showError]);
    const handleModelSettingsMutationFailure = React.useCallback(async (
        error: ProviderErrorV1,
        retry: () => Promise<void>,
    ): Promise<void> => {
        if (error.code === 'provider_rpc_mutation_outcome_unknown') {
            try {
                await reviewCurrentState();
            } catch {
                // Preserve the unknown write outcome even when the authoritative
                // catalog cannot currently be reconciled. Replaying is unsafe.
            }
            showError(error, { reviewCurrentState });
            return;
        }
        showError(error, providerRetryRecoveryForError(error, retry));
    }, [reviewCurrentState, showError]);
    // Model-settings writes for one connection settle in issue order. Two rapid
    // visibility toggles dispatched concurrently could otherwise be applied in
    // the opposite order and leave the catalog showing the
    // opposite of the user's last intent.
    const runQueuedMutation = React.useCallback((
        send: () => Promise<Readonly<{ status: 'error'; error: ProviderErrorV1 }> | Readonly<{ status: 'success' }>>,
        retry: () => Promise<void>,
    ): Promise<boolean> => {
        if (!accountStillCurrent()) return Promise.resolve(false);
        const queued = modelSettingsQueue.current.then(async (): Promise<boolean> => {
            // These settings belong to the captured Account, not to the
            // selected machine. Runtime probe/load actions use their separate
            // exact-machine resolver below.
            if (!accountStillCurrent()) return false;
            let result: Awaited<ReturnType<typeof send>>;
            try {
                result = await send();
            } catch (caught) {
                if (!accountStillCurrent()) return false;
                await handleModelSettingsMutationFailure(providerErrorFromRpcFailure(caught, {
                    connectionId,
                    ...(machineId ? { machineId } : {}),
                }), retry);
                return false;
            }
            if (result.status === 'error') {
                if (!accountStillCurrent()) return false;
                await handleModelSettingsMutationFailure(result.error, retry);
                return false;
            }
            if (!accountStillCurrent()) return false;
            setOperationError(null);
            // Saved metadata is already published by the Account writer. Runtime
            // model presentation can revalidate without retaining the authoring draft.
            fireAndForget(catalog.refresh());
            return accountStillCurrent();
        });
        modelSettingsQueue.current = queued.catch(() => undefined);
        return queued;
    }, [accountStillCurrent, catalog.refresh, connectionId, handleModelSettingsMutationFailure, machineId]);
    const runModelSettingsMutation = React.useCallback((
        request: Parameters<typeof mutateProviderModelSettings>[0]['request'],
        retry: () => Promise<void>,
    ): Promise<boolean> => runQueuedMutation(() => mutateProviderModelSettings({ serverId, request }), retry),
    [mutateProviderModelSettings, runQueuedMutation, serverId]);
    const refreshLoadedModel = React.useCallback(async (loadedConnectionId: string, modelId: string) => {
        if (!accountStillCurrent() || loadedConnectionId !== connectionId) return false;
        const result = await catalog.refreshWithResult();
        if (!result) return false;
        if (result.status === 'error') throw result.error;
        return accountStillCurrent() && result.models.some((model) => model.id === modelId && model.loadState === 'loaded');
    }, [accountStillCurrent, catalog.refreshWithResult, connectionId]);
    const modelLoad = useProviderModelLoadAction({
        active: input.active,
        machineId,
        serverId,
        refresh: refreshLoadedModel,
        resolveExecutionTarget: resolveCurrentTarget,
    });
    const loadModel = React.useCallback(async (loadConnectionId: string, modelId: string) => {
        if (!accountStillCurrent()) return;
        const result = await modelLoad.load(loadConnectionId, modelId);
        if (result.status === 'error') {
            const retryLoad = () => loadModel(loadConnectionId, modelId);
            showError(result.error, result.error.code === 'provider_rpc_mutation_outcome_unknown'
                ? { reviewCurrentState }
                : providerModelLoadRecoveryForError(result.error, retryLoad));
        } else if (result.status === 'not_supported') {
            showError(createProviderErrorV1('provider_model_unloaded', { connectionId: loadConnectionId }));
        } else if (result.status === 'loaded') {
            if (accountStillCurrent()) setOperationError(null);
        }
    }, [accountStillCurrent, modelLoad.load, reviewCurrentState, showError]);
    const unloadModel = React.useCallback(async (unloadConnectionId: string, instanceId: string) => {
        if (input.active === false || !accountStillCurrent() || unloadConnectionId !== connectionId) return;
        const target = resolveCurrentTarget();
        if (!target || target.machineId !== machineId) return;
        const identity = { connectionId, machineId: target.machineId };
        const targetStillCurrent = () => accountStillCurrent() && resolveCurrentTarget()?.machineId === target.machineId;
        try {
            const result = await unloadProviderModel({ ...target, connectionId, instanceId });
            if (!targetStillCurrent()) return;
            if (result.status === 'unloaded') {
                if (result.catalogRefreshError) {
                    showError(result.catalogRefreshError, providerRetryRecoveryForError(result.catalogRefreshError, catalog.refresh));
                } else {
                    setOperationError(null);
                }
                await catalog.refresh();
            } else if (result.status === 'error') {
                showError(result.error);
                // Admission may already have published the absence of an instance from an older list.
                if (result.error.code === 'provider_model_not_found') await catalog.refresh();
            } else if (result.status === 'not_supported') {
                showError(createProviderErrorV1(result.reason === 'feature_disabled'
                    ? 'provider_feature_disabled' : 'provider_connection_changed', identity));
            }
        } catch (caught) {
            if (!targetStillCurrent() || isActionApprovalDeclinedErrorCode((caught as { code?: unknown } | null)?.code)) return;
            const error = providerErrorFromRpcFailure(caught, identity);
            showError(error, error.code === 'provider_rpc_mutation_outcome_unknown' ? { reviewCurrentState } : {});
        }
    }, [accountStillCurrent, catalog.refresh, connectionId, input.active, machineId, resolveCurrentTarget, reviewCurrentState, showError, unloadProviderModel]);
    const setVisibility = React.useCallback(async (ref: ModelVisibilityRefV1, hidden: boolean) => {
        if (!accountStillCurrent()) return;
        await runModelSettingsMutation(
            { action: 'setVisibility', ...(machineId ? { machineId } : {}), ref, hidden },
            () => setVisibility(ref, hidden),
        );
    }, [accountStillCurrent, machineId, runModelSettingsMutation]);
    const reset = React.useCallback(async () => {
        if (!accountStillCurrent()) return;
        await runModelSettingsMutation({
            action: 'resetVisibility', ...(machineId ? { machineId } : {}),
            scope: { kind: 'connection', connectionId },
        }, reset);
    }, [accountStillCurrent, connectionId, machineId, runModelSettingsMutation]);
    const runBulk = React.useCallback(async (
        action: 'showAll' | 'hideAll' | 'showOnly',
        selected?: ModelVisibilityRefV1,
    ) => {
        if (!accountStillCurrent()) return;
        const changes = buildProviderModelVisibilityChanges({
            scope: { kind: 'connection', connectionId },
            nativeModels: [],
            groups,
            action,
            ...(selected ? { selected } : {}),
        });
        if (changes.length === 0) return;
        await runModelSettingsMutation(
            { action: 'bulkVisibility', ...(machineId ? { machineId } : {}), changes: [...changes] },
            () => runBulk(action, selected),
        );
    }, [accountStillCurrent, connectionId, groups, machineId, runModelSettingsMutation]);

    const contextWindowText = manualContextWindowText.trim();
    const addManualModels = React.useCallback(async (contextWindowTokens?: number): Promise<boolean> => {
        if (!accountStillCurrent() || catalog.connectionRevision === null || savingManualModels) return false;
        const parsed = parseProviderManualModelInput(manualModelText, {
            existingIds: new Set(catalog.models.map((model) => model.id)),
        });
        if (parsed.accepted.length === 0 && parsed.rejected.length === 0) {
            setEditorError(t('settingsProviders.models.noNewModels'));
            return false;
        }
        if (parsed.accepted.length === 0) {
            setManualModelText(parsed.rejected.map((entry) => entry.value).join('\n'));
            setEditorError(t('settingsProviders.models.invalidModelIds', { ids: parsed.rejected.map((entry) => entry.value).join(', ') }));
            return false;
        }
        setSavingManualModels(true);
        setEditorError(null);
        try {
            const succeeded = await runModelSettingsMutation({
                action: 'manualAdd',
                ...(machineId ? { machineId } : {}),
                connectionId,
                expectedConnectionRevision: catalog.connectionRevision,
                models: parsed.accepted.map((id) => ({
                    id,
                    ...(contextWindowTokens === undefined ? {} : { contextWindowTokens }),
                    ...(manualEffortLevels.length > 0 ? { reasoningEffortLevels: [...manualEffortLevels] } : {}),
                })),
            }, async () => { await addManualModels(contextWindowTokens); });
            if (!succeeded || !accountStillCurrent()) return false;
            const rejectedText = parsed.rejected.map((entry) => entry.value).join('\n');
            setManualModelText(rejectedText);
            if (parsed.rejected.length === 0) {
                setManualEffortLevels([]);
                setManualContextWindowText('');
            }
            setEditorOpen(parsed.rejected.length > 0);
            setEditorError(parsed.rejected.length > 0
                ? t('settingsProviders.models.invalidModelIds', { ids: parsed.rejected.map((entry) => entry.value).join(', ') })
                : null);
            return parsed.rejected.length === 0;
        } finally {
            if (accountStillCurrent()) setSavingManualModels(false);
        }
    }, [accountStillCurrent, catalog.connectionRevision, catalog.models, connectionId, machineId, manualEffortLevels, manualModelText, runModelSettingsMutation, savingManualModels]);

    const editingModel = editingModelId === null ? null
        : declaredManualModels?.find((model) => model.id === editingModelId) ?? null;
    const editingModelDirty = editingModel !== null
        && (contextWindowText !== String(editingModel.contextWindowTokens ?? '')
            || manualEffortLevels.join() !== (editingModel.reasoningEffortLevels ?? []).join());
    const updateManualModel = React.useCallback(async (contextWindowTokens?: number): Promise<boolean> => {
        if (!accountStillCurrent() || catalog.connectionRevision === null || savingManualModels || !editingModel) return false;
        setSavingManualModels(true);
        setEditorError(null);
        try {
            const succeeded = await runModelSettingsMutation({
                action: 'manualAdd',
                ...(machineId ? { machineId } : {}),
                connectionId,
                expectedConnectionRevision: catalog.connectionRevision,
                models: [{
                    id: editingModel.id,
                    ...(editingModel.name ? { name: editingModel.name } : {}),
                    ...(contextWindowTokens === undefined ? {} : { contextWindowTokens }),
                    ...(manualEffortLevels.length > 0 ? { reasoningEffortLevels: [...manualEffortLevels] } : {}),
                }],
            }, async () => { await updateManualModel(contextWindowTokens); });
            if (!succeeded || !accountStillCurrent()) return false;
            discardManualModelDraft();
            return true;
        } finally {
            if (accountStillCurrent()) setSavingManualModels(false);
        }
    }, [accountStillCurrent, catalog.connectionRevision, connectionId, discardManualModelDraft, editingModel, machineId, manualEffortLevels, runModelSettingsMutation, savingManualModels]);

    // Generation settings: the output allowance a model may write per reply. The saved value is the
    // connection's own explicit setting (never a default), read from the Account catalog.
    const generationModel = generationModelId === null ? null
        : catalog.models.find((model) => model.id === generationModelId) ?? null;
    const generationDescriptor = generationModel?.descriptor;
    const usesEditorOutputAllowance = Boolean(generationDescriptor?.inlineCompletion || generationDescriptor?.nextEdit);
    const reportedReplyAllowance = usesEditorOutputAllowance ? undefined : generationDescriptor?.maxOutputTokens;
    const retainedOutputAllowance = generationSettings.value;
    const outputAllowanceValue = outputAllowanceText ?? (retainedOutputAllowance === null ? '' : String(retainedOutputAllowance));
    const outputAllowanceDirty = generationModel !== null && outputAllowanceValue.trim() !== (retainedOutputAllowance === null ? '' : String(retainedOutputAllowance));
    const writeGenerationSettings = React.useCallback(async (
        allowance: number | null,
    ): Promise<boolean> => {
        if (!accountStillCurrent() || !generationModel || savingManualModels) return false;
        setSavingManualModels(true);
        setEditorError(null);
        setOperationError(null);
        try {
            const result = await (allowance === null ? generationSettings.clear() : generationSettings.save(allowance));
            if (result?.status !== 'success' || !accountStillCurrent()) return false;
            setOperationError(null);
            discardManualModelDraft();
            return true;
        } finally {
            if (accountStillCurrent()) setSavingManualModels(false);
        }
    }, [accountStillCurrent, discardManualModelDraft, generationModel, generationSettings.clear, generationSettings.save, savingManualModels]);
    const saveOutputAllowance = React.useCallback(async (): Promise<boolean> => {
        if (!generationModel) return false;
        const text = outputAllowanceValue.trim();
        const allowance = /^\d+$/.test(text) ? Number(text) : Number.NaN;
        if (!Number.isSafeInteger(allowance) || allowance <= 0) {
            setEditorError(t('settingsProviders.models.outputAllowanceInvalid'));
            return false;
        }
        const exceedsReplyAllowance = reportedReplyAllowance !== undefined && allowance > reportedReplyAllowance;
        const editorCannotUseAllowance = usesEditorOutputAllowance && generationDescriptor !== undefined
            && !isFileEditorAiSuggestionModel(projectProviderModelGenerationSettings(generationDescriptor, { maxTokens: allowance }));
        if (exceedsReplyAllowance || editorCannotUseAllowance) {
            setEditorError(t('settingsProviders.models.outputAllowanceTooLarge'));
            return false;
        }
        return writeGenerationSettings(allowance);
    }, [generationDescriptor, generationModel, outputAllowanceValue, reportedReplyAllowance, usesEditorOutputAllowance, writeGenerationSettings]);
    const clearOutputAllowance = React.useCallback(async (): Promise<boolean> => {
        if (!generationModel || retainedOutputAllowance === null) return false;
        return writeGenerationSettings(null);
    }, [generationModel, retainedOutputAllowance, writeGenerationSettings]);

    const saveManualEditor = React.useCallback(async (): Promise<boolean> => {
        if (generationModelId !== null) return saveOutputAllowance();
        const save = editingModelId === null ? addManualModels : updateManualModel;
        const parsed = parseProviderModelContextWindow(contextWindowText);
        if (parsed.success) return save(parsed.data);
        setContextWindowError(t('settingsProviders.models.outputAllowanceInvalid'));
        return false;
    }, [addManualModels, contextWindowText, editingModelId, generationModelId, saveOutputAllowance, updateManualModel]);

    // A typed manual-model draft is unsaved work; the hosting page joins it to
    // its unsaved-changes guard.
    manualDraftDirtyRef.current = generationModelId !== null ? outputAllowanceDirty
        : editingModelId === null ? manualModelText.trim().length > 0 || contextWindowText.length > 0 : editingModelDirty;

    const removeManualModel = React.useCallback(async (removeConnectionId: string, modelId: string) => {
        if (!accountStillCurrent() || catalog.connectionRevision === null || removeConnectionId !== connectionId) return;
        await runModelSettingsMutation({
            action: 'manualRemove', ...(machineId ? { machineId } : {}), connectionId: removeConnectionId,
            modelId, expectedConnectionRevision: catalog.connectionRevision,
        }, () => removeManualModel(removeConnectionId, modelId));
    }, [accountStillCurrent, catalog.connectionRevision, connectionId, machineId, runModelSettingsMutation]);

    const accountProbe = machineId === null && addressedScope !== null && connection?.probeCapability === 'catalog';
    const refreshCatalog = React.useCallback(async () => {
        const target = resolveCurrentTarget();
        if (input.active === false || !accountStillCurrent() || refreshingCatalog) return;
        if (!accountProbe && (!target || target.machineId !== machineId)) return;
        pendingProbe.current?.abort();
        const controller = new AbortController();
        pendingProbe.current = controller;
        setRefreshingCatalog(true);
        try {
            if (accountProbe || catalog.snapshot?.sourceCatalogs !== undefined) {
                const result = await catalog.forceRefresh();
                if (result?.status === 'error') showError(result.error, { retry: refreshCatalog });
                else if (result?.status === 'success') setOperationError(null);
                return;
            }
            if (!target) return;
            const result = await probeProviderConnection({
                machineId: target.machineId,
                serverId: target.serverId,
                connectionId,
            }, { signal: controller.signal });
            if (controller.signal.aborted || !accountStillCurrent()) return;
            if (result.status === 'error') {
                showError(result.error, { retry: refreshCatalog });
                return;
            }
            // The probe belongs to the render-scoped target. If selection moved
            // while it was running, its catalog presentation is stale and must
            // not be published into the new target's page.
            const currentTarget = accountStillCurrent() ? resolveCurrentTarget() : null;
            if (!currentTarget || currentTarget.machineId !== target.machineId
                || currentTarget.serverId !== target.serverId) return;
            setOperationError(null);
            await catalog.refresh();
        } catch (caught) {
            if (!controller.signal.aborted && accountStillCurrent()) showTransportError(caught, refreshCatalog);
        } finally {
            if (pendingProbe.current === controller) {
                pendingProbe.current = null;
                if (accountStillCurrent()) setRefreshingCatalog(false);
            }
        }
    }, [accountProbe, accountStillCurrent, catalog.forceRefresh, catalog.refresh, catalog.snapshot, connectionId, input.active, machineId, probeProviderConnection, refreshingCatalog, resolveCurrentTarget, showError, showTransportError]);

    const retryCatalog = React.useCallback(async (): Promise<void> => {
        if (!accountStillCurrent()) return;
        await catalog.refresh();
    }, [accountStillCurrent, catalog.refresh]);
    const displayError = operationError?.error ?? generationSettings.error ?? catalog.error;

    return {
        groups,
        pendingApproval: generationSettings.pendingApproval ?? pendingApproval ?? catalog.pendingApproval ?? modelLoad.pendingApproval,
        initialLoading: catalog.loading,
        modelCount: catalog.models.length,
        catalogCount,
        manualModelPolicy: catalog.manualModelPolicy,
        error: displayError,
        errorRetry: operationError?.retry ?? generationSettings.retry
            ?? (!operationError && !generationSettings.error && catalog.error ? retryCatalog : undefined),
        errorLoadModel: operationError?.loadModel,
        errorReviewCurrentState: operationError?.reviewCurrentState
            ?? (generationSettings.error?.code === 'provider_rpc_mutation_outcome_unknown' ? reviewCurrentState : undefined),
        canRefreshCatalog: accountProbe || (machineId !== null && connection !== null
            && (catalog.snapshot?.sourceCatalogs !== undefined || connection.probeCapability !== 'none')),
        refreshingCatalog,
        showHidden,
        loadingModelKey: modelLoad.loadingModelKey,
        loadCancelledProviderMayContinue: modelLoad.cancelledProviderMayContinue,
        editorOpen: editorOpen || generationModel !== null,
        editorError,
        contextWindowError,
        manualModelText,
        manualContextWindowText,
        manualEffortLevels,
        editingModel,
        editingModelDirty,
        generationModel,
        outputAllowanceValue,
        retainedOutputAllowance,
        reportedReplyAllowance,
        usesEditorOutputAllowance,
        outputAllowanceDirty,
        savingManualModels,
        manualModelsRef,
        manualDraft: {
            dirtyRef: manualDraftDirtyRef,
            discard: discardManualModelDraft,
            save: saveManualEditor,
            accountStillCurrent,
        },
        onEditorOpenChange: (open: boolean) => {
            if (!accountStillCurrent()) return;
            setEditorOpen(open);
            if (!open) {
                setEditorError(null);
                setContextWindowError(null);
                if (editingModelId !== null) {
                    setEditingModelId(null);
                    setManualEffortLevels([]);
                    setManualContextWindowText('');
                }
                setGenerationModelId(null);
                setOutputAllowanceText(null);
            }
        },
        onManualModelTextChange: (text: string) => {
            if (!accountStillCurrent()) return;
            setManualModelText(text);
            setEditorError(null);
        },
        onManualContextWindowTextChange: (text: string) => {
            if (!accountStillCurrent()) return;
            setManualContextWindowText(text);
            setEditorError(null);
            setContextWindowError(null);
        },
        onManualEffortLevelsChange: (levels: ProviderReasoningEffortLevelV1[]) => {
            if (!accountStillCurrent()) return;
            setManualEffortLevels(levels);
            setEditorError(null);
        },
        onEditManualModel: (editConnectionId: string, modelId: string) => {
            const declared = declaredManualModels?.find((model) => model.id === modelId);
            if (!accountStillCurrent() || editConnectionId !== connectionId || !declared) return;
            setManualModelText('');
            setEditorError(null);
            setContextWindowError(null);
            setEditingModelId(modelId);
            setManualContextWindowText(String(declared.contextWindowTokens ?? ''));
            setManualEffortLevels(declared.reasoningEffortLevels ?? []);
            setEditorOpen(true);
        },
        onEditGenerationSettings: (editConnectionId: string, modelId: string) => {
            if (!accountStillCurrent() || editConnectionId !== connectionId) return;
            setManualModelText('');
            setManualContextWindowText('');
            setManualEffortLevels([]);
            setEditingModelId(null);
            setEditorError(null);
            setContextWindowError(null);
            setOutputAllowanceText(null);
            setGenerationModelId(modelId);
            setEditorOpen(true);
        },
        onOutputAllowanceChange: (text: string) => {
            if (!accountStillCurrent()) return;
            setOutputAllowanceText(text);
            setEditorError(null);
        },
        onClearOutputAllowance: () => { void clearOutputAllowance(); },
        onSaveManualEditor: () => { void saveManualEditor(); },
        onToggleShowHidden: () => {
            if (accountStillCurrent()) setShowHidden((current) => !current);
        },
        onRefreshCatalog: () => { void refreshCatalog(); },
        onSetVisibility: (ref: ModelVisibilityRefV1, hidden: boolean) => { void setVisibility(ref, hidden); },
        onShowAll: () => { void runBulk('showAll'); },
        onHideAll: () => { void runBulk('hideAll'); },
        onResetVisibility: () => { void reset(); },
        onShowOnly: (ref: ModelVisibilityRefV1) => { void runBulk('showOnly', ref); },
        onLoadModel: (loadConnectionId: string, modelId: string) => { void loadModel(loadConnectionId, modelId); },
        onUnloadModel: unloadModel,
        onCancelModelLoad: () => {
            if (accountStillCurrent()) void modelLoad.cancel();
        },
        onRemoveManualModel: (removeConnectionId: string, modelId: string) => { void removeManualModel(removeConnectionId, modelId); },
    };
}

export type ProviderConnectionModelsSectionState = ReturnType<typeof useProviderConnectionModelsSection>;
