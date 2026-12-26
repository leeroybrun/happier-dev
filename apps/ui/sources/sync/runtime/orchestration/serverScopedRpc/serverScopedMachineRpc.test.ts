import { installationRecipientFixture, machineRowKeysFixture, installationXWingFixture } from '../../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RPC_ERROR_CODES, RPC_METHODS, SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS } from '@happier-dev/protocol/rpc';
import { SOCKET_RPC_EVENTS, type SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import { MACHINE_ACCESS_CLASS_HTTP_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/v1';
import type { FilesystemDownloadInput, FilesystemDownloadOutput, FilesystemUploadInput, FilesystemUploadOutput } from '@happier-dev/protocol/actions/filesystemActionFamily';
import { readRpcRequestDisposition, socketRpcCodec } from '@happier-dev/sync-client';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createLegacyAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { serveAccountHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { createAccountTokenForTests } from '@/dev/testkit/harness/homeGovernanceHarness';
import { publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import * as deviceLocalStorage from '@/auth/storage/deviceLocalStorage';
import { TokenStorage, type AuthCredentials } from '@/auth/storage/tokenStorage';
import { resetServerFeaturesClientForTests } from '@/sync/api/capabilities/serverFeaturesClient';
import { resetRunnerCreatorMachineContentKeyTrustProjectionForTests } from '@/sync/domains/ephemeralRunner/runnerCreatorMachineContentKeyTrust';
import {
    clearMachineRequestReachabilityForTest,
    readMachineRequestReachabilityObservation,
    recordMachineRequestFailed,
} from '@/sync/domains/machines/reachability/machineReachability';
import { getActiveServerSnapshot, setActiveServer } from '@/sync/domains/server/serverRuntime';
import { storage } from '@/sync/domains/state/storageStore';
import { Encryption } from '@/sync/encryption/encryption';
import { resolveScopedAccountEncryption } from '@/sync/encryption/scopedAccountEncryption';
import { syncPerformanceTelemetry } from '@/sync/runtime/syncPerformanceTelemetry';
import { pushRuntimeFetchOverlay, type RuntimeFetch } from '@/utils/system/runtimeFetch';
import { publishAppliedActiveServerSnapshot } from '../appliedActiveServerRuntime';
import { machineRpcWithServerScope } from './serverScopedMachineRpc';
import { resetScopedMachineTransportCacheForTests } from './serverScopedRpcPool';
import { serverScopedRpcSocketPool } from './serverScopedRpcSocketPool';

// Two saved Homes with real sign-ins, Account encryption, Home connection, routing policy, socket
// pool and RPC codec. Only HTTP bytes, the Socket.IO SDK and the confirmation dialog are replaced.
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ confirmResult: true }).module);
vi.mock('socket.io-client', async (importOriginal) =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));

type HomeKey = 'a' | 'b';
type MachineCall = Readonly<{
    home: HomeKey;
    socket: Socket;
    machineId: string;
    method: string;
    /** What the Machine reads after opening the request. */
    params: unknown;
    wire: SocketRpcRequestPayload;
}>;
type Refusal = Readonly<{ ok: false; error: string; errorCode?: string }>;

const URLS = { a: 'https://server-a.example.test', b: 'https://server-b.example.test' } as const;
const MACHINE = 'machine-1';
const machineDataKey = new Uint8Array(32).fill(17);
const accountSecret = { a: new Uint8Array(32).fill(97), b: new Uint8Array(32).fill(98) } as const;

const sockets: Array<Readonly<{ home: HomeKey; socket: Socket }>> = [];
const calls: MachineCall[] = [];
const cancelled: unknown[] = [];
const rows: Record<HomeKey, Map<string, unknown>> = { a: new Map(), b: new Map() };
/** Holds the next dials to one Home until released. */
const heldDials = new Map<HomeKey, Promise<void>>();
let features: unknown = null;
let answer: (call: MachineCall) => unknown = () => ({ ok: true });
let refuse: (call: MachineCall) => Refusal | null | Promise<Refusal | null> = () => null;
let homes: Awaited<ReturnType<typeof serveAccountHomes>> | null = null;
let credentials: Record<HomeKey, AuthCredentials>;

// The Machine holds the same data key; it opens requests and seals replies with the real codec.
const machineOwner = await Encryption.create(new Uint8Array(32).fill(5));
await machineOwner.initializeMachines(new Map([[MACHINE, machineDataKey]]));
const machineCipher = machineOwner.getMachineEncryption(MACHINE)!;

installDisconnectedServerSocketBoundary((socket, homeUrl) => {
    const home: HomeKey = homeUrl === URLS.b ? 'b' : 'a';
    sockets.push({ home, socket });
    configureConnectedServerSocketBoundary(socket);
    const connect = socket.connect;
    socket.connect = () => {
        const held = heldDials.get(home);
        if (!held) return connect.call(socket);
        void held.then(() => connect.call(socket));
        return socket;
    };
    const emit = socket.emit.bind(socket);
    socket.emit = (event: string, ...args: unknown[]) => {
        if (event === SOCKET_RPC_EVENTS.CANCEL) cancelled.push(args[0]);
        return emit(event, ...args);
    };
    socket.emitWithAck = async (event: string, payload: unknown) => {
        if (event !== SOCKET_RPC_EVENTS.CALL) return { v: 1, ok: true, admittedSessionIds: [] };
        const wire = payload as SocketRpcRequestPayload;
        const content = typeof wire.params === 'string' ? { mode: 'e2ee' as const, cipher: machineCipher } : { mode: 'plain' as const };
        const request = await socketRpcCodec.decodeRequestParams(content, wire.params, wire.method);
        const separator = wire.method.indexOf(':');
        const call: MachineCall = { home, socket, machineId: wire.method.slice(0, separator),
            method: wire.method.slice(separator + 1), params: request.params, wire };
        calls.push(call);
        const refusal = await refuse(call);
        if (refusal) return refusal;
        return { ok: true, result: await socketRpcCodec.encodeResponse(content, await answer(call), request.callId) };
    };
});
await loadSyncSingletonForTests();

function plainRow(home: HomeKey, id = MACHINE) {
    return createPlainMachineRowFixture({ id, accountId: `account-${home}` });
}

/** A row whose data key is sealed for this Account, as an end-to-end encrypted Home returns it. */
async function sealedRow(home: HomeKey, id = MACHINE) {
    const owner = await Encryption.create(accountSecret[home]);
    const row = plainRow(home, id);
    return { ...row, metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
        dataEncryptionKey: Buffer.from(await owner.encryptEncryptionKey(machineDataKey, { suite: 'legacy', purpose: 'machine' })).toString('base64'),
        access: { ...row.access, resourceMode: 'e2ee' as const } };
}

async function readMachineRows(home: HomeKey, body: unknown, headers: Headers): Promise<Response> {
    // The Home states the access class only when asked for it. A malformed class is put in after the
    // fixture checked the row, so the App's own parsing sees it.
    const wantsAccessClass = headers.get(MACHINE_ACCESS_CLASS_HTTP_HEADER_V1) === '1';
    const withoutClass = (row: unknown) => row === null ? null : { ...(row as object), accessClass: undefined };
    const reply = await createMachineReadBatchResponseFixture(body, id => withoutClass(rows[home].get(id) ?? null)).json();
    return Response.json({ results: reply.results.map((result: { machineId: string; machine?: object }) => result.machine && wantsAccessClass
        ? { ...result, machine: { ...result.machine, accessClass: (rows[home].get(result.machineId) as { accessClass?: unknown }).accessClass } }
        : result) });
}

