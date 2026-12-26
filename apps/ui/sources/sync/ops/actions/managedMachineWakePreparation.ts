import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionExecutorDeps, HostReviewedChildrenDomainPreparationV1 } from '@happier-dev/protocol/actions/executor/types';
import { prepareManagedMachineWakeChildren, prepareManagedStartForMessage, type ManagedWakePreparationReads } from '@happier-dev/cli-common/machines/managed';
import { createManagedMachineActionClient, ManagedMachineActionError } from '@/sync/api/machines/managedMachineActions';
import { SessionSnapshotReadError } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { readMachineControlTargetForSession, readMachineControlTargetForSessionAuthority } from '@/sync/ops/sessionMachineTarget';
import { areServerAccountScopesEqual } from '@/sync/domains/scope/serverAccountScope';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { storage } from '@/sync/domains/state/storage';
import { isSessionAccessRecipient } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { isMachineAwayUntilOwnDeviceStartsIt } from '@/sync/domains/session/input/pendingActivationWakeDecision';
import { isMachineReachable } from '@/sync/domains/machines/reachability/machineReachability';
import { getSyncSingleton } from '@/sync/runtime/getSyncSingleton';
import { readActionMachineAtHome } from '@/sync/api/externalActionAccountTransport';
import { readHomeTransportFailure } from '@/sync/http/client';
import type { LazyActionAccountContext } from './actionAccountContext';
import { executeUiManagedMachineRuntimeDemand } from './managedMachineWake';
import { readUiManagedProvisioners } from './managedProvisionerAction';
import { preparedSessionMessageTarget, projectSessionMessageTarget, type SessionMessageTargetContext } from './sessionMessageDelivery';
import { openManagedMachineReadSnapshots } from '@/sync/ops/machines/machinePresetCollectionClient';

