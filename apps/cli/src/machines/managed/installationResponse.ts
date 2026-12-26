import { cliRequestOrigin } from '@/api/client/requestOrigin';
import { callSocketRpc } from '@happier-dev/sync-client';
import { approveManagedMachineEnrollment, respondToManagedInstallation } from '@happier-dev/protocol/machines/managed/installationResponse';
import { MANAGED_MACHINE_SIGN_IN_OCCURRENCE_ENTITY_PREFIX_V1, ManagedAcceptedV1Schema, ManagedAcquireInputV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { readManagedInstallationPromptSnapshot } from '@happier-dev/protocol/machines/managed/installationPrompt';
import { ACTION_OPERATION_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { RequesterOperationRequestV1 } from '@happier-dev/protocol/actions/operations/requesterReadV1';
import { unwrapManagedMachineReadV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { isPresentUserHostInvocation } from '@happier-dev/protocol/actions/invocationAuthority';
import { ActionOperationGetV1ResponseSchema, ACTION_OPERATION_RPC_METHODS_V2, readActionOperationTerminalResultV1 } from '@happier-dev/protocol/actions/operations/v1';
import { parseCapabilitiesInvokeResponse } from '@happier-dev/protocol/capabilities/invokeResponse';
import { areServerProfileIdentifiersEquivalent } from '@happier-dev/protocol/features/payload/capabilities/serverIdentityCapabilities';
import { readAuthTokenProvenance } from '@happier-dev/protocol/auth/authToken';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { resolveHomeTargetFromDescriptor } from '@happier-dev/cli-common/homeTarget';
import type { ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import { isMachineCliSignIn, type StoredCredentials } from '@/persistence';
import { readManagedMachine, readManagedMachineRead, readPendingManagedMachineSignIns, openManagedMachineRead } from '@/machines/managed/readManagedMachine';
import { decodeJwtPayload, readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { callExactMachineRpc } from '@/session/transport/rpc/machineRpc';
import { observeAccountChanges } from '@/api/observeAccountChanges';
import { ManagedMachineControllerError } from './controllerErrors';
import { withUserScopedRpcSocket } from '@/session/transport/rpc/withUserScopedRpcSocket';
import { resolveSessionControlSocketConnectTimeoutMs } from '@/session/transport/shared/sessionTimeouts';
import { approveTerminalAuthRequest } from '@/auth/terminalAuthApproval';
import { PresentUserApprovalRequiredError } from '@happier-dev/cli-common/homeEnrollment';
import { presentPhoneApprovalInTerminal } from '@/auth/presentUserApproval';
import { configuration } from '@/configuration';
import { observeServerProfileHomeConnection } from '@/server/profileObservation';
import { logger } from '@/ui/logger';

/** The one computer this daemon admitted, and the work that makes it. */
export type AdmittedManagedAcquire = Readonly<{ homeId: string; managedId: string; operationId: string }>;

/** An acquire names both in its own answer. */
export function readAdmittedManagedAcquire(acquireInput: unknown, acquireResult: unknown): AdmittedManagedAcquire | null {
    const input = ManagedAcquireInputV1Schema.safeParse(acquireInput);
    const accepted = ManagedAcceptedV1Schema.safeParse(acquireResult);
    return input.success && accepted.success && accepted.data.operation ? { homeId: input.data.selection.homeId,
        managedId: accepted.data.managedId, operationId: accepted.data.operation.operationId } : null;
}

/**
 * A Session start that makes its computer on the way answers only at its end, after the sign-in. The Home names the
 * computer it made for exactly this request, to the person who made it, and tells that person which sign-in waits.
 * Only where both name the same computer is it the one this daemon admitted. `signal` ends with the start.
 */
export async function awaitAdmittedStartSignIn(params: Readonly<{
    credentials: StoredCredentials; serverUrl: string; homeId: string; requestId: string; signal: AbortSignal;
}>): Promise<AdmittedManagedAcquire | null> {
    const request = { credentials: params.credentials, serverHttpBaseUrl: params.serverUrl, signal: params.signal };
    const read = async (): Promise<AdmittedManagedAcquire | null> => {
        const waiting = (await readPendingManagedMachineSignIns(request)).filter(item => item.homeId === params.homeId);
        if (!waiting.length) return null;
        const machine = await readManagedMachine({ ...request, homeId: params.homeId, creationRequestId: params.requestId })
            .catch((error: unknown) => {
                if (error instanceof ManagedMachineControllerError && error.code === 'managed_not_found') return null;
                throw error;
            });
        // The newest one last: a retried setup asks again.
        const own = machine && waiting.findLast(item => item.managedId === machine.id);
        return own ? { homeId: own.homeId, managedId: own.managedId, operationId: own.operationId } : null;
    };
    const { promise, resolve } = Promise.withResolvers<AdmittedManagedAcquire | null>();
    let reads = Promise.resolve();
    const unavailable = (error: unknown) => { if (!params.signal.aborted) logger.warn('[managed] Could not read the sign-in of an admitted start', error); };
    const ended = () => resolve(null);
    params.signal.addEventListener('abort', ended, { once: true });
    if (params.signal.aborted) ended();
    const observation = observeAccountChanges({ token: params.credentials.token, serverUrl: params.serverUrl }, {
        onChange: change => {
            if (change?.t === 'account-change' && change.entityIds
                && !change.entityIds.some(id => id.startsWith(MANAGED_MACHINE_SIGN_IN_OCCURRENCE_ENTITY_PREFIX_V1))) return;
            reads = reads.then(async () => {
                if (params.signal.aborted) return;
                const own = await read();
                if (own) resolve(own);
            }).catch(unavailable);
        },
        onError: unavailable,
    });
    try { return await promise; }
    finally {
        params.signal.removeEventListener('abort', ended);
        await observation.dispose();
    }
}

/** A command-line invocation is itself an answering client; no App or daemon acquires its credential custody. */
export function createCliManagedInstallationRespond(params: Readonly<{
    credentials: StoredCredentials; serverId: string; serverIdentityId?: string; serverUrl: string;
    /** The acquire this daemon admitted: it may answer that operation's guest sign-in and nothing else.
     * Only `answerAdmittedManagedAcquireSignIn` passes it. */
    admittedAcquire?: AdmittedManagedAcquire;
}>): NonNullable<ActionExecutorDeps['machineManagedInstallationRespond']> {
    return async (input, context) => {
        const fail = (errorCode: string) => ({ ok: false as const, errorCode, error: errorCode });
        const scope = (id: string) => id === params.serverId || id === params.serverIdentityId ? params.serverId : null;
        if (!areServerProfileIdentifiersEquivalent(input.serverId, params.serverId, scope)
            || context.serverId && !areServerProfileIdentifiersEquivalent(context.serverId, params.serverId, scope)) return fail('server_target_mismatch');
        const accountId = readAccountIdFromToken(params.credentials.token);
        if (!accountId) return fail('action_account_scope_changed');
        const invoke = async (machineId: string, method: string, request: unknown, signal?: AbortSignal) =>
            callExactMachineRpc({ credentials: params.credentials, serverUrl: params.serverUrl,
                machineId, method, request, timeoutMs: null, ...(signal ? { signal } : {}) });
        const parseResponse = (raw: unknown) => parseCapabilitiesInvokeResponse(raw)
            ?? { ok: false as const, error: { code: 'managed_response_invalid', message: 'Invalid managed installation response' } };
        const provenance = readAuthTokenProvenance(decodeJwtPayload(params.credentials.token), { allowLegacyHome: true })?.provenance;
        const presentUser = isPresentUserHostInvocation(context);
        // This computer's own CLI sign-in (a terminal or an Account sign-in) approves remote provisioning only.
        const approvesRemoteProvisioning = presentUser
            && input.purpose === 'approve' && input.prompt.kind === 'auth.approveRemoteProvisioning';
        return respondToManagedInstallation(input, context, {
            accountId, homeId: params.serverIdentityId,
            accountAuthority: isMachineCliSignIn(params.credentials) ? approvesRemoteProvisioning : provenance?.kind === 'account',
            ...(params.admittedAcquire ? { admittedAcquire: params.admittedAcquire } : {}),
            assertCurrent: () => context.signal?.throwIfAborted(),
            readMachine: async (request, signal) => {
                const read = await readManagedMachineRead({ credentials: params.credentials, serverHttpBaseUrl: params.serverUrl,
                    homeId: request.homeId, managedId: request.managedId, ...(signal ? { signal } : {}) });
                const machine = await openManagedMachineRead({ credentials: params.credentials, serverHttpBaseUrl: params.serverUrl,
                    read, ...(signal ? { signal } : {}) });
                return { originalMachine: unwrapManagedMachineReadV1(read), machine };
            },
            readOperation: async (machineId, operationId, signal) => ActionOperationGetV1ResponseSchema.parse(
                await invoke(machineId, ACTION_OPERATION_RPC_METHODS_V2.get, { operationId }, signal)),
            invokeTask: async (machineId, response, signal) => parseResponse(await invoke(machineId,
                RPC_METHODS.CAPABILITIES_INVOKE, { id: 'tool.systemTasks', method: 'respond', params: response }, signal)),
            // This is the same finite Home-authorized purpose as the UI. It carries no controller key or Machine grant.
            invokeInstallation: async (response, signal) => withUserScopedRpcSocket({
                token: params.credentials.token, serverUrl: params.serverUrl,
                connectTimeoutMs: resolveSessionControlSocketConnectTimeoutMs(), signal,
            }, async (socket, connect, requestSignal) => {
                await connect();
                return parseResponse(await callSocketRpc({ origin: cliRequestOrigin(), socket, target: { kind: 'machine', id: response.controller!.machineId },
                    method: RPC_METHODS.CAPABILITIES_INVOKE,
                    params: { id: 'tool.systemTasks', method: 'respond', params: response },
                    content: { mode: 'plain' }, timeoutMs: null, signal: requestSignal }));
            }),
            approvePairing: async (pairing, access, signal) => {
                // The admitted Action connection can observe a new approval ingress
                // even when the saved descriptor still names a retired one.
                const { profile } = await observeServerProfileHomeConnection({ profileId: params.serverId,
                    serverUrl: params.serverUrl, token: params.credentials.token, signal });
                const descriptor = profile.homeConnectionDescriptor;
                if (descriptor?.homeServerIdentityId !== input.homeId) return 'server_target_mismatch';
                const target = resolveHomeTargetFromDescriptor({ descriptor, authority: 'saved_profile', profile });
                try {
                    await approveTerminalAuthRequest({ publicKey: pairing.publicKey, pairing: pairing.pairing,
                        supportsTokenOnly: pairing.supportsTokenOnly, target, accountCredentials: params.credentials, signal,
                        invocationAuthority: params.admittedAcquire ? 'admitted_acquire' : presentUser ? 'present_user' : 'account_automation',
                        ...(presentUser && !configuration.isDaemonProcess ? { presentPhoneApproval: presentPhoneApprovalInTerminal } : {}),
                        ...(params.admittedAcquire ? { admittedManagedMachine: {
                            homeId: params.admittedAcquire.homeId, managedId: params.admittedAcquire.managedId } } : {}),
                        ...(access === 'restricted' ? { restrictedManagedMachine: { homeId: input.homeId, managedId: input.managedId } } : {}),
                    });
                } catch (error) {
                    if (error instanceof PresentUserApprovalRequiredError || error instanceof ManagedMachineControllerError) return error.code;
                    throw error;
                }
                return undefined;
            },
        });
    };
}

/**
 * The requester's own daemon answers the guest sign-in of an acquire it admitted (owner ruling 2026-11-26).
 * The approval of that acquire, or the person's "allow" setting for it, covers signing the guest into their
 * Account, also where a Session start made it on the way. The answer uses this daemon's own sign-in and data key; the custodian's controller receives only
 * the answer. Every other question stays with the person. A daemon restart ends this follow, and the
 * question then expires visibly with Retry setup as its recovery.
 */
export async function answerAdmittedManagedAcquireSignIn(params: Readonly<{
    credentials: StoredCredentials; serverId: string; serverIdentityId: string; serverUrl: string;
    admitted: AdmittedManagedAcquire; signal: AbortSignal;
    /** The requester-scoped operation read this daemon's executor already uses. */
    readOperation(request: RequesterOperationRequestV1): Promise<ActionExecuteResult | null>;
}>): Promise<void> {
    const { admitted } = params;
    const accountId = readAccountIdFromToken(params.credentials.token);
    if (!accountId) return;
    const machine = await readManagedMachine({ credentials: params.credentials, serverHttpBaseUrl: params.serverUrl,
        homeId: admitted.homeId, managedId: admitted.managedId, signal: params.signal });
    // Only a guest enrolling this Account under someone else's custody asks this requester.
    if (!machine.controller || machine.enrollmentAccountId !== accountId || machine.custodianAccountId === accountId) return;
    const address = { serverId: params.serverIdentityId, machineId: machine.controller.machineId,
        operationId: admitted.operationId, waitForTerminal: true } as const;
    let sinceRevision: number | undefined;
    for (;;) {
        const found = await params.readOperation({ actionId: ACTION_OPERATION_GET_ACTION_ID_V1,
            input: sinceRevision === undefined ? { ...address, includeManagedPrompt: true } : { ...address, sinceRevision } });
        const response = found?.ok ? ActionOperationGetV1ResponseSchema.safeParse(found.result) : null;
        if (!response?.success || response.data.kind !== 'found') return;
        const snapshot = response.data.operation;
        if (snapshot.operationId !== admitted.operationId || readActionOperationTerminalResultV1(snapshot)
            || sinceRevision !== undefined && snapshot.revision <= sinceRevision) return;
        const question = readManagedInstallationPromptSnapshot(snapshot);
        if (question?.kind === 'auth.approveRemoteProvisioning' && snapshot.domainRef?.kind === 'managedMachine'
            && snapshot.domainRef.id === admitted.managedId) {
            const { taskId, ...prompt } = question;
            const respond = createCliManagedInstallationRespond({ credentials: params.credentials, serverId: params.serverId,
                serverIdentityId: params.serverIdentityId, serverUrl: params.serverUrl, admittedAcquire: admitted });
            const answered = await approveManagedMachineEnrollment({ prompt,
                correlation: { ...admitted, serverId: params.serverId, operationId: admitted.operationId, taskId },
                respond: answer => respond(answer, { surface: 'mcp', authority: 'account_automation', actionCaller: { kind: 'host' },
                    runtimeAccountId: accountId, serverId: params.serverId, serverIdentityId: params.serverIdentityId, signal: params.signal }) });
            if (answered && typeof answered === 'object' && 'ok' in answered && answered.ok === false) {
                logger.warn('[managed] The admitted acquire could not sign its guest in', {
                    managedId: admitted.managedId, operationId: admitted.operationId, errorCode: (answered as { errorCode?: unknown }).errorCode });
            }
            return;
        }
        // An earlier setup question belongs to the person; follow the next revision for the sign-in.
        sinceRevision = snapshot.revision;
    }
}