/** Home A is the applied one, as in the App; Home B is another saved Home. */
async function openHomes(mode: Partial<Record<HomeKey, 'plain' | 'e2ee'>> = {}, tokenOnly?: HomeKey) {
    // A background read can outlive its case. With no Home open it gets a refusal and never the real network.
    vi.stubGlobal('fetch', async () => Response.json({ error: 'not_found' }, { status: 404 }));
    credentials = { a: { token: createAccountTokenForTests('account-a', { currentAccount: true }) }, b: { token: createAccountTokenForTests('account-b') } };
    for (const key of ['a', 'b'] as const) {
        if (mode[key] === 'e2ee' && key !== tokenOnly) credentials[key] = { token: credentials[key].token, secret: Buffer.from(accountSecret[key]).toString('base64url') };
    }
    const spec = (key: HomeKey) => ({ key, serverUrl: URLS[key], serverIdentityId: `srv_server_${key}`, accountId: `account-${key}`,
        accountMode: mode[key] ?? 'plain', credentials: credentials[key],
        ...(mode[key] === 'e2ee' ? { encryptionCurrentness: () => createLegacyAccountEncryptionCurrentnessFixture({ secret: accountSecret[key] }) } : {}) });
    homes = await serveAccountHomes({ homes: [spec('b'), spec('a')], route: request => {
        if (request.path === '/v1/machines/read-batch') return readMachineRows(request.home as HomeKey, request.body, request.headers);
        if (request.path === '/v1/features' || request.path === '/v1/features/authenticated') return features ? Response.json(features) : undefined;
        return undefined;
    } });
    await vi.waitFor(() => expect(sockets.some(({ home, socket }) => home === 'a' && socket.connected)).toBe(true));
    return { a: homes.homes.a!, b: homes.homes.b! };
}

/** The applied Home's Machine list as Sync holds it. */
async function applyMachines(...ids: string[]) {
    const machines = ids.map(id => createMachineFixture({ id, activeAt: Date.now(), storageMode: 'plain', access: plainRow('a', id).access }));
    await publishMachineInventoryForTest({ serverId: homes!.homes.a!.id, accountId: 'account-a' }, machines);
}

const rowReads = (home: HomeKey) => homes!.httpRequests.filter(request => request.home === home && request.path === '/v1/machines/read-batch').length;
const socketsTo = (home: HomeKey) => sockets.filter(entry => entry.home === home).length;
const transferFeatures = () => createRootLayoutFeaturesResponse({ features: { machines: {
    enabled: true, transfer: { enabled: true, directPeer: { enabled: true }, serverRouted: { enabled: true } } } } });

function overlayFetch(handle: (url: URL, init: RequestInit | undefined) => Promise<Response | null | undefined>) {
    const dispose = pushRuntimeFetchOverlay((next: RuntimeFetch) => async (input, init) =>
        await handle(new URL(String(input)), init) ?? await next(input, init));
    disposers.push(dispose);
}
const disposers: Array<() => void> = [];

