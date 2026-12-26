import { actionTargetUnavailable } from '@happier-dev/protocol/actions/actionExecutionResult';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { storage } from '@/sync/domains/state/storage';
import { resolveMachineForActiveServerFromState, resolveVisibleMachinesForActiveServerFromState } from '@/sync/store/domains/machines/resolveMachinesForActiveServerFromState';
import { readForeignMachineRole } from '@/sync/domains/machines/canManageMachine';
import { isOwnMachine, readOwnMachines } from '@/sync/store/domains/machines/ownMachines';
import type { ActionAccountContext, LazyActionAccountContext } from './actionAccountContext';
import { executeOriginalAccountMachineAction } from '@/sync/api/externalActionAccountTransport';
import { isMachineReachable, resolveMachineReachability } from '@/sync/domains/machines/reachability/machineReachability';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { getActionSpec, type PublicActionInputById } from '@happier-dev/protocol/actions/actionSpecs';
import { parseInputTypeOptionsSourceId } from '@happier-dev/protocol/inputs';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { buildQualifiedPluginContributionKey, qualifyPluginContributionReferenceV1, type PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import { daemonProjectionPluginSectionId, type PluginProjectionV2 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type { ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { loadDaemonMergedProjectionCacheEntry, readObservedDaemonMergedProjectionCacheEntry } from '@/agents/backendCatalog/loadDaemonMergedProjectionInputs';
import {
    createUiAccountActionTransport,
    type AccountActionTransport,
    type UiAccountActionExecute,
} from './accountActionTransport';

type OptionsRelayRequest = Pick<PublicActionInputById['action.options.resolve'], 'optionsSourceId' | 'actionId' | 'fieldPath'>;
const OPTIONS_RELAY_SECTIONS = ['familiesById.inputTypes', 'actionsById', 'resourcesById'] as const;

function receiverProjectionSections(options?: Readonly<{
    optionsRequest?: OptionsRelayRequest;
    action?: PluginContributionIdentityV1;
}>): readonly string[] {
    if (options?.optionsRequest) return OPTIONS_RELAY_SECTIONS;
    return options?.action ? [daemonProjectionPluginSectionId('actionsById', options.action.pluginId)] : [];
}

/** Routing consumes compiled declarations; only activation decides actual registration. */
function receiverDeclaresOptions(projection: PluginProjectionV2 | null | undefined, request: OptionsRelayRequest): boolean {
    if (!projection) return false;
    const action = request.actionId && parseQualifiedPluginActionId(request.actionId);
    const field = action ? projection.actionsById[buildQualifiedPluginContributionKey(action)]?.inputHints?.fields
        .find(field => field.path === request.fieldPath) : undefined;
    const type = field?.inputType ?? (request.optionsSourceId ? parseInputTypeOptionsSourceId(request.optionsSourceId) : null);
    if (!type || 'hostType' in type) return false;
    const declaration = projection.familiesById.inputTypes?.entriesById[buildQualifiedPluginContributionKey(type)];
    if (!declaration) return false;
    const resourceRef = declaration.definition.options?.resource;
    if (!resourceRef) return true;
    const resource = projection.resourcesById[buildQualifiedPluginContributionKey(qualifyPluginContributionReferenceV1(resourceRef, type.pluginId))];
    return !!resource && (resource.execution?.target !== 'account' || resource.accountRuntimeDeclared === true);
}

function readReceiverAccountAction(projection: PluginProjectionV2 | null | undefined, identity: PluginContributionIdentityV1) {
    const action = projection?.actionsById[buildQualifiedPluginContributionKey(identity)];
    return action?.execution.target === 'account' ? action : undefined;
}

/** A known Machine held by another Account (a shared Machine); an unknown one is not classified. */
export function readUiAccountActionForeignMachineRole(account: Pick<ActionAccountContext, 'serverId' | 'accountId'>, machineId: string) {
    const machine = resolveMachineForActiveServerFromState(storage.getState(), machineId, account);
    return readForeignMachineRole(machine, account.accountId);
}

export function isUiAccountActionForeignMachine(account: Pick<ActionAccountContext, 'serverId' | 'accountId'>, machineId: string): boolean {
    return readUiAccountActionForeignMachineRole(account, machineId) !== undefined;
}

/** Automatic Account execution stays on an own Machine; explicit native targets retain their reviewed path. */
export function resolveUiAccountActionFallbackMachineId(account: Pick<ActionAccountContext, 'serverId' | 'accountId'>,
    options?: Readonly<{
        candidateMachineIds?: readonly string[];
        target?: ActionExecutorContext['externalActionTarget'];
        /** Registry's user-triggered refresh retries its supplier after a failed request. */
        allowUnreachableFallback?: boolean;
        optionsRequest?: OptionsRelayRequest;
        action?: PluginContributionIdentityV1;
        /** Existing receiver projection answers, also used by composed owner tests. */
        receiverProjections?: ReadonlyMap<string, PluginProjectionV2>;
        accountLifetime?: ActiveServerAccountScopeLifetime | null;
    }>): string | null {
    const machines = resolveVisibleMachinesForActiveServerFromState(storage.getState(), account);
    const candidateMachineIds = options?.candidateMachineIds;
    const candidates = candidateMachineIds === undefined ? machines
        : machines.filter(machine => candidateMachineIds.includes(machine.id));
    const target = options?.target;
    if (target) return target.kind === 'machine'
        ? candidates.find(machine => machine.id === target.machineId)?.id ?? null : null;
    const sections = receiverProjectionSections(options);
    const ownCandidates = candidates.filter(machine => {
        if (!isOwnMachine(account, machine)) return false;
        if (!options?.optionsRequest && !options?.action) return true;
        const cached = options.receiverProjections?.get(machine.id) ?? (() => {
            const entry = readObservedDaemonMergedProjectionCacheEntry({ machineId: machine.id, serverId: account.serverId,
                accountLifetime: options.accountLifetime, sections });
            return entry?.kind === 'ready' ? entry.inputs.pluginProjectionV2 : null;
        })();
        return options.optionsRequest ? receiverDeclaresOptions(cached, options.optionsRequest)
            : readReceiverAccountAction(cached, options.action!)?.available === true;
    });
    return ownCandidates.find(machine => isMachineReachable(account, machine))?.id
        ?? (options?.allowUnreachableFallback ? ownCandidates[0]?.id ?? null : null);
}

/** A cold inventory leaves reachability to the addressed transport. */
export function resolveCurrentUiActionMachineId(account: Pick<ActionAccountContext, 'serverId' | 'accountId'>, machineId: string) {
    const machine = resolveMachineForActiveServerFromState(storage.getState(), machineId, account);
    if (machine && resolveMachineReachability(account, machine) === 'unreachable') {
        return { ok: false, errorCode: 'machine_unreachable', error: 'machine_unreachable', details: undefined } as const;
    }
    return machineId;
}

/** Shared placement for whole Account Actions and declaration-backed options. */
export async function resolveUiAccountActionReceiverMachineId(account: LazyActionAccountContext,
    args: Parameters<UiAccountActionExecute>[0],
    /** The Machine the caller's surface runs on. It serves the Action while it offers it; it never excludes the others. */
    preferredMachineId?: string) {
    const target = args.context.externalActionTarget;
    if (target?.kind === 'machine' && target.machineId.trim()) {
        return resolveCurrentUiActionMachineId(account, target.machineId.trim());
    }
    const action = args.actionId === 'action.invoke'
        ? (getActionSpec('action.invoke').inputSchema.parse(args.input) as PublicActionInputById['action.invoke']).action : undefined;
    const request = args.actionId === 'action.options.resolve'
        ? getActionSpec('action.options.resolve').inputSchema.parse(args.input) as PublicActionInputById['action.options.resolve'] : undefined;
    const type = request?.optionsSourceId && parseInputTypeOptionsSourceId(request.optionsSourceId);
    const optionsRequest = request && ((type && 'pluginId' in type) || parseQualifiedPluginActionId(request.actionId)) ? request : undefined;
    if (!action && !optionsRequest) return resolveUiAccountActionFallbackMachineId(account) ?? actionTargetUnavailable('own_reachable_machine_absent');
    const relayOptions = { action, optionsRequest, accountLifetime: account.accountLifetime };
    // Reuse the registry owner's current answers and demand path. No liveness probe,
    // activation, operation attempt, polling or fallback execution is added.
    const sections = receiverProjectionSections(relayOptions);
    const reachable = readOwnMachines(account).filter(machine => isMachineReachable(account, machine));
    const serves = (projection: PluginProjectionV2 | null | undefined) => optionsRequest ? receiverDeclaresOptions(projection, optionsRequest)
        : readReceiverAccountAction(projection, action!)?.available === true;
    if (preferredMachineId && reachable.some(machine => machine.id === preferredMachineId)) {
        const answer = await loadDaemonMergedProjectionCacheEntry({ machineId: preferredMachineId, serverId: account.serverId,
            accountLifetime: account.accountLifetime, sections, reuseFreshReady: true, signal: args.signal ?? args.context.signal });
        if (answer?.kind === 'ready' && serves(answer.inputs.pluginProjectionV2)) return preferredMachineId;
    }
    const heldReceiver = resolveUiAccountActionFallbackMachineId(account, relayOptions);
    if (heldReceiver) return heldReceiver;
    const uncachedDemands = reachable.flatMap((machine) => {
        const demand = { machineId: machine.id, serverId: account.serverId, accountLifetime: account.accountLifetime,
            sections, reuseFreshReady: true, signal: args.signal ?? args.context.signal };
        return readObservedDaemonMergedProjectionCacheEntry(demand)?.kind === 'ready'
            ? []
            : [{ machine, demand }];
    });
    const loadedAnswers = await Promise.all(
        uncachedDemands.map(async ({ machine, demand }) => ({
            machine,
            answer: await loadDaemonMergedProjectionCacheEntry(demand),
        })),
    );
    let sawProjectionError = false;
    for (const { machine, answer } of loadedAnswers) {
        if (answer?.kind !== 'ready') {
            if (answer?.kind === 'error' || answer === null) sawProjectionError = true;
            continue;
        }
        if (serves(answer.inputs.pluginProjectionV2)) return machine.id;
    }
    if (reachable.length > 0 && sawProjectionError) {
        return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable', details: undefined } as const;
    }
    return actionTargetUnavailable(reachable.length === 0 ? 'own_reachable_machine_absent'
        : optionsRequest ? 'plugin_options_declaration_absent' : 'plugin_action_declaration_absent');
}

/** Compose the existing machine relay with the invocation's captured Account. */
export function createUiAccountAction(params: Readonly<{
    account: LazyActionAccountContext;
    transport?: AccountActionTransport;
}>): UiAccountActionExecute {
    const execute = createUiAccountActionTransport({
        account: params.account,
        resolveFallbackMachineId: args => resolveUiAccountActionReceiverMachineId(params.account, args),
        transport: params.transport ?? (async input => {
            const execution = await executeOriginalAccountMachineAction({ account: params.account, actionId: input.actionId,
                machineId: input.machineId, machineTarget: input.target, requestId: input.requestId, input: input.payload, invocation: input.invocation,
                authority: input.invocation.authority,
                ...(input.workflowRequesterDisclosure ? { workflowRequesterDisclosure: input.workflowRequesterDisclosure } : {}),
                ...(input.agreedWorkflowFiles ? { agreedWorkflowFiles: input.agreedWorkflowFiles } : {}),
                ...(input.reviewDiscussionId ? { reviewDiscussionId: input.reviewDiscussionId } : {}),
                ...(input.onTransportIssued ? { onTransportIssued: input.onTransportIssued } : {}),
                ...(input.signal ? { signal: input.signal } : {}) });
            return execution.ok ? execution.result : execution;
        }),
    });
    return async (args) => await execute(
        args.context.serverId !== params.account.serverId
            && areServerProfileIdentifiersEquivalent(args.context.serverId, params.account.serverId)
            ? { ...args, context: { ...args.context, serverId: params.account.serverId } }
            : args,
    );
}
