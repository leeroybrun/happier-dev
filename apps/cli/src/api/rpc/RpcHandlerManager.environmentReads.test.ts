import { expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { DATABASE_CAPTURE_CLEAR_ACTION_ID_V1, DATABASE_CAPTURE_STATUS_ACTION_ID_V1, DATABASE_DESCRIBE_ACTION_ID_V1, DATABASE_INSIGHTS_SOURCES_READ_ACTION_ID_V1,
    DATABASE_TARGETS_LIST_ACTION_ID_V1,
    TELEMETRY_ENVIRONMENT_ISSUES_READ_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { projectDeploymentReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { ENVIRONMENT_SAVED_HEALTH_READ_ACTION_REF_V1 } from '@happier-dev/protocol/deployments/healthCheckV1';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { ACTION_API_SERVER_ORIGIN } from '@happier-dev/protocol/socketRpc';
import { authorizeMachineRpcRequest } from '../machine/machineRpcAuthorization';
import { RpcHandlerManager } from './RpcHandlerManager';

it('lets Home-admitted Environment reads reach the handler and requires a Machine share for other requests', async () => {
    const serverId = 'srv_home', environmentId = 'environment', machineId = 'controller', installationId = 'installation';
    const manager = new RpcHandlerManager({ scopePrefix: machineId, localMachineId: machineId, encryptionMode: 'e2ee',
        encryptionKey: new Uint8Array(32).fill(5), encryptionVariant: 'dataKey', logger: () => {},
        authorizeRequest: (request, source) => authorizeMachineRpcRequest(request, { machineId,
            resolveCustodianAccountId: async () => 'owner', resolveInstallationId: () => installationId,
            resolveHomeServerIdentityId: async () => serverId,
            // The owner shared this computer with nobody.
            readOwnerShareCustody: () => ({ installed: { token: `header.${Buffer.from(JSON.stringify({ sub: 'owner' })).toString('base64url')}.signature` },
                read: async () => ({ accountId: 'owner', contentRoot: new Uint8Array(32).fill(7), readHistory: async () => null, statement: undefined }) }),
            verifyMachineAdmission: async () => true }, source) });
    const reached = vi.fn();
    const handler = async () => { reached(); return { reached: true }; };
    manager.registerHandler(EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, handler);
    manager.registerHandler(RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW, handler);
    // Replace only the wire boundary. The receiver still opens and authorizes the Home continuation.
    manager.onSocketConnect({ on: vi.fn(), off: vi.fn(), emit: vi.fn() } as unknown as Socket);
    const call = async (actionId: string, input: object, method: string = EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, restrictedTarget?: true) => {
        reached.mockClear();
        const target = { kind: 'machine' as const, machineId };
        const principal = { accountId: 'member', authentication: { kind: 'account' as const, tokenEpoch: 1 }, authority: 'present_user' as const };
        const deploymentReadAdmission = projectDeploymentReadAdmissionV1(actionId, input);
        const sealedForInstallation = deploymentReadAdmission && ('telemetryCollector' in deploymentReadAdmission || 'savedHealthWatcher' in deploymentReadAdmission)
            ? { telemetryCollectorCodec: true as const } : {};
        const envelope = { v: 2 as const, requestId: 'environment-read', target, deploymentReadAdmission, ...sealedForInstallation,
            payload: { t: 'encrypted' as const, c: 'sealed-input' } };
        const requestId = 'a'.repeat(32);
        const continuation = method === RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW
            ? { continuation: true as const, requestId, continuationReturn: { requestId, socketId: 'app' } } : {};
        const result = await manager.handleRequest({ method: `${machineId}:${method}`, authorization: ACTION_API_SERVER_ORIGIN, ...continuation,
            machineAdmission: { actorAccountId: 'member', custodianAccountId: 'owner', machineId, installationId, encryptionMode: 'e2ee', role: 'use' },
            params: { actionId, principal, envelope, placement: { machineId, target }, executionAuthorization: { v: 1, token: 'checked-by-the-action-executor',
                binding: { actionId, accountId: 'member', authentication: principal.authentication, target, machineId, installationId,
                    custodianAccountId: 'owner', serverIdentityId: serverId, admittedMachineRole: 'use', requestId: envelope.requestId,
                    accountEncryptionMode: 'e2ee', ...(restrictedTarget ? { restrictedTarget } : {}),
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), deploymentReadAdmission, ...sealedForInstallation } } },
        }, undefined, 'authenticated_home_socket');
        const refusal = result && typeof result === 'object' && 'errorCode' in result ? result : null;
        return { reached: reached.mock.calls.length, refusal };
    };
    const invoke = (qualifiedId: string, input: object, method?: string) =>
        call(ACTION_INVOKE_ACTION_ID_V1, { action: parseQualifiedPluginActionId(qualifiedId)!, input }, method);
    const source = { kind: 'environment', serverId, environmentId };
    const passed = { reached: 1, refusal: null };
    const refused = { reached: 0, refusal: { errorCode: 'machine_owner_share_required', error: 'The owner has to share this computer with you first.' } };

    expect(await invoke(TELEMETRY_ENVIRONMENT_ISSUES_READ_ACTION_ID_V1, { serverId, environmentId, selection: 'page', limit: 10 }))
        .toEqual(passed);
    expect(await invoke(DATABASE_CAPTURE_STATUS_ACTION_ID_V1, { source })).toEqual(passed);
    expect(await invoke(DATABASE_CAPTURE_STATUS_ACTION_ID_V1, { source }, RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW))
        .toEqual(passed);
    expect(await call(ACTION_INVOKE_ACTION_ID_V1, { action: ENVIRONMENT_SAVED_HEALTH_READ_ACTION_REF_V1,
        input: { serverId, environmentId, triggerIds: ['check'] } })).toEqual(passed);

    const describe = { action: parseQualifiedPluginActionId(DATABASE_DESCRIBE_ACTION_ID_V1)!, input: {
        operation: 'describe', target: { kind: 'deployment_service', environment: { serverId, environmentId, projectSourceId: 'source' },
            deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'app' },
    } };
    expect(await call(ACTION_INVOKE_ACTION_ID_V1, describe, RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW, true))
        .toEqual(passed);
    // The same database's insight sources stay behind the Machine share, as at Home.
    const sources = { action: parseQualifiedPluginActionId(DATABASE_INSIGHTS_SOURCES_READ_ACTION_ID_V1)!, input: { target: describe.input.target } };
    expect(projectDeploymentReadAdmissionV1(ACTION_INVOKE_ACTION_ID_V1, sources)).toMatchObject({ databaseTarget: describe.input.target });
    expect(await call(ACTION_INVOKE_ACTION_ID_V1, sources, RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW, true))
        .toMatchObject(refused);
    expect(await call(ACTION_INVOKE_ACTION_ID_V1, describe, RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW))
        .toMatchObject(refused);

    // Changing the collector's telemetry is not a read.
    expect(await invoke(DATABASE_CAPTURE_CLEAR_ACTION_ID_V1, { source })).toMatchObject(refused);
    expect(await invoke(DATABASE_TARGETS_LIST_ACTION_ID_V1, { scope: { kind: 'environment',
        environment: { serverId, projectSourceId: 'source', environmentId } } })).toMatchObject(refused);
    const placed = { serverId, environmentId, targetLinkId: 'link', machineId };
    expect(await call('deployments.logs.read', { ...placed, deploymentId: 'deployment', installationId, kind: 'runtime' })).toMatchObject(refused);
    expect(await call('deployments.health.current', placed)).toMatchObject(refused);
    expect(await call('deployments.health.current', placed, EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, true)).toEqual(passed);
    expect(await call(ACTION_INVOKE_ACTION_ID_V1, {
        action: parseQualifiedPluginActionId(DATABASE_TARGETS_LIST_ACTION_ID_V1)!,
        input: { scope: { kind: 'environment', environment: { serverId, projectSourceId: 'source', environmentId } } },
    }, EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, true)).toEqual(passed);
});
