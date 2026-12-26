import { resolveEnvironmentDatabaseSurfaceActionTarget, type EnvironmentDatabaseSurfaceTarget } from './environmentDatabaseSurfaceCarrier';
import { invokePluginUiActionBinding } from '@happier-dev/cli-common/plugins/ui';
import { mergeAbortSignals } from '@happier-dev/plugin-sdk/async';
import type { PluginUiActionBinding } from '@happier-dev/plugin-sdk/ui';
import {
    PluginUiActionControlRequestV1Schema,
    PluginUiActionControlExecutionV1Schema,
    type PluginUiActionControlEventV1,
    type PluginUiActionControlPresentationV1,
    type PluginUiActionControlPreparationV1,
    type PluginUiActionControlExecutionV1,
    type PluginUiMountedActionReferenceV1,
} from '@happier-dev/protocol/plugins/ui';
import { readForeignPageRefusalV1 } from '@happier-dev/protocol/actions/executor/foreignPageRefusal';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { getActionSpec, PluginInvocableActionIdSchema } from '@happier-dev/protocol/actions/actionSpecs';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isDatabaseActionIdV1, TELEMETRY_EXCEPTION_ISSUE_TRANSITION_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { databaseActionMetadata } from '@happier-dev/protocol/actions/databaseActionMetadata';
import { projectDeploymentReadAdmissionV1, readDeploymentTelemetryEnvironmentAddressV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { getPluginMachineExecutionOriginRef } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import { buildQualifiedPluginContributionKey, type PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import { formatQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { normalizePluginUiMountedContributedActionReferenceV1, type PluginUiJsonValueV1 } from '@happier-dev/protocol/plugins/ui';
import { projectNativeJsonValueForTransport, sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { createPluginSurfaceHostApiError, type PluginSurfaceHostApiMethodHandler } from './createPluginSurfaceHostApi';
import type { PluginSurfaceContributedActionDescriptorResolver, PluginSurfaceHostActionBinding } from './pluginSurfaceActionDispatch';
import { randomUUID } from '@/platform/randomUUID';
import { t } from '@/text';
import { readPluginUiContributionOrigin } from '@/sync/domains/plugins/ui/projectionOrigins';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { observeActionOperationByRequestId } from '@/sync/domains/actionOperations/observeActionOperationByRequestId';
import { isActionOperationTerminal } from '@/sync/domains/actionOperations/actionOperationStore';
import { readEnvironmentTelemetryActionCarrier } from '@/sync/ops/machinePluginActionRequest';

export type MountedPluginActionControl = Readonly<{
    id: string;
    contributedPluginId?: string;
    /** The contributed Action's qualified id, so the host can bind its keyboard command to this control. */
    contributedActionId?: string;
    presentation: PluginUiActionControlPresentationV1;
    busy: boolean;
}>;

/**
 * Same-realm carrier correlation: the author's control object names the registered subscription, so
 * the host can draw its button where the author declared it. A placement grants nothing; only the
 * host button's physical press reaches `press`.
 */
const actionControlPlacements = new WeakMap<object, string>();

/** Recorded by the same-realm carrier when it returns a bound control to the author tree. */
export function recordPluginActionControlPlacement(control: object, subscriptionId: string): void {
    actionControlPlacements.set(control, subscriptionId);
}

export function readPluginActionControlPlacement(control: object): string | undefined {
    return actionControlPlacements.get(control);
}

/** Host-private presentation and gesture entry. Neither is part of the author Host API. */
export type PluginSurfaceActionControls = Readonly<{
    projectionScope?: ServerAccountScope;
    getSnapshot(): readonly MountedPluginActionControl[];
    /** The controls no author-tree placement draws: the mount's slot for framed carriers. */
    getSlotSnapshot(): readonly MountedPluginActionControl[];
    /** Draw a control at its declaration instead of the mount's slot, until the returned release. */
    placeInline(id: string): () => void;
    subscribe(listener: () => void): () => void;
    press(id: string, reviewedInput?: PluginUiJsonValueV1): Promise<void>;
    /** Private entry used only by host-created inline controls. */
    commit<Value>(binding: PluginUiActionBinding<Value>, value: Value, options?: Readonly<{ signal?: AbortSignal }>): Promise<unknown>;
    invalidatePreparations(): void;
    handleRequest: PluginSurfaceHostApiMethodHandler;
    dispose(): void;
}>;

function resolveMountedControlAction(pluginId: string, action: PluginUiMountedActionReferenceV1) {
    const hostId = typeof action === 'string' ? PluginInvocableActionIdSchema.safeParse(action) : null;
    const contributed = hostId?.success ? null : normalizePluginUiMountedContributedActionReferenceV1({
        callerPluginId: pluginId, action,
    });
    const environmentDatabaseCandidate = contributed !== null && isDatabaseActionIdV1(formatQualifiedPluginActionId(contributed));
    return { hostId, contributed, environmentDatabaseCandidate };
}

type Binding = {
    action: ReturnType<typeof resolveMountedControlAction>;
    view: MountedPluginActionControl;
    publish(event: PluginUiActionControlEventV1): void;
    abort: AbortController;
    pending?: {
        requestId: string;
        isCurrent(): boolean;
        resolve(preparation: PluginUiActionControlPreparationV1 | null, signal?: AbortSignal): Promise<PluginUiActionControlExecutionV1 | null>;
    };
};

async function acquireForeignControlMachine(scope: ServerAccountScope, action: PluginContributionIdentityV1, signal: AbortSignal) {
    const [{ readPluginAccountAvailability }, { readCurrentAppShellPluginUiExecutionOriginCandidates },
        { resolveFreshPluginMachineExecutionOrigin }, { readCurrentPluginMachineExecutionTargetPreference }] = await Promise.all([
        import('@/sync/domains/plugins/availability/projection'),
        import('@/components/appShell/plugins/committedPluginUiProjection'),
        import('@/sync/domains/machines/administration/usePluginExecutionOriginSelection'),
        import('@/sync/domains/machines/administration/selectionPreferences'),
    ]);
    const reader = readPluginAccountAvailability(scope);
    const admission = await reader.ensureCurrentAccountExecution(action.pluginId);
    if (signal.aborted || admission.kind !== 'available' || !admission.manifest.contributes.actions?.some(
        declaration => declaration.id === action.localId && declaration.execution.target === 'daemon')) return null;
    const selected = resolveFreshPluginMachineExecutionOrigin({ pluginId: action.pluginId, origin: null,
        storedTarget: readCurrentPluginMachineExecutionTargetPreference(action.pluginId),
        reader, classifyRelease: reader.classifyRelease,
        ...readCurrentAppShellPluginUiExecutionOriginCandidates(action.pluginId, { scope, declarationsOnly: true }) });
    return selected && { machineId: getPluginMachineExecutionOriginRef(selected.origin).machineId,
        occurrenceId: selected.source?.occurrenceId };
}

/**
 * One mounted presentation owner. Author requests can bind, update, or answer a
 * preparation; only the private physical control can create a pending gesture.
 * The existing Account/mount lifetime and canonical Action executor own effect
 * admission. A subscription id and request id correlate replies, never authority.
 */
export function createPluginSurfaceActionControls(input: Readonly<{
    pluginId: string;
    surfaceId: string;
    hostAction: PluginSurfaceHostActionBinding;
    resolveContributedAction?: PluginSurfaceContributedActionDescriptorResolver;
    readMountedActionMachineId?(occurrenceId?: string): string | undefined;
    environmentDatabaseTarget?: EnvironmentDatabaseSurfaceTarget;
    projectionScope?: ServerAccountScope;
    accountLifetime?: ServerAccountScopeLifetime;
    signal: AbortSignal;
    isCurrent(): boolean;
    /** The dispatcher's own decision for this mount's page; every mount says it. */
    isPageFromOwnComputer(): boolean;
    /** Set while another person's computer supplies the page's code, which then reaches only that computer. */
    readForeignPage?(): ActionExecutorContext['foreignPage'];
    canManageActions?(): boolean;
    captureCurrentBinding(): () => boolean;
}>): PluginSurfaceActionControls {
    const controls = new Map<string, Binding>();
    const listeners = new Set<() => void>();
    const inline = new Map<string, number>();
    let snapshot: readonly MountedPluginActionControl[] = Object.freeze([]);
    let slotSnapshot: readonly MountedPluginActionControl[] = snapshot;
    let environmentSnapshot = snapshot;
    let environmentSlotSnapshot = snapshot;
    const readVisible = (all: typeof snapshot, environment: typeof snapshot) =>
        all.length === environment.length || input.canManageActions?.() !== false ? all : environment;
    const canPresent = (action: Binding['action']) => action.environmentDatabaseCandidate || input.canManageActions?.() !== false;
    let disposed = false;
    const current = () => !disposed && !input.signal.aborted && input.isCurrent();
    const publish = () => {
        snapshot = Object.freeze([...controls.values()].map(binding => binding.view));
        slotSnapshot = inline.size === 0 ? snapshot : Object.freeze(snapshot.filter(view => !inline.has(view.id)));
        environmentSnapshot = Object.freeze(snapshot.filter(view => controls.get(view.id)!.action.environmentDatabaseCandidate));
        environmentSlotSnapshot = inline.size === 0 ? environmentSnapshot
            : Object.freeze(environmentSnapshot.filter(view => !inline.has(view.id)));
        for (const listener of listeners) listener();
    };
    const placeInline = (id: string) => {
        inline.set(id, (inline.get(id) ?? 0) + 1);
        publish();
        let released = false;
        return () => {
            if (released) return;
            released = true;
            const count = (inline.get(id) ?? 1) - 1;
            if (count > 0) inline.set(id, count);
            else inline.delete(id);
            if (!disposed) publish();
        };
    };
    const release = (id: string, binding: Binding) => {
        if (controls.get(id) !== binding) return;
        controls.delete(id);
        binding.abort.abort();
        binding.pending?.resolve(null);
        binding.pending = undefined;
        publish();
    };
    const live = (id: string, binding: Binding) => current()
        && !binding.abort.signal.aborted && controls.get(id) === binding;
    const invalidatePreparation = (binding: Binding) => {
        const pending = binding.pending;
        if (!pending) return;
        binding.pending = undefined;
        pending.resolve(null);
        binding.publish({ kind: 'settled', requestId: pending.requestId,
            execution: { ok: false, errorCode: 'stale_surface', error: 'stale_surface' } });
    };
    const handleRequest: PluginSurfaceHostApiMethodHandler = (request, options) => {
        const parsed = PluginUiActionControlRequestV1Schema.safeParse(request.payload);
        if (!parsed.success) return createPluginSurfaceHostApiError('invalid_payload');
        if (!current() || options?.signal?.aborted) return createPluginSurfaceHostApiError('stale_surface');
        const payload = parsed.data;
        if (payload.kind === 'bind') {
            const subscription = options?.actionControlSubscription;
            if (!subscription || controls.has(payload.subscriptionId)) return createPluginSurfaceHostApiError('unavailable');
            const action = resolveMountedControlAction(input.pluginId, payload.action);
            if (!canPresent(action)) return createPluginSurfaceHostApiError('unavailable', ['host_api_method_unavailable:actionControl']);
            const binding: Binding = { action, publish: subscription.publish,
                abort: new AbortController(),
                view: Object.freeze({ id: payload.subscriptionId, presentation: payload.presentation, busy: false,
                    ...(action.contributed ? { contributedPluginId: action.contributed.pluginId,
                        contributedActionId: formatQualifiedPluginActionId(action.contributed) } : {}) }) };
            controls.set(payload.subscriptionId, binding);
            subscription.retain(() => release(payload.subscriptionId, binding));
            publish();
            return null;
        }
        const binding = controls.get(payload.subscriptionId);
        if (!binding || !live(payload.subscriptionId, binding)) return createPluginSurfaceHostApiError('stale_surface');
        if (payload.kind === 'update') {
            const previous = binding.view.presentation;
            if (previous.title !== payload.presentation.title || previous.accessibilityLabel !== payload.presentation.accessibilityLabel
                || previous.disabled !== payload.presentation.disabled
                || previous.variant !== payload.presentation.variant) {
                binding.view = Object.freeze({ ...binding.view, presentation: payload.presentation });
                publish();
            }
            return null;
        }
        const pending = binding.pending;
        if (!pending || pending.requestId !== payload.requestId) return createPluginSurfaceHostApiError('invalid_payload');
        if (!pending.isCurrent()) {
            invalidatePreparation(binding);
            return createPluginSurfaceHostApiError('stale_surface');
        }
        // Consume before resolving: a duplicate reply cannot be applied to this
        // invocation or a later physical press, even while execution is pending.
        binding.pending = undefined;
        return pending.resolve(payload.preparation, options?.signal).then(projectNativeJsonValueForTransport);
    };

    // The one person-admission path, shared by slot buttons and host inline editors.
    const execute = async ({ hostId, contributed }: Binding['action'], preparation: PluginUiActionControlPreparationV1,
        signal: AbortSignal, requestId: string, reviewedInput?: PluginUiJsonValueV1): Promise<PluginUiActionControlExecutionV1> => {
        let execution: PluginUiActionControlExecutionV1;
        if (!hostId?.success && !contributed) execution = { ok: false, errorCode: 'invalid_action', error: 'invalid_action' };
        else {
            const foreignContribution = contributed !== null && contributed.pluginId !== input.pluginId;
            const declaration = contributed ? input.resolveContributedAction?.(contributed) : null;
            let occurrenceId = declaration?.execution.target === 'daemon' ? declaration.occurrenceId : undefined;
            const hostContext = input.hostAction.context;
            const scope = input.projectionScope;
            // Targeted publications may omit the callee. The contributor's own
            // Account declaration and Administration selection can find its Machine.
            // The Action front door still admits the exact contributor and occurrence.
            let machineId: string | undefined;
            const carrierTarget = contributed && !foreignContribution
                ? resolveEnvironmentDatabaseSurfaceActionTarget(input.environmentDatabaseTarget, contributed, preparation.input, 'pressedControl')
                : undefined;
            const telemetryCarrier = contributed && !foreignContribution && input.accountLifetime
                ? readEnvironmentTelemetryActionCarrier(projectDeploymentReadAdmissionV1(ACTION_INVOKE_ACTION_ID_V1,
                    { action: contributed, input: preparation.input }), preparation.input)
                : undefined;
            // The Action's explicit Environment also owns placement when another
            // plugin presents its control, such as a source write in Triage.
            const issueTransition = contributed
                && formatQualifiedPluginActionId(contributed) === TELEMETRY_EXCEPTION_ISSUE_TRANSITION_ACTION_ID_V1
                ? readDeploymentTelemetryEnvironmentAddressV1(preparation.input) : undefined;
            const issueEnvironment = issueTransition?.success ? issueTransition.data
                : telemetryCarrier?.kind === 'issueOccurrences' ? telemetryCarrier : undefined;
            if (carrierTarget) {
                machineId = carrierTarget.machineId;
                occurrenceId = undefined;
            } else if (issueEnvironment && input.accountLifetime) {
                const { createDeploymentReadTransport } = await import('@/components/projects/deployments/deploymentReadTransport');
                const read = await createDeploymentReadTransport(input.accountLifetime).listEnvironmentHeaders(
                    { ...input.accountLifetime.scope, serverId: issueEnvironment.serverId },
                    { environmentIds: [issueEnvironment.environmentId] }, { signal });
                if (!read.ok) {
                    const { code, failureCause, requestId } = read.failure;
                    return { ok: false, errorCode: code, error: code, effectAttempted: false,
                        ...(requestId ? { requestId } : {}), ...(failureCause ? { failureCause } : {}) };
                }
                machineId = read.value.items[0]?.telemetryMachineId ?? undefined;
                if (!machineId) return { ok: false, errorCode: 'deployment_unavailable', error: 'deployment_unavailable', effectAttempted: false };
                // The selected Collector supplies the exact current write declaration.
                if (issueTransition?.success) occurrenceId = undefined;
            } else if (foreignContribution) {
                const origin = occurrenceId ? readPluginUiContributionOrigin(declaration) : null;
                if (origin && areServerProfileIdentifiersEquivalent(origin.serverId, hostContext?.serverId)) machineId = origin.machineId;
                if (!declaration && scope) {
                    const acquired = await acquireForeignControlMachine(scope, contributed, signal);
                    machineId = acquired?.machineId;
                    occurrenceId = acquired?.occurrenceId;
                }
            } else if (contributed && (!declaration || occurrenceId)) {
                machineId = input.readMountedActionMachineId?.(occurrenceId);
            }
            if (signal.aborted) return { ok: false, errorCode: 'aborted', error: 'aborted', effectAttempted: false };
            // The bound Database Workbench can reach the Environment controller before its Action catalog arrives.
            const qualifiedId = carrierTarget && contributed ? formatQualifiedPluginActionId(contributed) : undefined;
            const behavior = declaration ?? (qualifiedId && isDatabaseActionIdV1(qualifiedId) ? databaseActionMetadata[qualifiedId] : undefined);
            const cancellationTarget = scope && machineId && contributed && behavior && 'operation' in behavior && behavior.operation && 'cancellation' in behavior.operation && behavior.operation.cancellation === 'supported'
                ? { ...scope, machineId, actionId: buildQualifiedPluginContributionKey(contributed) }
                : null;
            let operationRequestId = requestId;
            // Stop is a request to the operation owner. Keep the admitted dispatch
            // connected so that its terminal result can settle the control.
            const context = { ...hostContext, signal: cancellationTarget ? input.signal : signal, actionRequestId: requestId,
                presentedActionControlRequestId: requestId,
                ...(cancellationTarget ? { onActionControlRequestReissued: (issuedRequestId: string) => {
                    operationRequestId = issuedRequestId;
                } } : {}),
                surface: 'ui' as const, authority: 'present_user' as const, actionCaller: { kind: 'host' as const },
                bypassApprovals: false,
                // Another plugin's Machine Action runs only on its own Machine. Its Account Action runs here
                // and reads through this mount's Machine, as this plugin's own Account Actions do.
                ...(foreignContribution ? { externalActionTarget: undefined,
                    ...(declaration?.execution.target === 'account' ? {} : { executionRunTargetMachineId: machineId }) } : {}),
                ...(machineId ? { externalActionTarget: { kind: 'machine' as const, machineId } } : {}) };
            const isReview = !foreignContribution && reviewedInput !== undefined && behavior && 'confirmation' in behavior && behavior.confirmation && 'mountedReview' in behavior.confirmation && behavior.confirmation.mountedReview === 'exact_input';
            if (isReview && !sameStrictJsonValue(reviewedInput, preparation.input)) {
                return { ok: false, errorCode: 'approval_stale', error: 'approval_stale', effectAttempted: false };
            }
            const actionId = hostId?.success ? hostId.data : ACTION_INVOKE_ACTION_ID_V1;
            const actionInput = hostId?.success ? preparation.input : { action: contributed!,
                ...(machineId && occurrenceId ? { expectedContributorOccurrenceId: occurrenceId } : {}),
                ...(preparation.input === undefined ? {} : { input: preparation.input }) };
            const foreignPage = input.readForeignPage?.();
            const foreignPageRefusal = foreignPage && readForeignPageRefusalV1(actionId, actionInput, { foreignPage,
                expectedContributedActionOccurrenceId: machineId === foreignPage.machineId ? occurrenceId : undefined });
            if (foreignPageRefusal) return { ok: false, errorCode: foreignPageRefusal.errorCode, details: foreignPageRefusal.details,
                effectAttempted: false, error: t('pluginRuntime.pageFromOtherComputer') };
            // The page wrote this button's words and chose what it does. On another person's computer the
            // press is not a yes to that, so the App shows the real Action first.
            const asksFirst = !isReview && !input.isPageFromOwnComputer()
                && (hostId?.success ? getActionSpec(hostId.data).safety : behavior?.dangerLevel) !== 'safe';
            const dispatch = isReview || asksFirst ? input.hostAction.execute.confirmed : input.hostAction.execute;
            const accountScope = input.accountLifetime?.scope;
            if (!dispatch || asksFirst && !accountScope) {
                return { ok: false, errorCode: 'action_interactive_review_required', error: 'action_interactive_review_required', effectAttempted: false };
            }
            if (asksFirst && accountScope) {
                const [{ captureLazyActionAccountContext }, { createActionConfirmationPresenter }] = await Promise.all([
                    import('@/sync/ops/actions/actionAccountContext'), import('@/sync/ops/actions/actionConfirmationPresenter')]);
                const account = await captureLazyActionAccountContext(accountScope.serverId, signal, undefined, accountScope);
                try {
                    if (!await createActionConfirmationPresenter(account)({ actionId, input: actionInput, context: { ...context, signal } })) {
                        return { ok: false, errorCode: 'approval_canceled', error: 'approval_canceled', effectAttempted: false };
                    }
                } finally { account.dispose(); }
                if (!input.isCurrent()) return { ok: false, errorCode: 'stale_surface', error: 'stale_surface', effectAttempted: false };
            }
            const stopObservation = new AbortController();
            const requestStop = () => {
                // A retired mount withdraws its observer. Only the authored Stop
                // on this still-mounted control requests cancellation of its run.
                if (!current() || !cancellationTarget) return;
                void observeActionOperationByRequestId({
                    serverId: cancellationTarget.serverId, accountId: cancellationTarget.accountId,
                    machineId: cancellationTarget.machineId, signal: stopObservation.signal,
                    ...(carrierTarget ? { requesterScopedLookup: true } : {}),
                    requestIdentity: { actionId: cancellationTarget.actionId, requestId: operationRequestId },
                    onUpdate: operation => {
                        stopObservation.abort();
                        if (isActionOperationTerminal(operation.state)) return;
                        void import('@/components/inbox/actionOperations/requestActionOperationStop').then(({ requestActionOperationStop }) =>
                            requestActionOperationStop({ serverId: cancellationTarget.serverId, snapshot: operation }, { confirmed: true }),
                        ).catch(error => {
                            void import('@/utils/errors/alertActionFailure').then(({ alertActionFailure }) => {
                                const failure = parseActionExecuteFailure(error);
                                alertActionFailure({ reason: failure?.error ?? String(error), code: failure?.errorCode ?? null, requestId });
                            });
                        });
                    },
                });
            };
            signal.addEventListener('abort', requestStop, { once: true });
            try {
                const result = await dispatch(actionId, actionInput, context);
                execution = PluginUiActionControlExecutionV1Schema.parse(projectNativeJsonValueForTransport(result));
            } finally {
                signal.removeEventListener('abort', requestStop);
                stopObservation.abort();
            }
        }
        return execution;
    };
    const commit = <Value>(binding: PluginUiActionBinding<Value>, value: Value,
        options?: Readonly<{ signal?: AbortSignal }>): Promise<unknown> => invokePluginUiActionBinding(binding, value, {
        signal: input.signal, preparationSignal: options?.signal,
        available: true, isCurrent: current,
        captureCurrentBinding: input.captureCurrentBinding,
        execute: async (reference, preparation, signal) => {
            // Multi-Action bindings choose a declared reference in prepare. Use the same
            // control availability here, then let Home decide on the prepared invocation.
            const action = resolveMountedControlAction(input.pluginId, reference);
            if (!canPresent(action)) return { ok: false, errorCode: 'stale_surface', error: 'stale_surface' };
            return execute(action, preparation, signal, randomUUID());
        },
    });
    const press = async (id: string, reviewedInput?: PluginUiJsonValueV1): Promise<void> => {
        const binding = controls.get(id);
        if (!binding || !live(id, binding) || binding.view.busy || binding.view.presentation.disabled
            || !canPresent(binding.action)) return;
        const requestId = randomUUID();
        // Optional Machine admission can change without replacing the mounted
        // Account control. Bind authority to this preparation, not its lifetime.
        const isCurrentBinding = input.captureCurrentBinding();
        binding.view = Object.freeze({ ...binding.view, busy: true });
        publish();
        let executionSignal = input.signal;
        let releaseExecutionSignal = () => {};
        let complete!: (execution: PluginUiActionControlExecutionV1 | null) => void;
        const completion = new Promise<PluginUiActionControlExecutionV1 | null>(resolve => { complete = resolve; });
        try {
            const reviewed = reviewedInput === undefined ? undefined : projectNativeJsonValueForTransport(reviewedInput);
            const preparation = await new Promise<PluginUiActionControlPreparationV1 | null>(resolve => {
                binding.pending = { requestId, isCurrent: isCurrentBinding, resolve: (preparation, signal) => {
                    const merged = mergeAbortSignals([input.signal, signal]);
                    executionSignal = merged.signal;
                    releaseExecutionSignal = merged.dispose;
                    resolve(preparation);
                    return completion;
                } };
                binding.publish({ kind: 'prepare', requestId });
            });
            if (!preparation || !live(id, binding)) return;
            if (!isCurrentBinding()) {
                binding.publish({ kind: 'settled', requestId,
                    execution: { ok: false, errorCode: 'stale_surface', error: 'stale_surface' } });
                return;
            }
            const execution = await execute(binding.action, preparation, executionSignal, requestId, reviewed);
            complete(execution);
            if (live(id, binding)) binding.publish({ kind: 'settled', requestId, execution });
        } catch (error) {
            // An exception after dispatch does not establish that no effect ran.
            // Preserve a typed producer code; an untyped lost receipt is unknown.
            const code = error && typeof error === 'object' ? Reflect.get(error, 'code') : undefined;
            const execution = PluginUiActionControlExecutionV1Schema.parse(parseActionExecuteFailure(error) ?? { ok: false,
                errorCode: typeof code === 'string' ? code : 'action_outcome_unknown',
                error: typeof code === 'string' ? code : 'action_outcome_unknown' });
            complete(execution);
            if (live(id, binding)) binding.publish({ kind: 'settled', requestId, execution });
        } finally {
            releaseExecutionSignal();
            complete(null);
            if (controls.get(id) === binding) {
                binding.pending = undefined;
                binding.view = Object.freeze({ ...binding.view, busy: false });
                publish();
            }
        }
    };
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        input.signal.removeEventListener('abort', dispose);
        for (const [id, binding] of controls) release(id, binding);
        listeners.clear();
    };
    input.signal.addEventListener('abort', dispose, { once: true });
    return Object.freeze({ projectionScope: input.projectionScope,
        getSnapshot: () => readVisible(snapshot, environmentSnapshot),
        getSlotSnapshot: () => readVisible(slotSnapshot, environmentSlotSnapshot), placeInline, subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }, handleRequest, press, commit, invalidatePreparations: () => {
        for (const binding of controls.values()) invalidatePreparation(binding);
    }, dispose });
}