/** The captured Account supplies exact reads; shared preparation alone decides whether a wake is demanded. */
export async function prepareUiManagedMachineWake(
    request: Parameters<NonNullable<ActionExecutorDeps['prepareHostReviewedChildren']>>[0],
    account: LazyActionAccountContext | undefined,
    composerSend = false,
    withFiles = false,
): Promise<HostReviewedChildrenDomainPreparationV1> {
    if (!request.machineRuntimeDemand) return null;
    // The installed controller prepares retained native wake in the signed
    // receiver. The app only prepares operations that need an enrolled daemon.
    if (request.machineRuntimeDemand.target.kind === 'managed-machine') return null;
    if (!account) return { ok: false as const, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
    // An Embed or somebody a Session is shared with can't wake its owner's computer; the Home takes the Action to it.
    if (request.machineRuntimeDemand.target.kind === 'session' && request.actionId !== 'session.message.send') {
        if (account.credentialAuthorityKind === 'api_token') return null;
        const state = storage.getState();
        const session = areServerAccountScopesEqual(state.profileScope, account.accountLifetime.scope)
            ? state.sessions[request.machineRuntimeDemand.target.sessionId] : undefined;
        if (session && isSessionAccessRecipient(session.access, session.accessLevel)) return null;
    }
    // The Home can't start such a computer for a message; this device may hold the key.
    if (request.machineRuntimeDemand.activation === 'accepted-input' && request.machineRuntimeDemand.target.kind === 'session') {
        const target = readMachineControlTargetForSession({ ...account.accountLifetime.scope, sessionId: request.machineRuntimeDemand.target.sessionId });
        const machine = target && resolveServerScopedMachine(storage.getState(), account.serverId, target.machineId);
        if (machine && isMachineAwayUntilOwnDeviceStartsIt(account.accountLifetime.scope, machine)) {
            // Files go to the computer itself, so it has to run before they can be sent.
            return prepareManagedStartForMessage(request, machine.id, createUiManagedMachineWakeReads(account),
                withFiles ? execution => executeUiManagedMachineRuntimeDemand(execution, account) : undefined);
        }
    }
    // An active mounted own-Account Session already has push-current target facts
    // in storage, and accepted-input wake preparation returns null anyway. Home's
    // execution-authorization and the daemon's send owner still enforce live authority.
    if (composerSend && request.actionId === 'session.message.send' && request.context.surface === 'ui'
        && request.approvalReplay !== true && request.machineRuntimeDemand.activation === 'accepted-input'
        && request.machineRuntimeDemand.target.kind === 'session') {
        const state = storage.getState();
        const sessionId = request.machineRuntimeDemand.target.sessionId;
        if (areServerAccountScopesEqual(state.profileScope, account.accountLifetime.scope)) {
            const liveSession = state.sessions[sessionId];
            const liveTarget = liveSession
                ? readMachineControlTargetForSession({ ...account.accountLifetime.scope, sessionId }) : null;
            const liveFacts = liveSession && liveTarget
                ? projectSessionMessageTarget({ session: liveSession, target: liveTarget }) : null;
            if (liveFacts && !liveFacts.stopped && !liveFacts.archived && !liveFacts.isRecipient && liveFacts.machineId !== null) {
                const machine = resolveServerScopedMachine(state, account.serverId, liveFacts.machineId);
                if (machine && machine.managedInputRuntime?.state !== 'starting') {
                    const { serverId, accountId, endpointUrl, credentialAuthorityKind } = account;
                    const targetFacts = { facts: liveFacts, serverId, accountId, endpointUrl, credentialAuthorityKind };
                    return {
                        children: [],
                        executeAdmittedAction: execution => {
                            const execute: typeof execution.execute = (context, target) => {
                                const original = !target || target.machineId === targetFacts.facts.machineId
                                    && (target.serverId === undefined || target.serverId === serverId);
                                const sendContext: SessionMessageTargetContext = original
                                    ? { ...context, [preparedSessionMessageTarget]: targetFacts } : context;
                                return execution.execute(sendContext, target);
                            };
                            return execute(execution.context);
                        },
                    };
                }
            }
        }
    }
    let facts: ReturnType<typeof projectSessionMessageTarget> | undefined;
    const captureTarget = request.actionId === 'session.message.send' ? (read: SessionTargetRead) => {
        facts = projectSessionMessageTarget(read);
    } : undefined;
    const result = await prepareManagedMachineWakeChildren(request,
        createUiManagedMachineWakeReads(account, captureTarget),
        execution => executeUiManagedMachineRuntimeDemand(execution, account));
    if (!facts || result && 'ok' in result) return result;
    const prepared = result;
    const executeWake = prepared?.executeAdmittedAction;
    // Input-owned wakes happen after delivery. An explicit wake runs before delivery
    // and may change the Session host, so its continuation must resolve fresh facts.
    if (executeWake && prepared?.children.some(child => child.role === 'managed-wake')) return prepared;
    const { serverId, accountId, endpointUrl, credentialAuthorityKind } = account;
    const targetFacts = { facts, serverId, accountId, endpointUrl, credentialAuthorityKind };
    return {
        children: prepared?.children ?? [],
        ...prepared,
        executeAdmittedAction: execution => {
            const execute: typeof execution.execute = (context, target) => {
                const original = !target || target.machineId === targetFacts.facts.machineId
                    && (target.serverId === undefined || target.serverId === serverId);
                const sendContext: SessionMessageTargetContext = original
                    ? { ...context, [preparedSessionMessageTarget]: targetFacts } : context;
                return execution.execute(sendContext, target);
            };
            return executeWake ? executeWake({ ...execution, execute }) : execute(execution.context);
        },
    };
}

type SessionTargetRead = Awaited<ReturnType<typeof readMachineControlTargetForSessionAuthority>>;

/** Preparation resolves the captured Home's exact Session target once. */
export function createUiManagedMachineWakeReads(account: LazyActionAccountContext,
    captureTarget?: (read: SessionTargetRead) => void,
): ManagedWakePreparationReads {
    return {
        readMachineTarget: async (machineId, context) => {
            try {
                const machine = await getSyncSingleton().ensureMachineInventoryTarget({ serverId: account.serverId, machineId });
                account.assertCurrent();
                let managedMachineRef = machine?.managedMachineRef;
                if (managedMachineRef === undefined) {
                    const { row, notFound } = await readActionMachineAtHome(account, machineId, context.signal);
                    // A Machine that left this Account's list has nothing to wake; the Home decides the Action itself.
                    if (notFound) return { reachable: false, managedMachineRef: null };
                    if (!row) return { ok: false as const, errorCode: 'target_unavailable', error: 'target_unavailable' };
                    managedMachineRef = row.managedMachineRef;
                }
                account.assertCurrent();
                return { reachable: Boolean(machine && isMachineReachable(account.accountLifetime.scope, machine)),
                    managedMachineRef };
            } catch (error) {
                const code = context.signal?.aborted ? 'cancelled'
                    : readHomeTransportFailure(error) ?? 'machine_inventory_unavailable';
                return { ok: false as const, errorCode: code, error: code,
                    failureCause: projectActionFailureCauseV1(error, 'machines.inventory'),
                    ...(code === 'cancelled' ? {} : { details: { remedy: 'retry' as const } }) };
            }
        },
        readSelectedProvisioners: pluginId => readUiManagedProvisioners(account, pluginId),
        readSessionMachineId: async (target, context) => {
            try {
                const read = await runWithServerRequestAuthorityForServerAccountScope({
                    scope: account.accountLifetime.scope, activeRequest: account.request,
                }, authority => readMachineControlTargetForSessionAuthority({ authority, sessionId: target.sessionId,
                    signal: context.signal, isCurrent: account.accountLifetime.isCurrent }));
                account.assertCurrent();
                captureTarget?.(read);
                return read.target?.machineId ?? null;
            } catch (error) {
                const code = context.signal?.aborted ? 'cancelled'
                    : error instanceof SessionSnapshotReadError ? error.errorCode
                    : readHomeTransportFailure(error) ?? 'session_target_unavailable';
                return { ok: false as const, errorCode: code, error: code };
            }
        },
        readManagedMachine: async (target, context) => {
            // Only a managed Machine is Home-identity scoped; an ordinary Machine of a Home that
            // publishes no portable identity (a manually added Home) never reaches this read.
            if (!account.serverIdentityId) return { ok: false as const, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
            try {
                const result = await createManagedMachineActionClient({ request: account.request }).execute('machines.managed.get', target,
                    { signal: context.signal });
                account.assertCurrent();
                const [opened] = await openManagedMachineReadSnapshots(account.accountLifetime.scope, [result], context.signal);
                account.assertCurrent();
                return opened ?? null;
            } catch (error) {
                const code = context.signal?.aborted ? 'cancelled'
                    : error instanceof ManagedMachineActionError ? error.code
                    : readHomeTransportFailure(error) ?? 'managed_request_failed';
                return { ok: false as const, errorCode: code, error: code };
            }
        },
    };
}
