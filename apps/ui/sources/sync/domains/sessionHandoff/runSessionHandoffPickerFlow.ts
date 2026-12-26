import type {
    ActionExecuteResult} from '@happier-dev/protocol/actions/actionExecutionResult';
import type {
    ActionExecutorContext} from '@happier-dev/protocol/actions/executor/types';
import type {
    ActionUiPlacement,
} from '@happier-dev/protocol/actions/actionUiPlacements';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { router } from 'expo-router';

import { openSessionHandoffPicker } from '@/components/sessions/handoff/openSessionHandoffPicker';
import type { SessionHandoffPickerResult } from '@/components/sessions/handoff/openSessionHandoffPicker';
import { openObservedSessionHandoffProgressModal } from '@/components/sessions/handoff/openSessionHandoffProgressModal';
import { openWorkspaceSyncConflictDetails } from '@/components/workspaces/sync/openWorkspaceSyncRelationshipDetails';
import { sync } from '@/sync/sync';
import { randomUUID } from '@/platform/randomUUID';
import { hasSessionChangedPlace, resolveDisplayIdentityForSessionFromState } from '@/sync/domains/session/resolveMachineTargetForSessionFromState';
import { getStorage } from '@/sync/domains/state/storageStore';
import type { ManagedMachineCreationProgress, ManagedMachineCreationRetryAction } from '@/components/settings/machines/managed/managedMachineCreation';
import { readManagedMachineSelectionName, type ManagedMachineAcquisitionDraft, type ManagedMachineSelectionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { actionOperationPresentationCoordinator } from '@/components/inbox/actionOperations/actionOperationPresentationRuntime';
import {
    actionOperationStore,
    type ActionOperationStore,
} from '@/sync/domains/actionOperations/actionOperationStore';

import {
    executeSessionHandoffAction,
    SESSION_HANDOFF_AGENT_VERSION_UNSUPPORTED,
    SESSION_HANDOFF_SANDBOX_PRESET_REQUIRED,
    type ExecuteSessionHandoffActionResult,
} from './executeSessionHandoffAction';
import type { SessionHandoffUiAvailability } from './resolveSessionHandoffUiAvailability';

type ExecuteAction = (
    actionId: 'session.handoff',
    input: unknown,
    context?: ActionExecutorContext,
) => Promise<ActionExecuteResult>;

/**
 * The destination confirmation belongs to the Action approval corridor: the
 * target daemon inspects the exact destination and stamps one proof covering
 * replacement and exact-mirror deletion together. A picker-side prompt here
 * would ask a second time and would not be bound to what the daemon observed.
 */
export async function runSessionHandoffPickerFlow(args: Readonly<{
    commandBridge?: Parameters<typeof openSessionHandoffPicker>[0]['commandBridge'];
    execute: ExecuteAction;
    sessionId: string;
    sourceMachineId?: string | null;
    serverId: string | null;
    placement: ActionUiPlacement;
    availability?: SessionHandoffUiAvailability;
    operationStore?: Pick<ActionOperationStore, 'getSnapshot' | 'subscribeRequest'>;
}>): Promise<ExecuteSessionHandoffActionResult | null> {
    if (args.availability?.available === false) return null;
    let closePicker = () => {};
    let setAwaitingAdmission = (_awaiting: boolean) => {};
    let setInlineError = (_code: string | null) => {};
    let isPickerOpen = () => true;
    let submitting = false;
    let managedAttempt: {
        draft: ManagedMachineSelectionDraft;
        acquisition: ManagedMachineAcquisitionDraft;
        machineId?: string;
    } | undefined;
    let selectRetryAction: ((progress: ManagedMachineCreationProgress | undefined) => ManagedMachineCreationRetryAction) | undefined;
    const runSelection = async (
        selection: SessionHandoffPickerResult,
        retry?: ManagedMachineCreationRetryAction,
    ): Promise<ExecuteSessionHandoffActionResult | null> => {
    if (submitting || !isPickerOpen()) return null;
    submitting = true;
    setAwaitingAdmission(true);
    setInlineError(null);
    const releaseUserRequestLease = sync.acquireUserRequestLease();
    const profileScope = getStorage().getState().profileScope;
    const accountId = selection.managedTarget?.lifetime.scope.accountId ?? (profileScope?.serverId === args.serverId
        ? profileScope.accountId ?? ''
        : '');
    // Picking a new destination is a new submission. Reopening an already
    // admitted operation belongs to its existing Action Operation entry.
    const requestId = randomUUID();
    const readPlace = () => resolveDisplayIdentityForSessionFromState({
        state: getStorage().getState(), sessionId: args.sessionId, serverId: args.serverId,
    });
    const movedFrom = readPlace();
    const workspaceSyncEnabled = selection.workspaceAction !== undefined
        && selection.workspaceAction.kind !== 'none';
    let result: ExecuteSessionHandoffActionResult | null = null;
    let progressDismissed = false;
    const machineName = readManagedMachineSelectionName(selection.managedTarget?.draft);
    // The dialog's "<session> · <source> → [new] <machine>" line, from the names the sheet showed.
    const routeMachine = machineName ?? selection.targetMachineLabel;
    const route = selection.sessionLabel && selection.sourceMachineLabel && routeMachine ? {
        session: selection.sessionLabel, source: selection.sourceMachineLabel, machine: routeMachine,
        newMachine: Boolean(selection.managedTarget),
    } : undefined;
    let creationProgress: ManagedMachineCreationProgress | undefined;
    const openProgress = () => openObservedSessionHandoffProgressModal({
        commandBridge: args.commandBridge,
        requestId,
        sessionId: args.sessionId,
        serverId: args.serverId,
        accountId,
        workspaceSyncEnabled,
        movedFrom,
        ...(selection.targetMachineId ? { targetMachineId: selection.targetMachineId } : {}),
        ...(route ? { route } : {}),
        ...(creationProgress ? { machineCreation: { name: machineName, progress: creationProgress } } : {}),
        onDismiss: () => {
            progressDismissed = true;
            // A Session that moved leaves nothing to choose here, even when its start there failed.
            if (result?.ok || result && hasSessionChangedPlace(movedFrom, readPlace())) closePicker();
        },
        // Creation failed before the handoff began: the same selection retries with its retained acquisition.
        ...(selection.managedTarget ? { onRetry: () => {
            currentProgress()?.close();
            void runSelection(selection, selectRetryAction?.(creationProgress));
        } } : {}),
        ...(selection.workspaceSyncReviewResource ? { onOpenConflicts: (blockedRelationshipId: string | null) => {
            const verifiedBlockedId = blockedRelationshipId && selection.workspaceSyncReviewRelationshipIds?.includes(blockedRelationshipId)
                ? blockedRelationshipId : null;
            openWorkspaceSyncConflictDetails({
                ...selection.workspaceSyncReviewResource!,
                ...(verifiedBlockedId ? { initialRelationshipId: verifiedBlockedId } : {}),
            });
        } } : {}),
    });
    let progressPresentation: ReturnType<typeof openObservedSessionHandoffProgressModal> | null = null;
    const currentProgress = (): ReturnType<typeof openObservedSessionHandoffProgressModal> | null => progressPresentation;
    const ensureProgress = () => {
        if (progressPresentation?.isAttached()) return progressPresentation;
        progressPresentation = openProgress();
        return progressPresentation;
    };
    const operationStore = args.operationStore ?? actionOperationStore;
    const showAdmittedProgress = () => {
        if (progressDismissed || !isPickerOpen()) return;
        if (progressPresentation?.isAttached()) return;
        const admitted = [...operationStore.getSnapshot().operationsByKey.values()].some((operation) => (
            operation.serverId === args.serverId
            && operation.snapshot.requestId === requestId
            && operation.snapshot.actionId === 'session.handoff'
            && operation.snapshot.scope.accountId === accountId
        ));
        if (admitted) {
            setAwaitingAdmission(false);
            ensureProgress();
        }
    };
    const unsubscribeAdmission = operationStore.subscribeRequest({ serverId: args.serverId, accountId, requestId }, showAdmittedProgress);
    showAdmittedProgress();
    actionOperationPresentationCoordinator.register({
        serverId: args.serverId,
        accountId,
        requestId,
        onStart: 'current',
        origin: {
            resolve: (snapshot) => (
                snapshot.state === 'accepted' || snapshot.state === 'running'
                    ? () => {
                        progressDismissed = false;
                        const presentation = ensureProgress();
                        if (result && !result.ok) presentation.showRequestFailure(result);
                    }
                    : null
            ),
        },
    });
    let disposeScope = () => {};
    try {
        let targetMachineId = selection.targetMachineId;
        let signal: AbortSignal | undefined;
        if (selection.managedTarget) {
            const { draft, lifetime, onApprovalPending } = selection.managedTarget;
            const cancellation = new AbortController();
            signal = cancellation.signal;
            const retirement = lifetime.onRetire(() => cancellation.abort());
            disposeScope = () => retirement.dispose();
            if (managedAttempt?.draft !== draft) {
                managedAttempt = { draft, acquisition: { requestId: randomUUID(), selection: draft.selection } };
            }
            const attempt = managedAttempt;
            const setCreation = (progress: ManagedMachineCreationProgress) => {
                creationProgress = progress;
                if (progressDismissed || !isPickerOpen()) return;
                if (progressPresentation?.isAttached()) progressPresentation.showMachineCreation({ name: machineName, progress });
                else ensureProgress();
            };
            if (!attempt.machineId && lifetime.isCurrent()) {
                setCreation({ kind: 'idle' });
                const { runManagedMachineCreation, selectManagedMachineCreationRetryAction } = await import('@/components/settings/machines/managed/managedMachineCreation');
                selectRetryAction = selectManagedMachineCreationRetryAction;
                const acquired = await runManagedMachineCreation({
                    draft,
                    acquisition: attempt.acquisition,
                    scope: lifetime.scope,
                    signal: cancellation.signal,
                    isCurrent: lifetime.isCurrent,
                    onAcquisitionChange: value => { attempt.acquisition = value; },
                    onProgress: setCreation,
                    onApprovalPending,
                    retryInstallation: retry === 'installation',
                    setupRecovery: retry === 'setup' ? 'retry' : undefined,
                });
                if (acquired.kind === 'enrolled') attempt.machineId = acquired.machine.enrolledMachineId;
                else {
                    const errorCode = acquired.kind === 'failed' ? acquired.code : 'target_unavailable';
                    result = { ok: false, error: errorCode, errorCode,
                        ...(acquired.kind === 'failed' && acquired.failureCause ? { failureCause: acquired.failureCause } : {}),
                    };
                    if (!progressDismissed && isPickerOpen()) ensureProgress().showRequestFailure(result);
                    return result;
                }
            }
            if (!lifetime.isCurrent() || cancellation.signal.aborted) {
                return { ok: false, error: 'action_account_scope_changed', errorCode: 'action_account_scope_changed' };
            }
            if (!isPickerOpen()) return null;
            targetMachineId = attempt.machineId;
        }
        if (!targetMachineId) return { ok: false, error: 'invalid_parameters', errorCode: 'invalid_parameters' };
        result = await executeSessionHandoffAction({
            execute: args.execute,
            sessionId: args.sessionId,
            targetMachineId,
            ...(selection.targetPath ? { targetPath: selection.targetPath } : {}),
            targetSessionStorageMode: selection.targetSessionStorageMode,
            stateTransfer: selection.stateTransfer,
            workspaceAction: selection.workspaceAction,
            context: {
                defaultSessionId: args.sessionId,
                serverId: args.serverId,
                surface: 'ui',
                placement: args.placement,
                actionRequestId: requestId,
                ...(selection.managedTarget ? { expectedAccountId: accountId, signal } : {}),
            },
        });
        setAwaitingAdmission(false);
        if (!result.ok && selection.stateTransfer === 'existing' && result.errorCode === 'existing_session_state_unavailable') {
            if (isPickerOpen()) setInlineError(result.errorCode);
            return result;
        }
        // Show destination refusals beside the selection so the person can resolve them there.
        if (!result.ok && isPickerOpen() && (result.errorCode === SESSION_HANDOFF_SANDBOX_PRESET_REQUIRED
            || result.errorCode === SESSION_HANDOFF_AGENT_VERSION_UNSUPPORTED
            || result.errorCode === SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING)) {
            if (result.recovery) ensureProgress().showRequestFailure(result);
            else currentProgress()?.close();
            setInlineError(result.errorCode);
            return result;
        }
        if (result.ok && 'kind' in result && result.kind === 'approval_required') {
            unsubscribeAdmission();
            if (!isPickerOpen()) return result;
            closePicker();
            router.push(`/inbox/approvals/${encodeURIComponent(result.artifactId)}${args.serverId
                ? `?serverId=${encodeURIComponent(args.serverId)}`
                : ''}` as never);
            return result;
        }
        showAdmittedProgress();
        if (result.ok && 'result' in result && !progressDismissed && isPickerOpen()) {
            ensureProgress().showResult(result.result);
        }
        if (!result.ok && !progressDismissed && isPickerOpen()) {
            ensureProgress().showRequestFailure(result);
        }
        if (result.ok && progressDismissed) closePicker();
        return result;
    } finally {
        disposeScope();
        unsubscribeAdmission();
        // Workspace outcomes and failures remain visible through the canonical
        // Action operation result. Only an ordinary handoff with no workspace
        // result retains the compact auto-close behavior.
        if (result?.ok && 'result' in result && result.result.workspace?.kind === 'none') {
            currentProgress()?.close();
            closePicker();
        }
        releaseUserRequestLease();
        setAwaitingAdmission(false);
        submitting = false;
    }
    };
    const selection = await openSessionHandoffPicker({
        commandBridge: args.commandBridge,
        sessionId: args.sessionId,
        sourceMachineId: args.sourceMachineId ?? null,
        serverId: args.serverId,
        retainOnSubmit: true,
        onRetained: (close, setPending, isOpen, setError) => { closePicker = close; setAwaitingAdmission = setPending; isPickerOpen = isOpen; setInlineError = setError; },
        onSubmitAgain: (next) => { void runSelection(next); },
    });
    return selection ? await runSelection(selection) : null;
}
