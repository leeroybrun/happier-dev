import { expect, vi } from 'vitest';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { SCM_GIT_ACTION_SPECS } from '@happier-dev/protocol/actions/scmGitActionSpecs';
import { createPlainSessionCurrentProjectionRecordFixture, createSessionFixture } from '../fixtures/sessionFixtures';
import { createHydratedPlainMachineFixture } from '../fixtures/machineFixtures';
import { createEmptyAccountBootstrapHttpResponse } from '../fixtures/accountBootstrapHttpBoundary';
import { installSessionOpsNetworkBoundary } from './sessionOpsNetworkBoundary';
import { loadSyncSingletonForTests } from './syncSingletonLoader';

export async function installScmHookActionHome() {
    const boundary = await installSessionOpsNetworkBoundary();
    await loadSyncSingletonForTests();
    const { serveSessionActionHome } = await import('./sessionActionHome');
    const { storage } = await import('@/sync/domains/state/storage');
    const { resetScopedMachineTransportCacheForTests } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcPool');
    const { serverScopedRpcSocketPool } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcSocketPool');
    const { resetServerReachabilitySupervisors } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
    const serverUrl = 'https://scm-hooks.example.test';
    const serverIdentityId = 'srv_scm_hooks';
    const accountId = 'scm-account';
    const machineId = 'machine-1';
    const rpc = vi.fn<(sessionId: string, method: string, request: unknown) => Promise<unknown>>();
    const actionsSettingsV1 = ActionsSettingsV1Schema.parse({ v: 1, actions: {},
        approvalWaivedSurfaces: Object.fromEntries(SCM_GIT_ACTION_SPECS.map(spec => [spec.id, ['ui']])),
    });
    let home: Awaited<ReturnType<typeof serveSessionActionHome>> | undefined;
    let sessionRecord: ReturnType<typeof createPlainSessionCurrentProjectionRecordFixture> | undefined;
    return {
        rpc,
        async start() {
            boundary.resetRequests();
            rpc.mockReset();
            sessionRecord = undefined;
            resetScopedMachineTransportCacheForTests();
            await boundary.addHome(serverUrl, accountId, { serverIdentityId });
            home = await serveSessionActionHome({ homes: [{ key: 'scm', serverUrl, serverIdentityId,
                accountId, currentAccount: true, settings: { actionsSettingsV1 } }],
                route: async request => {
                    if (request.path === '/v2/sessions' || request.path === '/v2/sessions/active') {
                        return Response.json({ sessions: sessionRecord ? [sessionRecord] : [], nextCursor: null, hasNext: false });
                    }
                    if (sessionRecord && request.path === `/v2/sessions/${sessionRecord.id}`) return Response.json({ session: sessionRecord });
                    const init = { method: request.method, headers: request.headers,
                        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }), signal: request.signal };
                    if (request.path === '/v1/machines' || request.path.startsWith('/v1/machines/')) {
                        return await boundary.request(request.url, init);
                    }
                    return createEmptyAccountBootstrapHttpResponse(request.url.pathname + request.url.search, init) ?? undefined;
                },
            });
            boundary.setRpcResponder(async request => {
                if (!sessionRecord) throw new Error('No checkout session fixture has been published');
                expect(request.targetId).toBe(machineId);
                const decoded = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, request.payload,
                    `${request.targetId}:${request.method}`);
                const result = await rpc(sessionRecord.id, request.method, decoded.params);
                return socketRpcCodec.encodeResponse({ mode: 'plain' }, result, decoded.callId);
            });
        },
        publishCheckout(sessionId: string, workspace: string) {
            if (!home) throw new Error('SCM Action Home has not started');
            const serverId = home.serverId;
            const metadata = { path: workspace, host: 'tester.local', machineId };
            sessionRecord = createPlainSessionCurrentProjectionRecordFixture({ id: sessionId, active: true, metadata });
            const machine = createHydratedPlainMachineFixture({ id: machineId, accountId, machine: { activeAt: Date.now() } });
            storage.setState({
                sessions: { [sessionId]: createSessionFixture({ id: sessionId, serverId, active: true, metadata }) },
                machines: { [machine.id]: machine }, machineListByServerId: { [serverId]: [machine] },
            });
        },
        async stop() {
            await serverScopedRpcSocketPool.stopAll();
            await resetServerReachabilitySupervisors();
            await home?.dispose();
            home = undefined;
        },
        dispose: () => boundary.dispose(),
    };
}
