import * as React from 'react';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';

import { actionOperationPresentationCoordinator } from '@/components/inbox/actionOperations/actionOperationPresentationRuntime';
import type { NewSessionRecoverySurface } from '@/components/inbox/actionOperations/actionOperationPresentationCoordinator';
import {
    readActionOperationDestinationServerId,
    readActionOperationDestinationSessionId,
    readActionOperationSessionSpawnNewInitialInput,
} from '@/components/inbox/actionOperations/actionOperationPresentation';
import { createNewSessionActionOperationOrigin } from '@/components/sessions/new/navigation/newSessionActionOperationOrigin';
import {
    confirmNewSessionFirstTurn,
    hasManualNewSessionFirstTurnArrived,
    presentCreatedNewSession,
    projectSettledNewSessionFirstTurn,
} from '@/components/sessions/new/navigation/presentCreatedNewSession';
import {
    clearCapturedNewSessionDraftAfterLaunch,
    preserveRecoveredNewSessionFirstTurnDraft,
    readCapturedNewSessionFirstTurnText,
    releaseNewSessionDraftLaunchAttempt,
} from '@/components/sessions/new/modules/newSessionDraftLifecycle';
import { actionOperationStore } from '@/sync/domains/actionOperations/actionOperationStore';
import { buildManualSessionCreationKey, readManualSessionSpawnOperation, readManualSessionSpawnOperationDetails } from '@/sync/domains/session/spawn/manualSessionSpawnOperation';
import { qualifyActionOperationSnapshot } from '@/sync/domains/actionOperations/qualifiedActionOperation';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { captureExceptionIfEnabled } from '@/utils/system/sentry';
import { settleSpawnAttemptCustodyFromActionOperation } from '@/sync/domains/session/spawn/spawnAttemptNonceStore';
import type { SessionSpawnNewInitialInputDispositionV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import type { QualifiedActionOperation } from '@/sync/domains/actionOperations/qualifiedActionOperation';
import type { ActionApprovalContinuation } from '@/components/approvals/actionApprovalContinuation';
import { useActionApprovalContinuation } from '@/components/approvals/useActionApprovalContinuation';
import { buildApprovalHref } from '@/components/approvals/approvalNavigation';
import type { NewSessionLaunchApprovalNoticeState } from '@/components/sessions/new/components/NewSessionLaunchApprovalNotice';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { readNewSessionDraftFromRepository } from '@/components/sessions/composer/newSessionDraftRepositoryAdapter';
import { persistCreatedSessionAuthoringOrigin } from '@/components/sessions/new/modules/newSessionAuthoringOrigin';
import { readSpawnAttemptCustodyState } from '@/sync/domains/session/spawn/spawnAttemptNonceStore';
import { sync } from '@/sync/sync';
import { captureLazyActionAccountContext, type LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { areServerProfileIdentifiersEquivalent, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import type { ManagedMachineAcquisitionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { actionOperationSelectors } from '@/sync/domains/actionOperations/actionOperationSelectors';
import { useManagedMachineInventory } from '@/components/settings/machines/managed/useManagedMachineInventory';
import { matchesManagedCreationRequest, readManagedHomeCreationProgress, usesManagedHomeCreationRow } from '@/components/settings/machines/managed/managedMachineCreation';
import { isManagedMachineCreationEnded } from '@happier-dev/protocol/machines/managed/homeCreationV1';
import { findManualSessionCreation } from '@/sync/ops/actions/sessionSpawnNewAction';
import { captureActiveServerAccountScopeCurrentness } from '@/sync/domains/scope/activeServerAccountScope';
import { subscribeHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { areSessionDraftCurrentnessCapturesEqual, captureSessionDraftCurrentness, readSessionDraftLaunchCurrentness } from '@/sync/ops/sessionDrafts/sessionDraftRepository';

type NewSessionReentryRouter = Readonly<{
    replace(path: unknown, options?: unknown): void;
}>;

export type NewSessionLaunchApproval = Readonly<{
    /** The launch waiting on an approval, or null. */
    pending: Readonly<{ artifactId: string; serverId: string }> | null;
    notice: NewSessionLaunchApprovalNoticeState | null;
    /** The launch's front door deferred to an approval; this owner waits on it and settles the launch. */
    request: (approval: ActionApprovalContinuation) => void;
}>;

/**
 * A durable Action operation rejoined without its mounted creation completion: consume the
 * submitted draft on success, then present the Session and retire launch custody.
 * Presentation belongs to the composer if it is still showing the submitted draft.
 */
async function settleCreatedNewSessionLaunch(input: Readonly<{
    sessionId: string;
    destinationServerId: string;
    draftScope: ServerAccountScope;
    draftId: string;
    requestId: string;
    initialInput: SessionSpawnNewInitialInputDispositionV1 | null;
    capturedFirstTurnText: string | null;
    isStillActive: () => boolean;
    isAccountCurrent: () => boolean;
    operation?: QualifiedActionOperation;
    readSurface: () => NewSessionRecoverySurface | null;
}>): Promise<boolean> {
    const { sessionId, destinationServerId, draftScope, requestId, capturedFirstTurnText } = input;
    const address = { kind: 'newSession' as const, draftId: input.draftId };
    const readSubmission = () => readSessionDraftLaunchCurrentness({ scope: draftScope, address, userAttemptId: requestId });
    if (!input.isStillActive() || !readSubmission()) return false;
    const draft = readNewSessionDraftFromRepository({ scope: draftScope, draftId: input.draftId });
    const sourceOriginAccount = draft?.authoringOrigin ? await captureLazyActionAccountContext(draftScope.serverId) : null;
    const isStillActive = () => input.isStillActive() && sourceOriginAccount?.accountLifetime.isCurrent() !== false;
    try {
        if (!isStillActive()) return false;
        const destinationAccountId = input.operation?.snapshot.scope.accountId ?? draftScope.accountId;
        const custodyState = readSpawnAttemptCustodyState({ serverId: destinationServerId, accountId: destinationAccountId });
        const matching = custodyState.status === 'valid' ? Object.values(custodyState.attempts).filter(
            attempt => attempt.userAttemptId === requestId && attempt.machineId === input.operation?.snapshot.scope.machineId,
        ) : [];
        const custody = matching.length === 1 ? matching[0] : null;
        if (draft?.authoringOrigin) {
            sourceOriginAccount?.assertCurrent();
            if (draft.authoringOrigin.accountId !== draftScope.accountId || sourceOriginAccount?.accountId !== draftScope.accountId) throw Object.assign(new Error('Authoring origin Account retired'), {
                code: 'authoring_origin_scope_changed', phase: 'authoring_origin',
            });
            await persistCreatedSessionAuthoringOrigin({ sessionId, serverId: destinationServerId,
                origin: draft.authoringOrigin,
                originPersistence: custody?.authoringOriginPersistence ?? 'unknown',
                shouldContinue: isStillActive, updateSessionMetadataWithRetry: sync.patchSessionMetadataWithRetry,
            });
        }
        if (!isStillActive()) return false;
        const initialInput = input.initialInput && await confirmNewSessionFirstTurn({ sessionId, text: capturedFirstTurnText,
            authorScope: { serverId: destinationServerId, accountId: destinationAccountId } }, input.initialInput);
        if (!isStillActive()) return false;
        const accepted = initialInput?.status === 'accepted' || initialInput?.status === 'alreadyAccepted';
        const firstTurnLocalId = initialInput && 'localId' in initialInput ? initialInput.localId : custody?.firstTurnLocalId;
        if (capturedFirstTurnText && !accepted) {
            await preserveRecoveredNewSessionFirstTurnDraft({
                sourceScope: draftScope, draftId: input.draftId,
                destinationScope: { serverId: destinationServerId, accountId: destinationAccountId },
                sessionId,
                text: capturedFirstTurnText,
            });
        }
        const submitted = readSubmission();
        if (!submitted || !isStillActive()) return false;
        const surface = input.readSurface();
        const unchanged = areSessionDraftCurrentnessCapturesEqual(submitted, captureSessionDraftCurrentness({ scope: draftScope, address }));
        const shouldPresent = Boolean(unchanged && surface?.isPresented());
        if (unchanged) surface?.disableDraftPersistence();
        await clearCapturedNewSessionDraftAfterLaunch({
            scope: draftScope,
            draftId: input.draftId,
            launchUserAttemptId: requestId,
        });
        if (surface && shouldPresent && input.isAccountCurrent()) await presentCreatedNewSession({
            sessionId,
            serverId: destinationServerId,
            accountId: destinationAccountId,
            requestId: input.operation?.snapshot.requestId ?? requestId,
            router: surface,
            isStillActive: () => input.isAccountCurrent() && surface.isPresented(),
            ...(input.operation ? { operation: input.operation } : {}),
            prepareDestination: capturedFirstTurnText && firstTurnLocalId
                ? () => projectSettledNewSessionFirstTurn({
                    authorScope: { serverId: destinationServerId, accountId: destinationAccountId },
                    sessionId,
                    localId: firstTurnLocalId,
                    text: capturedFirstTurnText,
                }, initialInput)
                : undefined,
        }).catch(error => captureExceptionIfEnabled(error, { tags: { area: 'new_session', action: 'present_recovered_launch' } }));
        if (!input.isAccountCurrent()) return true;
        await settleSpawnAttemptCustodyFromActionOperation({
            scope: {
                serverId: destinationServerId,
                accountId: destinationAccountId,
            },
            userAttemptId: requestId,
            createdSessionId: sessionId,
        });
        return true;
    } finally { sourceOriginAccount?.dispose(); }
}

type NewSessionRecoveryParams = Readonly<{
    draftId: string;
    requestId: string | null;
    /** The computer this draft's Send asked for; whoever makes it also starts the Session there. */
    managedMachineAcquisition?: ManagedMachineAcquisitionDraft | null;
    draftScope: ServerAccountScope | null;
    localCreationInFlight?: boolean;
    disableDraftPersistence?: () => void;
    resetLaunchRequestId?: (requestId: null) => void;
    onOperationFailure?: (operation: ActionOperationSnapshotV1) => void;
    router?: NewSessionReentryRouter;
    isPresented?: () => boolean;
    recoveryRole?: 'surface' | 'runtime';
}>;

export function useNewSessionLaunchRecovery(params: NewSessionRecoveryParams): boolean {
    const draft = params.draftScope ? readNewSessionDraftFromRepository({ scope: params.draftScope, draftId: params.draftId }) : null;
    const executionServerId = draft?.executionTarget?.kind === 'machine' ? draft.executionTarget.target.serverId
        : draft?.targetServerId ?? params.draftScope?.serverId;
    const crossHome = Boolean(executionServerId && params.draftScope
        && !areServerProfileIdentifiersEquivalent(executionServerId, params.draftScope.serverId));
    // Ending the draft takes its request and computer away too; the settlement that does it still has the Session to open.
    const settlingRef = React.useRef<Readonly<{ draftId: string; requestId: string; acquisition: ManagedMachineAcquisitionDraft | null }> | null>(null);
    const settlingHere = settlingRef.current?.draftId === params.draftId ? settlingRef.current : null;
    const acquisition = params.managedMachineAcquisition ?? settlingHere?.acquisition ?? null;
    const attemptId = params.requestId ?? acquisition?.requestId ?? null;
    const [targetAccount, setTargetAccount] = React.useState<LazyActionAccountContext | null>(null);
    React.useEffect(() => {
        if (!crossHome || !executionServerId || !attemptId || params.localCreationInFlight) { setTargetAccount(null); return; }
        const cancellation = new AbortController();
        let captured: LazyActionAccountContext | null = null;
        void captureLazyActionAccountContext(executionServerId, cancellation.signal).then(account => {
            captured = account;
            if (cancellation.signal.aborted) { account.dispose(); return; }
            account.assertCurrent();
            setTargetAccount(account);
        }).catch(error => {
            if (!cancellation.signal.aborted) captureExceptionIfEnabled(error, {
                tags: { area: 'new_session', action: 'reconcile_target_account' },
            });
        });
        return () => { cancellation.abort(); captured?.dispose(); };
    }, [crossHome, executionServerId, params.draftScope?.accountId, params.draftScope?.serverId, attemptId, params.localCreationInFlight]);
    const executionScope = crossHome ? targetAccount?.accountLifetime.isCurrent()
        && areServerProfileIdentifiersEquivalent(targetAccount.serverId, executionServerId ?? '')
        ? targetAccount.accountLifetime.scope : null : params.draftScope;
    const ownsRecovery = params.recoveryRole !== 'surface';
    const runtime = params.recoveryRole === 'runtime';
    const surfaceState = React.useRef(params);
    surfaceState.current = params;
    const surfaceMounted = React.useRef(false);
    React.useLayoutEffect(() => {
        surfaceMounted.current = true;
        return () => { surfaceMounted.current = false; };
    }, []);
    const readSurface = React.useCallback((scope: ServerAccountScope, requestId: string): NewSessionRecoverySurface | null => {
        if (runtime) return actionOperationPresentationCoordinator.readNewSessionRecoverySurface({ ...scope, requestId });
        if (!surfaceMounted.current || !surfaceState.current.router) return null;
        return {
            isLaunching: () => surfaceState.current.localCreationInFlight === true,
            isPresented: () => surfaceMounted.current
                && (!surfaceState.current.requestId || surfaceState.current.requestId === requestId)
                && (surfaceState.current.isPresented?.() ?? true),
            replace: (path, options) => surfaceState.current.router?.replace(path, options),
            disableDraftPersistence: () => surfaceState.current.disableDraftPersistence?.(),
        };
    }, [runtime]);
    const readOperation = () => executionScope && params.requestId
        ? readManualSessionSpawnOperation(executionScope, params.requestId)
        : null;
    const operation = React.useSyncExternalStore(actionOperationStore.subscribe, readOperation, readOperation);
    const handledTerminalOperationIdRef = React.useRef<string | null>(null);
    // A start this launcher ran itself already said why it failed, in its own place.
    const startedHereRequestIdRef = React.useRef<string | null>(null);
    React.useEffect(() => {
        if (params.localCreationInFlight && params.requestId) startedHereRequestIdRef.current = params.requestId;
    }, [params.localCreationInFlight, params.requestId]);
    const readAcquired = () => {
        const acquired = executionScope && acquisition ? actionOperationSelectors.selectSnapshotByRequestId(actionOperationStore.getSnapshot(),
            acquisition.requestId, executionScope.serverId, executionScope.accountId, 'machines.managed.acquire') : null;
        return acquired?.state === 'succeeded'
            && acquired.domainRef?.kind === 'managedMachine' && acquired.domainRef.childSessionId ? acquired : null;
    };
    const acquired = React.useSyncExternalStore(actionOperationStore.subscribe, readAcquired, readAcquired);
    const acquiredId = acquired?.domainRef?.kind === 'managedMachine' ? acquired.domainRef.id : undefined;
    // A computer the Home makes itself has no operation: its row says when the Home is done. For both, the row says
    // whether the person gave the computer up, and then nothing opens its Session from here.
    const madeId = params.localCreationInFlight ? undefined : acquiredId ?? (acquisition && !acquisition.operation ? acquisition.managedId : undefined);
    const followsHome = !params.localCreationInFlight && !madeId && usesManagedHomeCreationRow(acquisition);
    const madeRows = useManagedMachineInventory(ownsRecovery && (followsHome || madeId) && executionScope ? [executionScope.serverId] : NO_SERVERS, madeId);
    const inventoryServerId = executionScope ? resolveServerProfileScopeIdForIdentifier(executionScope.serverId) || executionScope.serverId : '';
    const entry = madeRows.entries[inventoryServerId];
    const made = entry?.accountId === executionScope?.accountId
        ? entry?.machines.find(machine => followsHome ? matchesManagedCreationRequest(machine, acquisition) : machine.id === madeId) : undefined;
    const makerIsDone = acquired ? Boolean(made && !isManagedMachineCreationEnded(made)) : readManagedHomeCreationProgress(made)?.kind === 'ready';
    // A start on a computer that exists tells its outcome itself. Without that word, such as after a reload, the Home is asked.
    // A draft that still has a computer to make gave the one of this request up.
    const askedRequestId = acquisition ? makerIsDone ? acquisition.requestId : null
        : operation || draft?.managedMachineSelection ? null : params.requestId ?? settlingHere?.requestId ?? null;
    const settledAcquisitionRef = React.useRef<string | null>(null);

    React.useEffect(() => {
        const draftScope = params.draftScope;
        const requestId = askedRequestId;
        if (!ownsRecovery || params.localCreationInFlight || !requestId || !draftScope || !executionScope
            || settledAcquisitionRef.current === requestId) return;
        const retired = new AbortController();
        const accountCurrentness = captureActiveServerAccountScopeCurrentness();
        const isAccountCurrent = () => accountCurrentness.isCurrent();
        const surface = () => readSurface(executionScope, requestId);
        const isStillActive = () => !retired.signal.aborted && isAccountCurrent()
            && (!crossHome || targetAccount?.accountLifetime.isCurrent() === true) && surface()?.isLaunching() !== true;
        let running = false;
        let wakeReceived = false;
        let sessionId = acquired?.domainRef?.kind === 'managedMachine' ? acquired.domainRef.childSessionId : undefined;
        const reconcile = async () => {
            if (!isStillActive() || settledAcquisitionRef.current === requestId) return;
            if (running) { wakeReceived = true; return; }
            running = true;
            const settling = settlingRef.current = { draftId: params.draftId, requestId, acquisition };
            let account: LazyActionAccountContext | null = null;
            try {
                if (!sessionId) {
                    account = await captureLazyActionAccountContext(executionScope.serverId, retired.signal);
                    if (!isStillActive() || account.accountId !== executionScope.accountId) return;
                    sessionId = await findManualSessionCreation(account, requestId) ?? undefined;
                    if (!isStillActive()) return;
                }
                if (!sessionId) return;
                // A created Session doesn't say whether it got the message, so its Home is asked.
                const text = readCapturedNewSessionFirstTurnText({ scope: draftScope, draftId: params.draftId, launchUserAttemptId: requestId });
                const arrived = await hasManualNewSessionFirstTurnArrived({ sessionId, authorScope: executionScope, requestId });
                if (!isStillActive()) return;
                // That computer may still be handing it over, so what it has not said stays on the draft.
                if ((!acquisition || runtime && !acquired) && !arrived) return;
                const settled = await settleCreatedNewSessionLaunch({ sessionId, destinationServerId: executionScope.serverId, draftScope,
                    draftId: params.draftId, requestId,
                    initialInput: null, capturedFirstTurnText: arrived ? null : text,
                    isStillActive, isAccountCurrent, readSurface: surface,
                    ...(acquired ? { operation: qualifyActionOperationSnapshot(executionScope.serverId, acquired) } : {}),
                });
                if (settled) settledAcquisitionRef.current = requestId;
            } catch (error) {
                if (!retired.signal.aborted) captureExceptionIfEnabled(error, { tags: { area: 'new_session', action: 'reconcile_managed_start' } });
            } finally {
                account?.dispose();
                if (settlingRef.current === settling) settlingRef.current = null;
                running = false;
                if (wakeReceived) { wakeReceived = false; void reconcile(); }
            }
        };
        const unsubscribe = subscribeHomeAccountChange(event => {
            if (event.changeKinds && !event.changeKinds.includes('session')) return;
            if (sessionId && event.entityIds && !event.entityIds.includes(sessionId)) return;
            void reconcile();
        }, { serverIds: [executionScope.serverId], reconnect: 'refresh' });
        void reconcile();
        return () => {
            unsubscribe();
            retired.abort();
        };
    }, [acquired, acquisition?.requestId, askedRequestId, params.draftId, params.draftScope,
        params.localCreationInFlight, executionScope, targetAccount, crossHome, ownsRecovery, readSurface, runtime]);

    React.useLayoutEffect(() => {
        const attempt = params.requestId ?? params.managedMachineAcquisition?.requestId;
        if (runtime || !attempt || !params.draftScope || !executionScope) return;
        for (const requestId of [attempt, buildManualSessionCreationKey(attempt)]) {
            actionOperationPresentationCoordinator.register({
                serverId: executionScope.serverId,
                accountId: executionScope.accountId,
                requestId,
                onStart: 'current',
                origin: createNewSessionActionOperationOrigin(params.draftScope, params.draftId),
                ...(params.recoveryRole === 'surface' ? { readNewSessionRecoverySurface: () => readSurface(executionScope, attempt) } : {}),
            });
        }
    }, [params.draftId, params.draftScope, params.requestId, params.managedMachineAcquisition?.requestId, params.recoveryRole, executionScope, readSurface, runtime]);

    React.useEffect(() => {
        if (
            runtime || params.localCreationInFlight
            || !params.requestId
            || !executionScope
            || !operation
            || operation.actionId !== 'session.spawn_new'
            || (operation.state !== 'failed' && operation.state !== 'cancelled')
            || handledTerminalOperationIdRef.current === operation.operationId
        ) {
            return;
        }
        handledTerminalOperationIdRef.current = operation.operationId;
        // The saved draft lets go of the ended attempt too, or its next Send would only repeat this refusal.
        if (params.draftScope) releaseNewSessionDraftLaunchAttempt({
            scope: params.draftScope, draftId: params.draftId, launchUserAttemptId: params.requestId });
        params.resetLaunchRequestId?.(null);
        if (operation.state === 'failed' && operation.error && startedHereRequestIdRef.current !== params.requestId) {
            params.onOperationFailure?.(operation);
        }
        void settleSpawnAttemptCustodyFromActionOperation({ scope: executionScope,
            userAttemptId: params.requestId, failedMachineId: operation.scope.machineId }).catch(error => {
            captureExceptionIfEnabled(error, { tags: { area: 'new_session', action: 'settle_reconciled_launch' } });
        });
    }, [executionScope, operation, params.draftId, params.draftScope, params.localCreationInFlight, params.onOperationFailure, params.requestId, params.resetLaunchRequestId, runtime]);

    React.useEffect(() => {
        if (
            !ownsRecovery || params.localCreationInFlight
            || !params.requestId
            || !params.draftScope
            || !executionScope
            || !operation
            || operation.actionId !== 'session.spawn_new'
            || operation.state !== 'succeeded'
            // The controller's own answer names the same Session.
            || acquired
            || handledTerminalOperationIdRef.current === operation.operationId
        ) {
            return;
        }
        const requestId = params.requestId;
        const draftScope = params.draftScope;
        const capturedFirstTurnText = readCapturedNewSessionFirstTurnText({
            scope: draftScope,
            draftId: params.draftId,
            launchUserAttemptId: requestId,
        });
        handledTerminalOperationIdRef.current = operation.operationId;
        let cancelled = false;
        let completed = false;
        const accountCurrentness = captureActiveServerAccountScopeCurrentness();
        const isAccountCurrent = () => accountCurrentness.isCurrent();
        const surface = () => readSurface(executionScope, requestId);
        const isStillActive = () => !cancelled && isAccountCurrent()
            && (!crossHome || targetAccount?.accountLifetime.isCurrent() === true) && surface()?.isLaunching() !== true;

        void (async () => {
            try {
                if (!isStillActive()) return;
                const settled = await readManualSessionSpawnOperationDetails(executionScope, operation, isStillActive);
                if (!settled) return;
                const sessionId = readActionOperationDestinationSessionId(settled);
                if (!sessionId) return;
                const destinationServerId = readActionOperationDestinationServerId(settled, executionScope.serverId)
                    ?? executionScope.serverId;
                completed = await settleCreatedNewSessionLaunch({
                    sessionId,
                    destinationServerId,
                    draftScope,
                    draftId: params.draftId,
                    requestId,
                    initialInput: readActionOperationSessionSpawnNewInitialInput(settled),
                    capturedFirstTurnText,
                    isStillActive, isAccountCurrent, readSurface: surface,
                    operation: qualifyActionOperationSnapshot(executionScope.serverId, settled),
                });
                if (completed) settledAcquisitionRef.current = requestId;
            } catch (error) {
                handledTerminalOperationIdRef.current = null;
                captureExceptionIfEnabled(error, {
                    tags: {
                        area: 'new_session',
                        action: 'reconcile_action_operation_success',
                    },
                    extra: {
                        operationId: operation.operationId,
                        sessionId: readActionOperationDestinationSessionId(operation),
                    },
                });
            }
        })();

        return () => {
            cancelled = true;
            if (!completed && handledTerminalOperationIdRef.current === operation.operationId) {
                handledTerminalOperationIdRef.current = null;
            }
        };
    }, [
        operation,
        acquired,
        params.draftId,
        params.draftScope,
        params.localCreationInFlight,
        executionScope,
        targetAccount,
        crossHome,
        ownsRecovery,
        readSurface,
    ]);

    return operation?.actionId === 'session.spawn_new' && (operation.state === 'accepted' || operation.state === 'running');
}

export function useNewSessionActionOperationReconciliation(params: NewSessionRecoveryParams): Readonly<{
    isCreatingFromOperation: boolean;
    launchApproval: NewSessionLaunchApproval;
}> {
    const isCreating = useNewSessionLaunchRecovery(params);
    // Retain the originating creation owner's continuation. Its result resumes that same
    // attachment/first-turn completion; this projection only observes the approval and shows it.
    const appRouter = useRouter();
    const approval = useActionApprovalContinuation({
        scopeKey: `new-session-launch:${params.draftScope?.serverId ?? ''}:${params.draftScope?.accountId ?? ''}:${params.draftId}`,
        serverId: params.draftScope?.serverId ?? '',
        onExecuted: noop,
    });
    const request = approval.requestApproval;
    const pendingServerId = params.draftScope?.serverId ?? null;
    const pendingArtifactId = approval.approvalPending && approval.approvalId && pendingServerId ? approval.approvalId : null;
    const openApproval = React.useCallback(() => {
        if (!pendingArtifactId || !pendingServerId) return;
        appRouter.pushRetainingCurrent(buildApprovalHref(pendingArtifactId, pendingServerId));
    }, [appRouter, pendingArtifactId, pendingServerId]);
    const notice = React.useMemo<NewSessionLaunchApprovalNoticeState | null>(() => (
        pendingArtifactId ? { summary: approval.approvalSummary, onOpen: openApproval } : null
    ), [approval.approvalSummary, openApproval, pendingArtifactId]);
    const launchApproval = React.useMemo<NewSessionLaunchApproval>(() => ({
        pending: pendingArtifactId && pendingServerId ? { artifactId: pendingArtifactId, serverId: pendingServerId } : null,
        notice,
        request,
    }), [notice, pendingArtifactId, pendingServerId, request]);

    return {
        isCreatingFromOperation: isCreating || pendingArtifactId !== null,
        launchApproval,
    };
}

const NO_SERVERS: readonly string[] = [];

function noop(): void {}
