import { normalizeStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { readSessionAttachmentDescriptorsV1 } from '@happier-dev/protocol/messages/structured/sessionAttachmentsInputV1';
import { readHappierStructuredInputV1FromMeta } from '@happier-dev/protocol/runtime/input/structuredInputV1';
import { isConditionalPendingSteerClaim } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import type { PluginDiagnosticData } from '@happier-dev/plugin-sdk';
import { readSessionInputCausalPermissionAuthorityV1, readSessionInputAuthority } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { resolveSessionInputPromptProvenanceV1, renderSessionInputContextBlockV1, renderSessionInputContextPromptV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import type { ExecutionRunResultContractV1, SessionRunPromptContextV1 } from '@happier-dev/protocol';
import { readAdmittedHappierStructuredInputV1FromMeta } from '@happier-dev/protocol/runtime/input/structuredInputV1';

import type { ExecutionRunBackendController } from '@/agent/executionRuns/controllers/types';
import { beginExecutionRunTurn } from '@/agent/executionRuns/controllers/beginTurn';
import type { ExecutionRunAdmittedPendingInputV1 } from '@/api/session/client/transport/sessionClientInteractionApi';
import { nameTurnStoppedByPerson } from '@/agent/runtime/session/turn/nameTurnStoppedByPerson';
import { readStopAndSendRefusal } from '@/agent/runtime/session/transcripts/runtimeFailureTranscript';
import type { AgentInvocationTurnAdmissionWitness } from '@/plugins/runtime/invocation/services/types';
import type { AgentSessionInput } from '@happier-dev/plugin-sdk/agents/runtime';
import {
    isSessionProviderInputOutcomeTerminal,
    type SessionProviderInputOutcome,
} from '@happier-dev/agent-session-host/providerInputOutcome';
import { readRuntimeTurnFailureAlreadySurfacedEvent } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import { readAdmittedSessionMediaInputForDispatchV1 } from '@/session/services/admitSessionStructuredInputV1';
import { resolveStructuredInputProviderDispatchContext } from '@/agent/runtime/turns/resolveStructuredInputProviderContext';
import { projectExecutionRunWorkflowInputAcceptance, projectExecutionRunWorkflowTurnStart } from '../executionRunWorkflowObservation';
import type { ExecutionRunState, PrepareBoundedExecutionRunInput } from '../executionRunTypes';
import type { ExecutionRunHostRuntimeEvent } from '../executionRunHostRuntime';
import { dispatchExecutionRunInput, withWorkSource } from '../takeExecutionRunInput';
import { deriveExecutionRunWorkerUpdateLocalId } from '../executionRunWorkerUpdate';
import {
    appendExecutionRunControllerHostBarrier, raceExecutionRunControllerFailure, throwIfExecutionRunControllerFailed,
} from '@/agent/executionRuns/controllers/failureSignal';
import { readExecutionRunTurnResult } from '../turnResult';
import { createExecutionRunDiagnosticError, EXECUTION_RUN_ACCOUNTS_CHANGED, ExecutionRunTurnCancelledError, projectExecutionRunError, readExecutionRunRefusedTool } from '../errors';

import type {
    ExecutionRunPendingInputDelivery,
    ExecutionRunRuntimeDeliveryOutcome,
} from './executionRunPendingInputConsumer';

/** The same text projection is used for actual delivery and its prepared reservation. */
export function renderRetainedExecutionRunInputPrompt(
    params: Parameters<typeof renderSessionInputContextPromptV1>[0] & Readonly<{ profileContext?: string }>,
): string {
    const { profileContext, ...context } = params;
    return [profileContext, renderSessionInputContextPromptV1(context)].filter(Boolean).join('\n\n');
}

export function readRetainedExecutionRunInputTextReservation(
    params: Omit<Parameters<typeof renderRetainedExecutionRunInputPrompt>[0], 'transformedUserText'>,
): number {
    // A real scalar keeps the renderer's context-to-user separator present.
    // Remove only that scalar, leaving the exact rendered envelope reservation.
    let scalars = 0;
    for (const _character of renderRetainedExecutionRunInputPrompt({ ...params, transformedUserText: 'a' })) scalars += 1;
    return scalars - 1;
}

export type RetainedExecutionRunInputDelivery = Readonly<{
    delivery: ExecutionRunPendingInputDelivery;
    /**
     * This Run's own admitted-turn witness while its turn is in flight.
     *
     * It is `null` between turns, so a tool call can never borrow authority from
     * a turn that already settled or from the parent Session's concurrent turn.
     */
    readActiveTurnAdmissionWitness: () => AgentInvocationTurnAdmissionWitness | null;
    dispose: () => void;
}>;

export type RetainedExecutionRunInputDeliveryOptions = Readonly<{
    runId: string;
    runs: Map<string, ExecutionRunState>;
    agentId?: string;
    controller: ExecutionRunBackendController;
    onInputTurnUpdated?: () => void;
    onTurnComplete?: (turn: Readonly<{ turnId: string; inputIds?: readonly string[]; rawText: string; finishedAtMs: number;
        resultContract?: ExecutionRunBackendController['turnResultContract'] }>) => Promise<void>;
    onTurnFailed?: (turn: Readonly<{ turnId: string; inputIds?: readonly string[]; rawText: string; finishedAtMs: number;
        failure: Extract<ExecutionRunHostRuntimeEvent, { kind: 'turn-failed' }> }>) => Promise<void>;
    onTurnCancelled?: (event: Extract<ExecutionRunHostRuntimeEvent, { kind: 'turn-cancelled' }>) => Promise<void>;
    sessionRunContext?: SessionRunPromptContextV1;
    readInitialProfileContext?: () => string;
    /** The input the Run starts with: the task as the Agent reads it, and the form only this input's turn answers in. */
    firstInput?: Readonly<{ localId: string; render: (text: string) => string; resultContract?: ExecutionRunResultContractV1 }>;
    /**
     * The incumbent connected-service generation check. It runs immediately before
     * every provider effect; canonical Session admission does not authorize the
     * use of stale credentials.
     */
    authorizeProviderEffect: () => Promise<Readonly<{ ok: boolean; errorCode?: string; error?: string }>>;
    /** Capture the profile's publication basis before this exact input can have a provider effect. */
    beforeProviderInput?: (localId: string) => Promise<void>;
    /** Let a bounded profile settle the incumbent answer and preserve the shape of the next answer. */
    prepareNextBoundedTurn?: PrepareBoundedExecutionRunInput;
    /** Install exact input custody only once this delivery can actually affect the native runtime. */
    beforeNativeInputDispatch?: (localId: string, steer: boolean) => void;
    structuredInputContext?: Omit<
        Parameters<typeof resolveStructuredInputProviderDispatchContext>[0],
        'structuredInput' | 'sessionMedia' | 'composerAttachments'
    > & Readonly<{
        composerAttachments?: Omit<
            NonNullable<Parameters<typeof resolveStructuredInputProviderDispatchContext>[0]['composerAttachments']>,
            'localId'
        >;
    }>;
}>;

/**
 * The outside source of work the host itself goes on with: this Run's, or that of the child Run whose report it hands
 * over. The host knows its own input by id; an input only names its producer. Anybody else's input is new work.
 */
function readContinuedWorkSource({ controller, runId, runs }: RetainedExecutionRunInputDeliveryOptions, localId: string) {
    const reporting = [...runs.values()].find(run => run.parentRunId === runId && run.terminalOccurrenceId
        && deriveExecutionRunWorkerUpdateLocalId(run.terminalOccurrenceId) === localId);
    if (!reporting && localId !== controller.pendingHostInput && localId !== controller.initialHostInput) return undefined;
    return reporting?.launch?.workPermissionAuthority?.sourceAuthority ?? runs.get(runId)?.launch?.workPermissionAuthority?.sourceAuthority;
}

/** Observe the turn lifecycle independently of the transport that delivers input. */
export function observeRetainedExecutionRunTurns(options: Pick<RetainedExecutionRunInputDeliveryOptions,
    'controller' | 'runId' | 'agentId' | 'onInputTurnUpdated' | 'onTurnComplete' | 'onTurnFailed' | 'onTurnCancelled'
    | 'prepareNextBoundedTurn'> & Readonly<{
    autonomousOnly?: true;
    takeResultContract?: () => ExecutionRunResultContractV1 | undefined;
    readInterruptedTurnId?: () => string | null;
}>) {
    const { controller, runId } = options;
    let activeTurnId: string | null = null;
    const beginTurn = (turnId: string) => {
        if (activeTurnId === turnId) return;
        controller.initialInputPending = false;
        activeTurnId = turnId;
        // A bounded command can be admitted before the Agent emits its first event.
        if (options.prepareNextBoundedTurn && controller.turnInFlight) return;
        beginExecutionRunTurn(controller, options.takeResultContract?.());
    };
    /** Reads the finished turn's answer in the form that was asked for; until then the turn counts as working. */
    const settleTurnResult = (turnId: string, rawText: string, resultContract: ExecutionRunBackendController['turnResultContract']) => {
        if (controller.lastInputTurn?.turnId !== turnId || !controller.lastInputTurn.awaitsResult) return;
        const { awaitsResult: _awaitsResult, ...turn } = controller.lastInputTurn;
        const answered = readExecutionRunTurnResult(rawText.trim(), resultContract);
        controller.lastInputTurn = { ...turn, ...(answered.error ? { state: 'failed' as const } : {}), ...answered };
    };
    const unsubscribeRuntimeEvents = controller.backend.subscribeRuntimeEvents?.((event) => {
        if (controller.cancelled || controller.delegatedTurn) return;
        if (options.autonomousOnly) {
            if (event.kind === 'turn-start') {
                if (event.startedBy !== 'provider') return;
                if ('waitForPreviousPublication' in event && event.waitForPreviousPublication) {
                    event.waitForPreviousPublication((async () => {
                        if (!controller.directTurnCompletion) await controller.directTurnAdmission?.settled;
                        await controller.directTurnCompletion?.settled;
                        await controller.pendingHostBarrier;
                        if (!controller.cancelled) {
                            beginTurn(event.turnId);
                            options.onInputTurnUpdated?.();
                        }
                    })());
                    return;
                }
            } else if (event.kind !== 'turn-complete' && event.kind !== 'turn-failed' && event.kind !== 'turn-cancelled') return;
            else if (activeTurnId !== event.turnId) return;
        }
        if (event.kind === 'input-accepted') {
            if (controller.pendingHostInput && event.inputIds.includes(controller.pendingHostInput)) {
                controller.pendingHostInput = undefined;
            }
            projectExecutionRunWorkflowInputAcceptance(controller, runId, event);
            const previous = controller.currentInputTurn;
            const accepted = 'hostPromptInputId' in event
                ? event.inputIds.filter(inputId => inputId !== event.hostPromptInputId)
                : event.inputIds;
            const inputIds = previous?.turnId === event.delivery.turnId
                ? [...new Set([...previous.inputIds, ...accepted])]
                : [...accepted];
            if (inputIds.length > 0) {
                controller.currentInputTurn = {
                    turnId: event.delivery.turnId,
                    inputIds: [inputIds[0]!, ...inputIds.slice(1)],
                    state: 'active',
                };
            }
            beginTurn(event.delivery.turnId);
            options.onInputTurnUpdated?.();
        } else if (event.kind === 'turn-start') {
            projectExecutionRunWorkflowTurnStart(controller, runId, event);
            beginTurn(event.turnId);
            options.onInputTurnUpdated?.();
        } else if (event.kind === 'turn-complete' || event.kind === 'turn-failed' || event.kind === 'turn-cancelled') {
            const acceptedInput = controller.currentInputTurn?.turnId === event.turnId ? controller.currentInputTurn : undefined;
            // Earlier model deltas can still be queued behind input acceptance on this barrier.
            if (event.kind === 'turn-complete' && activeTurnId === event.turnId && options.onTurnComplete) {
                const completed = { turnId: event.turnId, finishedAtMs: event.emittedAtMs,
                    inputIds: acceptedInput?.inputIds, resultContract: controller.turnResultContract };
                const publication = appendExecutionRunControllerHostBarrier(
                    controller, async () => {
                        const rawText = controller.buffer;
                        try {
                            await options.onTurnComplete!({ ...completed, rawText });
                        } finally {
                            settleTurnResult(completed.turnId, rawText, completed.resultContract);
                        }
                    }, options.onInputTurnUpdated,
                );
                controller.pendingHostBarrier = publication;
                if (acceptedInput) controller.hostCompletionPublication = { turnId: event.turnId, publication };
            }
            if (event.kind === 'turn-failed' && activeTurnId === event.turnId && options.onTurnFailed) {
                const failed = { turnId: event.turnId, finishedAtMs: event.emittedAtMs,
                    inputIds: controller.currentInputTurn?.turnId === event.turnId ? controller.currentInputTurn.inputIds : undefined,
                    failure: event };
                controller.pendingHostBarrier = appendExecutionRunControllerHostBarrier(
                    controller, () => options.onTurnFailed!({ ...failed, rawText: controller.buffer }), options.onInputTurnUpdated,
                );
            }
            if (event.kind === 'turn-cancelled' && acceptedInput && options.onTurnCancelled) {
                const cancelled = nameTurnStoppedByPerson(event, event.turnId === options.readInterruptedTurnId?.()
                    || (controller.turnCancelEpoch === controller.turnEpoch
                        && (controller.turnCancelReason === 'cancel' || controller.turnCancelReason === 'steer')));
                controller.pendingHostBarrier = appendExecutionRunControllerHostBarrier(
                    controller, () => options.onTurnCancelled!(cancelled), options.onInputTurnUpdated,
                );
            }
            if (controller.currentInputTurn?.turnId === event.turnId) {
                controller.lastInputTurn = {
                    ...controller.currentInputTurn,
                    state: event.kind === 'turn-complete' ? 'completed' : event.kind === 'turn-failed' ? 'failed' : 'cancelled',
                    ...(event.kind === 'turn-complete' && activeTurnId === event.turnId && options.onTurnComplete
                        && controller.turnResultContract ? { awaitsResult: true as const } : {}),
                    ...(event.kind === 'turn-failed' ? { error: projectExecutionRunError(
                        createExecutionRunDiagnosticError(event.diagnostic, event.emittedAtMs, options.agentId), { runId },
                    ) } : {}),
                };
                controller.currentInputTurn = undefined;
            }
            if (activeTurnId === event.turnId) {
                activeTurnId = null;
                controller.turnInFlight = false;
            }
            if (controller.turnCancelReason === 'cancel') {
                controller.turnCancelReason = null;
                controller.turnCancelEpoch = null;
            }
            options.onInputTurnUpdated?.();
        }
    });
    return { readActiveTurnId: () => activeTurnId, dispose: () => unsubscribeRuntimeEvents?.() };
}

/** Provider usage and resume identity are written before the result is available to the next turn. */
export async function waitForPublishedExecutionRunTurn(controller: ExecutionRunBackendController): Promise<void> {
    try {
        if (controller.backend.waitForTurnCompletion) {
            await raceExecutionRunControllerFailure(controller, controller.backend.waitForTurnCompletion());
        }
    } catch (error) {
        await controller.pendingHostBarrier?.catch(() => {});
        throw error;
    }
    await controller.pendingHostBarrier;
    throwIfExecutionRunControllerFailed(controller);
}

/** A refused Stop prevents delivery. Once accepted, only that turn's result may be ignored. */
export async function stopExecutionRunTurnForReplacement(
    controller: ExecutionRunBackendController, runtimeId: string, turnId: string | null | undefined,
    completion?: Promise<void>,
): Promise<void> {
    await controller.backend.cancel(runtimeId);
    try {
        await (completion ?? waitForPublishedExecutionRunTurn(controller));
    } catch (error) {
        throwIfExecutionRunControllerFailed(controller);
        const failed = readRuntimeTurnFailureAlreadySurfacedEvent(error);
        const incumbent = controller.currentInputTurn;
        if (failed && failed.turnId === turnId) {
            if (incumbent?.turnId === failed.turnId) {
                controller.lastInputTurn = { ...incumbent, state: 'failed', error: projectExecutionRunError(error, { runId: failed.sessionId }) };
                controller.currentInputTurn = undefined;
            }
        } else if (!readExecutionRunRefusedTool(error) && !(error instanceof ExecutionRunTurnCancelledError)) throw error;
    }
}

/**
 * Deliver one admitted input into the exact retained Agent Session runtime.
 *
 * The provider action is chosen from the canonical pending vocabulary the server
 * already resolved for this target, combined with this Run's own turn activity —
 * never the parent Session's. A refusal is reported only when it happened before
 * any provider effect; anything else stays outcome-unknown so the durable row
 * remains `delivering` for the incumbent reconciliation owner.
 */
export function createRetainedExecutionRunInputDelivery(
    options: RetainedExecutionRunInputDeliveryOptions,
): RetainedExecutionRunInputDelivery {
    const { controller, runId } = options;
    /** Asked for with the input handed to the Agent last, until its turn starts. */
    let nextResultContract: ExecutionRunResultContractV1 | undefined;
    /** The turn a "Stop and send" message ends here. */
    let interruptedTurnId: string | null = null;
    /** Messages whose refused steer lets them wait instead of settling them. */
    const heldInputIds = new Set<string>();
    const turnObservation = observeRetainedExecutionRunTurns({
        ...options,
        takeResultContract: () => {
            const contract = nextResultContract;
            nextResultContract = undefined;
            return contract;
        },
        readInterruptedTurnId: () => interruptedTurnId,
    });
    // This delivery instance belongs to one provider occurrence. Explicit
    // pre-effect refusal retains its initial context; unknown custody does not
    // authorize replay, and a new occurrence gets a new delivery instance.
    let contextInitialized = false;
    let contextInputLocalId: string | null = null;

    const readProviderEffectRefusal = async (): Promise<Extract<ExecutionRunRuntimeDeliveryOutcome, { status: 'rejected_before_effect' }> | null> => {
        const authorized = controller.delegatedTurn
            ? { ok: false, errorCode: 'execution_run_busy', error: 'Run is busy' }
            : await options.authorizeProviderEffect();
        const delegated = Boolean(controller.delegatedTurn);
        return authorized.ok && !delegated ? null : {
            status: 'rejected_before_effect',
            reason: 'provider_unavailable_before_acceptance',
            diagnostic: {
                code: delegated ? 'execution_run_busy' : authorized.errorCode ?? 'execution_run_provider_effect_unauthorized',
                message: authorized.error ?? `Execution run '${runId}' may not produce a provider effect.`,
                severity: 'error',
            },
            retryable: true,
        };
    };

    const deliver = async (
        input: ExecutionRunAdmittedPendingInputV1,
    ): Promise<ExecutionRunRuntimeDeliveryOutcome> => {
        const localId = typeof input.localId === 'string' ? input.localId.trim() : '';
        const runtimeId = controller.runtimeId;
        if (!runtimeId) {
            return {
                status: 'rejected_before_effect',
                reason: 'provider_unavailable_before_acceptance',
                diagnostic: {
                    code: 'execution_run_not_provisioned',
                    message: `Execution run '${runId}' has no provisioned runtime.`,
                    severity: 'error',
                },
                retryable: true,
            };
        }

        const providerAction = input.pendingProviderAction;
        const wantsSteer = providerAction === 'steer';
        /** Added to the working turn if possible; the Home lets it wait for a turn of its own when the Agent refuses it. */
        const waitsWhenRefused = isConditionalPendingSteerClaim({ requestedAction: input.pendingRequestedAction, providerAction });
        const waitForOwnTurn = (diagnostic: PluginDiagnosticData): ExecutionRunRuntimeDeliveryOutcome => ({
            status: 'rejected_before_effect', reason: 'conditional_steer_unavailable', diagnostic, retryable: true,
        });
        if (wantsSteer && typeof controller.backend.steerInput !== 'function') {
            // Declared steer support is the authority; a missing method is never
            // silently downgraded to cancel-and-send.
            const diagnostic = {
                code: 'execution_run_steer_unsupported',
                message: `Execution run '${runId}' does not support steering.`,
                severity: 'error',
            } as const;
            return waitsWhenRefused ? waitForOwnTurn(diagnostic)
                : { status: 'rejected_before_effect', reason: 'steering_unavailable', diagnostic, retryable: false };
        }

        const admittedStructuredInput = readAdmittedHappierStructuredInputV1FromMeta(input.meta);
        const structuredInput = admittedStructuredInput.status === 'admitted'
            ? admittedStructuredInput.structuredInput
            : readHappierStructuredInputV1FromMeta(input.meta);
        const media = structuredInput
            ? readAdmittedSessionMediaInputForDispatchV1({ meta: input.meta, structuredInput })
            : { status: 'absent' as const };
        if (admittedStructuredInput.status === 'invalid' || media.status === 'invalid') {
            return {
                status: 'rejected_before_effect',
                reason: 'provider_rejected_before_acceptance',
                diagnostic: { code: 'session_structured_input_invalid', severity: 'error' },
                retryable: false,
            };
        }
        let resolved: Awaited<ReturnType<typeof resolveStructuredInputProviderDispatchContext>>;
        try {
            const {
                composerAttachments,
                ...structuredInputContext
            } = options.structuredInputContext ?? {};
            resolved = await resolveStructuredInputProviderDispatchContext({
                ...structuredInputContext,
                ...(composerAttachments
                    ? {
                        composerAttachments: {
                            ...composerAttachments,
                            localId,
                        },
                    }
                    : {}),
                structuredInput,
                attachments: readSessionAttachmentDescriptorsV1(input.meta),
                ...(media.status === 'admitted' ? { sessionMedia: media.media } : {}),
            });
        } catch {
            return {
                status: 'rejected_before_effect',
                reason: 'provider_unavailable_before_acceptance',
                diagnostic: { code: 'session_structured_input_resolution_unavailable', severity: 'error' },
                retryable: true,
            };
        }
        try {
            if (options.beforeProviderInput) await options.beforeProviderInput(localId);
        } catch {
            return {
                status: 'rejected_before_effect',
                reason: 'provider_unavailable_before_acceptance',
                diagnostic: { code: 'execution_run_input_preparation_unavailable', severity: 'error' },
                retryable: true,
            };
        }

        // Preparation can await disk. Do not send through a cancelled or
        // replaced occurrence, then ask the provider authority once at effect.
        const readOccurrenceRefusal = (): ExecutionRunRuntimeDeliveryOutcome | null =>
            controller.cancelled || controller.runtimeId !== runtimeId ? {
                status: 'rejected_before_effect',
                reason: 'provider_unavailable_before_acceptance',
                diagnostic: { code: 'execution_run_not_provisioned', severity: 'error' },
                retryable: true,
            } : null;
        const occurrenceRefusal = readOccurrenceRefusal();
        if (occurrenceRefusal) return occurrenceRefusal;
        const refusal = await readProviderEffectRefusal();
        if (refusal) {
            // The Run can take up its changed accounts only between two turns.
            return waitsWhenRefused && refusal.diagnostic.code === EXECUTION_RUN_ACCOUNTS_CHANGED ? waitForOwnTurn(refusal.diagnostic) : refusal;
        }

        const provenance = resolveSessionInputPromptProvenanceV1(input.meta);
        const authority = readSessionInputAuthority(input.meta, 'stored');
        const admittedAuthority = readSessionInputCausalPermissionAuthorityV1(input.meta, 'stored');
        const causalPermissionAuthority = admittedAuthority && withWorkSource(admittedAuthority, readContinuedWorkSource(options, localId));
        const senderLimits = input.inputAdmissionReceipt?.callerInputConstraints;
        const returnedAnswer = authority?.v === 1 ? authority.returnedAnswer : undefined;
        const sessionRunContext = !contextInitialized ? options.sessionRunContext : undefined;
        const profileContext = !contextInitialized ? options.readInitialProfileContext?.() : undefined;
        const firstInput = options.firstInput?.localId === localId ? options.firstInput : undefined;
        const runtimeInput = {
            text: renderRetainedExecutionRunInputPrompt({
                inputProvenance: provenance,
                returnedAnswer,
                provenanceBlock: renderSessionInputContextBlockV1({ provenance, returnedAnswer }),
                ...resolved.promptContext,
                ...(sessionRunContext ? { sessionRunContext } : {}),
                ...(profileContext ? { profileContext } : {}),
                transformedUserText: firstInput?.render(input.content.text) ?? input.content.text,
            }),
            ...(resolved.structuredInput
                ? { structuredInput: normalizeStrictJsonValue(resolved.structuredInput) }
                : {}),
        };
        if (providerAction === 'interrupt_and_send') {
            try {
                interruptedTurnId = turnObservation.readActiveTurnId();
                await stopExecutionRunTurnForReplacement(controller, runtimeId, interruptedTurnId ?? controller.lastInputTurn?.turnId);
            } catch (cause) {
                interruptedTurnId = null;
                const refusal = readStopAndSendRefusal(cause);
                const error = projectExecutionRunError(cause, { runId });
                return {
                    status: 'rejected_before_effect',
                    reason: 'provider_rejected_before_acceptance',
                    diagnostic: refusal ?? {
                        code: error.code,
                        message: error.message,
                        severity: 'error',
                        ...(error.failureCause ? { details: { failureCause: error.failureCause } } : {}),
                    },
                    retryable: false,
                };
            }
            const interruptedOccurrenceRefusal = readOccurrenceRefusal();
            if (interruptedOccurrenceRefusal) return interruptedOccurrenceRefusal;
        }
        try {
            const meta = {
                localId,
                ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
                ...(senderLimits ? { senderLimits } : {}),
                ...(input.actionRequestAttributionV1 ? { actionRequestAttributionV1: input.actionRequestAttributionV1 } : {}),
                ...(firstInput?.resultContract ? { resultContract: firstInput.resultContract } : {}),
            };
            if (sessionRunContext || profileContext) {
                contextInitialized = true;
                contextInputLocalId = localId;
            }
            const prepared = options.prepareNextBoundedTurn && !wantsSteer
                ? await options.prepareNextBoundedTurn(runtimeInput, providerAction === 'interrupt_and_send') : runtimeInput;
            const preparedOccurrenceRefusal = readOccurrenceRefusal();
            if (preparedOccurrenceRefusal) return preparedOccurrenceRefusal;
            const turnEpoch = controller.turnEpoch;
            options.beforeNativeInputDispatch?.(localId, wantsSteer);
            if (!wantsSteer) nextResultContract = firstInput?.resultContract;
            // The Agent also reports its refusal as an event, which would settle the message as refused for good.
            if (waitsWhenRefused) heldInputIds.add(localId);
            const outcome = await dispatchExecutionRunInput({
                runs: options.runs, runId, backend: controller.backend, runtimeId,
                operation: wantsSteer ? 'steerInput' : 'deliverInput', input: prepared, context: meta,
            }).finally(() => heldInputIds.delete(localId));
            if (!wantsSteer && options.prepareNextBoundedTurn && outcome.status === 'admitted' && controller.turnEpoch === turnEpoch && !readOccurrenceRefusal()) {
                // This is a working turn, even before the separate durable acceptance event anchors its output.
                beginExecutionRunTurn(controller);
                options.onInputTurnUpdated?.();
            }
            if (contextInputLocalId === localId && (
                outcome.status === 'rejected' || outcome.status === 'unavailable' || outcome.status === 'unsupported'
            )) {
                contextInitialized = false;
                contextInputLocalId = null;
            }
            if (waitsWhenRefused && (outcome.status === 'rejected' || outcome.status === 'unavailable' || outcome.status === 'unsupported')) {
                return waitForOwnTurn(outcome.diagnostic);
            }
            return outcome;
        } catch (error) {
            // The provider may already have consumed the input, so this is never a
            // refusal. The row stays `delivering` until the canonical owner classifies it.
            return {
                status: 'outcome_unknown',
                issue: error instanceof Error ? error.message : String(error),
            };
        }
    };

    return Object.freeze({
        delivery: Object.freeze({
            deliver,
            subscribeProviderInputOutcomes: (handler: (outcome: SessionProviderInputOutcome) => void) => controller.backend.subscribeProviderInputOutcomes?.((outcome) => {
                if (outcome.kind === 'rejected_before_effect' && heldInputIds.has(outcome.localId)) return;
                if (
                    outcome.localId === contextInputLocalId
                    && isSessionProviderInputOutcomeTerminal(outcome)
                ) {
                    if (outcome.kind === 'rejected_before_effect') contextInitialized = false;
                    contextInputLocalId = null;
                }
                handler(outcome);
            }) ?? (() => {}),
        }),
        readActiveTurnAdmissionWitness: () => controller.backend.readActiveTurnAdmissionWitness?.() ?? null,
        dispose: turnObservation.dispose,
    });
}