describe('machineRpcWithServerScope', () => {
    afterEach(async () => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        for (const dispose of disposers.splice(0).reverse()) dispose();
        heldDials.clear();
        await serverScopedRpcSocketPool.stopAll();
        await homes?.dispose();
        homes = null;
        sockets.length = 0;
        calls.length = 0;
        cancelled.length = 0;
        rows.a.clear();
        rows.b.clear();
        features = null;
        answer = () => ({ ok: true });
        refuse = () => null;
        storage.setState({ machines: {}, machineListByServerId: {}, machineListStatusByServerId: {} });
        resetScopedMachineTransportCacheForTests();
        resetServerFeaturesClientForTests();
        resetRunnerCreatorMachineContentKeyTrustProjectionForTests();
        syncPerformanceTelemetry.configure({ enabled: false });
        syncPerformanceTelemetry.reset();
        clearMachineRequestReachabilityForTest();
    });

    it('preserves a scoped daemon refusal through the public handoff status reader', async () => {
        const { b } = await openHomes({ b: 'e2ee' });
        rows.b.set(MACHINE, await sealedRow('b'));
        refuse = () => ({ ok: false, error: 'Target denied handoff status', errorCode: RPC_ERROR_CODES.FORBIDDEN });
        const { getSessionHandoffStatus } = await import('@/sync/ops/sessionHandoffs');
        await expect(getSessionHandoffStatus({ machineId: MACHINE, handoffId: 'handoff-1', serverId: b.id }))
            .resolves.toMatchObject({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN, errorMessage: 'Target denied handoff status' });
        expect(calls).toMatchObject([{ home: 'b', machineId: MACHINE, params: { handoffId: 'handoff-1' } }]);
    });

    it.each(['envelope', 'custody'] as const)('rejects unavailable Machine %s before dispatch and retires its previous cipher', async (failure) => {
        const { b } = await openHomes({ b: 'e2ee' });
        const encryption = await resolveScopedAccountEncryption({ serverId: b.id, serverUrl: URLS.b, credentials: credentials.b });
        if (!encryption) throw new Error('Expected Home B Account encryption');
        await encryption.initializeMachines(new Map([[MACHINE, new Uint8Array(32).fill(2)]]));
        rows.b.set(MACHINE, { ...await sealedRow('b'), dataEncryptionKey: failure === 'envelope' ? 'invalid-present-envelope' : null });
        if (failure === 'custody') vi.spyOn(deviceLocalStorage, 'readDeviceLocalStorageString').mockRejectedValue(new Error('storage unavailable'));

        await expect(machineRpcWithServerScope({ serverId: b.id, machineId: MACHINE,
            method: RPC_METHODS.SPAWN_HAPPY_SESSION, payload: { directory: '/work' } }))
            .rejects.toMatchObject({ rpcErrorCode: 'MACHINE_ENCRYPTION_UNAVAILABLE' });
        expect(calls).toEqual([]);
        expect(encryption.getMachineEncryption(MACHINE)).toBeNull();
    });

    it('records a successful filesystem read after a request failure at the shared machine RPC choke point', async () => {
        const { a } = await openHomes();
        await applyMachines(MACHINE);
        const scope = { serverId: a.id, accountId: 'account-a' };
        recordMachineRequestFailed({ ...scope, machineId: MACHINE });
        const payload = { rootPath: '/repo', path: '/repo' };

        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: RPC_METHODS.DAEMON_FILESYSTEM_LIST_DIRECTORY, payload }))
            .resolves.toEqual({ ok: true });

        expect(calls).toMatchObject([{ home: 'a', machineId: MACHINE, method: RPC_METHODS.DAEMON_FILESYSTEM_LIST_DIRECTORY, params: payload }]);
        const answered = readMachineRequestReachabilityObservation(scope, MACHINE);
        expect(answered).toMatchObject({ outcome: 'succeeded' });
        expect(answered).toHaveProperty('lastAnsweredAtMs', answered?.observedAtMs);
    });

    it('binds an omitted target to the applied Home while another Home is staged', async () => {
        const { b } = await openHomes();
        rows.a.set(MACHINE, plainRow('a'));
        rows.b.set(MACHINE, plainRow('b'));
        const applied = getActiveServerSnapshot();
        await setActiveServer({ serverId: b.id });
        publishAppliedActiveServerSnapshot(applied, false);

        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: RPC_METHODS.DAEMON_MEMORY_STATUS,
            payload: { includeWorkers: true } })).resolves.toEqual({ ok: true });

        expect(calls).toMatchObject([{ home: 'a', params: { includeWorkers: true } }]);
        expect(rowReads('b')).toBe(0);
    });

    it('delivers a call without a usable direct route over the applied Home connection, with its authorization and no reply deadline', async () => {
        await openHomes();
        await applyMachines(MACHINE);
        const authorization = { kind: SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS.SESSION_WRITE, sessionId: 'sess_1' } as const;
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: RPC_METHODS.DAEMON_MEMORY_STATUS, payload: { includeWorkers: true } }))
            .resolves.toEqual({ ok: true });
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: 'method-test', payload: { value: 1 }, authorization }))
            .resolves.toEqual({ ok: true });

        expect(calls.map(({ home, method, params }) => ({ home, method, params }))).toEqual([
            { home: 'a', method: RPC_METHODS.DAEMON_MEMORY_STATUS, params: { includeWorkers: true } },
            { home: 'a', method: 'method-test', params: { value: 1 } },
        ]);
        expect(calls[1]!.wire.authorization).toEqual(authorization);
        for (const { wire } of calls) expect(wire.timeoutMs ?? null).toBeNull();
        expect(socketsTo('a')).toBe(1);
        const { readCachedMachineRpcDirectRoute } = await import('@/sync/domains/transfers/runtime/transferRouteCache');
        expect(readCachedMachineRpcDirectRoute({ serverId: homes!.homes.a!.id, remoteMachineId: MACHINE })).toEqual({ status: 'unknown' });
    });

    it.each([true, false])('relays live voice audio only when the Home allows it (%s)', async (allowed) => {
        const caps = { maxBitrateBps: 64_000, maxFramesPerSecond: 50, maxFrameBytes: 16_000, maxDurationMs: 60_000, maxTotalBytes: 1_000_000,
            maxConcurrentStreamsPerAccount: 2, maxConcurrentStreamsPerSocket: 1, maxConcurrentStreamsPerMachine: 1 };
        features = { features: { machines: { enabled: true, liveStream: { enabled: true, serverRouted: { enabled: allowed } } } },
            capabilities: { machines: { liveStream: { serverRouted: { caps: allowed ? caps : null, disabledReason: allowed ? null : 'disabled' } } } } };
        await openHomes();
        await applyMachines(MACHINE);
        resetServerFeaturesClientForTests();
        const pending = machineRpcWithServerScope({ machineId: MACHINE, method: RPC_METHODS.DAEMON_VOICE_INFERENCE_STT_STREAM_CHUNK,
            payload: { streamId: 'stream-1', seq: 1 } });
        if (allowed) {
            await expect(pending).resolves.toEqual({ ok: true });
            expect(calls).toMatchObject([{ home: 'a', params: { streamId: 'stream-1', seq: 1 } }]);
        } else {
            await expect(pending).rejects.toMatchObject({ code: 'MACHINE_RPC_RELAY_FALLBACK_DISABLED' });
            expect(calls).toEqual([]);
        }
    });

    it('keeps an RPC that names the applied Account on its connection and refuses another Account', async () => {
        const { a } = await openHomes();
        await applyMachines(MACHINE);
        const request = { serverId: a.id, machineId: MACHINE, method: 'method-test', payload: {} };
        await expect(machineRpcWithServerScope({ ...request, accountId: 'account-a' })).resolves.toEqual({ ok: true });
        expect(calls).toHaveLength(1);
        expect(socketsTo('a')).toBe(1);

        await expect(machineRpcWithServerScope({ ...request, accountId: 'account-b', timeoutMs: 1_000 })).rejects.toThrow('requested Account');
        expect(calls).toHaveLength(1);
    });

    it('does not send again after an issued call ran out of time', async () => {
        await openHomes();
        await applyMachines(MACHINE);
        answer = () => new Promise<never>(() => {});
        const onIssued = vi.fn();
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: RPC_METHODS.SPAWN_HAPPY_SESSION,
            payload: { sessionId: 'session-1' }, timeoutMs: 25, onIssued })).rejects.toMatchObject({ code: 'MACHINE_RPC_TIMEOUT', scope: 'active', timeoutMs: 25 });
        expect(onIssued).toHaveBeenCalledOnce();
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: 'daemon.sessionHandoff.prepareTarget',
            payload: { handoffId: 'handoff_1' }, timeoutMs: 25 })).rejects.toMatchObject({ code: 'MACHINE_RPC_TIMEOUT', timeoutMs: 25 });
        expect(calls).toHaveLength(2);
        expect(socketsTo('a')).toBe(1);
    });

    it('keeps an admitted exact observation past the setup timeout without replay', async () => {
        await openHomes();
        await applyMachines(MACHINE);
        const reply = createDeferred<unknown>();
        const issued = createDeferred<void>();
        answer = () => { issued.resolve(); return reply.promise; };
        vi.useFakeTimers();
        const pending = machineRpcWithServerScope({ machineId: MACHINE, method: 'execution.run.get', payload: { runId: 'run-1' },
            operationTimeoutMs: null, onIssued: () => undefined });
        const settled = vi.fn();
        void pending.then(settled, settled);
        await issued.promise;
        await vi.advanceTimersByTimeAsync(31_000);
        expect(settled).not.toHaveBeenCalled();
        reply.resolve({ run: { runId: 'run-1', status: 'running' } });
        await expect(pending).resolves.toMatchObject({ run: { status: 'running' } });
        expect(calls).toHaveLength(1);
        expect(calls[0]!.wire.timeoutMs ?? null).toBeNull();
    });

    it.each(['daemon.filesystem.upload', 'daemon.filesystem.download'] as const)('keeps concrete transfer custody mounted while blocking approval is pending (%s)', async (actionId) => {
        features = transferFeatures();
        const { a } = await openHomes();
        const { createExternalActionAccountHttpBoundary } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const approved = createDeferred<unknown>();
        const requested = createDeferred<void>();
        // Finite transfer Actions execute through the Home; the pending execution is the blocking approval.
        const homeBoundary = await createExternalActionAccountHttpBoundary({ serverUrl: URLS.a, serverIdentityId: a.id,
            accountId: 'account-a', machineId: MACHINE, actionId, tokenEpoch: 0,
            execute: async () => { requested.resolve(); return await approved.promise; } });
        overlayFetch(async (url, init) => url.origin === URLS.a ? await homeBoundary.handle(url, init) : null);
        const { callFilesystemTransferAction } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/filesystemTransferActionClient');
        const input = actionId === 'daemon.filesystem.upload'
            ? { rootPath: '/repo', path: 'binary.dat', source: { sourceId: 'source-1', sizeBytes: 0 }, overwrite: false } satisfies FilesystemUploadInput
            : { rootPath: '/repo', path: 'binary.dat', destination: { destinationId: 'destination-1' }, asZip: false } satisfies FilesystemDownloadInput;
        vi.useFakeTimers();
        const pending = callFilesystemTransferAction({ actionId, machineId: MACHINE, serverId: a.id, input });
        const settled = vi.fn();
        void pending.then(settled, settled);
        await Promise.race([requested.promise, pending.then(result => { throw new Error(`Settled before approval: ${JSON.stringify(result)}`); })]);
        await vi.advanceTimersByTimeAsync(31_000);
        expect(settled).not.toHaveBeenCalled();
        const accepted = actionId === 'daemon.filesystem.upload'
            ? { success: true, status: 'accepted', operationId: 'transfer-operation', sourceId: 'source-1',
                prepared: { uploadId: 'upload-1', destDisplayPath: '/repo/binary.dat', expectedSizeBytes: 0,
                    chunkSizeBytes: 64, recipientPublicKeyBase64: Buffer.from(accountSecret.a).toString('base64'), expiresAt: Date.now() + 60_000,
                    endpointCandidates: [] } } satisfies FilesystemUploadOutput
            : { success: true, status: 'accepted', operationId: 'transfer-operation', destinationId: 'destination-1',
                prepared: { transferId: 'download-1', name: 'binary.dat', sizeBytes: 0,
                    manifestHash: `sha256:${'a'.repeat(64)}`, expiresAt: Date.now() + 60_000,
                    endpointCandidates: [] } } satisfies FilesystemDownloadOutput;
        approved.resolve(accepted);
        await expect(pending).resolves.toMatchObject({ status: 'accepted' });
    });

    it('keeps recovery Account custody independent of the completed upload signal and retires it on actual Home credential replacement', async () => {
        const { a } = await openHomes();
        const upload = new AbortController();
        const { captureFilesystemTransferAccountScope } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/filesystemTransferAccountScope');
        const account = await captureFilesystemTransferAccountScope(a.id, upload.signal);
        try {
            expect(account.accountId).toBe('account-a');
            upload.abort();
            expect(account.signal.aborted).toBe(true);
            expect(account.accountLifetime.isCurrent()).toBe(true);
            await homes!.switchAccount('a', 'account-c');
            expect(account.accountLifetime.isCurrent()).toBe(false);
        } finally { account.dispose(); }
    });

    it('refuses a public prepared entry descriptor without replacing its original export custody', async () => {
        const { a } = await openHomes();
        const { copyPreparedFilesystemFile } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/preparedFilesystemCopy');
        await expect(copyPreparedFilesystemFile({ input: { kind: 'prepared_transfer',
            source: { kind: 'entry_tree', serverId: a.id, machineId: 'source', rootPath: '/source', path: 'tree', sourceId: 'original-source',
                sizeBytes: 1, sha256: 'a'.repeat(64), entryTree: { operationId: 'original-export', expectation: { kind: 'directory', fingerprint: 'b'.repeat(64) }, blobs: [] } },
            destination: { serverId: a.id, machineId: 'destination', rootPath: '/destination', path: 'tree' }, overwrite: false, recursive: true },
            acquireSourceCarrier: async () => { throw new Error('Replacement source carrier'); },
            acquireDestinationCarrier: async () => { throw new Error('Replacement destination carrier'); },
        })).resolves.toMatchObject({ success: false, status: 'failed', errorCode: 'filesystem_transfer_custody_required' });
        expect(calls).toEqual([]);
    });

    it.each(['file', 'entry_tree', 'entry_tree_unknown'] as const)('streams qualified copy bytes into the admitted import before acknowledging the source (%s)', async (mode) => {
        features = transferFeatures();
        const { a } = await openHomes();
        await applyMachines('source-machine', 'destination-machine');
        const { createFiniteTransferRecipient, openFiniteTransfer, startFiniteTransfer } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/transferChunkEncryption');
        const binary = new Uint8Array([0, 255, 128, 42]);
        const bytes = mode === 'file' ? binary : new TextEncoder().encode('{"entry":".hidden/binary.dat","blob":"copy-blob"}');
        const hash = async (payload: Uint8Array<ArrayBuffer>) => Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', payload)), byte => byte.toString(16).padStart(2, '0')).join('');
        const sha256 = await hash(bytes);
        const blobSha256 = await hash(binary);
        const expectation = { kind: 'directory' as const, fingerprint: 'a'.repeat(64) };
        const entryTree = { operationId: 'copy-source', expectation, blobs: [{ transferId: 'copy-blob', sizeBytes: binary.length, manifestHash: `sha256:${blobSha256}` }] };
        const recipient = await createFiniteTransferRecipient();
        const finiteAdmission = { homeId: a.id, accountId: 'account-a', grantId: 'verified-carrier-grant' };
        const expiresAt = Date.now() + 60_000;
        const payloads = new Map([['copy-source', { bytes, sha256 }], ['copy-blob', { bytes: binary, sha256: blobSha256 }]]);
        const received = new Map<string, number[]>();
        const finalized = new Set<string>();
        const preparedImport = (uploadId: string, expectedSizeBytes: number) => ({ uploadId, destDisplayPath: '/destination/copied.dat',
            expectedSizeBytes, chunkSizeBytes: 2, recipientPublicKeyBase64: recipient.recipientPublicKeyBase64,
            expiresAt, endpointCandidates: [{ kind: 'http' as const, url: `http://127.0.0.1:4002/machine-transfers/direct/imports/${uploadId}`, expiresAt }] });
        answer = ({ method, params: request }) => {
            const wire = request as { input: { destination?: { destinationId: string }; source?: { sourceId: string } } };
            if (method === 'daemon.filesystem.download') return { success: true, status: 'accepted', operationId: 'source-operation',
                destinationId: wire.input.destination!.destinationId, prepared: { transferId: 'copy-source', name: 'binary.dat', sizeBytes: bytes.length,
                    manifestHash: `sha256:${sha256}`, expiresAt, endpointCandidates: [{ kind: 'http',
                        url: 'http://127.0.0.1:4001/machine-transfers/direct/Y29weS1zb3VyY2U', authorizationToken: 'source-token', expiresAt }] },
                ...(mode === 'file' ? {} : { entryTree }) };
            if (method === 'daemon.filesystem.copy') return { success: true, status: 'accepted', operationId: 'copy-operation',
                sourceId: wire.input.source!.sourceId, prepared: mode === 'file' ? preparedImport('copy-import', bytes.length)
                    : { manifest: preparedImport('copy-import', bytes.length), blobs: [{ transferId: 'copy-blob', prepared: preparedImport('blob-import', binary.length) }] } };
            if (method === ACTION_OPERATION_RPC_METHODS_V2.get) {
                expect(finalized).toEqual(new Set(['copy-import', 'blob-import']));
                expect(request).toMatchObject({ operationId: 'copy-operation', waitForTerminal: true });
                return { kind: 'found', operation: { version: 1, operationId: 'copy-operation', revision: 3,
                    actionId: 'daemon.filesystem.copy', state: mode === 'entry_tree_unknown' ? 'running' : 'succeeded',
                    scope: { accountId: 'account-a', machineId: 'destination-machine' }, title: 'Copy', createdAt: 1, startedAt: 2,
                    cancellation: 'supported', ...(mode === 'entry_tree_unknown' ? { observation: { kind: 'outcome_uncertain', code: 'indeterminate' } }
                        : { settledAt: 3, result: { success: true, status: 'completed', sourceId: 'copy-source', path: '/destination/copied.dat', expectation } }) } };
            }
            return { success: true, aborted: true };
        };
        const senders = new Map<string, Awaited<ReturnType<typeof startFiniteTransfer>>>();
        const readers = new Map<string, Awaited<ReturnType<typeof openFiniteTransfer>>>();
        overlayFetch(async (target, init) => {
            if (target.hostname !== '127.0.0.1') return null;
            const url = target.href;
            const pathname = target.pathname;
            if (url.includes('/open')) {
                const sourceId = atob(pathname.split('/').at(-2)!);
                const payload = payloads.get(sourceId)!;
                const sender = await startFiniteTransfer({ context: { ...finiteAdmission, transferId: sourceId, direction: 'download' },
                    manifest: { transferId: sourceId, sizeBytes: payload.bytes.length, totalChunks: 1, manifestHash: `sha256:${payload.sha256}` },
                    recipientPublicKeyBase64: new Headers(init?.headers).get('x-happier-transfer-recipient-public-key')! });
                senders.set(sourceId, sender);
                return Response.json(sender.manifest);
            }
            if (url.includes('/imports/') && url.includes('/chunks/')) {
                const uploadId = pathname.split('/imports/')[1]!.split('/')[0]!;
                const body = JSON.parse(String(init?.body)) as { payloadBase64: string; encryptedDataKeyEnvelopeBase64: string };
                const expected = uploadId === 'copy-import' ? bytes.length : binary.length;
                const sequence = Number(url.split('/').at(-1));
                if (sequence === 0) readers.set(uploadId, await openFiniteTransfer({ context: { ...finiteAdmission, transferId: uploadId, direction: 'upload' },
                    manifest: { transferId: uploadId, totalChunks: Math.ceil(expected / 2), sizeBytes: expected,
                        encryptedDataKeyEnvelopeBase64: body.encryptedDataKeyEnvelopeBase64 }, recipient }));
                const chunk = await readers.get(uploadId)!.openChunk(sequence, body.payloadBase64);
                const previous = received.get(uploadId) ?? [];
                previous.push(...chunk); received.set(uploadId, previous);
                return Response.json({ success: true });
            }
            if (url.includes('/finalize')) {
                const uploadId = pathname.split('/imports/')[1]!.split('/')[0]!;
                const payload = payloads.get(uploadId === 'copy-import' ? 'copy-source' : 'copy-blob')!;
                expect(received.get(uploadId)).toEqual(Array.from(payload.bytes)); finalized.add(uploadId);
                return Response.json({ success: true, finalized: { success: true, path: '/destination/copied.dat', sizeBytes: payload.bytes.length }, sha256: payload.sha256 });
            }
            if (url.endsWith('/abort')) return Response.json({ success: true });
            if (url.includes('/complete')) { expect(finalized).toEqual(new Set(mode === 'file' ? ['copy-import'] : ['copy-import', 'blob-import'])); return Response.json({ success: true }); }
            const sourceId = atob(pathname.split('/chunks/')[0]!.split('/').at(-1)!);
            return Response.json({ transferId: sourceId, kind: 'chunk', sequence: 0,
                payloadBase64: await senders.get(sourceId)!.sealChunk(0, payloads.get(sourceId)!.bytes) });
        });
        const { copyPreparedFilesystemFile } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/preparedFilesystemCopy');
        const { callAdmittedFilesystemTransferActionRpc } = await import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/filesystemTransferActionClient');
        const source = { serverId: a.id, machineId: 'source-machine', rootPath: '/source', path: 'binary.dat' };
        const destination = { serverId: a.id, machineId: 'destination-machine', rootPath: '/destination', path: 'copied.dat' };
        const result = await copyPreparedFilesystemFile({ input: mode === 'file' ? { kind: 'prepared_transfer',
            source: { kind: 'file', serverId: a.id, machineId: 'source-machine', rootPath: '/source', path: 'binary.dat', sourceId: 'copy-source', sizeBytes: bytes.length, sha256 },
            destination, overwrite: false, recursive: false } : { kind: 'target_copy', source, destination, overwrite: false, recursive: true },
            // The production filesystem Action already admitted this copy;
            // use its real transport leaf rather than admitting a second UI Action.
            callAdmittedAction: callAdmittedFilesystemTransferActionRpc,
            acquireSourceCarrier: async () => ({ kind: 'native_http', finiteAdmission, localOrigin: 'http://127.0.0.1:4001', release: async () => {} }),
            acquireDestinationCarrier: async () => ({ kind: 'native_http', finiteAdmission, localOrigin: 'http://127.0.0.1:4002', release: async () => {} }),
        });
        expect(result, JSON.stringify(result)).toMatchObject(mode === 'file' ? { success: true, status: 'completed', sizeBytes: bytes.length }
            : mode === 'entry_tree_unknown' ? { success: false, status: 'unknown', errorCode: 'indeterminate' }
                : { success: true, status: 'completed', expectation });
    });

    it('keeps plugin capability execution pending until its admitted daemon operation completes', async () => {
        await openHomes();
        await applyMachines(MACHINE);
        const reply = createDeferred<unknown>();
        const issued = createDeferred<void>();
        answer = () => { issued.resolve(); return reply.promise; };
        const { machineCapabilitiesInvoke } = await import('@/sync/ops/capabilities');
        vi.useFakeTimers();
        const pending = machineCapabilitiesInvoke(MACHINE, { id: 'tool.plugins', method: 'install', params: { pluginId: 'example' } }, { timeoutMs: null });
        const settled = vi.fn();
        void pending.then(settled, settled);
        await issued.promise;
        await vi.advanceTimersByTimeAsync(601_000);
        expect(settled).not.toHaveBeenCalled();
        reply.resolve({ ok: true, result: { installed: true } });
        await expect(pending).resolves.toMatchObject({ supported: true, response: { ok: true, result: { installed: true } } });
        expect(calls).toHaveLength(1);
    });

    it.each(['completes', 'loses its computer'] as const)('waits for a Session move that copies for 40 minutes and then %s', async outcome => {
        await openHomes();
        await applyMachines(MACHINE);
        rows.a.set(MACHINE, plainRow('a'));
        const lost = createDeferred<Refusal | null>();
        refuse = () => lost.promise;
        const { startSessionHandoff } = await import('@/sync/ops/sessionHandoffs');
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        const pending = startSessionHandoff({ sessionId: 'session-1', sourceMachineId: MACHINE, targetMachineId: 'target-1',
            serverId: homes!.homes.a!.id, targetSessionStorageMode: 'persisted', actionRequestId: 'move-1' });
        const settled = vi.fn();
        void pending.then(settled, settled);
        await vi.waitFor(() => expect({ settled: settled.mock.calls, sent: calls.map(call => call.method) })
            .toEqual({ settled: [], sent: [RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3] }));
        await vi.advanceTimersByTimeAsync(40 * 60_000);
        expect(settled.mock.calls).toEqual([]);
        answer = () => ({ handoffId: 'move-1', workspace: { kind: 'none' },
            status: { handoffId: 'move-1', status: 'completed', phase: 'finalizing', recoveryActions: [] } });
        // The Home answers for a computer that went away during the move.
        lost.resolve(outcome === 'completes' ? null
            : { ok: false, error: 'RPC target disconnected after request submission', errorCode: RPC_ERROR_CODES.OUTCOME_UNKNOWN });
        expect(await pending).toMatchObject(outcome === 'completes' ? { ok: true, result: { handoffId: 'move-1' } }
            : { ok: false, errorCode: RPC_ERROR_CODES.OUTCOME_UNKNOWN });
        expect(calls).toHaveLength(1);
    });

    it('keeps capability inventory loading until its admitted daemon probe completes', async () => {
        await openHomes();
        await applyMachines(MACHINE);
        const reply = createDeferred<unknown>();
        const issued = createDeferred<void>();
        answer = () => { issued.resolve(); return reply.promise; };
        const { prefetchMachineCapabilities, getMachineCapabilitiesCacheState } = await import('@/hooks/server/useMachineCapabilitiesCache');
        const target = { machineId: MACHINE, cacheKeySalt: 'slow-plugin-probe' };
        vi.useFakeTimers();
        const pending = prefetchMachineCapabilities({ ...target, request: { checklistId: 'new-session' } });
        await issued.promise;
        await vi.advanceTimersByTimeAsync(31_000);
        expect(getMachineCapabilitiesCacheState(target.machineId, undefined, target.cacheKeySalt)?.status).toBe('loading');
        reply.resolve({ protocolVersion: 1, results: {} });
        await pending;
        expect(getMachineCapabilitiesCacheState(target.machineId, undefined, target.cacheKeySalt)?.status).toBe('loaded');
    });

    it.each(['exact', 'ordered'] as const)('fences delayed %s active preparation after the total deadline expires', async (dispatchMode) => {
        await openHomes({ a: 'e2ee' });
        rows.a.set(MACHINE, await sealedRow('a'));
        // Sync's first Machine list is still on its way, so the applied connection waits for it.
        storage.setState({ machines: {}, machineListStatusByServerId: {} });
        const onIssued = vi.fn();
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: RPC_METHODS.SPAWN_HAPPY_SESSION,
            payload: { sessionId: 'session-1' }, timeoutMs: 25,
            ...(dispatchMode === 'exact' ? { onIssued } : { onDispatched: onIssued }),
        })).rejects.toMatchObject({ code: 'MACHINE_RPC_TIMEOUT', timeoutMs: 25 });

        // The list arrives late: the abandoned call must not go out after all.
        await applyMachines(MACHINE);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(calls).toEqual([]);
        expect(onIssued).not.toHaveBeenCalled();
    });

    it('routes RPC to another saved Home over its own socket, sealed for that Machine and within the caller budget', async () => {
        const { b } = await openHomes({ b: 'e2ee' });
        rows.b.set(MACHINE, await sealedRow('b'));
        syncPerformanceTelemetry.configure({ enabled: true, slowThresholdMs: 1_000_000, flushIntervalMs: 1_000_000 });
        syncPerformanceTelemetry.reset();
        answer = () => ({ decoded: true });
        const authorization = { kind: SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS.SESSION_WRITE, sessionId: 'sess_2' } as const;
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: 'method-test', payload: { value: 2 },
            serverId: b.id, timeoutMs: 5_000, authorization })).resolves.toEqual({ decoded: true });

        expect(calls).toHaveLength(1);
        const [call] = calls;
        expect(call).toMatchObject({ home: 'b', machineId: MACHINE, method: 'method-test', params: { value: 2 } });
        expect(call!.wire.params).toEqual(expect.any(String));
        expect(call!.wire.authorization).toEqual(authorization);
        expect(call!.wire.timeoutMs).toBeGreaterThan(0);
        expect(call!.wire.timeoutMs).toBeLessThanOrEqual(5_000);
        expect(call!.socket.auth).toMatchObject({ token: credentials.b.token });
        expect(syncPerformanceTelemetry.snapshot().events.find(({ name }) => name === 'sync.encryption.machine.encryptRaw.scopedRpc.other'))
            .toMatchObject({ count: 1, fields: { items: 1 } });
        const { readCachedMachineRpcDirectRoute } = await import('@/sync/domains/transfers/runtime/transferRouteCache');
        expect(readCachedMachineRpcDirectRoute({ serverId: b.id, remoteMachineId: MACHINE })).toEqual({ status: 'unknown' });
    });

    it('routes scoped plaintext machine RPC with token-only credentials and no account encryption', async () => {
        const { b } = await openHomes();
        rows.b.set('machine-plain', plainRow('b', 'machine-plain'));
        answer = () => ({ decoded: true });
        await expect(machineRpcWithServerScope({ machineId: 'machine-plain', method: 'method-test', payload: { value: 2 },
            serverId: b.id, timeoutMs: 5_000 })).resolves.toEqual({ decoded: true });
        expect(calls).toMatchObject([{ home: 'b', machineId: 'machine-plain', wire: { params: { value: 2 } } }]);
        await expect(machineRpcWithServerScope({ machineId: 'machine-plain', method: RPC_METHODS.SESSION_SPAWN_NEW,
            payload: { credential: 'must-not-be-emitted' }, serverId: b.id, requireEncryptedPayload: true }))
            .rejects.toMatchObject({ rpcErrorCode: 'MACHINE_ENCRYPTION_UNAVAILABLE' });
        expect(calls).toHaveLength(1);
    });

    it('returns explicitly requested native source metadata through the admitted keyless plain Account transport', async () => {
        const { b } = await openHomes();
        rows.b.set('machine-plain', plainRow('b', 'machine-plain'));
        const source = { serverId: b.id, machineId: 'machine-plain', sourceId: 'opaque-root',
            agent: { pluginId: 'happier.agent.pi', localId: 'pi' }, root: { kind: 'default', path: '/private/pi' },
            consent: 'disabled', status: 'found', coverage: 'unknown', pendingCount: 0, asOfMs: null };
        answer = () => ({ sources: [source] });
        const payload = { serverId: b.id, machineId: 'machine-plain' };
        await expect(machineRpcWithServerScope({ serverId: b.id, accountId: 'account-b', machineId: 'machine-plain',
            method: 'usage.sources.discover', payload, preferScoped: true })).resolves.toEqual({ sources: [source] });
        const { createUiUsageSourceActionPort } = await import('@/sync/ops/actions/usageSourceActionDeps');
        const port = createUiUsageSourceActionPort({ serverId: b.id, accountId: 'account-b', assertCurrent() {} });
        await expect(port({ actionId: 'usage.sources.discover', input: payload }, { surface: 'ui', serverId: b.id }))
            .resolves.toEqual({ sources: [source] });
    });

    it('keeps the requester sign-in installation-sealed on the existing Plain Machine carrier', async () => {
        const { b } = await openHomes();
        // RFC 8032 installation test vector; the real shared seal/open codec remains in the path.
        const installationPublicKey = '11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=';
        const privateHex = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
        const installationPrivateKey = Uint8Array.from(privateHex.match(/../gu)!, byte => Number.parseInt(byte, 16));
        const row = plainRow('b', 'machine-plain');
        const installed = { ...row, installationId: 'installation', ...machineRowKeysFixture({ publicKey: installationPrivateKey.slice(32), secretKey: installationPrivateKey }),
            installationPublicKey, accessClass: 'full',
            access: { ...row.access, custodian: { accountId: 'account-a', displayName: 'Alice' } } };
        rows.b.set('machine-plain', installed);
        answer = () => ({ decoded: true });
        const request = { kind: 'requester_session_bootstrap_v1', input: {
            executionTarget: { serverId: b.id, machineId: 'machine-plain' },
            directory: { kind: 'path', path: '/workspace' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        }, requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: {
            token: credentials.b.token,
        } } } as const;
        const send = (method: string, payload: unknown) => machineRpcWithServerScope({ machineId: 'machine-plain', method,
            payload, serverId: b.id, requireEncryptedPayload: true });
        // Reach the ordinary public UI spawn sender, not an explicit private-transport flag.
        const { dispatchSessionSpawnNewToMachine } = await import('@/sync/ops/actions/sessionSpawnNewAction');
        await expect(dispatchSessionSpawnNewToMachine({ payload: request.input, requesterBootstrap: request.requesterBootstrap }))
            .resolves.toEqual({ decoded: true });
        const emitted = calls[0]!.params;
        expect(emitted).toMatchObject({ kind: request.kind, input: request.input,
            requesterBootstrap: { kind: 'installation_sealed_v1', installationId: 'installation' } });
        expect(JSON.stringify(emitted)).not.toContain(credentials.b.token);
        const { openSessionRequesterBootstrapRpcRequestV1 } = await import('@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1');
        expect(openSessionRequesterBootstrapRpcRequestV1({ request: emitted, machineId: 'machine-plain',
            installationId: 'installation', installationXWing: installationXWingFixture(installationPrivateKey) })).toEqual(request);
        const workflowRequest = { ...request, scope: 'workflow_trigger', input: {
            executionTarget: request.input.executionTarget, scopeId: 'trigger', operation: 'retain',
        } } as const;
        await expect(send(RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY, workflowRequest)).resolves.toEqual({ decoded: true });

        rows.b.set('machine-plain', { ...installed, accessClass: 'restricted',
            access: { ...row.access, custodian: { accountId: 'account-b', displayName: 'Bob' } } });
        for (const payload of [request, emitted, workflowRequest]) {
            await expect(send(payload === request ? RPC_METHODS.SESSION_SPAWN_NEW : RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY, payload))
                .rejects.toMatchObject({ code: 'access_denied' });
        }
        for (const unavailableKey of [undefined, 'AAAA', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=']) {
            rows.b.set('machine-plain', { ...installed, installationPublicKey: unavailableKey });
            await expect(send(RPC_METHODS.SESSION_SPAWN_NEW, request)).rejects.toMatchObject({ rpcErrorCode: 'target_unavailable' });
        }
        expect(calls).toHaveLength(2);
    });

    it('uses the admitted Account mode before sending custody from a sign-in without local encryption material', async () => {
        const { b } = await openHomes({ b: 'e2ee' }, 'b');
        const row = plainRow('b', 'machine-plain');
        rows.b.set('machine-plain', { ...row, accessClass: 'full', installationId: 'installation',
            ...machineRowKeysFixture({ publicKey: Uint8Array.from(atob('11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo='), c => c.charCodeAt(0)) }),
            access: { ...row.access, custodian: { accountId: 'account-a', displayName: 'Alice' } } });
        const payload = { kind: 'requester_session_bootstrap_v1', input: {
            executionTarget: { serverId: b.id, machineId: 'machine-plain' },
            directory: { kind: 'path', path: '/workspace' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        }, requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: { token: credentials.b.token } } } as const;
        await expect(machineRpcWithServerScope({ machineId: 'machine-plain', method: RPC_METHODS.SESSION_SPAWN_NEW,
            payload, serverId: b.id, requireEncryptedPayload: true })).rejects.toMatchObject({ code: 'pq_account_foreign_machine' });
        expect(calls).toHaveLength(0);
        // A schedule its sender already sealed for this Machine passes only where the person may start work of their own.
        const { sealSessionRequesterBootstrapRpcRequestV1 } = await import('@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1');
        const schedule = sealSessionRequesterBootstrapRpcRequestV1({ request: { kind: payload.kind, scope: 'workflow_trigger',
            input: { executionTarget: payload.input.executionTarget, scopeId: 'trigger', operation: 'retain' },
            requesterBootstrap: payload.requesterBootstrap }, installationId: 'installation', randomBytes: length => new Uint8Array(length).fill(7),
            ...installationRecipientFixture({ publicKey: Uint8Array.from(atob('11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo='), char => char.charCodeAt(0)) }) });
        const save = () => machineRpcWithServerScope({ machineId: 'machine-plain', method: RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY,
            payload: schedule, serverId: b.id, requireEncryptedPayload: true });
        await expect(save()).rejects.toMatchObject({ code: 'pq_account_foreign_machine' });
        const refused = rows.b.get('machine-plain')!;
        rows.b.set('machine-plain', { ...refused, access: { ...row.access, sessionStart: 'scoped', custodian: { accountId: 'account-a', displayName: 'Alice' } } });
        answer = () => ({ retained: true });
        await expect(save()).resolves.toEqual({ retained: true });
        expect(calls).toHaveLength(1);
    });

    it.each(['restricted', undefined, 'unknown', null, 42, {}].flatMap(accessClass => [
        { accessClass, malformed: false }, { accessClass, malformed: true },
    ]))('fails closed on malformed E2EE private bootstrap and unknown recipient custody class before emission ($accessClass/$malformed)', async ({ accessClass, malformed }) => {
        const { b } = await openHomes({ b: 'e2ee' });
        const row = await sealedRow('b');
        answer = () => ({ delivered: true });
        const request = { kind: 'requester_session_bootstrap_v1', input: {
            executionTarget: { serverId: b.id, machineId: MACHINE },
            directory: { kind: 'path', path: '/workspace' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        }, requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: { token: credentials.b.token } } } as const;
        const send = (payload: unknown) => machineRpcWithServerScope({ machineId: MACHINE,
            method: RPC_METHODS.SESSION_SPAWN_NEW, payload, serverId: b.id });
        rows.b.set(MACHINE, { ...row, accessClass: 'full' });
        await expect(send(request)).resolves.toEqual({ delivered: true });
        expect(calls).toHaveLength(1);
        // The same encrypted Account can't leave its sign-in on another person's Machine.
        rows.b.set(MACHINE, { ...row, accessClass: 'full', access: { ...row.access, custodian: { accountId: 'account-a', displayName: 'Alice' } } });
        await expect(send(request)).rejects.toMatchObject({ code: 'pq_account_foreign_machine' });
        expect(calls).toHaveLength(1);
        rows.b.set(MACHINE, { ...row, accessClass });
        const payload = malformed ? { kind: 'requester_session_bootstrap_v1', requesterBootstrap: {} } : request;
        await expect(send(payload)).rejects.toMatchObject({ code: 'access_denied' });
        expect(calls).toHaveLength(1);
    });

    it('preserves issued cancellation disposition when mapping the scoped machine abort error', async () => {
        const { b } = await openHomes();
        rows.b.set(MACHINE, plainRow('b'));
        const reply = createDeferred<unknown>();
        const issued = createDeferred<void>();
        answer = () => { issued.resolve(); return reply.promise; };
        const controller = new AbortController();
        const pending = machineRpcWithServerScope({ machineId: MACHINE, method: 'method-test', payload: {},
            serverId: b.id, timeoutMs: 5_000, signal: controller.signal });
        const outcome = pending.catch((error: unknown) => error);
        await issued.promise;
        controller.abort();
        const error = await outcome;
        expect(error).toMatchObject({ name: 'AbortError', code: 'MACHINE_RPC_ABORTED' });
        expect(readRpcRequestDisposition(error)).toBe('outcomeUnknown');
        const { requestId } = calls[0]!.wire;
        expect(requestId).toEqual(expect.any(String));
        expect(cancelled).toContainEqual({ requestId });
        reply.resolve({ stale: true });
        await expect(pending).rejects.toBe(error);
    });

    it('opens the Machine from the Home row when the applied connection has no key for it, without a second socket', async () => {
        await openHomes({ a: 'e2ee' });
        rows.a.set(MACHINE, await sealedRow('a'));
        // Sync's list settled without this Machine.
        await publishMachineInventoryForTest({ serverId: homes!.homes.a!.id, accountId: 'account-a' }, []);
        syncPerformanceTelemetry.configure({ enabled: true, slowThresholdMs: 1_000_000, flushIntervalMs: 1_000_000 });
        syncPerformanceTelemetry.reset();
        answer = () => ({ decoded: true });
        const payload = { creationKey: 'manual:voice-v2-contract', directory: '/tmp/repo' };
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: RPC_METHODS.SESSION_SPAWN_NEW, payload }))
            .resolves.toEqual({ decoded: true });
        expect(calls).toMatchObject([{ home: 'a', method: RPC_METHODS.SESSION_SPAWN_NEW, params: payload }]);
        expect(calls[0]!.wire.params).toEqual(expect.any(String));
        expect(rowReads('a')).toBe(1);
        expect(socketsTo('a')).toBe(1);
        expect(syncPerformanceTelemetry.snapshot().events.find(({ name }) => name === 'sync.encryption.machine.encryptRaw.scopedRpc.sessionWrite'))
            .toMatchObject({ count: 1, fields: { items: 1 } });
    });

    it('asks once more on the applied connection when the Machine had no handler yet', async () => {
        await openHomes();
        await applyMachines(MACHINE);
        refuse = () => calls.length === 1 ? { ok: false, error: 'RPC method not available', errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE } : null;
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: RPC_METHODS.SESSION_SPAWN_NEW, payload: { value: 3 } }))
            .resolves.toEqual({ ok: true });
        expect(calls.map(({ home, params }) => ({ home, params }))).toEqual([{ home: 'a', params: { value: 3 } }, { home: 'a', params: { value: 3 } }]);
        expect(rowReads('a')).toBe(0);
        expect(socketsTo('a')).toBe(1);
    });

    it('times out when scoped context setup hangs before the daemon sees the rpc', async () => {
        const { a } = await openHomes();
        rows.a.set(MACHINE, plainRow('a'));
        // Credential persistence is the external setup boundary that stalls.
        vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockImplementation(() => new Promise(() => {}));
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: 'daemon.sessionHandoff.prepareTarget',
            payload: { handoffId: 'handoff_1' }, timeoutMs: 50, preferScoped: true })).rejects.toMatchObject({ code: 'MACHINE_RPC_TIMEOUT' });
        expect(calls).toEqual([]);
        expect(readMachineRequestReachabilityObservation({ serverId: a.id, accountId: 'account-a' }, MACHINE)).toBeNull();
    });

    it('times out when scoped socket acquisition hangs before the rpc emit', async () => {
        const { b } = await openHomes();
        rows.b.set(MACHINE, plainRow('b'));
        heldDials.set('b', new Promise(() => {}));
        await expect(machineRpcWithServerScope({ serverId: b.id, machineId: MACHINE, method: 'daemon.sessionHandoff.prepareTarget',
            payload: { handoffId: 'handoff_1' }, timeoutMs: 200 })).rejects.toMatchObject({ code: 'MACHINE_RPC_TIMEOUT' });
        expect(socketsTo('b')).toBe(1);
        expect(calls).toEqual([]);
    });

    it('reports the total rpc budget when a late scoped rpc emit exhausts the remaining timeout', async () => {
        const { b } = await openHomes();
        rows.b.set(MACHINE, plainRow('b'));
        const dial = createDeferred<void>();
        heldDials.set('b', dial.promise);
        const emitted = createDeferred<void>();
        answer = () => { emitted.resolve(); return new Promise<never>(() => {}); };
        vi.useFakeTimers();
        const startedAt = Date.now();
        const captured = machineRpcWithServerScope({ serverId: b.id, machineId: MACHINE, method: 'daemon.sessionHandoff.prepareTarget',
            payload: { handoffId: 'handoff_1' }, timeoutMs: 1_000 }).catch((error: unknown) => error);
        await vi.waitFor(() => expect(socketsTo('b')).toBe(1), { interval: 1, timeout: 500 });
        await vi.advanceTimersByTimeAsync(startedAt + 999 - Date.now());
        dial.resolve();
        await Promise.race([emitted.promise, captured.then(error => { throw error; })]);
        await vi.advanceTimersByTimeAsync(1);
        await expect(captured).resolves.toMatchObject({ code: 'MACHINE_RPC_TIMEOUT', timeoutMs: 1_000, remainingTimeoutMs: 1,
            message: expect.stringContaining('after 1000ms') });
        expect(calls).toHaveLength(1);
        expect(calls[0]!.wire.timeoutMs).toBe(1);
        expect(readMachineRequestReachabilityObservation({ serverId: b.id, accountId: 'account-b' }, MACHINE)).toBeNull();
    });

    it('sends a preferScoped call for the applied Home once, on its existing connection and within the caller budget', async () => {
        await openHomes({ a: 'e2ee' });
        rows.a.set(MACHINE, await sealedRow('a'));
        await publishMachineInventoryForTest({ serverId: homes!.homes.a!.id, accountId: 'account-a' }, []);
        answer = () => ({ decoded: true });
        await expect(machineRpcWithServerScope({ machineId: MACHINE, method: 'daemon.sessionHandoff.prepareTarget',
            payload: { handoffId: 'handoff_1' }, timeoutMs: 1_000, preferScoped: true })).resolves.toEqual({ decoded: true });
        expect(calls).toMatchObject([{ home: 'a', params: { handoffId: 'handoff_1' } }]);
        expect(calls[0]!.wire.timeoutMs).toBeGreaterThan(0);
        expect(calls[0]!.wire.timeoutMs).toBeLessThanOrEqual(1_000);
        expect(socketsTo('a')).toBe(1);
    });
});
