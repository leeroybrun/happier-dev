import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MachineLiveStreamSourceAdmissionV1Schema, MachineLiveStreamStartRequestV1Schema, MACHINE_LIVE_STREAM_RELAY_AUTHORIZATION_AUDIENCE_V1 } from '@happier-dev/protocol/machines/peer/mediation/stream/v1';
import { DaemonMachineLiveStreamSourceAdmitRequestV1Schema } from '@happier-dev/protocol/machines/peer/mediation/stream/relayStartRpcV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { installSessionOpsNetworkBoundary } from '@/dev/testkit/harness/sessionOpsNetworkBoundary';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createMachineFixture, createMachineReadBatchResponseFixture, createPlainSharedMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';

// HTTP, Socket.IO and device credential storage are the only substituted boundaries.
const network = await installSessionOpsNetworkBoundary();
const { startProductionMachineLiveStream: startComputerLiveStream } = await import('@/sync/domains/machines/peer/mediation/stream/productionRoute');
const { storage } = await import('@/sync/domains/state/storageStore');

describe('Computer viewer source admission through the existing stream mint', () => {
    beforeEach(() => { network.resetRequests(); });
    afterAll(async () => { await network.dispose(); });

    it.each(['use', 'manage', 'concealed'] as const)('routes the Capture Ask picker using the exact Home row before inventory loads (%s)', async role => {
        const home = await network.addHome(`https://cold-capture-ask-${role}.test`, `guest-for-capture-${role}`,
            { serverIdentityId: `cold-capture-home-${role}` });
        const machineId = `capture-machine-${role}`;
        const sessionId = 'capture-session';
        const row = role === 'concealed' ? null : createPlainSharedMachineRowFixture({ id: machineId, custodianAccountId: 'machine-owner', role });
        network.setHttpResponder(async (input, init) => {
            const pathname = new URL(String(input)).pathname;
            if (pathname === '/v1/machines/read-batch') {
                return createMachineReadBatchResponseFixture(init?.body, id => id === machineId ? row : null);
            }
            return null;
        });
        const list = { targets: [], grants: { capture: 'granted', input: 'denied' } };
        network.setRpcAckResponder(async request => role === 'use' && request.method === RPC_METHODS.DAEMON_COMPUTER_ACTION_EXECUTE
            ? { ok: false, errorCode: 'RPC_FORBIDDEN', error: 'Forbidden', effectAttempted: false,
                failureCause: { phase: 'rpc.admission.machine', errorClass: 'Error', errorCode: 'access_denied', httpStatus: 403 } }
            : { ok: true, result: { protocolVersion: 1, result: list } });
        const { createComputerControlClient } = await import('../computerControlClient');
        const { createFrontDoorActionExecute } = await import('@/sync/ops/actions/frontDoorRuntimeActionExecutor');
        const picker = createComputerControlClient({ serverId: home.id, machineId, sessionId }, createFrontDoorActionExecute());

        const result = await picker.listTargets();
        expect(network.httpRequests.filter(request => request.url === `${home.serverUrl}/v1/machines/read-batch`))
            .toEqual([{ url: `${home.serverUrl}/v1/machines/read-batch`, method: 'POST', token: `Bearer ${home.token}` }]);
        if (role === 'concealed') {
            expect(result).toMatchObject({ ok: false, code: 'RPC_FORBIDDEN' });
            expect(network.requests).toEqual([]);
            return;
        }
        expect(result).toEqual({ ok: true, value: list });
        expect(network.requests).toEqual([expect.objectContaining({ token: home.token, targetId: machineId,
            method: role === 'use' ? RPC_METHODS.DAEMON_COMPUTER_PERSONAL_ACTION_EXECUTE : RPC_METHODS.DAEMON_COMPUTER_ACTION_EXECUTE,
            payload: { sessionId, actionId: 'computer.targets.list', input: { machineId } } })]);
    });

    it.each(['owner', 'manage', 'use'] as const)('opens a Session-less Machine-person source through the existing %s route', async role => {
        const home = await network.addHome(`https://machine-person-${role}.test`, `person-${role}`);
        const machineId = `person-machine-${role}`;
        storage.getState().applyMachines([createMachineFixture({ id: machineId, storageMode: 'plain',
            ...(role !== 'owner' ? { isShared: true, access: { custodian: { accountId: 'owner', displayName: 'Owner' },
                role, resourceMode: 'plain', accessState: 'ready' } } : {}),
        })], false, { sourceServerId: home.id });
        const selection = { consentGranted: false, approvalDisplay: { machineDisplayName: 'Studio', requiresTargetSelection: true } };
        network.setRpcResponder(async request => {
            expect(request.method).toBe(role === 'use' ? RPC_METHODS.DAEMON_COMPUTER_PERSONAL_ACTION_EXECUTE : RPC_METHODS.DAEMON_COMPUTER_ACTION_EXECUTE);
            expect(request.payload).toEqual({ actionId: 'computer.target.get', input: { machineId } });
            return { protocolVersion: 1, result: selection };
        });
        const { executeComputerActionViaMachineRpc } = await import('./machineRpc');
        expect(await executeComputerActionViaMachineRpc({ machineId, serverId: home.id, accountId: home.accountId,
            actionId: 'computer.target.get', input: { machineId },
        })).toEqual(selection);
    });

    it.each(['reply', 'ack', 'method-refusal'] as const)('carries an owner refusal to the Computer selection projection (%s)', async carrier => {
        const home = await network.addHome(`https://computer-action-refusal-${carrier}.test`, `computer-refused-${carrier}`);
        const machineId = `refused-computer-${carrier}`;
        storage.getState().applyMachines([createMachineFixture({ id: machineId, storageMode: 'plain' })], false, { sourceServerId: home.id });
        const failureCause = { phase: 'rpc.admission.machine', errorClass: 'Error', errorCode: 'machine_unavailable', httpStatus: 403 };
        const refusal = { ok: false, errorCode: carrier === 'method-refusal' ? 'RPC_METHOD_NOT_FOUND' : 'RPC_FORBIDDEN',
            error: carrier === 'method-refusal' ? 'Method not found' : 'Forbidden', effectAttempted: false, failureCause } as const;
        const expected = carrier === 'ack' ? refusal : { ...refusal, requestId: 'computer-selection-request' };
        if (carrier === 'reply') network.setRpcResponder(async () => ({ protocolVersion: 1, result: expected }));
        else if (carrier === 'method-refusal') network.setRpcResponder(async () => expected);
        else network.setRpcAckResponder(async () => refusal);
        const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
        const { createUnavailableRuntimeActionExecutor } = await import('@happier-dev/protocol/actions/executor/dispatch');
        const { createActionExecutorBoundaryFixture } = await import('@/dev/testkit/fixtures/actionExecutorBoundary');
        const { createComputerRuntimeActionExecutor } = await import('./runtimeActionExecutor');
        const { getComputerSessionProjection } = await import('../computerControlClient');
        const executor = createActionExecutor(createActionExecutorBoundaryFixture({
            runtimeActionExecute: createComputerRuntimeActionExecutor({ fallback: createUnavailableRuntimeActionExecutor() }),
        }));
        const scope = { machineId, serverId: home.id, source: { kind: 'machine-person' as const, personId: home.accountId } };
        const projection = getComputerSessionProjection(scope, executor.execute);
        const unsubscribe = projection.subscribe(() => {});
        try {
            await projection.refresh();
            expect(projection.getSnapshot().actionFailure).toMatchObject({
                ...expected,
                error: expected.errorCode,
            });
        } finally { unsubscribe(); }
    });

    it.each(['use', 'manage', 'owner'] as const)('admits the exact selected source for shared %s routing', async role => {
        const home = await network.addHome(`https://computer-stream-${role}.test`, `stream-${role}-account`);
        const machineId = `stream-${role}-machine`;
        const sourceId = `opaque-${role}-source`;
        const events: string[] = [];
        const sourceAdmission = MachineLiveStreamSourceAdmissionV1Schema.parse({
            payload: { version: 1, machineId, installationId: 'installation', accountId: 'machine-owner',
                liveStreamSourceAdmission: { homeServerIdentityId: home.id, actorAccountId: home.accountId,
                    streamFamily: 'screen', sourceId, sourceOccurrenceId: 'registered-occurrence' } },
            proof: { version: 1, algorithm: 'ed25519', signature: Buffer.from(new Uint8Array(64).fill(4)).toString('base64url') },
        });
        let mintedBody: unknown;
        network.setRpcResponder(async request => {
            events.push('admit');
            expect(request.serverUrl).toBe(home.serverUrl);
            expect(request.token).toBe(home.token);
            expect(request.targetId).toBe(machineId);
            expect(request.method).toBe(RPC_METHODS.DAEMON_MACHINE_LIVE_STREAM_SOURCE_ADMIT);
            expect(DaemonMachineLiveStreamSourceAdmitRequestV1Schema.parse(request.payload)).toEqual({
                protocolVersion: 1, machineId, sourceId, streamFamily: 'screen',
            });
            return { protocolVersion: 1, result: { ok: true, sourceAdmission } };
        });
        network.setHttpResponder(async (input, init) => {
            const path = new URL(String(input)).pathname;
            if (path === '/v1/features') return Response.json(createRootLayoutFeaturesResponse({ features: {
                machines: { enabled: true, liveStream: { enabled: true, directPeer: { enabled: true }, serverRouted: { enabled: true } } },
            } }));
            if (path === '/v1/machines/peer/mediation/route-grants') {
                events.push('mint');
                mintedBody = JSON.parse(String(init?.body));
                return Response.json({ ok: true, relayAuthorization: { payload: {
                    v: role !== 'owner' ? 2 : 1, grantId: 'server-grant', accountId: 'machine-owner',
                    sourceMachineId: machineId, targetMachineId: machineId, flowKind: 'live_stream', routeKind: 'server_relay',
                    streamId: 'viewer-stream', streamFamily: 'screen', sourceId, viewerSocketId: 'viewer-tab',
                    viewerCodecs: ['image.frame.v1'], iat: 1, exp: 2, aud: MACHINE_LIVE_STREAM_RELAY_AUTHORIZATION_AUDIENCE_V1,
                    ...(role !== 'owner' ? { viewerAccountId: home.accountId, sourceMachineInstallationId: 'installation',
                        personalSourceAdmission: sourceAdmission.payload.liveStreamSourceAdmission } : {}),
                }, signature: { keyId: 'server-key', alg: 'Ed25519', valueBase64Url: 'signedbyserver' } } });
            }
            return null;
        });
        storage.getState().applyMachines([createMachineFixture({ id: machineId, storageMode: 'plain',
            ...(role !== 'owner' ? { isShared: true, access: { custodian: { accountId: 'machine-owner', displayName: 'Owner' },
                role, resourceMode: 'plain', accessState: 'ready' } } : {}),
        })], false, { sourceServerId: home.id });
        const result = await startComputerLiveStream({ serverId: home.id, sourceMachineId: machineId,
            targetMachineId: machineId, sourceId, streamId: 'viewer-stream', streamFamily: 'screen',
            routeKind: 'server_relay', viewerSocketId: 'viewer-tab', caps: {}, viewerCodecs: ['image.frame.v1'] });
        expect(result).toMatchObject({ ok: true, startRequest: { sourceId, viewerSocketId: 'viewer-tab',
            authorization: { payload: { v: role !== 'owner' ? 2 : 1 } } } });
        if (role !== 'owner') expect(result).toMatchObject({ startRequest: { authorization: { payload: {
            personalSourceAdmission: sourceAdmission.payload.liveStreamSourceAdmission,
        } } } });
        expect(events).toEqual(role !== 'owner' ? ['admit', 'mint'] : ['mint']);
        expect(mintedBody).toMatchObject({ machineId, viewerSocketId: 'viewer-tab', scope: { sourceId } });
        if (role !== 'owner') expect(mintedBody).toHaveProperty('sourceAdmission', sourceAdmission);
        else expect(mintedBody).not.toHaveProperty('sourceAdmission');
    });

    it('keeps a source owner refusal visible without minting a grant', async () => {
        const home = await network.addHome('https://computer-stream-refusal.test', 'stream-refused-account');
        network.setHttpResponder(async request => new URL(String(request)).pathname === '/v1/features'
            ? Response.json(createRootLayoutFeaturesResponse({ features: {
                machines: { enabled: true, liveStream: { enabled: true, directPeer: { enabled: true }, serverRouted: { enabled: true } } },
            } })) : null);
        const machineId = 'refused-machine';
        storage.getState().applyMachines([createMachineFixture({ id: machineId, storageMode: 'plain', isShared: true,
            access: { custodian: { accountId: 'owner', displayName: 'Owner' }, role: 'use', resourceMode: 'plain', accessState: 'ready' },
        })], false, { sourceServerId: home.id });
        network.setRpcResponder(async () => ({ protocolVersion: 1, result: { ok: false, reasonCode: 'capture_source_denied' } }));
        const result = await startComputerLiveStream({ serverId: home.id, sourceMachineId: machineId,
            targetMachineId: machineId, sourceId: 'foreign-source', streamId: 'viewer-stream', streamFamily: 'screen',
            routeKind: 'server_relay', caps: {} });
        expect(result).toEqual({ ok: false, reasonCode: 'capture_source_denied' });
        expect(network.httpRequests.some(request => new URL(request.url).pathname.endsWith('/route-grants'))).toBe(false);
    });

    it.each([1, 2] as const)('delivers a v%s carrier through its compatible existing relay owner', async version => {
        const home = await network.addHome(`https://computer-carrier-${version}.test`, `carrier-${version}-account`);
        const machineId = `carrier-${version}-machine`;
        storage.getState().applyMachines([createMachineFixture({ id: machineId, storageMode: 'plain' })], false, { sourceServerId: home.id });
        const base = { sourceMachineId: machineId, targetMachineId: machineId, routeKind: 'server_relay',
            streamId: 'viewer-stream', streamFamily: 'screen', sourceId: 'opaque-source', viewerSocketId: 'viewer-tab' };
        const startRequest = MachineLiveStreamStartRequestV1Schema.parse({ v: 1, ...base,
            authorization: { payload: { v: version, ...base, grantId: 'server-grant', accountId: 'machine-owner',
                flowKind: 'live_stream', iat: 1, exp: 2, aud: MACHINE_LIVE_STREAM_RELAY_AUTHORIZATION_AUDIENCE_V1,
                ...(version === 2 ? { viewerAccountId: home.accountId, sourceMachineInstallationId: 'installation',
                    personalSourceAdmission: { homeServerIdentityId: home.id, actorAccountId: home.accountId,
                        streamFamily: 'screen', sourceId: 'opaque-source', sourceOccurrenceId: 'registered-occurrence' } } : {}) },
                signature: { keyId: 'server-key', alg: 'Ed25519', valueBase64Url: 'signedbyserver' } },
        });
        let observedMethod: string | null = null;
        network.setRpcResponder(async request => {
            observedMethod = request.method;
            expect(request.payload).toMatchObject({ protocolVersion: 1, machineId, startRequest });
            return { protocolVersion: 1, result: { ok: true, streamId: startRequest.streamId } };
        });
        const { startMachineLiveStreamRelayViaMachineRpc } = await import('@/sync/domains/machines/peer/mediation/stream/relayStartRpc');
        expect(await startMachineLiveStreamRelayViaMachineRpc({ machineId, serverId: home.id, startRequest }))
            .toEqual({ ok: true, streamId: startRequest.streamId });
        expect(observedMethod).toBe(version === 2 ? RPC_METHODS.DAEMON_MACHINE_LIVE_STREAM_PERSONAL_RELAY_START : RPC_METHODS.DAEMON_LIVE_STREAM_RELAY_START);
    });
});
