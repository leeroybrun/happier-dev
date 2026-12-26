import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRpcCallError, RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createPlainSessionByIdResponseFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';

const rpc = vi.hoisted(() => vi.fn());
// Only the Session RPC network boundary is substituted; target and snapshot readers stay real.
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc', async (importOriginal) => {
    const { createServerScopedSessionRpcModuleMock } = await import('@/dev/testkit/mocks/serverScopedRpc');
    return createServerScopedSessionRpcModuleMock({ importOriginal, overrides: {
        sessionRpcWithServerAccountScope: rpc, sessionRpcWithServerScope: rpc,
    } });
});
const homes = createHomeGovernanceHarness();
const boundary = { ...homes, request: createSessionReadBatchFetchBoundary(homes.request) };
installHomeGovernanceBoundaries(boundary);
installDisconnectedServerSocketBoundary();
const { sessionExecutionRunGet, sessionExecutionRunStart } = await import('./sessionExecutionRuns');
const { readRunningExecutionRunRosterSnapshot, refreshRunningExecutionRunRoster, subscribeRunningExecutionRunRoster } = await import('@/sync/runtime/executionRuns/executionRunActivityBus');
const { createUiExecutionRunActionDeps } = await import('./actions/executionRunActionDeps');
const { getStorage } = await import('@/sync/domains/state/storage');
const initial = getStorage().getState();
beforeEach(async () => { await homes.reset(); installHomeGovernanceBoundaries(boundary); rpc.mockReset(); });
afterEach(() => { getStorage().setState(initial, true); standardCleanup(); });

it.each([false, true])('settles the Agents roster when an exact retained Run read discovers its lost host (List in flight: %s)', async (inFlight) => {
    const serverId = await homes.addHome({ name: 'Run Home', serverUrl: 'https://run-home.test', accountId: 'alice', currentAccount: true });
    const address = { serverId, sessionId: 'run-session' };
    const running = {
        runId: 'kept-run', callId: 'run-call', sidechainId: 'run-thread', intent: 'agent',
        backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, permissionMode: 'read_only',
        retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming',
        status: 'running', startedAtMs: 1, turnInFlight: true,
    } as const;
    const lost = { ...running, status: 'failed', finishedAtMs: 2, turnInFlight: false,
        error: { code: 'execution_run_host_lost', message: 'Execution host lost' } } as const;
    let finishStaleList: (rows: [typeof running]) => void = () => {};
    const staleList = new Promise<[typeof running]>((resolve) => { finishStaleList = resolve; });
    const list = vi.fn<() => Promise<Array<typeof running | typeof lost>>>()
        .mockResolvedValueOnce([running])
        .mockReturnValueOnce(staleList)
        .mockResolvedValue([lost]);
    const observed: string[] = [];
    const unsubscribe = subscribeRunningExecutionRunRoster(address, () => {
        const snapshot = readRunningExecutionRunRosterSnapshot(address);
        observed.push(snapshot.runs.length ? 'running' : snapshot.finishedRuns[0]?.status ?? 'unknown');
    }, list, () => true);
    try {
        await vi.waitFor(() => expect(readRunningExecutionRunRosterSnapshot(address).runs).toEqual([running]));
        if (inFlight) refreshRunningExecutionRunRoster(address);
        rpc.mockResolvedValue({ run: lost });
        const details = await sessionExecutionRunGet(address.sessionId, { runId: running.runId, includeStructured: true }, { serverId });
        expect(details).toMatchObject({ run: lost });
        expect(readRunningExecutionRunRosterSnapshot(address)).toMatchObject({
            runs: [], finishedRuns: [{ runId: running.runId, status: 'failed', finishedAtMs: 2 }],
        });
        if (inFlight) {
            finishStaleList([running]);
            await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(3));
            const firstFailed = observed.indexOf('failed');
            expect(firstFailed).toBeGreaterThan(-1);
            expect(observed.slice(firstFailed)).not.toContain('running');
        } else {
            expect(list).toHaveBeenCalledOnce();
        }
    } finally { unsubscribe(); }
});

