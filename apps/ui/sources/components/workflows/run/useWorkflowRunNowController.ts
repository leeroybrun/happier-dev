import React from 'react';

import { isActionApprovalDeclinedErrorCode, isActionOutcomeUnknownErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { WorkflowRunStartRequestV1Schema, WorkflowRunStartResultV1Schema, WorkflowRunGetResultV1Schema, type WorkflowRunStartRequestV1, type WorkflowRunStartResultV1 } from '@happier-dev/protocol/workflows/actionsV1';
import { resolveWorkflowProjectTargetMachineV1, type WorkflowProjectTargetV1, type WorkflowRunsOnTargetV1 } from '@happier-dev/protocol/workflows/workflowWorkspaceV1';
import type { ManagedAcquireRunStartV1 } from '@happier-dev/protocol/machines/managed/agentStartV1';
import type { WorkflowDefinitionV1 } from '@happier-dev/protocol/workflows/workflowV1';
import { projectNativeJsonValueForTransport, type JsonValue } from '@happier-dev/protocol/json/strictJsonValue';

import {
    formatWorkflowProblemMessage,
    nameMissingAgentProblem,
    resolveWorkflowProblemPresentation,
    type WorkflowProblemPresentation,
} from '@/components/workflows/presentation/workflowProblemPresentation';
import { useInPlaceApprovalReview } from '@/components/approvals/ApprovalReviewInPlace';
import type { DeferredActionReview } from '@/components/approvals/executeWithInPlaceApprovalReview';
import { useDestinationFocusSignal } from '@/components/appShell/workspace/destinationInstanceContext';
import { useLayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { useApprovalAnswerInFlight } from '@/sync/domains/artifacts/approvalsDecidingHere';
import { isAppAttended } from '@/utils/runtime/isRuntimeActive';
import { publishPresentationNotice } from '@/components/sessions/presentation/presentationNotices';
import { createWorkflowRunDetailActions } from '@/sync/domains/workflows/workflowRunDetailActions';
import { Modal } from '@/modal';
import { t } from '@/text';
import { randomUUID } from '@/platform/randomUUID';
import {
    useTransientCommandAcknowledgement,
    type TransientCommandState,
} from '@/hooks/ui/useTransientCommandAcknowledgement';
import { storage } from '@/sync/domains/state/storageStore';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { canManageMachine } from '@/sync/domains/machines/canManageMachine';
import { getMachineDisplayName } from '@/utils/sessions/machineDisplayNames';
import { captureActiveServerAccountScopeLifetime, type ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { areServerAccountScopesEqual, serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { subscribeHomeCredentialChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { syncReliabilityTelemetry } from '@/sync/runtime/syncReliabilityTelemetry';
import { callWorkflowAction } from '@/sync/domains/workflows/callWorkflowAction';
import { WorkflowActionError } from '@/sync/domains/workflows/workflowActionError';
import { isWorkflowPoolProject } from '@/sync/domains/workflows/workflowProjectTarget';
import { workflowRunRowFromSummary } from '@/sync/store/domains/workflowRuns';

import { projectAcceptedWorkflowRunTarget } from './projectAcceptedWorkflowRunTarget';
import { resolveWorkflowRunPoolMachine, resolveWorkflowRunPresetMachine, type WorkflowRunComputerPlacement, type WorkflowRunComputerRequest, type WorkflowRunComputers, type WorkflowRunPendingComputer } from './resolveWorkflowRunPresetMachine';

/**
 * Transient command state for one **Run now** press.
 *
 * `acknowledged` means the server accepted the admission — it is not a Run
 * state. Whether that Run is queued, running, waiting for an approval or
 * already finished is read from the canonical Run projection, never inferred
 * from this vocabulary. The machine itself is the shared transient-command
 * owner, so this press and the Automation one cannot drift apart.
 */
export type WorkflowRunNowState = TransientCommandState;

export type WorkflowRunNowRequest = Readonly<{
    /**
     * Explicit recovery identity (for example a held Plan's derived Run id).
     * Ordinary starts omit this: the controller retains their identity until
     * admission settles, independently of the composer's dismissal/reopening.
     */
    runId?: string;
    source: WorkflowRunStartRequestV1['source'];
    metadata?: WorkflowRunStartRequestV1['metadata'];
    subject?: WorkflowRunStartRequestV1['subject'];
    /** Immutable birth relationship for a Machine created for this task. */
    managedCreation?: WorkflowRunStartRequestV1['managedCreation'];
    /** Declared-input values collected by the input sheet, in the Protocol shape. */
    inputs?: WorkflowRunStartRequestV1['inputs'];
    /** Reviewed run-layer overrides; admission resolves and freezes them. */
    roleOverrides?: WorkflowRunStartRequestV1['roleOverrides'];
    /**
     * Run-wide runtime choice. Session is the protocol default and is omitted
     * on the wire so older/current callers retain the same canonical shape.
     */
    executionTarget?: WorkflowRunStartRequestV1['executionTarget'];
    onComplete?: WorkflowRunStartRequestV1['onComplete'];
    /** Exact committed Discussion question; admission derives its frontier. */
    origin?: WorkflowRunStartRequestV1['origin'];
    /**
     * Exact page-selected "Runs on", stamped as host context rather than Action input. A Pool gives
     * the Run one computer through the Pool placement owner once, before admission.
     */
    project?: WorkflowRunsOnTargetV1;
    /**
     * The definition the person reviewed when the source names it only by
     * reference (a saved revision or a catalog entry). It is never sent; it is
     * retained with this admission so a later review shows exactly what was
     * reviewed, not a newer revision read since.
     */
    reviewedDefinition?: WorkflowDefinitionV1;
    /** Keep a full Test run in the editor even when its admission is resumed after navigation. */
    editorTestRun?: true;
    /** The pressing sheet showed what this Run will do, so its press is the confirmation of this exact start. */
    confirmed?: true;
    /**
     * The invoking session, stamped as host context `defaultSessionId`: FIN's one origin producer
     * records it as the Run's `origin.originSessionId` (`origin_session` steps, result delivery).
     */
    originSessionId?: string;
    /** Whether the pressing surface is still mounted/current, for error presentation only. */
    isInvocationCurrent?: () => boolean;
    /**
     * Where a refusal is said. A surface that keeps the reviewed composer open
     * (04 §4.8) takes it `inline` from {@link WorkflowRunNowController.refusal};
     * every other caller interrupts with the same problem as an alert.
     */
    refusal?: 'alert' | 'inline';
}>;

/** Preparation is part of this same press, including its retained id and pending/reconciliation custody. */
export type WorkflowRunNowPreparationRequest = Pick<WorkflowRunNowRequest, 'runId' | 'isInvocationCurrent' | 'refusal'> & Readonly<{
    prepareRequest: (runId: string) => Promise<Omit<WorkflowRunNowRequest, 'runId' | 'isInvocationCurrent' | 'refusal'>>;
}>;

export type WorkflowPendingRunStop = Readonly<{
    runId: string;
    cancelling: boolean;
    requested?: boolean;
    cancel: () => void;
}>;

export type WorkflowPendingRunApproval = Readonly<{
    waiting: boolean;
    cancelling: boolean;
    reopen: () => void;
    cancel: () => void;
}>;

export type WorkflowRunNowController = Readonly<{
    pendingApproval: WorkflowPendingRunApproval | null;
    pendingStop: WorkflowPendingRunStop | null;
    /** This start surface's pending admission, not an admitted Run's lifecycle. */
    pendingRunId: string | null;
    /** The creation request of the cloud computer that this admission waits for. */
    pendingComputer: WorkflowRunPendingComputer | null;
    stateFor: (runId: string) => WorkflowRunNowState;
    isPending: (runId: string) => boolean;
    /** Active transport or retained uncertainty: a new press must keep this identity. */
    hasUnsettledAdmission: (runId: string) => boolean;
    /**
     * The exact request this start surface's intent already sent, while its
     * admission is unsettled. A later press re-sends this request, never the
     * surface's current values, so a review must show this one.
     */
    retainedRequest: WorkflowRunNowRetainedRequest | null;
    /** Authored review custody; reads/writes do not publish Account-wide render updates. */
    reviewedSetup: () => WorkflowReviewedSetup | null;
    retainReviewedSetup: (setup: WorkflowReviewedSetup) => void;
    /**
     * Admits the reviewed draft and returns the exact admitted handle, so the
     * caller navigates to the Run the server settled rather than guessing it
     * from the newest history row. `null` means no handle is returned by this
     * call: no active Account, an admission already in flight for this id, a
     * retired Account scope, or a failure that was surfaced to the user.
     */
    runNow: (request: WorkflowRunNowRequest | WorkflowRunNowPreparationRequest) => Promise<WorkflowRunStartResultV1 | null>;
    /**
     * The last `inline` refusal, as the canonical problem owner describes it.
     * The next press replaces it; `clearRefusal` drops it when the composer that
     * showed it closes.
     */
    refusal: WorkflowProblemPresentation | null;
    clearRefusal: () => void;
}>;

type WorkflowRunStartContent = Pick<WorkflowRunNowRequest, 'source' | 'subject' | 'metadata' | 'managedCreation' | 'inputs' | 'roleOverrides'
    | 'executionTarget' | 'onComplete' | 'origin'> & Readonly<{ runId: string }>;

function readWorkflowRunStartInput(request: WorkflowRunStartContent): WorkflowRunStartRequestV1 {
    // Retain the exact transport snapshot, including permissive ingress data,
    // rather than the composer's mutable objects across an unknown outcome.
    return WorkflowRunStartRequestV1Schema.parse(projectNativeJsonValueForTransport({
        runId: request.runId,
        source: request.source,
        ...(request.subject === undefined ? {} : { subject: request.subject }),
        ...(request.metadata === undefined ? {} : { metadata: request.metadata }),
        ...(request.managedCreation === undefined ? {} : { managedCreation: request.managedCreation }),
        ...(request.inputs === undefined ? {} : { inputs: request.inputs }),
        ...(request.roleOverrides === undefined ? {} : { roleOverrides: request.roleOverrides }),
        ...(request.executionTarget === undefined || request.executionTarget.kind === 'session'
            ? {}
            : { executionTarget: request.executionTarget }),
        ...(request.onComplete === undefined ? {} : { onComplete: request.onComplete }),
        ...(request.origin === undefined ? {} : { origin: request.origin }),
    }));
}

/** The same request as the Home keeps it for a computer it makes, which adds its own creation. */
export function readWorkflowRunStartForNewComputer(request: WorkflowRunStartContent): ManagedAcquireRunStartV1['workflowRun'] {
    const { managedCreation: _bound, managedProjectFiles: _files, ...workflowRun } = readWorkflowRunStartInput(request);
    return workflowRun;
}

/** A Pool or a saved cloud computer picks its computer once per start and place; a retry re-sends the retained request. */
async function resolveWorkflowRunNowPlacement(request: WorkflowRunNowRequest & Readonly<{ runId: string }>,
    computer: Pick<WorkflowRunComputerRequest, 'computers' | 'onRequest'>, lifetime: ActiveServerAccountScopeLifetime): Promise<Partial<WorkflowRunComputerPlacement>> {
    const project = request.project;
    if (project === undefined) return {};
    const run = { runId: request.runId, ...computer,
        start: { workflowRun: readWorkflowRunStartForNewComputer(request), ...(request.originSessionId === undefined ? {} : { originSessionId: request.originSessionId }) } };
    return isWorkflowPoolProject(project)
        ? await resolveWorkflowRunPoolMachine(project.sessionPlacement, run, lifetime)
        : await resolveWorkflowRunPresetMachine(resolveWorkflowProjectTargetMachineV1(project), run, lifetime);
}

async function prepareWorkflowRunNowRequest(request: WorkflowRunNowRequest & Readonly<{ runId: string }>,
    computer: Pick<WorkflowRunComputerRequest, 'computers' | 'onRequest'>, lifetime: ActiveServerAccountScopeLifetime) {
    const reviewed = readWorkflowRunStartInput(request);
    const { project, input = reviewed } = await resolveWorkflowRunNowPlacement(request, computer, lifetime);
    const context = project === undefined && request.originSessionId === undefined ? undefined : {
        ...(request.originSessionId === undefined ? {} : { defaultSessionId: request.originSessionId }),
        ...(project === undefined ? {} : { externalActionTarget: {
            kind: 'machine' as const,
            machineId: project.machineId,
            project: projectAcceptedWorkflowRunTarget(project),
        } }),
    };
    return { input, context,
        ...(request.confirmed === true ? { confirmed: true as const } : {}),
        ...(request.reviewedDefinition === undefined ? {} : { reviewedDefinition: request.reviewedDefinition }),
        ...(request.editorTestRun === true ? { editorTestRun: true as const } : {}) };
}

type PreparedWorkflowRunNowRequest = Awaited<ReturnType<typeof prepareWorkflowRunNowRequest>>;

export type WorkflowRunNowRetainedRequest = Readonly<{
    input: WorkflowRunStartRequestV1;
    /** The project stamped as host context, when the request carried one. */
    project?: WorkflowProjectTargetV1;
    /** Whether its outcome is unknown (rather than still in flight). */
    unresolved: boolean;
    /** The reviewed definition of a by-reference source, when its sender supplied it. */
    reviewedDefinition?: WorkflowDefinitionV1;
    /** The presentation selected when this admission first started. */
    editorTestRun?: true;
}>;

function projectRetainedRequest(request: PreparedWorkflowRunNowRequest | null | undefined, unresolved: boolean): WorkflowRunNowRetainedRequest | null {
    if (request == null) return null;
    const project = request.context?.externalActionTarget?.project;
    return { input: request.input, ...(project === undefined ? {} : { project }), unresolved,
        ...(request.reviewedDefinition === undefined ? {} : { reviewedDefinition: request.reviewedDefinition }),
        ...(request.editorTestRun === true ? { editorTestRun: true } : {}) };
}

type PendingAdmission = {
    runId: string;
    request: PreparedWorkflowRunNowRequest | null;
    unresolved: boolean;
    computer?: WorkflowRunPendingComputer;
    approval?: DeferredActionReview;
    stop?: {
        abort: AbortController;
        issued: boolean;
        requested: boolean;
        retrying: boolean;
    };
};

/** Data authored in Start; origin adapters and presentation lifetimes are acquired anew on mount. */
export type WorkflowReviewedSetup = Readonly<{
    source: WorkflowRunStartRequestV1['source'];
    retainedDraft: string;
    values: Readonly<Record<string, JsonValue | undefined>>;
    rawTextValues: Readonly<Record<string, string>>;
    roleOverrides?: Readonly<WorkflowRunStartRequestV1['roleOverrides']>;
    visibleTeamId?: string;
}>;

type StartIntent = {
    admission?: PendingAdmission;
    reviewedSetup?: WorkflowReviewedSetup;
    /** What this start already asked for, so that pressing again after a refusal never makes a second one. */
    computers?: WorkflowRunComputers;
};

/**
 * Reviewed requests outlive a route, just as the shared transient-command guard
 * does. Reviewed setup, asked-for computers and pending/unknown admission data stay here until acceptance
 * or the captured Account's retirement; this is neither a Run cache nor reload custody.
 */
const admissionsByAccount = new Map<string, ReturnType<typeof createAdmissionState>>();
let unsubscribeAdmissionsCredentials: (() => void) | null = null;

function teardownAdmissionsCredentialSubscriptionIfEmpty(): void {
    if (admissionsByAccount.size === 0 && unsubscribeAdmissionsCredentials) {
        unsubscribeAdmissionsCredentials();
        unsubscribeAdmissionsCredentials = null;
    }
}

function ensureAdmissionsCredentialSubscription(): void {
    if (unsubscribeAdmissionsCredentials) return;
    // Exact-Home bindings retire on unmount as well as credential changes.
    // One shared credential observer retires Account-private request custody
    // across all Homes and unsubscribes once no Account entries remain.
    unsubscribeAdmissionsCredentials = subscribeHomeCredentialChange((event) => {
        for (const accountState of [...admissionsByAccount.values()]) {
            if (areServerProfileIdentifiersEquivalent(event.serverId, accountState.serverId)) {
                accountState.clear();
            }
        }
    });
}

function createAdmissionState(accountKey: string | null, serverId: string) {
    const byIntent = new Map<string, StartIntent>();
    const byRunId = new Map<string, PendingAdmission>();
    const refusals = new Map<string, WorkflowProblemPresentation>();
    const listeners = new Map<string, Set<() => void>>();
    const versions = new Map<string, number>();
    const publish = (key: string) => {
        versions.set(key, (versions.get(key) ?? 0) + 1);
        for (const listener of listeners.get(key) ?? []) listener();
    };
    const state = {
        serverId,
        byIntent, byRunId, refusals,
        activeLifetime: null as ActiveServerAccountScopeLifetime | null,
        retireDisposable: null as (() => void) | null,
        pruneIfIdle: () => {
            if (
                accountKey === null
                || listeners.size > 0
                || byIntent.size > 0
                || byRunId.size > 0
                || refusals.size > 0
            ) {
                return;
            }
            if (admissionsByAccount.get(accountKey) !== state) return;
            state.retireDisposable?.();
            state.retireDisposable = null;
            state.activeLifetime = null;
            admissionsByAccount.delete(accountKey);
            teardownAdmissionsCredentialSubscriptionIfEmpty();
        },
        subscribe: (key: string, listener: () => void) => {
            let current = listeners.get(key);
            if (!current) { current = new Set(); listeners.set(key, current); }
            current.add(listener);
            return () => {
                current.delete(listener);
                if (current.size === 0) {
                    listeners.delete(key);
                    versions.delete(key);
                    state.pruneIfIdle();
                }
            };
        },
        snapshot: (key: string) => versions.get(key) ?? 0,
        publish,
        releaseAdmission: (admission: PendingAdmission, accepted: boolean) => {
            byRunId.delete(admission.runId);
            for (const [intentKey, intent] of byIntent) {
                if (intent.admission !== admission) continue;
                delete intent.admission;
                if (accepted) {
                    delete intent.reviewedSetup;
                    delete intent.computers;
                    refusals.delete(intentKey);
                }
                if (!intent.reviewedSetup && !intent.computers?.size) byIntent.delete(intentKey);
                publish(intentKey);
            }
            state.pruneIfIdle();
        },
        clear: () => {
            byIntent.clear(); byRunId.clear(); refusals.clear();
            for (const versionKey of [...versions.keys()]) {
                if (!listeners.has(versionKey)) versions.delete(versionKey);
            }
            for (const key of listeners.keys()) publish(key);
            state.pruneIfIdle();
        },
    };
    return state;
}

function admissionStateFor(lifetime: ActiveServerAccountScopeLifetime) {
    const key = serverAccountScopeKeySuffix(lifetime.scope);
    let state = admissionsByAccount.get(key);
    if (!state) {
        state = createAdmissionState(key, lifetime.scope.serverId);
        admissionsByAccount.set(key, state);
        ensureAdmissionsCredentialSubscription();
    }
    const activeLifetime = captureActiveServerAccountScopeLifetime();
    if (activeLifetime && areServerAccountScopesEqual(activeLifetime.scope, lifetime.scope) && state.activeLifetime !== activeLifetime) {
        state.retireDisposable?.();
        state.activeLifetime = activeLifetime;
        const accountState = state;
        const retirement = activeLifetime.onRetire(() => {
            accountState.retireDisposable = null;
            accountState.activeLifetime = null;
            accountState.clear();
        });
        state.retireDisposable = () => retirement.dispose();
    }
    return state;
}

const EMPTY_ADMISSION_STATE = createAdmissionState(null, "");

function parseWorkflowRunStartResult(value: unknown): WorkflowRunStartResultV1 {
    if (value && typeof value === 'object' && !Array.isArray(value)
        && 'ok' in value && (value as { ok?: unknown }).ok === true
        && 'result' in value) {
        return WorkflowRunStartResultV1Schema.parse((value as { result: unknown }).result);
    }
    return WorkflowRunStartResultV1Schema.parse(value);
}

function isUnknownWorkflowStartError(error: unknown): boolean {
    return error instanceof WorkflowActionError
        && (error.code === 'workflow_outcome_unresolved' || isActionOutcomeUnknownErrorCodeV1(error.rawCode));
}

function isUnparsedStartResponseError(error: unknown): boolean {
    return error instanceof WorkflowActionError && error.rawCode === 'invalid_action_output';
}

async function readAdmittedWorkflowRun(
    runId: string,
    lifetime: ActiveServerAccountScopeLifetime,
): Promise<WorkflowRunStartResultV1 | null> {
    try {
        const detail = await callWorkflowAction({
            actionId: 'workflow.run.get',
            input: { runId, includeUsage: false },
            parseResult: (value) => WorkflowRunGetResultV1Schema.parse(value),
            fallbackMessage: 'Workflow admission outcome unavailable',
            accountLifetime: lifetime,
        });
        return detail.run.id === runId ? { run: detail.run, admission: 'existing' } : null;
    } catch {
        return null;
    }
}

async function startWorkflowRun(
    request: PreparedWorkflowRunNowRequest,
    accountLifetime: ActiveServerAccountScopeLifetime,
    reviewDeferredApproval: (review: DeferredActionReview) => void,
    stop?: PendingAdmission['stop'],
): Promise<WorkflowRunStartResultV1> {
    // Dispatch and failure mapping stay at the one shared workflow Action seam.
    try {
        const result = await callWorkflowAction({
            actionId: 'workflow.run.start',
            input: request.input,
            parseResult: parseWorkflowRunStartResult,
            reviewDeferredApproval,
            fallbackMessage: 'Workflow run request failed',
            accountLifetime,
            ...(request.confirmed === true ? { confirmed: true } : {}),
            ...(stop ? { signal: stop.abort.signal, context: {
                ...request.context,
                onTransportIssued: () => { stop.issued = true; },
            } } : request.context ? { context: request.context } : {}),
        });
        return result;
    } catch (error) {
        // When Start admitted the Run on Home but the output boundary rejected the response
        // shape, confirm the admitted Run read-only rather than surfacing a generic refusal.
        if (isUnparsedStartResponseError(error) && accountLifetime.isCurrent()) {
            const admitted = await readAdmittedWorkflowRun(request.input.runId, accountLifetime);
            if (admitted) return admitted;
        }
        throw error;
    }
}

function unresolvedAdmission(): WorkflowActionError {
    return new WorkflowActionError({ message: 'workflow_outcome_unresolved', rawCode: 'workflow_outcome_unresolved' });
}

/** Absence is not rejection: rejoin the immutable request through canonical admission. */
async function reconcileWorkflowRunStart(
    request: PreparedWorkflowRunNowRequest,
    lifetime: ActiveServerAccountScopeLifetime,
    reviewDeferredApproval: (review: DeferredActionReview) => void,
    stop?: PendingAdmission['stop'],
): Promise<WorkflowRunStartResultV1> {
    try {
        const detail = await callWorkflowAction({
            actionId: 'workflow.run.get', input: { runId: request.input.runId, includeUsage: false },
            parseResult: (value) => WorkflowRunGetResultV1Schema.parse(value),
            fallbackMessage: 'Workflow admission outcome unavailable',
            accountLifetime: lifetime,
        });
        return { run: detail.run, admission: 'existing' };
    } catch (error) {
        if (!(error instanceof WorkflowActionError) || error.code !== 'run_not_found') throw unresolvedAdmission();
    }
    // A late original and this rejoin have the same Run id and reviewed input.
    // The admission owner compares that request and deduplicates the effect.
    // If this exchange is also unconfirmed, return control with the retained
    // identity rather than waiting forever for a feed event that may never exist.
    if (stop?.requested) throw unresolvedAdmission();
    try { return await startWorkflowRun(request, lifetime, reviewDeferredApproval, stop); }
    catch (error) {
        if (error instanceof WorkflowActionError && isActionApprovalDeclinedErrorCode(error.rawCode)) throw error;
        throw unresolvedAdmission();
    }
}

async function cancelAdmittedWorkflowRun(
    admitted: WorkflowRunStartResultV1,
    lifetime: ActiveServerAccountScopeLifetime,
): Promise<void> {
    await createWorkflowRunDetailActions({ accountLifetime: lifetime }).cancelCurrentRun(
        { runId: admitted.run.id, expectedRevision: admitted.run.revision },
        () => lifetime.isCurrent(),
    );
}

function reportWorkflowStopFailure(runId: string, error: unknown): void {
    publishPresentationNotice({
        key: `workflow-run-cancel:${runId}`,
        severity: 'error',
        message: formatWorkflowProblemMessage(error),
    });
}

/**
 * The UI admission owner for `workflow.run.start`.
 *
 * It owns one thing: turning an explicit press into exactly one canonical
 * admission and handing back the Run the server settled. The admitted body is
 * merged into the existing Account-scoped Run row map so the exact route can
 * open it immediately; this controller keeps no Run cache, no polling and no
 * Run-state interpretation of its own.
 */
export function useWorkflowRunNowController(
    accountLifetime?: ActiveServerAccountScopeLifetime | null,
    /** Stable source identity when navigation/remount returns to the same start surface. */
    intentKey?: string,
): WorkflowRunNowController {
    const lifetime = accountLifetime === undefined ? captureActiveServerAccountScopeLifetime() : accountLifetime;
    const instanceKey = React.useId();
    const key = intentKey ?? instanceKey;
    const state = lifetime?.isCurrent() ? admissionStateFor(lifetime) : EMPTY_ADMISSION_STATE;
    const subscribe = React.useCallback((listener: () => void) => state.subscribe(key, listener), [key, state]);
    const snapshot = React.useCallback(() => state.snapshot(key), [key, state]);
    React.useSyncExternalStore(subscribe, snapshot, snapshot);
    const pendingAdmission = state.byIntent.get(key)?.admission;
    const pendingRunId = pendingAdmission?.runId ?? null;
    const pendingComputer = pendingAdmission?.computer ?? null;
    const approval = pendingAdmission?.approval;
    const focus = useDestinationFocusSignal();
    const presentation = useLayoutPresentationSignal();
    const mounted = React.useRef(false);
    React.useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    const inFront = React.useCallback(() => mounted.current && focus.get() && presentation.get() && isAppAttended(), [focus, presentation]);
    const presented = React.useSyncExternalStore(presentation.subscribe, presentation.get, presentation.get);
    const focused = React.useSyncExternalStore(focus.subscribe, focus.get, focus.get);
    const { waiting, reopen } = useInPlaceApprovalReview({
        approvalId: approval?.artifactId ?? null,
        approvalPending: Boolean(approval && presented && focused),
        serverId: approval?.serverId ?? null,
    });
    const answer = useApprovalAnswerInFlight(approval?.artifactId ?? '');
    const pendingApproval = React.useMemo((): WorkflowPendingRunApproval | null => approval ? {
        waiting, reopen, cancelling: answer === 'cancel',
        cancel: () => {
            void approval.cancel().catch(error => {
                if (lifetime?.isCurrent() && mounted.current) reportWorkflowStopFailure(pendingRunId ?? approval.artifactId, error);
            });
        },
    } : null, [answer, approval, lifetime, pendingRunId, reopen, waiting]);
    const command = useTransientCommandAcknowledgement<WorkflowRunStartResultV1 | null>('workflow.runNow', lifetime, pendingRunId);
    const clearRefusal = React.useCallback(() => {
        if (state.refusals.delete(key)) state.publish(key);
    }, [key, state]);
    React.useEffect(() => () => {
        // A known refusal is presentation-local. Unknown custody remains
        // recoverable when this source is opened again under the same Account.
        const intent = state.byIntent.get(key);
        if (!intent?.admission) {
            state.refusals.delete(key);
            // Direct instance consumers have no remount identity to rejoin.
            if (intentKey === undefined) state.byIntent.delete(key);
        }
    }, [intentKey, key, state]);
    const retained = pendingAdmission?.request;
    const retainedUnresolved = pendingAdmission?.unresolved === true;
    const retainedRequest = React.useMemo(() => projectRetainedRequest(retained, retainedUnresolved), [retained, retainedUnresolved]);
    const recordedRefusal = state.refusals.get(key) ?? null;
    // A remounted source observes the same retained intent even when its old
    // invocation can no longer present a failure. Instance-only composers may
    // dismiss that invocation, so they do not adopt its uncertainty implicitly.
    const showRetainedUncertainty = intentKey !== undefined && retainedUnresolved
        && pendingRunId !== null && command.stateFor(pendingRunId) === 'idle';
    const refusal = React.useMemo(() => recordedRefusal
        ?? (showRetainedUncertainty ? resolveWorkflowProblemPresentation(unresolvedAdmission()) : null),
    [recordedRefusal, showRetainedUncertainty]);

    const stop = approval ? undefined : pendingAdmission?.stop;
    const stopPending = stop?.requested === true && (stop.retrying
        || command.stateFor(pendingRunId ?? '') === 'submitting'
        || command.stateFor(pendingRunId ?? '') === 'reconciling');
    const cancelStart = React.useCallback(async () => {
        if (!lifetime?.isCurrent() || !pendingAdmission || !stop || state.byIntent.get(key)?.admission !== pendingAdmission) return;
        const id = pendingAdmission.runId;
        if (stop.retrying) return;
        const current = command.stateFor(id);
        if (current === 'submitting' || current === 'reconciling') {
            if (stop.requested) return;
            stop.requested = true;
            // Keep the receipt after issuance. Aborting that request would lose
            // the evidence the App needs to tell if the Run reached admission.
            if (!stop.issued) stop.abort.abort();
            state.publish(key);
            return;
        }
        if (!pendingAdmission.unresolved) return;
        stop.requested = true;
        stop.retrying = true;
        state.publish(key);
        try {
            const admitted = await readAdmittedWorkflowRun(id, lifetime);
            if (!admitted) throw unresolvedAdmission();
            await cancelAdmittedWorkflowRun(admitted, lifetime);
            state.refusals.delete(key);
            state.releaseAdmission(pendingAdmission, false);
        } catch (error) {
            if (lifetime.isCurrent()) reportWorkflowStopFailure(id, error);
        } finally {
            stop.retrying = false;
            state.publish(key);
        }
    }, [command, key, lifetime, pendingAdmission, state, stop]);
    const pendingStop = React.useMemo(() => pendingRunId && stop ? {
        runId: pendingRunId, cancelling: stopPending, requested: stop.requested, cancel: () => { void cancelStart(); },
    } : null, [cancelStart, pendingRunId, stop, stop?.requested, stopPending]);

    return React.useMemo(() => ({
        pendingRunId,
        pendingApproval,
        pendingStop,
        pendingComputer,
        retainedRequest,
        reviewedSetup: () => state.byIntent.get(key)?.reviewedSetup ?? null,
        retainReviewedSetup: (setup) => {
            if (!lifetime?.isCurrent()) return;
            const intent = state.byIntent.get(key) ?? {};
            intent.reviewedSetup = setup;
            state.byIntent.set(key, intent);
        },
        stateFor: command.stateFor,
        isPending: (runId) => {
            const state = command.stateFor(runId);
            return state === 'submitting' || state === 'reconciling';
        },
        hasUnsettledAdmission: (runId) => {
            const state = command.stateFor(runId);
            return state === 'submitting' || state === 'reconciling'
                || lifetime?.isCurrent() === true && admissionStateFor(lifetime).byRunId.get(runId)?.unresolved === true;
        },
        // A second press while the first is still unsettled is the same intent,
        // not a second Run: the identical `runId` is already in flight.
        refusal,
        clearRefusal,
        runNow: async (request) => {
            const requestLifetime = accountLifetime === undefined ? captureActiveServerAccountScopeLifetime() : accountLifetime;
            if (requestLifetime === null || !requestLifetime.isCurrent()) return null;
            const requestState = admissionStateFor(requestLifetime);
            requestState.refusals.delete(key);
            const intent = requestState.byIntent.get(key) ?? {};
            const admission = (intentKey !== undefined || request.runId === undefined ? intent.admission : undefined)
                ?? (request.runId === undefined ? undefined : requestState.byRunId.get(request.runId))
                ?? { runId: request.runId ?? randomUUID(), request: null, unresolved: false };
            if (admission.stop?.requested) return null;
            intent.admission = admission;
            const computers = intent.computers ??= new Map();
            requestState.byIntent.set(key, intent);
            requestState.byRunId.set(admission.runId, admission);
            requestState.publish(key);
            const runId = admission.runId;
            const canPresentRefusal = () => requestLifetime.isCurrent()
                && request.isInvocationCurrent?.() !== false
                && requestState.byIntent.get(key)?.admission === admission;
            let waitedForApproval = false;
            const onApprovalPending = (review: DeferredActionReview) => {
                waitedForApproval = true;
                admission.approval = review;
                admission.unresolved = false;
                requestState.publish(key);
            };
            let didSubmit = false;
            let accepted = false;
            let submitted: PreparedWorkflowRunNowRequest | null = null;
            let namedMachineId: string | undefined;
            let discussionQuestionPosted = false;
            const settleStart = async (result: WorkflowRunStartResultV1): Promise<WorkflowRunStartResultV1 | null> => {
                if (!admission.stop?.requested) return result;
                admission.unresolved = true;
                await cancelAdmittedWorkflowRun(result, requestLifetime);
                admission.unresolved = false;
                return null;
            };
            const result = await command.run({
                commandId: runId,
                submit: async () => {
                    didSubmit = true;
                    if (admission.request) {
                        submitted = admission.request;
                        discussionQuestionPosted = 'prepareRequest' in request && submitted.input.origin?.kind === 'discussion';
                    } else {
                        const prepared = 'prepareRequest' in request ? await request.prepareRequest(runId) : request;
                        discussionQuestionPosted = 'prepareRequest' in request && prepared.origin?.kind === 'discussion';
                        namedMachineId = prepared.project && 'machineId' in prepared.project ? prepared.project.machineId : undefined;
                        submitted = await prepareWorkflowRunNowRequest({
                            ...prepared, runId,
                        }, { computers, onRequest: (computer) => {
                            admission.computer = computer;
                            requestState.publish(key);
                        } }, requestLifetime);
                    }
                    if (!admission.computer && submitted.context?.externalActionTarget?.machineId) {
                        admission.stop ??= { abort: new AbortController(), issued: false, requested: false, retrying: false };
                    }
                    if (admission.request !== submitted) {
                        admission.request = submitted;
                        requestState.publish(key);
                    }
                    syncReliabilityTelemetry.record('ui.workflowRun.dispatch', { runId: submitted.input.runId });
                    let result: WorkflowRunStartResultV1;
                    try { result = await startWorkflowRun(submitted, requestLifetime, onApprovalPending, admission.stop); }
                    catch (error) {
                        if (admission.stop?.requested && !admission.stop.issued && !admission.unresolved) return null;
                        if (isUnknownWorkflowStartError(error) || (admission.stop?.requested && isUnparsedStartResponseError(error))) {
                            admission.unresolved = true;
                        } else {
                            // The next press asks for a Run of its own.
                            for (const [place, { run, ...computer }] of computers) if (run) computers.set(place, computer);
                        }
                        if (admission.stop?.requested) {
                            if (!admission.unresolved) return null;
                            // Malformed receipts already took this read in startWorkflowRun.
                            if (!isUnparsedStartResponseError(error)) {
                                const admitted = await readAdmittedWorkflowRun(runId, requestLifetime);
                                if (admitted) return await settleStart(admitted);
                            }
                        }
                        throw error;
                    }
                    return await settleStart(result);
                },
                recoverUnknownOutcome: {
                    isUnknown: (error) => !admission.stop?.requested && isUnknownWorkflowStartError(error),
                    reconcile: async (lifetime) => {
                        admission.unresolved = true;
                        if (submitted === null) throw unresolvedAdmission();
                        try {
                            const result = await reconcileWorkflowRunStart(submitted, lifetime, onApprovalPending, admission.stop);
                            return await settleStart(result);
                        }
                        catch (error) {
                            if (admission.unresolved && !admission.stop?.requested && canPresentRefusal() && requestState.byRunId.get(runId) === admission) {
                                requestState.refusals.set(key, resolveWorkflowProblemPresentation(unresolvedAdmission()));
                                requestState.publish(key);
                            }
                            throw error;
                        }
                    },
                },
                // Merged into the existing Account-scoped Run row map only while
                // the pressing Account is still active, so the exact route can open
                // the settled Run immediately.
                onAccepted: (result) => {
                    if (!result) return;
                    accepted = true;
                    admission.unresolved = false;
                    storage.getState().upsertWorkflowRuns([workflowRunRowFromSummary(
                        result.run,
                        submitted?.input.metadata ? { kind: 'available', value: submitted.input.metadata } : null,
                    )], requestLifetime.scope);
                },
                ...(request.isInvocationCurrent
                    ? { isInvocationCurrent: request.isInvocationCurrent }
                    : {}),
                onError: async (error) => {
                    if (!canPresentRefusal()) return;
                    if (error instanceof WorkflowActionError && (error.rawCode === 'approval_canceled' || error.rawCode === 'cancelled')) return;
                    if (admission.stop?.requested) {
                        reportWorkflowStopFailure(runId, error);
                        return;
                    }
                    // The Automation formatter knows no workflow code, so every
                    // admission refusal — no access, a conflicting rejoin, a
                    // definition that needs repair — read as one generic sentence.
                    const machineId = submitted?.context?.externalActionTarget?.machineId;
                    const machine = machineId ? resolveServerScopedMachine(storage.getState(), requestLifetime.scope.serverId, machineId) : null;
                    const machineName = machine ? getMachineDisplayName(machine) : null;
                    const described = nameMissingAgentProblem(resolveWorkflowProblemPresentation(
                        admission.unresolved ? unresolvedAdmission() : error, undefined, { machineName }),
                    { name: machineName, canManage: canManageMachine(machine) });
                    // A computer a preset or pool gave this start stays on after the refusal, so the person can reach it.
                    const page = described.repair === 'agent_setup' ? 'agents' as const : undefined;
                    const problem: WorkflowProblemPresentation = machineId && (page || machineId !== namedMachineId && !admission.unresolved) ? { ...described,
                        // Another place gets a computer of its own, so the person hears about the one this start got from its preset.
                        ...(!page && [...computers.values()].some(computer => computer.managedId)
                            ? { message: `${described.message} ${t('workflows.start.computerStaysOn')}` } : {}),
                        machineLink: { label: page ? t('machineAgents.setUp') : t('runs.openMachine'),
                            target: { serverId: requestLifetime.scope.serverId, machineId },
                            ...(page ? { page, agentId: described.missingAgentId } : {}) } } : described;
                    if (request.refusal === 'inline') {
                        requestState.refusals.set(key, discussionQuestionPosted && !admission.unresolved ? {
                            ...problem,
                            message: t('session.collaboration.discussion.controls.questionPostedStartFailed', { reason: problem.message }),
                        } : problem);
                        requestState.publish(key);
                    }
                    else await Modal.alert(problem.title, problem.message);
                },
            });
            const state = command.stateFor(runId);
            if (waitedForApproval) {
                delete admission.approval;
                requestState.publish(key);
            }
            if (!admission.stop?.requested && canPresentRefusal() && admission.unresolved && state === 'idle' && requestState.byRunId.get(runId) === admission
                && requestState.refusals.get(key)?.code !== 'workflow_outcome_unresolved') {
                requestState.refusals.set(key, resolveWorkflowProblemPresentation(unresolvedAdmission()));
                requestState.publish(key);
            }
            // A duplicate press returns null while the first is still pending;
            // only acceptance, a definitive refusal or retired scope releases its id.
            if (didSubmit && !admission.unresolved && state !== 'submitting' && state !== 'reconciling') {
                requestState.releaseAdmission(admission, accepted);
            } else if (admission.stop?.requested) {
                requestState.publish(key);
            }
            return waitedForApproval && !inFront() ? null : result;
        },
    }), [accountLifetime, clearRefusal, command, inFront, intentKey, key, lifetime, pendingApproval, pendingComputer, pendingRunId, pendingStop, refusal, retainedRequest, state]);
}
