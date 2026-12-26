import * as z from 'zod/mini';
import { ActionApprovalRequestCreatedResultSchema, ActionOperationAcceptedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { MachineRebootResultV1Schema } from '@happier-dev/protocol/actions/specs/machine/reboot';
import { MACHINE_SERVICE_CONTROL_ACTION_ID } from '@happier-dev/protocol/local/services/actionIdsV1';
import { MachineReachabilityNativeFailureDetailsV1Schema } from '@happier-dev/protocol/machines/reachability/actionsV1';
import { MACHINE_REACHABILITY_ACTION_IDS_V1 } from '@happier-dev/protocol/machines/reachability/actionIdsV1';
import { MachineReachabilityConfigureFailureDetailsV1Schema, MachineReachabilityBusyFailureDetailsV1Schema } from '@happier-dev/protocol/machines/reachability/actionsV1';
import { ActionCurrentSessionScopeFailureDetailsV1Schema } from '@happier-dev/protocol/actions/executor/sessionListAccess';
import { FilesystemEffectFailureDetailsV1Schema } from '@happier-dev/protocol/machines/filesystemFailure';
import { readDeploymentArchiveRpcEffectV1 } from '@happier-dev/protocol/deployments/deploymentArchiveRpcV1';
import { WorkflowTargetUnavailableReasonV1Schema } from '@happier-dev/protocol/workflows/workflowTargetUnavailableReasonV1';
import { TargetedActionRpcRequestV1Schema, listActionSpecRpcRegistrations } from '@happier-dev/protocol/actions/actionRpcTransport';
import { SessionTeamCredentialBindingMutationRejectionV1Schema } from '@happier-dev/protocol/teams/credentials/sessionBindingRejectionV1';
import { readExecutionRunStartRunCreation, withExecutionRunStartFailureDetails } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { sanitizeSessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { readConnectedServiceUxDiagnosticFromError } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';
import type { ActionExecuteResult, ActionExecutorContext, ActionId } from '@happier-dev/protocol/actions';
import { ACTION_INVOKE_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { logger } from '@/ui/logger';
import type { ActionSpec, ActionSpecSurfaceBindings, ActionSurfaceBindingContext } from '@happier-dev/protocol/actions/actionSpecs';
import { SessionSpawnNewResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { SessionFollowSourceKeyPreparationResultV1Schema, SESSION_FOLLOW_SOURCE_KEY_PREPARATION_WAITING_ACTION_ERROR_V1, projectSessionFollowSourceKeyPreparationAfterSetV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowSourceKeyPreparationV1';
import { ProjectWorkerDependencyV1Schema } from '@happier-dev/protocol/workspaces/projectWorkerExecutionV1';
import { PROJECT_FINITE_ACTION_RPC_METHODS_V1 } from '@happier-dev/protocol/actions/projectActionFamily';
import { ActionOperationFailureV1Schema } from '@happier-dev/protocol/actions/operations/v1';
import { projectSessionHandoffFailureDetails } from '@happier-dev/protocol/actions/specs/session/lifecycle';
import { ManagedMachineActionIdV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { MANAGED_MACHINE_ACTION_IDS_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { SKILL_MACHINE_ACTION_OUTPUT_SCHEMAS_V1, type SkillMachineActionIdV1 } from '@happier-dev/protocol/prompts/library/skills/skillActionSchemasV1';

import {
    dispatchActionFromRpc,
    readRequesterAccountRpcActionExecutor,
    type RpcActionExecutor,
} from './_actionDispatchAdapter';
import type { RpcHandlerContext } from '@/api/rpc/types';
import { isSessionActionRpcMethodV1 } from '@happier-dev/protocol/socketRpc';
import { ACTION_SPEC_RPC_EXCEPTIONS } from './actionSpecRpcExceptions';
import {
    type ActionSpecRpcRegistrationScope,
    isActionSpecRpcSpecInScopes,
} from './actionSpecRpcRegistration';

export type ActionSpecRpcHandlerSpec = Readonly<{
    id: ActionId;
    operation?: unknown;
    sideEffectClass?: ActionSpec['sideEffectClass'];
    surfaces?: Readonly<{ rpc?: boolean }>;
    bindings?: Readonly<{ rpcMethod?: string | null; rpcMethodAliases?: readonly string[] }>;
    surfaceBindings?: ActionSpecSurfaceBindings;
}>;

export type ActionSpecRpcExceptionLike = Readonly<{
    method: string;
    actionId?: string;
    [metadataKey: string]: unknown;
}>;

export type ActionSpecRpcRegistrar = Readonly<{
    hasHandler?: (method: string) => boolean;
    registerHandler(
        method: string,
        handler: (input: unknown, context?: RpcHandlerContext) => Promise<unknown>,
    ): void;
}>;

type ActionFamilySelection<TActionId extends ActionId> = ActionId extends TActionId
    ? Readonly<{ actionIds?: readonly string[] }>
    : Readonly<{ actionIds: readonly TActionId[] }>;

type ActionSpecRpcHandlerParams<TActionId extends ActionId> = Readonly<{
    rpcHandlerManager: ActionSpecRpcRegistrar;
    actionExecutor?: RpcActionExecutor<NoInfer<TActionId>>;
    resolveActionExecutor?: (request: Readonly<{
        actionId: TActionId;
        method: string;
        isAlias: boolean;
        /** Original transport input, before a compatibility adapter maps it. */
        input: unknown;
        /** Genuine receiving transport custody, never reconstructed from Action context/input. */
        ingress?: RpcHandlerContext;
    }>) => RpcActionExecutor<NoInfer<TActionId>> | Promise<RpcActionExecutor<NoInfer<TActionId>>>;
    actionSpecs?: readonly ActionSpecRpcHandlerSpec[];
    exceptions?: readonly ActionSpecRpcExceptionLike[];
    methods?: readonly string[];
    scopes?: readonly ActionSpecRpcRegistrationScope[];
    /** Authority stamped by the host-owned RPC ingress; never inferred from surface. */
    /** Exact current daemon Machine, for request wrappers without a Machine admission and for `defaultMachineTarget`. */
    targetMachineId?: string;
    /** The Session whose host registers these handlers; that host is signed in as the Session's owner. */
    hostSessionId?: string;
    /** Machine-scoped handlers must not let an input Session selector choose a different ingress. */
    defaultMachineTarget?: true;
    observeExecution?: import('@/daemon/actionOperations/createHostActionOperationRuntime').HostActionOperationRuntime['observeExecution'];
    mapResponseForMethod?: (context: Readonly<{
        actionId: ActionId;
        method: string;
        isAlias: boolean;
        response: unknown;
    }>) => unknown | Promise<unknown>;
    mapRequestForMethod?: (context: Readonly<{
        actionId: ActionId;
        method: string;
        isAlias: boolean;
        input: unknown;
    }>) => Readonly<
        | { accepted: true; input: unknown; actionRequestId?: string }
        | { accepted: false; response: unknown }
    > | Promise<Readonly<
        | { accepted: true; input: unknown; actionRequestId?: string }
        | { accepted: false; response: unknown }
    >>;
}>;

export type RegisterActionSpecRpcHandlersParams<TActionId extends ActionId = ActionId> =
    ActionSpecRpcHandlerParams<TActionId> & ActionFamilySelection<TActionId>;

function normalizeOptionalString(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

function readObjectValue(input: unknown, key: string): unknown {
    if (!input || typeof input !== 'object') {
        return undefined;
    }
    return (input as Record<string, unknown>)[key];
}

export function readDefaultSessionIdFromRpcInput(input: unknown): string | undefined {
    return normalizeOptionalString(readObjectValue(input, 'parentSessionId'))
        ?? normalizeOptionalString(readObjectValue(input, 'sessionId'));
}

export function readServerIdFromRpcInput(input: unknown): string | undefined {
    return normalizeOptionalString(readObjectValue(input, 'serverId'));
}

export function unwrapActionResultForRpc(actionId: ActionId, result: ActionExecuteResult, receivingMachineId?: string): unknown {
    if (result.ok) {
        return result.result;
    }
    const runStartDetails = (actionId === 'execution.run.start'
        || ((actionId === 'execution.run.ensure_or_start' || actionId === 'execution.run.action')
            && readObjectValue(result.details, 'executionRunStart') !== undefined))
        ? withExecutionRunStartFailureDetails(
            result.details,
            readExecutionRunStartRunCreation(result.details),
        )
        : undefined;
    let details: unknown = projectSessionHandoffFailureDetails(actionId, result) ?? runStartDetails;
    if (actionId === 'execution.run.action') {
        const runtimeIssueV1 = sanitizeSessionRuntimeIssueV1(readObjectValue(result.details, 'runtimeIssueV1'));
        const uxDiagnostic = readConnectedServiceUxDiagnosticFromError(result);
        if (runtimeIssueV1 || uxDiagnostic) {
            details = { ...runStartDetails, ...(runtimeIssueV1 ? { runtimeIssueV1 } : {}), ...(uxDiagnostic ? { uxDiagnostic } : {}) };
        }
    }
    if (actionId === 'execution.run.send' || actionId === 'execution.run.ensure') {
        const refusal = SessionTeamCredentialBindingMutationRejectionV1Schema.safeParse({
            code: result.errorCode, reason: readObjectValue(result.details, 'reason') });
        if (refusal.success) details = { reason: refusal.data.reason };
    }
    if (result.errorCode === 'unsupported_action') {
        const scopeFailure = ActionCurrentSessionScopeFailureDetailsV1Schema.safeParse(result.details);
        if (scopeFailure.success) details = scopeFailure.data;
    }
    if (Object.hasOwn(SKILL_MACHINE_ACTION_OUTPUT_SCHEMAS_V1, actionId)) {
        const projected = SKILL_MACHINE_ACTION_OUTPUT_SCHEMAS_V1[actionId as SkillMachineActionIdV1].safeParse(result.details);
        details = projected.success ? projected.data : undefined;
    }
    if (Object.prototype.hasOwnProperty.call(PROJECT_FINITE_ACTION_RPC_METHODS_V1, actionId)) {
        const projected = ActionOperationFailureV1Schema.safeParse({ errorCode: result.errorCode, error: result.error, details: result.details });
        details = projected.success ? projected.data.details : undefined;
    }
    if (ManagedMachineActionIdV1Schema.safeParse(actionId).success) {
        const projected = ActionOperationFailureV1Schema.safeParse({ errorCode: result.errorCode, error: result.error, details: result.details });
        if (projected.success && projected.data.details && 'kind' in projected.data.details
            && projected.data.details.kind === 'machineSetup') details = projected.data.details;
    }
    if (result.errorCode === 'filesystem_identity_custody_unavailable' || result.errorCode === 'request_too_large') {
        const projected = FilesystemEffectFailureDetailsV1Schema.safeParse(result.details);
        details = projected.success ? projected.data : undefined;
    }
    if (actionId === MACHINE_SERVICE_CONTROL_ACTION_ID) {
        details = result.details;
    }
    if (actionId === 'machines.reboot') details = MachineRebootResultV1Schema.safeParse(result.details).data ?? details;
    const reachability = MACHINE_REACHABILITY_ACTION_IDS_V1.some(id => id === actionId);
    if (reachability) {
        const schema = actionId === 'machines.reachability.configure'
            ? result.errorCode === 'effect_in_progress'
                ? MachineReachabilityBusyFailureDetailsV1Schema : MachineReachabilityConfigureFailureDetailsV1Schema
            : MachineReachabilityNativeFailureDetailsV1Schema;
        const projected = schema.safeParse(result.details);
        if (projected.success) details = projected.data;
    }
    if (actionId === 'projects.worker.copy.retire') {
        const outcomeUnknown = readObjectValue(result.details, 'kind') === 'outcomeUnknown';
        if (result.errorCode === 'workspace_sync_relationship_in_use') {
            const dependencies = z.array(ProjectWorkerDependencyV1Schema).safeParse(readObjectValue(result.details, 'dependencies'));
            if (dependencies.success) details = { ...(outcomeUnknown ? { kind: 'outcomeUnknown' } : {}), dependencies: dependencies.data };
        }
        if (outcomeUnknown && details === undefined) details = { kind: 'outcomeUnknown' };
    }
    if (actionId === 'session.spawn_new'
        && result.errorCode === SESSION_FOLLOW_SOURCE_KEY_PREPARATION_WAITING_ACTION_ERROR_V1
        && readObjectValue(result.details, 'status') === 'waiting'
        && readObjectValue(result.details, 'edgeCommitted') === true) {
        const source = SessionSpawnNewResultV1Schema.safeParse(readObjectValue(result.details, 'source'));
        const preparation = SessionFollowSourceKeyPreparationResultV1Schema.safeParse({
            kind: 'waiting', reason: readObjectValue(result.details, 'reason'),
        });
        if (source.success && source.data.type === 'success' && preparation.success) {
            const projected = projectSessionFollowSourceKeyPreparationAfterSetV1({ source: source.data }, preparation.data);
            if ('ok' in projected) {
                return { ok: false, errorCode: result.errorCode, error: result.error,
                    ...(result.failureCause ? { failureCause: result.failureCause } : {}), details: projected.details };
            }
        }
    }
    // The executor owns this review; carry it unchanged to the originating UI presenter.
    if (result.errorCode === 'action_interactive_review_required') details = result.details;
    if (details === undefined && result.errorCode === 'target_unavailable'
        && readObjectValue(result.details, 'code') === result.errorCode) {
        const reason = WorkflowTargetUnavailableReasonV1Schema.safeParse(readObjectValue(result.details, 'reason'));
        if (reason.success) details = { code: result.errorCode, reason: reason.data,
            ...(receivingMachineId ? { machineId: receivingMachineId } : {}) };
    }
    return {
        ok: false,
        errorCode: result.errorCode,
        error: result.error,
        ...(result.failureCause ? { failureCause: result.failureCause } : {}),
        ...(typeof result.effectAttempted === 'boolean'
            ? { effectAttempted: result.effectAttempted } : {}),
        ...(details !== undefined ? { details } : {}),
    };
}

async function resolveActionExecutor<TActionId extends ActionId>(
    params: Pick<ActionSpecRpcHandlerParams<TActionId>, 'actionExecutor' | 'resolveActionExecutor'>,
    request: Parameters<NonNullable<ActionSpecRpcHandlerParams<TActionId>['resolveActionExecutor']>>[0],
): Promise<RpcActionExecutor<TActionId>> {
    const requester = readRequesterAccountRpcActionExecutor({ actionId: request.actionId,
        requesterApprovalDecision: request.ingress?.requesterApprovalDecision,
        callerInputAuthorization: request.ingress?.callerInputAuthorization,
        rpcSessionAuthorization: request.ingress?.authorization?.kind === 'session.write' ? request.ingress.authorization : undefined });
    if (requester) return requester;
    if (params.actionExecutor) {
        return params.actionExecutor;
    }
    if (params.resolveActionExecutor) {
        return await params.resolveActionExecutor(request);
    }
    throw new Error('action_spec_rpc_executor_required');
}

function buildIncludedSet(values: readonly string[] | undefined): ReadonlySet<string> | null {
    return values ? new Set(values.map((value) => value.trim()).filter(Boolean)) : null;
}

function isIncluded(value: string, included: ReadonlySet<string> | null): boolean {
    return !included || included.has(value);
}

function buildActionFamilySelection<TActionId extends ActionId>(selection: ActionFamilySelection<TActionId>) {
    const included = buildIncludedSet(selection.actionIds);
    // A missing/string-only filter can certify only the full canonical ActionId
    // union; a narrower executor must supply its actual typed family witness.
    return (value: ActionId): value is TActionId => isIncluded(value, included);
}

function buildActionExecutorContextHints(input: unknown): Pick<ActionExecutorContext, 'defaultSessionId' | 'serverId'> {
    const defaultSessionId = readDefaultSessionIdFromRpcInput(input);
    const serverId = readServerIdFromRpcInput(input);
    return {
        ...(defaultSessionId ? { defaultSessionId } : {}),
        ...(serverId ? { serverId } : {}),
    };
}

function collectExceptionMethods(exceptions: readonly ActionSpecRpcExceptionLike[] | undefined): ReadonlySet<string> {
    return new Set((exceptions ?? ACTION_SPEC_RPC_EXCEPTIONS).map((exception) => exception.method.trim()).filter(Boolean));
}

function collectRpcMethodsForSpec(spec: ActionSpecRpcHandlerSpec): readonly string[] {
    const primaryMethod = normalizeOptionalString(spec.bindings?.rpcMethod);
    const methods = [
        ...(primaryMethod ? [primaryMethod] : []),
        ...(spec.bindings?.rpcMethodAliases ?? []).map(normalizeOptionalString).filter((value): value is string => Boolean(value)),
    ];
    return [...new Set(methods)];
}

function transportFailure(
    actionId: ActionId,
    errorCode: 'invalid_action_transport_input' | 'invalid_action_transport_output',
): ActionExecuteResult {
    return {
        ok: false,
        errorCode,
        error: errorCode,
        ...(actionId === 'execution.run.start'
            ? {
                details: withExecutionRunStartFailureDetails(
                    undefined,
                    errorCode === 'invalid_action_transport_input'
                        ? 'noRunCreated'
                        : 'outcomeUnknown',
                ),
            }
            : {}),
    };
}

function buildRpcSurfaceBindingContext(
    actionId: ActionId,
    input: unknown,
    externalActionTarget?: ActionExecutorContext['externalActionTarget'],
    signal?: AbortSignal,
): ActionSurfaceBindingContext {
    const hints = buildActionExecutorContextHints(input);
    return {
        actionId,
        surface: 'rpc',
        caller: { kind: 'host' },
        ...hints,
        ...(externalActionTarget ? { externalActionTarget } : {}),
        ...(signal ? { signal } : {}),
    };
}

export function registerActionSpecRpcHandlers<TActionId extends ActionId = ActionId>(params: RegisterActionSpecRpcHandlersParams<NoInfer<TActionId>>): void {
    // Registration reads only the id → RPC-method index; a handler normalizes its
    // own spec on first call, so boot never builds the whole Action catalog.
    const actionSpecs: readonly ActionSpecRpcHandlerSpec[] = params.actionSpecs ?? listActionSpecRpcRegistrations();
    const isSelectedActionId = buildActionFamilySelection<TActionId>(params);
    const methods = buildIncludedSet(params.methods);
    const scopes = params.scopes ?? null;
    const exceptionMethods = collectExceptionMethods(params.exceptions);
    const registeredMethods = new Map<string, string>();
    const targetMachineId = normalizeOptionalString(params.targetMachineId);

    for (const declaration of actionSpecs) {
        if (declaration.surfaces?.rpc !== true) {
            continue;
        }
        const actionId = declaration.id;
        const rpcMethod = normalizeOptionalString(declaration.bindings?.rpcMethod);
        if (!actionId || !rpcMethod) {
            continue;
        }
        if (!isSelectedActionId(actionId) || !isIncluded(rpcMethod, methods)) {
            continue;
        }
        if (scopes && !isActionSpecRpcSpecInScopes(declaration, scopes)) {
            continue;
        }
        if (exceptionMethods.has(rpcMethod)) {
            continue;
        }

        const handleAction = async (
            input: unknown,
            context?: RpcHandlerContext,
            method: string = rpcMethod,
            isAlias: boolean = method !== rpcMethod,
        ) => {
            const spec = params.actionSpecs ? declaration
                : (await import('@happier-dev/protocol/actions/actionSpecs')).getActionSpec(actionId);
            const typedActionId = actionId;
            if (context?.machineAdmission
                && (typedActionId === 'session.spawn_new' || typedActionId === 'execution.run.start'
                    || typedActionId === 'workflow.run.start'
                    // An Account-placed plugin Action runs in the Account that executes it.
                    || typedActionId === ACTION_INVOKE_ACTION_ID_V1
                    // These reach every managed Machine of the Account they run as, not only this one.
                    || MANAGED_MACHINE_ACTION_IDS_V1.some(id => id === typedActionId))
                && !await (await import('@/daemon/lifecycle/requesterWorkAttribution')).canUseCustodianAccountForMachineRequest(context)
                && !(typedActionId !== 'session.spawn_new' && context.callerInputAuthorization?.requesterAccountExecutor
                    && await context.callerInputAuthorization.requesterAccountProjection?.isCurrent())
                // The Session's owner starts a Run in their own Session, whose host is signed in as that owner.
                // The Home's word for it is the whole proof there: a command isn't signed. The daemon is signed
                // in as the computer's owner, so it never counts for the daemon.
                && !(typedActionId === 'execution.run.start' && context.authorization?.kind === 'session.write'
                    && context.authorization.authority === 'sessionOwner'
                    && params.hostSessionId !== undefined && context.authorization.sessionId === params.hostSessionId)
                // A protected runner keeps its signed requester's verified root instead of
                // that Account's credentials. The Run start reconciles it with the admission.
                && !(typedActionId === 'execution.run.start' && (await import('@/daemon/agentIsolation/verifiedExternalActionRequester'))
                    .readRetainedVerifiedExternalActionRequester(context.callerInputAuthorization))
                // The admitted requester's own custody (e.g. a claimed Workflow Run)
                // never borrows the custodian Account for any of these starts.
                && !await (await import('@/daemon/sessionEncryption/requesterSessionCredentials'))
                    .isAdmittedRequesterSessionBootstrapCurrent(context)) {
                return unwrapActionResultForRpc(typedActionId, {
                    ok: false, errorCode: context.signal.aborted ? 'cancelled' : 'target_unavailable',
                    error: context.signal.aborted ? 'cancelled' : 'target_unavailable',
                });
            }
            // Older Homes drop unknown origin headers. Never reinterpret an
            // unstamped autonomous Session edit as local or human authority.
            if (isSessionActionRpcMethodV1(method) && !context?.sessionActionOrigin
                && !context?.callerInputAuthorization?.binding.workflowActionOrigin?.sessionAuthority
                && !context?.localActionContext && context?.callerAuthority !== 'present_user') {
                return { ok: false, errorCode: 'role_rpc_origin_unavailable', error: 'role_rpc_origin_unavailable' };
            }
            const mappedRequest = await params.mapRequestForMethod?.({
                actionId: typedActionId,
                method,
                isAlias,
                input,
            }) ?? { accepted: true as const, input, actionRequestId: undefined };
            if (!mappedRequest.accepted) {
                return mappedRequest.response;
            }
            let externalActionTarget: ActionExecutorContext['externalActionTarget'] = params.defaultMachineTarget && targetMachineId
                ? { kind: 'machine', machineId: targetMachineId } : undefined;
            let envelopeDefaultSessionId: string | undefined;
            let transportPluginCaller: Parameters<typeof dispatchActionFromRpc>[0]['transportPluginCaller'];
            let transportInput = mappedRequest.input;
            if (readObjectValue(mappedRequest.input, 'kind') === 'targeted_action_rpc') {
                const envelope = TargetedActionRpcRequestV1Schema.safeParse(mappedRequest.input);
                if (!envelope.success) {
                    return unwrapActionResultForRpc(
                        typedActionId,
                        transportFailure(typedActionId, 'invalid_action_transport_input'),
                    );
                }
                const target = envelope.data.target;
                if (target.kind === 'session') {
                    // Home's sessionOwner admission excludes other Accounts.
                    // The stamp preserves trusted installed-code attribution;
                    // it is not a separate plugin credential or sandbox.
                    if (context?.authorization?.kind !== 'session.write'
                        || context.authorization.sessionId !== target.sessionId
                        || !envelope.data.pluginCaller
                        || !(await import('@happier-dev/protocol/actions/actionSpecs')).isPluginProvenanceOnlyActionId(typedActionId)
                        || (envelope.data.defaultSessionId !== undefined
                            && envelope.data.defaultSessionId !== target.sessionId)) {
                        return unwrapActionResultForRpc(typedActionId, transportFailure(typedActionId, 'invalid_action_transport_input'));
                    }
                    transportPluginCaller = { kind: 'plugin', ...envelope.data.pluginCaller };
                    envelopeDefaultSessionId = target.sessionId;
                } else if (target.kind !== 'machine'
                    // Home's admission names the receiving Machine for a family registered without it.
                    || target.machineId !== (targetMachineId ?? context?.machineAdmission?.machineId)) {
                    return unwrapActionResultForRpc(typedActionId, transportFailure(typedActionId, 'invalid_action_transport_input'));
                } else {
                    envelopeDefaultSessionId = envelope.data.defaultSessionId;
                }
                transportInput = envelope.data.input;
                externalActionTarget = target;
            }
            const rpcBinding = spec.surfaceBindings?.rpc;
            let semanticInput = transportInput;
            if (rpcBinding) {
                const parsedTransportInput = rpcBinding.inputSchema.safeParse(transportInput);
                if (!parsedTransportInput.success) {
                    return unwrapActionResultForRpc(typedActionId, transportFailure(typedActionId, 'invalid_action_transport_input'));
                }
                try {
                    semanticInput = await rpcBinding.decodeInput(
                        parsedTransportInput.data,
                        buildRpcSurfaceBindingContext(
                            typedActionId,
                            parsedTransportInput.data,
                            externalActionTarget,
                            context?.signal,
                        ),
                    );
                } catch {
                    return unwrapActionResultForRpc(typedActionId, transportFailure(typedActionId, 'invalid_action_transport_input'));
                }
            }
            const inputSessionId = readDefaultSessionIdFromRpcInput(semanticInput);
            if (envelopeDefaultSessionId && inputSessionId && inputSessionId !== envelopeDefaultSessionId) {
                return unwrapActionResultForRpc(typedActionId, transportFailure(typedActionId, 'invalid_action_transport_input'));
            }
            const effectSessionId = inputSessionId ?? envelopeDefaultSessionId;
            // Saved-reference reads also carry their parent deployment child. Only the
            // declared archive methods consume that packet as filesystem authority.
            const deploymentArchiveAdmission = context?.workspaceSyncSourceExecution?.externalActionExecution.deploymentChildExecution
                && readDeploymentArchiveRpcEffectV1(method)
                ? await (await import('@/deployments/targets/ownServer/archiveFilesystemAdmission'))
                    .readDeploymentArchiveRpcAdmission(context, method) : null;
            if (effectSessionId && spec.sideEffectClass && spec.sideEffectClass !== 'read' && spec.sideEffectClass !== 'none') {
                context?.reportSessionEffect?.({ sessionId: effectSessionId, actionId: typedActionId });
            }
            const executor = await resolveActionExecutor<TActionId>(params, { actionId: typedActionId, method, isAlias, input,
                ...(context ? { ingress: context } : {}) });
            const execute = async (execution: Readonly<{
                signal?: AbortSignal;
                runActionOperation?: ActionExecutorContext['runActionOperation'];
            }>): Promise<ActionExecuteResult> => {
                const actionRequestId = context?.localActionContext?.actionRequestId
                    ?? mappedRequest.actionRequestId ?? context?.transportRequestId;
                return await dispatchActionFromRpc({
                    actionId: typedActionId,
                    input: semanticInput,
                    ...buildActionExecutorContextHints(semanticInput),
                    // The finite archive copy carries the reviewed Home without the requester’s local profile.
                    ...(deploymentArchiveAdmission && typedActionId === 'daemon.filesystem.copy'
                        ? { serverId: deploymentArchiveAdmission.proof.externalActionExecution.authorization.binding.serverIdentityId } : {}),
                    // The caller's invoking Session travels as transport context, never as Action input.
                    ...(envelopeDefaultSessionId ? { defaultSessionId: envelopeDefaultSessionId } : {}),
                    ...(externalActionTarget ? { externalActionTarget } : {}),
                    ...(execution.signal ? { signal: execution.signal } : {}),
                    ...(context?.deadlineAtMs === undefined ? {} : { deadlineAtMs: context.deadlineAtMs }),
                    ...(context?.requestStartedAtMs === undefined ? {} : { requestStartedAtMs: context.requestStartedAtMs }),
                    ...(context?.callerAuthority ? { callerAuthority: context.callerAuthority } : {}),
                    ...(transportPluginCaller ? { transportPluginCaller } : {}),
                    ...(context?.sessionActionOrigin ? { sessionActionOrigin: context.sessionActionOrigin } : {}),
                    ...(typedActionId === 'approval.request.decide' && context?.requesterApprovalDecision
                        ? { requesterApprovalDecision: context.requesterApprovalDecision } : {}),
                    ...(context?.authorization?.kind === 'session.write'
                        ? { rpcSessionAuthorization: context.authorization } : {}),
                    ...(context?.machineAdmission ? { runtimeAccountId: context.machineAdmission.actorAccountId } : {}),
                    ...(context?.machineAdmission ? { machineAdmission: context.machineAdmission } : {}),
                    ...(context?.verifyMachineAdmissionCurrent ? { verifyMachineAdmissionCurrent: context.verifyMachineAdmissionCurrent } : {}),
                    ...(context?.requesterSessionBootstrap ? { requesterSessionBootstrap: context.requesterSessionBootstrap } : {}),
                    ...(context?.settleHandoffWorkspaceEndpoints ? { settleHandoffWorkspaceEndpoints: context.settleHandoffWorkspaceEndpoints } : {}),
                    ...(context?.admittedStopSessionId ? { admittedStopSessionId: context.admittedStopSessionId } : {}),
                    ...(context?.callerInputAuthorization ? { callerInputAuthorization: context.callerInputAuthorization } : {}),
                    ...(context?.originalActionEnvelope ? { originalActionEnvelope: context.originalActionEnvelope } : {}),
                    ...(context?.workspaceSyncSourceExecution ? { workspaceSyncSourceExecution: context.workspaceSyncSourceExecution } : {}),
                    ...(context?.reviewedChildActionContext ? { reviewedChildActionContext: context.reviewedChildActionContext } : {}),
                    ...(context?.callerInputConstraints ? { callerInputConstraints: context.callerInputConstraints } : {}),
                    ...(context?.callerInputAuthorization && (deploymentArchiveAdmission || context.callerInputAuthorization.requesterAccountProjection
                        || context.sessionActionOrigin && 'authentication' in context.callerInputAuthorization.binding
                          && context.callerInputAuthorization.binding.sessionActionOrigin
                        || (typedActionId === 'action.options.resolve'
                          && !('grant' in context.callerInputAuthorization.binding)
                          && !context.sessionActionOrigin
                          && !context.callerInputAuthorization.binding.sessionActionOrigin
                          && !context.callerInputAuthorization.binding.workflowActionOrigin
                          && Boolean(context.machineAdmission && context.verifyMachineAdmissionCurrent)
                          && context.callerInputAuthorization.binding.actionId === typedActionId
                          && context.callerInputAuthorization.binding.accountId === context.machineAdmission?.actorAccountId
                          && context.callerInputAuthorization.binding.custodianAccountId === context.machineAdmission?.custodianAccountId
                          && context.callerInputAuthorization.binding.accountId === context.callerInputAuthorization.binding.custodianAccountId
                          && context.callerInputAuthorization.binding.machineId === context.machineAdmission?.machineId
                          && context.callerInputAuthorization.binding.installationId === context.machineAdmission?.installationId
                          && context.callerInputAuthorization.binding.requestId === actionRequestId
                          && Boolean(externalActionTarget && sameStrictJsonValue(externalActionTarget, context.callerInputAuthorization.binding.target))))
                        ? { externalActionExecutionAuthorization: context.callerInputAuthorization } : {}),
                    ...(
                        context?.localActionContext || actionRequestId || execution.runActionOperation
                            ? {
                                localActionContext: {
                                    ...context?.localActionContext,
                                    ...(actionRequestId
                                        ? { actionRequestId }
                                        : {}),
                                    ...(execution.runActionOperation ? { runActionOperation: execution.runActionOperation } : {}),
                                },
                            }
                            : {}
                    ),
                    executor: deploymentArchiveAdmission ? {
                        // The verified finite child already spent the deploy's admission.
                        execute: (id, input, executorContext) => executor.execute(id, input, {
                            ...executorContext, bypassApprovals: true, deploymentArchiveAdmission,
                        }),
                    } : executor,
                });
            };
            const observeExecution = params.observeExecution;
            const result = await execute({ ...(context?.signal ? { signal: context.signal } : {}),
                ...(observeExecution && spec.operation ? {
                    runActionOperation: async request => {
                        const { runHostActionOperation } = await import('@/daemon/actionOperations/createHostActionOperationRuntime');
                        return await runHostActionOperation(observeExecution, request, context);
                    },
                } : {}),
            });
            if (typedActionId === 'scm.diffSummary.generate' && !result.ok && result.errorCode === 'invalid_parameters') {
                const { getActionSpec } = await import('@happier-dev/protocol/actions/actionSpecs');
                const validated = getActionSpec(typedActionId).inputSchema.safeParse(semanticInput);
                if (!validated.success) logger.infoFile('[RPC] SCM input validation failed', {
                    actionId: typedActionId,
                    issues: validated.error.issues.map(issue => {
                        // This closed input has schema-owned paths, except the opaque source Action's JSON input.
                        // Stop at that boundary: dictionary keys, values, issue prose and unknown keys are private.
                        const opaqueInput = issue.path.indexOf('input');
                        const path = opaqueInput < 0 ? issue.path : issue.path.slice(0, opaqueInput + 1);
                        return { path: path.map(segment => typeof segment === 'number' ? '[]' : segment), code: issue.code };
                    }),
                });
            }
            const isSessionSpawnRefusal = !result.ok
                && typedActionId === SESSION_SPAWN_NEW_ACTION_ID_V1
                && readObjectValue(result.details, 'type') === 'error'
                && readObjectValue(result.details, 'code') === result.errorCode;
            if ((!result.ok && !isSessionSpawnRefusal) || !rpcBinding) {
                return unwrapActionResultForRpc(typedActionId, result, readDeploymentArchiveRpcEffectV1(method)
                    && externalActionTarget?.kind === 'machine' ? externalActionTarget.machineId : undefined);
            }
            if (result.ok) {
                if (spec.operation) {
                    const accepted = ActionOperationAcceptedResultSchema.safeParse(result.result);
                    if (accepted.success) return accepted.data;
                }
                const deferredApproval = ActionApprovalRequestCreatedResultSchema.safeParse(result.result);
                if (deferredApproval.success) {
                    return deferredApproval.data.actionId === typedActionId
                        ? deferredApproval.data
                        : unwrapActionResultForRpc(
                            typedActionId,
                            transportFailure(typedActionId, 'invalid_action_transport_output'),
                        );
                }
            }
            let encoded: unknown;
            try {
                encoded = await rpcBinding.encodeOutput(
                    result.ok ? result.result : result.details,
                    buildRpcSurfaceBindingContext(
                        typedActionId,
                        semanticInput,
                        externalActionTarget,
                        context?.signal,
                    ),
                );
            } catch {
                return unwrapActionResultForRpc(typedActionId, result.ok
                    ? transportFailure(typedActionId, 'invalid_action_transport_output') : result);
            }
            const transportOutput = rpcBinding.outputSchema.safeParse(encoded);
            return transportOutput.success
                ? transportOutput.data
                : unwrapActionResultForRpc(typedActionId, result.ok
                    ? transportFailure(typedActionId, 'invalid_action_transport_output') : result);
        };

        for (const method of collectRpcMethodsForSpec(declaration)) {
            if (exceptionMethods.has(method)) {
                continue;
            }

            const existingActionId = registeredMethods.get(method);
            if (existingActionId) {
                throw new Error(`duplicate_action_spec_rpc_method:${method}:${existingActionId}:${actionId}`);
            }
            if (params.rpcHandlerManager.hasHandler?.(method)) {
                throw new Error(`duplicate_action_spec_rpc_method:${method}:existing_handler:${actionId}`);
            }
            registeredMethods.set(method, actionId);

            params.rpcHandlerManager.registerHandler(method, async (
                input: unknown,
                context?: RpcHandlerContext,
            ) => {
                const isAlias = method !== rpcMethod;
                const response = await handleAction(input, context, method, isAlias);
                return await params.mapResponseForMethod?.({
                    actionId: actionId as ActionId,
                    method,
                    isAlias,
                    response,
                }) ?? response;
            });
        }
    }
}