it.each([
    { expectedMachineId: 'machine-1', active: true },
    { expectedMachineId: 'different-machine', active: true },
    { expectedMachineId: 'machine-1', active: false },
])('reads a cold Session target before comparing $expectedMachineId (active=$active)', async ({ expectedMachineId, active }) => {
    const serverId = await homes.addHome({ name: 'Cold Run', serverUrl: 'https://cold-run.test', accountId: 'alice', currentAccount: true });
    const session = createSessionFixture({ id: 'cold-session', active,
        metadata: { ...createSessionFixture().metadata!, machineId: 'machine-1', path: '/accepted/checkout' } });
    homes.answer(serverId, `/v2/sessions/${session.id}`, { body: createPlainSessionByIdResponseFixture(session) });
    expect(getStorage().getState().sessions[session.id]).toBeUndefined();
    rpc.mockResolvedValue({ ok: true, runId: 'run-1', callId: 'call-1', sidechainId: 'side-1' });
    const result = await sessionExecutionRunStart(session.id, {
        intent: 'delegate', backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        instructions: 'Inspect', permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
    }, { serverId, expectedMachineId });
    // The Session's own host answers, also for a stopped one: its last read state doesn't decide.
    if (expectedMachineId === 'machine-1') {
        expect(result).toMatchObject({ ok: true, runId: 'run-1' });
        expect(rpc).toHaveBeenCalledOnce();
    } else {
        expect(result).toMatchObject({ ok: false, errorCode: 'execution_run_target_changed',
            details: { executionRunStart: { runCreation: 'noRunCreated' } } });
        expect(rpc).not.toHaveBeenCalled();
    }
    expect(getStorage().getState().sessions[session.id]).toBeUndefined();
    // The canonical batch fixture adapter records each served detail at its scalar route.
    expect(homes.requests.filter(request => request.path === `/v2/sessions/${session.id}`)).toHaveLength(1);
});

it.each([true, false])('pairs the cold Session Machine with a Review Start receipt (accepted=%s)', async accepted => {
    const serverId = await homes.addHome({ name: 'Cold Review', serverUrl: 'https://cold-review.test', accountId: 'alice', currentAccount: true });
    const session = createSessionFixture({ id: 'cold-review-session', active: true,
        metadata: { ...createSessionFixture().metadata!, machineId: 'review-machine', path: '/accepted/checkout' } });
    homes.answer(serverId, `/v2/sessions/${session.id}`, { body: createPlainSessionByIdResponseFixture(session) });
    const refused = { ok: false, error: 'execution_run_target_unavailable', errorCode: 'execution_run_target_unavailable' };
    const receipt = { ok: true, runId: 'review-run', callId: 'review-call', sidechainId: 'review-side' };
    rpc.mockResolvedValue(accepted ? receipt : refused);
    const onStartMachine = vi.fn();
    const result = await createUiExecutionRunActionDeps().executionRunStart(session.id, {
        intent: 'review', backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        instructions: 'Review the code.', permissionMode: 'read_only', retentionPolicy: 'resumable',
        runClass: 'bounded', ioMode: 'streaming',
    }, { serverId, onStartMachine });
    expect(result).toMatchObject(accepted ? receipt : refused);
    expect(onStartMachine.mock.calls).toEqual(accepted ? [['review-machine']] : []);
    expect(rpc.mock.calls[0]?.[0].payload).not.toHaveProperty('onStartMachine');
});

it.each(['review.new_round', 'review.follow_up', 'review.triage'] as const)('starts a stopped Session for %s only when it starts a Run', async actionId => {
    const serverId = await homes.addHome({ name: 'Stopped Review', serverUrl: 'https://stopped-review.test', accountId: 'alice', currentAccount: true });
    const session = createSessionFixture({ id: 'stopped-review-session', active: false,
        metadata: { ...createSessionFixture().metadata!, machineId: 'review-machine', path: '/accepted/checkout' } });
    homes.answer(serverId, `/v2/sessions/${session.id}`, { body: createPlainSessionByIdResponseFixture(session) });
    let hosted = false;
    rpc.mockImplementation(async () => {
        if (!hosted) throw createRpcCallError({ error: 'RPC method not available', errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE });
        return { ok: true, result: { runId: 'round-2' } };
    });
    const startSession = vi.fn(async () => { hosted = true; return null; });
    const act = () => createUiExecutionRunActionDeps(undefined, undefined, startSession)
        .executionRunAction!(session.id, { runId: 'round-1', actionId, input: {} }, { serverId });
    if (actionId === 'review.triage') {
        expect(await act()).toMatchObject({ ok: false });
        expect(startSession).not.toHaveBeenCalled();
        return;
    }
    expect(await act()).toMatchObject({ ok: true, result: { runId: 'round-2' } });
    expect(startSession).toHaveBeenCalledOnce();
    // A Session that can't be started says why, instead of an unavailable target.
    hosted = false;
    startSession.mockResolvedValueOnce({ ok: false, errorCode: 'machine_offline', error: 'machine_offline' } as never);
    expect(await act()).toMatchObject({ ok: false, errorCode: 'machine_offline' });
});
