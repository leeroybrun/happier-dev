import axios from 'axios';
import nacl from 'tweetnacl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { ManagedPolicyCensusInputV1Schema } from '@happier-dev/protocol/machines/managed/managedPolicyV1';
import { bindPresetAcquiredMachine, createDaemonManagedMachinePolicyRuntime, readManagedMachinePolicyCensus } from './managedMachinePolicyRuntime';
import { ManagedMachineV1Schema } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { createDaemonManagedMachineActionAdapter } from './managedMachineActionAdapter';
import { createHostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { executeManagedMachinePolicyAction } from './managedMachinePolicyAction';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { ActionOperationListV1ResponseSchema } from '@happier-dev/protocol/actions/operations/v1';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { UpdateBodySchema } from '@happier-dev/protocol';
import type { Update } from '@/api/types';
import { ManagedWakeTargetV1Schema } from '@happier-dev/protocol/machines/managed/managedIntentV1';
import { ApiMachineClient, type ManagedMachinePolicyInvalidation } from '@/api/apiMachine';
import type { ManagedConnectionState } from '@happier-dev/connection-supervisor';
import { createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';

afterEach(() => vi.restoreAllMocks());
describe('daemon managed policy census transport', () => {
    it.each(['running', 'cancelled'] as const)('uses the reconnect observation for a stopped guest (%s)', async outcome => {
        const controller = { machineId: 'controller', installationId: 'installation' };
        const stopped = ManagedMachineV1Schema.parse({ id: 'guest', homeId: 'home', custodianAccountId: 'owner',
            controller, allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            observation: { observedAt: 1, availability: 'present', power: 'stopped' },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
        const running = ManagedMachineV1Schema.parse({ ...stopped, observation: { observedAt: 2, availability: 'present', power: 'running' } });
        const inspectStarted = Promise.withResolvers<void>();
        const inspectFinished = Promise.withResolvers<void>();
        const openContextForRenewal = vi.fn(async () => false);
        const executePolicy = vi.fn(async () => ({ ok: true as const, result: null }));
        const runtime = createDaemonManagedMachinePolicyRuntime({
            readCensus: async () => ({ machines: [stopped], targets: [] }),
            reconcileObservation: async (_row, _signal, recordRenewalEligibility?: (eligible: boolean) => void) => {
                inspectStarted.resolve();
                await inspectFinished.promise;
                recordRenewalEligibility?.(true);
                return running;
            },
            supportsNativeLifetimeRenewal: openContextForRenewal,
            executePolicy,
        });
        const refreshed = runtime.notifyChanged();
        try {
            await inspectStarted.promise;
            const shutdown = outcome === 'cancelled' ? runtime.stop() : undefined;
            inspectFinished.resolve();
            await refreshed;
            await shutdown;
            expect(openContextForRenewal).not.toHaveBeenCalled();
            if (outcome === 'running') {
                expect(executePolicy).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
                    machine: running, purpose: { kind: 'retention' },
                }));
            } else {
                expect(executePolicy).not.toHaveBeenCalled();
            }
        } finally {
            inspectFinished.resolve();
            await runtime.stop();
        }
    });

    it('completes an admitted wake during a sibling reconnect Inspect and sequences each row’s prerequisites', async () => {
        const controller = { machineId: 'controller', installationId: 'installation' };
        const background = ManagedMachineV1Schema.parse({ id: 'background', homeId: 'home', custodianAccountId: 'owner',
            controller, allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
        const waking = ManagedMachineV1Schema.parse({ ...background, id: 'waking', enrolledMachineId: 'guest',
            desired: 'stop', wakeOnAcceptedMessage: true });
        const target = ManagedWakeTargetV1Schema.parse({ homeId: 'home', managedId: waking.id, enrolledMachineId: 'guest',
            expectedIntentRevision: 0, controller, reason: 'admitted-work',
            origin: { kind: 'session-input', session: { homeId: 'home', sessionId: 'session' }, pendingRequestId: 'pending', requestedAt: 1 } });
        const inspect = Promise.withResolvers<void>();
        const steps = new Map([[background.id, [] as string[]], [waking.id, [] as string[]]]);
        const record = (id: string, step: string) => steps.get(id)!.push(step);
        let onConnection!: (state: ManagedConnectionState) => void;
        let reconnected = false;
        const readCensus = vi.fn(async () => reconnected ? { machines: [background, waking], targets: [target] }
            : { machines: [], targets: [] });
        const runtime = createDaemonManagedMachinePolicyRuntime({
            apiMachine: { onUpdate: () => () => {}, onManagedMachinePolicyInvalidated: () => () => {},
                onConnectionStateChange: listener => { onConnection = listener; return () => {}; } },
            readCensus,
            reconcileObservation: async row => {
                record(row.id, 'inspect started');
                if (row.id === background.id) await inspect.promise;
                record(row.id, 'inspect completed');
                return row;
            },
            reconcileNativeCredentials: async row => { record(row.id, 'credentials reconciled'); },
            supportsNativeLifetimeRenewal: async row => { record(row.id, 'renewal classified'); return false; },
            executePolicy: async ({ machine, purpose }) => {
                record(machine.id, purpose.kind);
                return { ok: true, result: null };
            },
            onSettled: () => { record(waking.id, 'wake settled'); },
        });
        try {
            await runtime.notifyChanged();
            reconnected = true;
            onConnection({ phase: 'online', reason: 'initial_connect', attempt: 0, nextRetryAt: null,
                lastConnectedAt: null, lastDisconnectedAt: null, lastErrorMessage: null });
            // Drain ready work while the native Inspect remains explicitly held.
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(steps.get(background.id)).toEqual(['inspect started']);
            expect(steps.get(waking.id)).toEqual([
                'inspect started', 'inspect completed', 'credentials reconciled', 'accepted-input-start', 'wake settled',
            ]);
            inspect.resolve();
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(steps.get(background.id)).toEqual([
                'inspect started', 'inspect completed', 'credentials reconciled', 'renewal classified',
            ]);
            expect(readCensus).toHaveBeenCalledTimes(2);
        } finally {
            inspect.resolve();
            await runtime.stop();
        }
    });

    it('dispatches cleanup for a canceled creation while retaining an unavailable attachment', async () => {
        const controller = { machineId: 'controller', installationId: 'installation' };
        const provisioner = { pluginId: 'fixture.compute', localId: 'workspace' };
        const attachment = ManagedMachineV1Schema.parse({
            id: 'existing', homeId: 'home', custodianAccountId: 'owner', controller,
            launch: { provider: provisioner, schemaVersion: 1, name: 'Existing workspace', choices: {} },
            resource: { contributionRef: provisioner, schemaVersion: 1, value: { id: 'external' } },
            allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            workspaceAttachment: { os: 'linux', arch: 'x64', home: '/home/dev' },
            observation: { availability: 'unavailable', observedAt: 1 },
        });
        const creation = ManagedMachineV1Schema.parse({
            ...attachment, id: 'created', workspaceAttachment: undefined, intentRevision: 1,
            resource: { contributionRef: provisioner, schemaVersion: 1, value: { id: 'owned' }, origin: 'created' },
            creationState: 'canceled', desired: 'delete', cleanup: { disposition: 'pending', reason: 'creation_canceled' },
        });
        const executePolicy = vi.fn(async () => ({ ok: true as const, result: null }));
        const runtime = createDaemonManagedMachinePolicyRuntime({
            readCensus: async () => ({ machines: [attachment, creation], targets: [] }),
            executePolicy,
        });
        try {
            await runtime.notifyChanged();
            expect(executePolicy).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
                machine: creation, purpose: { kind: 'creation-cleanup' },
            }));
        } finally {
            await runtime.stop();
        }
    });

    it('does not read the census for a currentness-only notification when no work is held', async () => {
        const readCensus = vi.fn(async () => ({ machines: [], targets: [] }));
        const runtime = createDaemonManagedMachinePolicyRuntime({ readCensus,
            executePolicy: async () => { throw new Error('No policy work expected'); } });
        try {
            await runtime.notifyChanged();
            await runtime.notifyChanged(true);
            expect(readCensus).toHaveBeenCalledTimes(1);
        } finally { await runtime.stop(); }
    });
    it('reads only changed managed rows or enrolled guests in one selected census and retains sibling lifetimes', async () => {
        const signing = nacl.sign.keyPair();
        const controller = { machineId: 'controller', installationId: 'installation' };
        const machineCount = 128;
        let machines = Array.from({ length: machineCount }, (_, index) => ManagedMachineV1Schema.parse({
            id: `managed-${index}`, homeId: 'home', custodianAccountId: 'owner', controller,
            enrolledMachineId: `guest-${index}`,
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'deadline', at: 3_600_000, effect: 'stop' }, wakeOnAcceptedMessage: false,
        }));
        const returnedRows: number[] = [];
        vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
            const { managedId, managedIds } = ManagedPolicyCensusInputV1Schema.parse(body);
            const selectedIds = managedId ? [managedId] : managedIds;
            const selected = selectedIds ? machines.filter(machine => selectedIds.includes(machine.id)) : machines;
            returnedRows.push(selected.length);
            return { status: 200, data: { machines: selected, targets: [] } };
        });
        const apiMachine = new ApiMachineClient('token', { id: 'controller', encryptionMode: 'plain',
            metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0 });
        const transport = apiMachine as unknown as {
            notifyManagedMachinePolicyInvalidated(signal: undefined, change?: ManagedMachinePolicyInvalidation): Promise<void>;
            dispatchUpdate(update: Update): boolean;
        };
        const executions: Array<{ id: string; signal: AbortSignal | undefined }> = [];
        const runtime = createDaemonManagedMachinePolicyRuntime({ apiMachine,
            readCensus: (signal, managedIds) => readManagedMachinePolicyCensus({ homeId: 'home', controller,
                custodianAccountId: 'owner', privateKey: signing.secretKey, token: 'token', serverUrl: 'https://policy.example', signal, managedIds }),
            executePolicy: async input => {
                executions.push({ id: input.machine.id, signal: input.signal });
                await new Promise<void>(resolve => input.signal?.addEventListener('abort', () => resolve(), { once: true }));
                return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
            } });
        const invalidate = async (change?: ManagedMachinePolicyInvalidation) => {
            await transport.notifyManagedMachinePolicyInvalidated(undefined, change);
            await new Promise<void>(resolve => setImmediate(resolve));
        };
        try {
            await runtime.notifyChanged();
            expect(returnedRows).toEqual([machineCount]);
            expect(executions).toHaveLength(machineCount);
            machines[0] = ManagedMachineV1Schema.parse({ ...machines[0], retention: { kind: 'deadline', at: 7_200_000, effect: 'stop' } });
            await invalidate({ kind: 'managed', managedIds: ['managed-0'] });
            expect(returnedRows).toEqual([machineCount, 1]);
            expect(executions).toHaveLength(machineCount + 1);
            expect(executions[0]?.signal?.aborted).toBe(true);
            expect(executions.slice(1, machineCount).every(entry => entry.signal?.aborted === false)).toBe(true);
            machines = machines.filter(machine => machine.id !== 'managed-0');
            await invalidate({ kind: 'managed', managedIds: ['managed-0'] });
            expect(returnedRows).toEqual([machineCount, 1, 0]);
            expect(executions[machineCount]?.signal?.aborted).toBe(true);
            expect(executions.slice(1, machineCount).every(entry => entry.signal?.aborted === false)).toBe(true);
            await invalidate({ kind: 'machines', machineIds: ['guest-0'] });
            expect(returnedRows).toEqual([machineCount, 1, 0]);
            // A sibling enrollment still belongs to the retained scheduler state.
            await invalidate({ kind: 'machines', machineIds: ['guest-1'] });
            expect(returnedRows).toEqual([machineCount, 1, 0, 1]);
            transport.dispatchUpdate({ id: 'guest-updated', seq: 1, createdAt: 1,
                body: UpdateBodySchema.parse({ t: 'update-machine', machineId: 'guest-1' }) });
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(returnedRows).toEqual([machineCount, 1, 0, 1, 1]);
            await invalidate();
            expect(returnedRows).toEqual([machineCount, 1, 0, 1, 1, machineCount - 1]);
            await invalidate({ kind: 'currentness' });
            expect(returnedRows).toEqual([machineCount, 1, 0, 1, 1, machineCount - 1, machineCount - 1]);
            expect(executions).toHaveLength(machineCount + 1);
            machines[0] = ManagedMachineV1Schema.parse({ ...machines[0], retention: { kind: 'deadline', at: 7_200_000, effect: 'stop' } });
            machines = machines.filter(machine => machine.id !== 'managed-2');
            const readsBeforeBatch = returnedRows.length;
            await invalidate({ kind: 'managed', managedIds: ['managed-1', 'managed-2'] });
            expect(returnedRows.slice(readsBeforeBatch)).toEqual([1]);
            expect(executions.at(-1)?.id).toBe('managed-1');
            expect(executions[1]?.signal?.aborted).toBe(true);
            expect(executions[2]?.signal?.aborted).toBe(true);
            expect(executions.slice(3, machineCount).every(entry => entry.signal?.aborted === false)).toBe(true);
        } finally { await runtime.stop(); await apiMachine.shutdown(); }
    });
    it('observes bound sealed presets and schedules archive deletion without guest enrollment', async () => {
        const controller = { machineId: 'controller', installationId: 'installation' };
        const retained = ManagedMachineV1Schema.parse({
            id: 'retained', homeId: 'home', custodianAccountId: 'owner', controller,
            preset: { id: 'preset', revision: 1, contentEncryptionMode: 'e2ee' },
            enrolledMachineId: 'retained-guest', allocation: 'bound', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'deadline', at: 3_600_000, effect: 'stop' }, wakeOnAcceptedMessage: false,
        });
        const asleep = ManagedMachineV1Schema.parse({ ...retained, id: 'asleep', enrolledMachineId: 'asleep-guest',
            desired: 'stop', retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true });
        const fresh = ManagedMachineV1Schema.parse({ ...retained, id: 'fresh', enrolledMachineId: undefined,
            acquisitionMode: 'resource-bound', retention: { kind: 'until-delete' },
            creationScopeRetention: { effect: 'delete', source: { kind: 'session', sessionId: 'source' } },
        });
        const archived = ManagedMachineV1Schema.parse({ ...fresh, id: 'archived',
            retention: { kind: 'unused', afterMs: 0, effect: 'delete' },
            creationScopeRetention: { ...fresh.creationScopeRetention, endedAt: 1 },
        });
        const unused = ManagedMachineV1Schema.parse({ ...fresh, id: 'unused', creationScopeRetention: undefined,
            retention: { kind: 'unused', afterMs: 3_600_000, effect: 'stop' },
        });
        const target = ManagedWakeTargetV1Schema.parse({ homeId: asleep.homeId, managedId: asleep.id,
            enrolledMachineId: asleep.enrolledMachineId, expectedIntentRevision: 1, controller, reason: 'admitted-work',
            origin: { kind: 'session-input', session: { homeId: asleep.homeId, sessionId: 'session' },
                pendingRequestId: 'pending', requestedAt: 1 } });
        const observations: string[] = [];
        const scheduled = new Map<string, string>();
        const loadMachine = vi.fn(async () => null);
        const runtime = createDaemonManagedMachinePolicyRuntime({
            readCensus: async () => ({ machines: [retained, asleep, fresh, archived, unused], targets: [target] }),
            loadMachine,
            reconcileObservation: async machine => {
                observations.push(machine.id);
                return machine;
            },
            executePolicy: async ({ machine, purpose }) => {
                scheduled.set(machine.id, purpose.kind);
                return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
            },
        });
        try {
            await runtime.notifyChanged();
            expect(observations).toEqual([retained.id, asleep.id, fresh.id, archived.id, unused.id]);
            expect(scheduled).toEqual(new Map([[retained.id, 'retention'], [asleep.id, 'accepted-input-start'], [archived.id, 'retention']]));
            expect(loadMachine).not.toHaveBeenCalled();
        } finally { await runtime.stop(); }
    });

    it('visits wake targets once per census and schedules the first accepted origin for each Machine', async () => {
        const controller = { machineId: 'controller', installationId: 'installation' };
        const machines = Array.from({ length: 128 }, (_, index) => ManagedMachineV1Schema.parse({
            id: `managed-${index}`, homeId: 'home', custodianAccountId: 'owner', controller,
            enrolledMachineId: `guest-${index}`,
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'stop', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true,
        }));
        let targetVisits = 0;
        const makeTarget = (machine: (typeof machines)[number], pendingRequestId: string) => {
            const target = ManagedWakeTargetV1Schema.parse({ homeId: 'home', managedId: machine.id,
                enrolledMachineId: machine.enrolledMachineId, expectedIntentRevision: 0, controller, reason: 'admitted-work',
                origin: { kind: 'session-input', session: { homeId: 'home', sessionId: `session-${pendingRequestId}` }, pendingRequestId, requestedAt: 1 } });
            return { ...target, get managedId() { targetVisits += 1; return target.managedId; } };
        };
        const targets = machines.map(machine => makeTarget(machine, machine.id));
        targets.push(makeTarget(machines[0]!, 'second-origin'));
        const scheduled = new Map<string, string>();
        const runtime = createDaemonManagedMachinePolicyRuntime({ readCensus: async () => ({ machines, targets }),
            executePolicy: async ({ machine, purpose }) => {
                if (purpose.kind === 'accepted-input-start' && purpose.target.origin.kind === 'session-input') {
                    scheduled.set(machine.id, purpose.target.origin.pendingRequestId);
                }
                return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
            } });
        try {
            await runtime.notifyChanged();
            expect(scheduled).toEqual(new Map(machines.map(machine => [machine.id, machine.id])));
            expect(targetVisits).toBe(targets.length);
        } finally { await runtime.stop(); }
    });
    it('executes the Home wake candidate despite a retained running native observation without private guest reads', async () => {
        const signing = nacl.sign.keyPair();
        const controller = { machineId: 'controller', installationId: 'installation' };
        const machine = ManagedMachineV1Schema.parse({ id: 'managed', homeId: 'home', custodianAccountId: 'owner',
            controller, enrolledMachineId: 'requester-guest', enrollmentAccountId: 'requester',
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true,
            observation: { availability: 'present', power: 'running', storage: 'retained', observedAt: 1 } });
        const target = ManagedWakeTargetV1Schema.parse({ homeId: 'home', managedId: machine.id,
            enrolledMachineId: machine.enrolledMachineId, expectedIntentRevision: 0, controller, reason: 'admitted-work',
            origin: { kind: 'session-input', session: { homeId: 'home', sessionId: 'session' }, pendingRequestId: 'pending', requestedAt: 1 } });
        vi.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: { machines: [machine], targets: [target] } });
        const operations = createHostActionOperationRuntime({ machineId: 'controller', resolveAccountId: async () => 'owner' });
        // Runtime-registry acquisition is the installed-process boundary. The
        // scheduler, operation lifecycle and policy Action stay real.
        const adapter = createDaemonManagedMachineActionAdapter({ credentials: { token: 'token', encryption: null },
            machineId: 'controller', serverId: 'home', serverBaseUrl: 'https://policy.example', installationIdentity: null,
            acquireRuntimeRegistryLease: async () => { throw new Error('No native runtime is installed'); },
            observeActionExecution: request => operations.observeExecution(request),
            executeManagedPolicyAction: (current, context, runApproved, purpose) => executeManagedMachinePolicyAction({ machine: current, purpose,
                context, runApproved, serverId: 'home', createExecutor: overrides => createActionExecutor({ ...createUnavailableActionTransportDeps(), ...overrides }) }),
        });
        const runtime = createDaemonManagedMachinePolicyRuntime({
            readCensus: signal => readManagedMachinePolicyCensus({ homeId: 'home', controller,
                custodianAccountId: 'owner', privateKey: signing.secretKey, token: 'token', serverUrl: 'https://policy.example', signal }),
            loadMachine: async () => { throw new Error('Requester-private guest content is unavailable to the controller'); },
            executePolicy: adapter.executePolicy,
        });
        try {
            await runtime.notifyChanged();
            await vi.waitFor(async () => expect(ActionOperationListV1ResponseSchema.parse(await operations.handlers.listV2({})).items)
                .toMatchObject([{ state: 'failed', error: { errorCode: 'admission_unavailable' },
                    domainRef: { kind: 'managedMachine', id: machine.id } }]));
        } finally { await runtime.stop(); }
    });

    it('keeps the open wake decision when a different waiting Send comes first in the census', async () => {
        const controller = { machineId: 'controller', installationId: 'installation' };
        const machine = ManagedMachineV1Schema.parse({
            id: 'managed', homeId: 'home', custodianAccountId: 'owner', controller, enrolledMachineId: 'guest',
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'stop', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true,
        });
        const wake = (id: string) => ManagedWakeTargetV1Schema.parse({
            homeId: machine.homeId, managedId: machine.id, enrolledMachineId: machine.enrolledMachineId,
            expectedIntentRevision: 1, controller, reason: 'admitted-work',
            origin: { kind: 'session-input', session: { homeId: machine.homeId, sessionId: id }, pendingRequestId: id, requestedAt: 1 },
        });
        const first = wake('first');
        const second = wake('second');
        let targets = [first];
        const decisions: Array<{ target: typeof first; signal: AbortSignal }> = [];
        const runtime = createDaemonManagedMachinePolicyRuntime({
            readCensus: async () => ({ machines: [machine], targets }),
            executePolicy: async ({ purpose, signal }) => {
                if (purpose.kind !== 'accepted-input-start' || !signal) throw new Error('Expected a held Start');
                decisions.push({ target: purpose.target, signal });
                await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
                return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
            },
        });
        try {
            await runtime.notifyChanged();
            expect(decisions.map(decision => decision.target)).toEqual([first]);
            targets = [second, first];
            await runtime.notifyChanged();
            expect(decisions.map(decision => decision.target)).toEqual([first]);
            expect(decisions[0]?.signal.aborted).toBe(false);
        } finally { await runtime.stop(); }
    });
    it('accepts an Account-owned row and target without assigning the observing daemon as controller', async () => {
        const signing = nacl.sign.keyPair();
        const machine = ManagedMachineV1Schema.parse({ id: 'managed', homeId: 'home', custodianAccountId: 'owner',
            enrolledMachineId: 'guest',
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'stop', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true });
        const target = ManagedWakeTargetV1Schema.parse({ homeId: 'home', managedId: machine.id,
            enrolledMachineId: 'guest', expectedIntentRevision: 0, reason: 'admitted-work',
            origin: { kind: 'session-input', session: { homeId: 'home', sessionId: 'session' }, pendingRequestId: 'pending', requestedAt: 1 } });
        vi.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: { machines: [machine], targets: [target] } });
        const census = await readManagedMachinePolicyCensus({ homeId: 'home',
            controller: { machineId: 'own-daemon', installationId: 'installation' }, custodianAccountId: 'owner',
            privateKey: signing.secretKey, token: 'token', serverUrl: 'https://policy.example' });
        expect(census.machines).toEqual([machine]);
        expect(census.targets).toEqual([target]);
        expect(census.machines[0]).not.toHaveProperty('controller');
    });

    it('schedules from classified Machine invalidations rather than raw Account, Pending or Automation traffic', async () => {
        let censuses = 0;
        const signing = nacl.sign.keyPair();
        vi.spyOn(axios, 'post').mockImplementation(async () => {
            censuses += 1;
            return { status: 200, data: { machines: [], targets: [] } };
        });
        const apiMachine = new ApiMachineClient('token', { id: 'controller', encryptionMode: 'plain',
            metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0 });
        const transport = apiMachine as unknown as {
            dispatchUpdate(update: Update): boolean;
            notifyManagedMachinePolicyInvalidated(): Promise<void>;
        };
        const runtime = createDaemonManagedMachinePolicyRuntime({ apiMachine,
            readCensus: signal => readManagedMachinePolicyCensus({ homeId: 'home',
                controller: { machineId: 'controller', installationId: 'installation' }, custodianAccountId: 'owner',
                privateKey: signing.secretKey, token: 'token', serverUrl: 'https://policy.example', signal }),
            executePolicy: async () => { throw new Error('No policy work'); } });
        const drain = () => new Promise<void>(resolve => setImmediate(resolve));
        try {
            for (const raw of [
                { t: 'account-change' },
                { t: 'pending-changed', sid: 'unrelated', pendingCount: 0, pendingVersion: 1 },
                { t: 'automation-run-updated', runId: 'unrelated', automationId: null, state: 'queued', scheduledAt: 1, updatedAt: 1 },
            ]) transport.dispatchUpdate({ id: 'wake', seq: 1, createdAt: 1, body: UpdateBodySchema.parse(raw) });
            await drain();
            expect(censuses).toBe(0);
            await transport.notifyManagedMachinePolicyInvalidated();
            await drain();
            expect(censuses).toBe(1);
        } finally {
            await runtime.stop();
            await apiMachine.shutdown();
        }
        await transport.notifyManagedMachinePolicyInvalidated();
        await drain();
        expect(censuses).toBe(1);
    });
    it.each([
        ['session-input', false], ['workflow-assignment', false], ['context-delivery', false],
        ['session-input', true], ['workflow-assignment', true],
    ] as const)(
        'retires held accepted work after its own %s origin changes (retargeted: %s), ignoring other origins', async (kind, retargeted) => {
        const signing = nacl.sign.keyPair();
        const controller = { machineId: 'controller', installationId: 'installation' };
        const machine = ManagedMachineV1Schema.parse({ id: 'managed', homeId: 'home', custodianAccountId: 'owner',
            controller, enrolledMachineId: 'guest',
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true });
        const target = ManagedWakeTargetV1Schema.parse({ homeId: 'home', managedId: machine.id,
            enrolledMachineId: 'guest', expectedIntentRevision: 0, controller, reason: 'admitted-work',
            origin: kind === 'session-input' ? { kind, session: { homeId: 'home', sessionId: 'session' }, pendingRequestId: 'pending', requestedAt: 1 }
                : kind === 'workflow-assignment' ? { kind, runId: 'run', revision: 1, assignment: { machineId: 'guest' } }
                : { kind, session: { homeId: 'home', sessionId: 'session' }, delivery: { runId: 'run', revision: 1 } } });
        let targets = [target];
        let reads = 0;
        vi.spyOn(axios, 'post').mockImplementation(async () => {
            reads += 1;
            return { status: 200, data: { machines: [machine], targets } };
        });
        const apiMachine = new ApiMachineClient('token', { id: 'controller', encryptionMode: 'plain',
            metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0 });
        const transport = apiMachine as unknown as { dispatchUpdate(update: Update): boolean };
        let held: AbortSignal | undefined;
        const runtime = createDaemonManagedMachinePolicyRuntime({ apiMachine,
            readCensus: signal => readManagedMachinePolicyCensus({ homeId: 'home', controller,
                custodianAccountId: 'owner', privateKey: signing.secretKey, token: 'token', serverUrl: 'https://policy.example', signal }),
            // The native operation's outstanding lifetime is the boundary observed by the scheduler.
            executePolicy: async input => {
                const signal = input.signal;
                if (!signal) throw new Error('A policy driver must receive its lifetime');
                held = signal;
                await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
                return { ok: true, result: {} };
            } });
        const changed = async (id: string) => {
            const body = UpdateBodySchema.parse({ ...(kind === 'session-input'
                ? { t: 'pending-changed', sid: id, pendingCount: 0, pendingVersion: 2 }
                : { t: 'automation-run-updated', runId: id, automationId: null, state: 'cancelled', scheduledAt: 1, updatedAt: 2 }),
                ...(retargeted ? { managedWakeTargetV1: { ...target, controller: { ...target.controller, machineId: 'replacement-controller' } } } : {}),
            });
            transport.dispatchUpdate({ id: 'origin-change', seq: 1, createdAt: 1, body });
            await new Promise<void>(resolve => setImmediate(resolve));
        };
        try {
            runtime.notifyChanged();
            await vi.waitFor(() => expect(held).toBeDefined());
            targets = [];
            await changed('unrelated');
            expect(reads).toBe(1);
            expect(held?.aborted).toBe(false);
            await changed(kind === 'session-input' ? 'session' : 'run');
            expect(reads).toBe(2);
            expect(held?.aborted).toBe(true);
        } finally { await runtime.stop(); await apiMachine.shutdown(); }
    });
    it('coalesces a typed account-native wake with the matching incumbent from the same socket delivery', async () => {
        const signing = nacl.sign.keyPair();
        const controller = { machineId: 'controller', installationId: 'installation' };
        const waking = ManagedMachineV1Schema.parse({ id: 'waking', homeId: 'home', custodianAccountId: 'owner',
            enrolledMachineId: 'guest', allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true });
        const unrelated = ManagedMachineV1Schema.parse({ ...waking, id: 'unrelated', controller, enrolledMachineId: 'other-guest' });
        const target = ManagedWakeTargetV1Schema.parse({ homeId: 'home', managedId: waking.id, enrolledMachineId: 'guest',
            expectedIntentRevision: 0, reason: 'admitted-work',
            origin: { kind: 'session-input', session: { homeId: 'home', sessionId: 'session' }, pendingRequestId: 'pending', requestedAt: 1 } });
        let machines = [waking, unrelated];
        let targets = [target];
        const censuses: Array<{ ids: readonly string[] | undefined; rows: number }> = [];
        vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
            const { managedId, managedIds } = ManagedPolicyCensusInputV1Schema.parse(body);
            const ids = managedId ? [managedId] : managedIds?.toSorted();
            const selected = machines.filter(row => !ids || ids.includes(row.id));
            censuses.push({ ids, rows: selected.length });
            return { status: 200, data: { machines: selected, targets: targets.filter(value => selected.some(row => row.id === value.managedId)) } };
        });
        const apiMachine = new ApiMachineClient('token', { id: controller.machineId, encryptionMode: 'plain',
            metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0 });
        const socket = createApiSessionSocketStub({ connected: true });
        Reflect.set(apiMachine, 'socket', socket);
        const transport = apiMachine as unknown as {
            installSocketEventHandlers(socket: unknown, generation: number): void;
            notifyManagedMachinePolicyInvalidated(signal: undefined, change: ManagedMachinePolicyInvalidation): Promise<void>;
        };
        transport.installSocketEventHandlers(socket, 0);
        const held = Promise.withResolvers<AbortSignal>();
        const executePolicy = vi.fn(async ({ signal }: { signal?: AbortSignal }) => {
            if (!signal) throw new Error('Expected the held policy lifetime');
            held.resolve(signal);
            await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
            return { ok: true as const, result: null };
        });
        const runtime = createDaemonManagedMachinePolicyRuntime({ apiMachine,
            readCensus: (signal, managedIds) => readManagedMachinePolicyCensus({ homeId: 'home', controller,
                custodianAccountId: 'owner', privateKey: signing.secretKey, token: 'token', serverUrl: 'https://policy.example', signal,
                ...(managedIds?.length === 1 ? { managedId: managedIds[0] } : { managedIds }) }),
            executePolicy });
        const publish = (seq: number, managedWakeTargetV1: typeof target) => socket.trigger('update', {
            id: 'admitted', seq, createdAt: seq, body: UpdateBodySchema.parse({
                t: 'pending-changed', sid: 'session', pendingCount: 1, pendingVersion: seq, managedWakeTargetV1,
            }),
        });
        try {
            await runtime.notifyChanged();
            const signal = await held.promise;
            expect(censuses.splice(0)).toEqual([{ ids: undefined, rows: 2 }]);
            publish(1, target);
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(censuses.splice(0)).toEqual([{ ids: ['waking'], rows: 1 }]);
            expect(executePolicy).toHaveBeenCalledTimes(1);
            expect(signal.aborted).toBe(false);

            await transport.notifyManagedMachinePolicyInvalidated(undefined, { kind: 'managed', managedIds: [waking.id],
                machineIds: [unrelated.enrolledMachineId!] });
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(censuses.splice(0)).toEqual([{ ids: [unrelated.id, waking.id], rows: 2 }]);
            expect(signal.aborted).toBe(false);

            const retargeted = ManagedWakeTargetV1Schema.parse({ ...target, managedId: unrelated.id,
                enrolledMachineId: unrelated.enrolledMachineId, controller });
            targets = [retargeted];
            publish(2, retargeted);
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(censuses.splice(0)).toEqual([{ ids: [unrelated.id, waking.id], rows: 2 }]);
            expect(signal.aborted).toBe(true);
            expect(executePolicy).toHaveBeenCalledTimes(2);
            const replacementSignal = executePolicy.mock.calls[1]?.[0].signal;
            expect(replacementSignal?.aborted).toBe(false);

            machines = [waking];
            targets = [];
            await transport.notifyManagedMachinePolicyInvalidated(undefined, { kind: 'currentness' });
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(censuses).toEqual([{ ids: [unrelated.id], rows: 0 }]);
            expect(replacementSignal?.aborted).toBe(true);
        } finally { await runtime.stop(); await apiMachine.shutdown(); }
    });
    it.each([
        { desired: 'delete', submitted: true, enrolled: false, deadline: false },
        { desired: 'delete', submitted: false, enrolled: true, deadline: false },
        { desired: 'delete', submitted: false, enrolled: false, deadline: false },
        { desired: 'start', submitted: true, enrolled: false, deadline: false },
        { desired: 'delete', submitted: false, enrolled: true, deadline: true },
        { desired: 'stop', submitted: true, enrolled: false, deadline: false },
        { desired: 'stop', submitted: true, enrolled: true, deadline: false },
        { desired: 'stop', submitted: true, enrolled: true, deadline: true },
        { desired: 'suspend', submitted: true, enrolled: true, deadline: false },
        { desired: 'stop', submitted: false, enrolled: true, deadline: false },
        { desired: 'stop', submitted: false, enrolled: false, deadline: false },
        { desired: 'stop', submitted: false, enrolled: true, deadline: true },
        { desired: 'suspend', submitted: false, enrolled: true, deadline: false },
        { desired: 'suspend', submitted: false, enrolled: false, deadline: false },
    ] as const)('creates no retention operations during repeated invalidations for a manual Delete or Stop: %j', async fixture => {
        const key = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(8));
        const controller = { machineId: 'controller', installationId: 'installation' };
        const machine = ManagedMachineV1Schema.parse({ id: 'managed', homeId: 'home', custodianAccountId: 'owner', controller,
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: fixture.desired, desiredWhen: 'now', intentRevision: 1,
            retention: fixture.deadline ? { kind: 'deadline', at: 0, effect: 'stop' }
                : { kind: 'unused', afterMs: 3_600_000, effect: 'stop' }, wakeOnAcceptedMessage: false,
            ...(fixture.enrolled ? { enrolledMachineId: 'guest' } : {}),
            ...(fixture.submitted ? { submittedNativeEffect: { intentRevision: 1, requestId: 'manual-control',
                intent: fixture.desired === 'start' ? 'delete' : fixture.desired, controller } } : {}),
        });
        let censusReads = 0;
        vi.spyOn(axios, 'post').mockImplementation(async () => {
            censusReads += 1;
            return { status: 200, data: { machines: [machine], targets: [] } };
        });
        const operations = createHostActionOperationRuntime({ machineId: 'controller', resolveAccountId: async () => 'owner' });
        const adapter = createDaemonManagedMachineActionAdapter({ credentials: { token: 'owner-token', encryption: null },
            machineId: 'controller', serverId: 'home', serverBaseUrl: 'https://home.example', installationIdentity: null,
            acquireRuntimeRegistryLease: async () => { throw new Error('No native runtime is installed'); },
            observeActionExecution: request => operations.observeExecution(request),
            executeManagedPolicyAction: (current, context, runApproved, purpose) => executeManagedMachinePolicyAction({ machine: current, purpose,
                context, runApproved, serverId: 'home', createExecutor: overrides => createActionExecutor({ ...createUnavailableActionTransportDeps(), ...overrides }) }),
        });
        let readinessReads = 0;
        const runtime = createDaemonManagedMachinePolicyRuntime({
            loadMachine: async id => {
                readinessReads += 1;
                return { id, encryptionMode: 'plain', active: true, metadata: null, metadataVersion: 0,
                    daemonState: { status: 'running' }, daemonStateVersion: 1 };
            },
            readCensus: signal => readManagedMachinePolicyCensus({ homeId: 'home', controller,
                custodianAccountId: 'owner', privateKey: key.secretKey, token: 'owner-token', serverUrl: 'https://home.example', signal }),
            executePolicy: adapter.executePolicy,
        });
        try {
            for (let index = 0; index < 32; index += 1) {
                runtime.notifyChanged();
                await new Promise<void>(resolve => setImmediate(resolve));
            }
            expect(censusReads).toBe(32);
            expect(ActionOperationListV1ResponseSchema.parse(await operations.handlers.listV2({})).items).toHaveLength(0);
            expect(readinessReads).toBe(0);
        } finally { await runtime.stop(); }
    });
    it.each([false, true])('defers unused retention until exact guest readiness without private cross-Account reads (requester guest=%s)', async requesterGuest => {
        const key = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(8));
        const controller = { machineId: 'controller', installationId: 'installation' };
        let machine = ManagedMachineV1Schema.parse({ id: 'managed', homeId: 'home', custodianAccountId: 'owner',
            ...(requesterGuest ? { enrollmentAccountId: 'requester' } : {}),
            controller,
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'unused', afterMs: 3_600_000, effect: 'stop' }, wakeOnAcceptedMessage: true });
        vi.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: { machines: [machine], targets: [] } });
        const operations = createHostActionOperationRuntime({ machineId: 'controller', resolveAccountId: async () => 'owner' });
        // The actual operation/adapter path remains real. This installation has
        // no native custody, so any scheduled attempt settles as unavailable.
        const adapter = createDaemonManagedMachineActionAdapter({ credentials: { token: 'owner-token', encryption: null },
            machineId: 'controller', serverId: 'home', serverBaseUrl: 'https://home.example', installationIdentity: null,
            acquireRuntimeRegistryLease: async () => { throw new Error('No native runtime is installed'); },
            observeActionExecution: request => operations.observeExecution(request),
            executeManagedPolicyAction: (current, context, runApproved, purpose) => executeManagedMachinePolicyAction({ machine: current, purpose,
                context, runApproved, serverId: 'home', createExecutor: overrides => createActionExecutor({ ...createUnavailableActionTransportDeps(), ...overrides }) }),
        });
        const list = async () => ActionOperationListV1ResponseSchema.parse(await operations.handlers.listV2({})).items;
        const runtime = createDaemonManagedMachinePolicyRuntime({
            loadMachine: async id => {
                if (requesterGuest) throw new Error('The custodian cannot read requester-private guest state');
                return { id, encryptionMode: 'plain', active: true, metadata: null, metadataVersion: 0,
                    daemonState: { status: 'running' }, daemonStateVersion: 1 };
            },
            readCensus: signal => readManagedMachinePolicyCensus({ homeId: 'home', controller,
                custodianAccountId: 'owner', privateKey: key.secretKey, token: 'owner-token', serverUrl: 'https://home.example', signal }),
            executePolicy: adapter.executePolicy,
        });
        const notify = async () => {
            runtime.notifyChanged();
            // Drain the in-process census/operation microtasks, including a
            // possible failure, before reading the real operation RPC surface.
            await new Promise<void>(resolve => setImmediate(resolve));
        };
        try {
            await notify();
            expect(await list()).toEqual([]);
            machine = ManagedMachineV1Schema.parse({ ...machine, enrolledMachineId: 'guest' });
            vi.mocked(axios.post).mockResolvedValue({ status: 200, data: { machines: [machine], targets: [] } });
            await notify();
            await vi.waitFor(async () => expect(await list()).toMatchObject([{ state: 'failed', error: { errorCode: 'admission_unavailable' },
                domainRef: { kind: 'managedMachine', id: machine.id } }]));
            machine = ManagedMachineV1Schema.parse({ ...machine, enrolledMachineId: undefined,
                retention: { kind: 'deadline', at: Date.now() + 3_600_000, effect: 'stop' } });
            vi.mocked(axios.post).mockResolvedValue({ status: 200, data: { machines: [machine], targets: [] } });
            await notify();
            await vi.waitFor(async () => expect(await list()).toHaveLength(2));
            machine = ManagedMachineV1Schema.parse({ ...machine, creationState: 'canceled', desired: 'delete' });
            vi.mocked(axios.post).mockResolvedValue({ status: 200, data: { machines: [machine], targets: [] } });
            await notify();
            await vi.waitFor(async () => expect(await list()).toHaveLength(3));
            machine = ManagedMachineV1Schema.parse({ ...machine, creationState: 'active', desired: 'stop',
                retention: { kind: 'unused', afterMs: 3_600_000, effect: 'stop' },
                submittedNativeEffect: { intentRevision: 0, requestId: 'submitted-stop', intent: 'stop', controller: machine.controller } });
            vi.mocked(axios.post).mockResolvedValue({ status: 200, data: { machines: [machine], targets: [],
                retentionContinuations: [{ managedId: machine.id, requestId: 'submitted-stop' }] } });
            await notify();
            await vi.waitFor(async () => expect(await list()).toHaveLength(4));
            machine = ManagedMachineV1Schema.parse({ ...machine, desired: 'suspend',
                submittedNativeEffect: { intentRevision: 0, requestId: 'submitted-suspend', intent: 'suspend', controller: machine.controller } });
            vi.mocked(axios.post).mockResolvedValue({ status: 200, data: { machines: [machine], targets: [],
                retentionContinuations: [{ managedId: machine.id, requestId: 'submitted-suspend' }] } });
            await notify();
            await vi.waitFor(async () => expect(await list()).toHaveLength(5));
        } finally {
            await runtime.stop();
        }
    });
    it('schedules controller-free retention only on its enrolled guest without a remote private Machine read', async () => {
        const machine = ManagedMachineV1Schema.parse({ id: 'managed', homeId: 'home', custodianAccountId: 'owner',
            enrolledMachineId: 'guest',
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'unused', afterMs: 3_600_000, effect: 'stop' }, wakeOnAcceptedMessage: false });
        const operations = createHostActionOperationRuntime({ machineId: 'guest', resolveAccountId: async () => 'owner' });
        const adapter = createDaemonManagedMachineActionAdapter({ credentials: { token: 'owner-token', encryption: null },
            machineId: 'guest', serverId: 'home', serverBaseUrl: 'https://home.example', installationIdentity: null,
            acquireRuntimeRegistryLease: async () => { throw new Error('No native runtime is installed'); },
            observeActionExecution: request => operations.observeExecution(request),
            executeManagedPolicyAction: (current, context, runApproved, purpose) => executeManagedMachinePolicyAction({ machine: current, purpose,
                context, runApproved, serverId: 'home', createExecutor: overrides => createActionExecutor({ ...createUnavailableActionTransportDeps(), ...overrides }) }),
        });
        let remoteReads = 0;
        const runtime = createDaemonManagedMachinePolicyRuntime({ executorMachineId: 'guest',
            readCensus: async () => ({ machines: [machine], targets: [] }),
            loadMachine: async () => { remoteReads += 1; return null; }, executePolicy: adapter.executePolicy });
        try {
            runtime.notifyChanged();
            await vi.waitFor(async () => expect(ActionOperationListV1ResponseSchema.parse(await operations.handlers.listV2({})).items)
                .toMatchObject([{ domainRef: { kind: 'managedMachine', id: machine.id } }]));
            expect(remoteReads).toBe(0);
        } finally { await runtime.stop(); }
        const otherRuntime = createDaemonManagedMachinePolicyRuntime({ executorMachineId: 'another-daemon',
            readCensus: async () => ({ machines: [machine], targets: [] }),
            loadMachine: async () => { remoteReads += 1; return null; }, executePolicy: adapter.executePolicy });
        try {
            await otherRuntime.notifyChanged();
            expect(remoteReads).toBe(0);
            expect(ActionOperationListV1ResponseSchema.parse(await operations.handlers.listV2({})).items).toHaveLength(1);
        } finally { await otherRuntime.stop(); }
    });
    it('retires an incumbent unused-retention operation when the resource observation satisfies its stop effect', async () => {
        let machine = ManagedMachineV1Schema.parse({
            id: 'managed', homeId: 'home', custodianAccountId: 'owner',
            controller: { machineId: 'controller', installationId: 'installation' }, enrolledMachineId: 'guest',
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'unused', afterMs: 3_600_000, effect: 'stop' }, wakeOnAcceptedMessage: false,
            observation: { observedAt: 1, availability: 'present', power: 'running' },
        });
        let held: AbortSignal | undefined;
        const runtime = createDaemonManagedMachinePolicyRuntime({
            loadMachine: async id => ({ id, encryptionMode: 'plain', active: true, metadata: null, metadataVersion: 0,
                daemonState: { status: 'running' }, daemonStateVersion: 1 }),
            readCensus: async () => ({ machines: [machine], targets: [] }),
            executePolicy: async input => {
                held = input.signal;
                await new Promise<void>(resolve => input.signal?.addEventListener('abort', () => resolve(), { once: true }));
                return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
            },
        });
        try {
            runtime.notifyChanged();
            await vi.waitFor(() => expect(held).toBeDefined());
            machine = ManagedMachineV1Schema.parse({ ...machine,
                observation: { observedAt: 2, availability: 'present', power: 'suspended' } });
            runtime.notifyChanged();
            await vi.waitFor(() => expect(held?.aborted).toBe(true));
        } finally {
            await runtime.stop();
        }
    });
    it.each(['stop', 'suspend'] as const)('lets a submitted %s finish before it wakes the computer for a message', async intent => {
        const controller = { machineId: 'controller', installationId: 'installation' };
        let machine = ManagedMachineV1Schema.parse({
            id: 'managed', homeId: 'home', custodianAccountId: 'owner', controller, enrolledMachineId: 'guest',
            launch: { provider: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'bound', resource: { contributionRef: { pluginId: 'fixture.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'unused', afterMs: 3_600_000, effect: 'stop' }, wakeOnAcceptedMessage: true,
            observation: { observedAt: 1, availability: 'present', power: 'running', storage: 'retained' },
        });
        const target = ManagedWakeTargetV1Schema.parse({ homeId: 'home', managedId: machine.id,
            enrolledMachineId: 'guest', expectedIntentRevision: 1, controller, reason: 'admitted-work',
            origin: { kind: 'session-input', session: { homeId: 'home', sessionId: 'session' }, pendingRequestId: 'pending', requestedAt: 1 } });
        let targets: Awaited<ReturnType<typeof readManagedMachinePolicyCensus>>['targets'] = [];
        const events: string[] = [];
        let finishPowerOff!: () => void;
        const powerOff = new Promise<void>(resolve => { finishPowerOff = resolve; });
        let powerOffSignal: AbortSignal | undefined;
        const runtime = createDaemonManagedMachinePolicyRuntime({
            loadMachine: async id => ({ id, encryptionMode: 'plain', active: true, metadata: null, metadataVersion: 0,
                daemonState: { status: 'running' }, daemonStateVersion: 1 }),
            readCensus: async () => ({ machines: [machine], targets }),
            executePolicy: async input => {
                events.push(input.purpose.kind);
                if (input.purpose.kind === 'retention') {
                    powerOffSignal = input.signal;
                    await powerOff;
                    events.push('powered-off');
                }
                return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
            },
        });
        try {
            await runtime.notifyChanged();
            expect(events).toEqual(['retention']);
            // The guest disconnects before the provider confirms its power-off.
            machine = ManagedMachineV1Schema.parse({ ...machine, desired: intent, intentRevision: 1,
                submittedNativeEffect: { intentRevision: 1, requestId: 'power-off', intent, controller } });
            targets = [target];
            await runtime.notifyChanged();
            expect(powerOffSignal?.aborted).toBe(false);
            expect(events).toEqual(['retention']);
            finishPowerOff();
            await vi.waitFor(() => expect(events).toEqual(['retention', 'powered-off', 'accepted-input-start']));
        } finally {
            finishPowerOff();
            await runtime.stop();
        }
    });
    it('does not read policy work while controller prerequisites are absent and resumes when they become available', async () => {
        const key = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(8));
        const requests: unknown[] = [];
        vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
            requests.push(body);
            return { status: 200, data: { machines: [], targets: [] } };
        });
        let available = false;
        const unavailable: unknown[] = [];
        const options = {
            isAvailable: () => available,
            readCensus: (signal: AbortSignal) => readManagedMachinePolicyCensus({
                homeId: 'home', controller: { machineId: 'controller', installationId: 'installation' },
                custodianAccountId: 'owner', privateKey: key.secretKey, token: 'owner-token', serverUrl: 'https://home.example', signal,
            }),
            executePolicy: async () => { throw new Error('No policy was admitted'); },
            onUnavailable: (error: unknown) => unavailable.push(error),
        };
        const runtime = createDaemonManagedMachinePolicyRuntime(options);
        try {
            runtime.notifyChanged();
            await Promise.resolve();
            runtime.notifyChanged();
            await Promise.resolve();
            expect(requests).toEqual([]);
            expect(unavailable).toEqual([]);
            available = true;
            runtime.notifyChanged();
            await vi.waitFor(() => expect(requests).toHaveLength(1));
        } finally {
            await runtime.stop();
        }
    });
    it('reads only the current signed controller census and rejects unavailable authority rather than inventing empty work', async () => {
        const key = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(8));
        vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
            expect(url).toBe('https://home.example/v1/machines/managed/controller/policies');
            const input = ManagedPolicyCensusInputV1Schema.parse(body);
            expect(verifyMachineInstallationProof({ proof: input.proof, publicKey: key.publicKey,
                payload: { version: 1, machineId: input.controller.machineId,
                    installationId: input.controller.installationId, accountId: 'owner',
                    managedPolicyCensus: { homeId: input.homeId } } })).toBe(true);
            return { status: 200, data: { machines: [], targets: [] } };
        });
        const input = { homeId: 'home', controller: { machineId: 'controller', installationId: 'installation' },
            custodianAccountId: 'owner', privateKey: key.secretKey, token: 'owner-token', serverUrl: 'https://home.example' };
        expect(await readManagedMachinePolicyCensus(input)).toEqual({ machines: [], targets: [] });
        const exact = { ...input, managedId: 'retained' };
        expect(await readManagedMachinePolicyCensus(exact)).toEqual({ machines: [], targets: [] });
        expect(ManagedPolicyCensusInputV1Schema.parse(vi.mocked(axios.post).mock.calls.at(-1)?.[1]))
            .toMatchObject({ managedId: 'retained' });
        expect(vi.mocked(axios.post).mock.calls.at(-1)?.[1]).not.toHaveProperty('includeNativeCredentialBindings');
        expect(await readManagedMachinePolicyCensus({ ...input, nativeCredentialManagedId: 'native-credentials' }))
            .toEqual({ machines: [], targets: [] });
        expect(ManagedPolicyCensusInputV1Schema.parse(vi.mocked(axios.post).mock.calls.at(-1)?.[1]))
            .toMatchObject({ managedId: 'native-credentials', includeNativeCredentialBindings: true });
        vi.mocked(axios.post).mockResolvedValue({ status: 409, data: { code: 'credential_unavailable' } });
        await expect(readManagedMachinePolicyCensus({ ...input, nativeCredentialManagedId: 'native-credentials' }))
            .rejects.toMatchObject({ code: 'credential_unavailable', status: 409 });
        vi.mocked(axios.post).mockResolvedValue({ status: 403, data: { machines: [], targets: [] } });
        await expect(readManagedMachinePolicyCensus(input)).rejects.toMatchObject({ code: 'admission_unavailable' });
    });
    it('deduplicates presetAcquisitions by runId across census polls, aborts on stop, and binds enrolled sandboxes with signed proof', async () => {
        const key = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(11));
        const controller = { machineId: 'controller', installationId: 'installation' };
        const wake = {
            homeId: 'home',
            presetId: 'preset-1',
            runId: 'run-1',
            runAccountId: 'requester-b',
            revision: 1,
            controller,
            reason: 'admitted-work' as const,
        };
        const started: string[] = [];
        let aborted = false;
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const runtime = createDaemonManagedMachinePolicyRuntime({
            readCensus: async () => ({ machines: [], targets: [], presetAcquisitions: [wake] }),
            executePolicy: async () => { throw new Error('No row policy expected'); },
            acquirePresetForRun: async (item, signal) => {
                if (!('runId' in item)) throw new Error('Expected the legacy Run wake');
                started.push(`${item.runId}:${item.runAccountId}`);
                signal.addEventListener('abort', () => { aborted = true; release(); }, { once: true });
                await gate;
            },
        });
        try {
            runtime.notifyChanged();
            await vi.waitFor(() => expect(started).toEqual(['run-1:requester-b']));
            // Repeated census polls for the same runId must not launch a duplicate sandbox acquisition.
            runtime.notifyChanged();
            await Promise.resolve();
            await Promise.resolve();
            expect(started).toEqual(['run-1:requester-b']);
        } finally {
            await runtime.stop();
        }
        expect(aborted).toBe(true);

        // readManagedMachinePolicyCensus rejects mismatched presetAcquisitions controller/homeId.
        vi.spyOn(axios, 'post').mockResolvedValueOnce({
            status: 200,
            data: { machines: [], targets: [], presetAcquisitions: [{ ...wake, homeId: 'wrong-home' }] },
        });
        await expect(readManagedMachinePolicyCensus({
            homeId: 'home', controller, custodianAccountId: 'owner',
            privateKey: key.secretKey, token: 'owner-token', serverUrl: 'https://home.example',
        })).rejects.toMatchObject({ code: 'controller_unavailable' });

        // The legacy bind still uses the predecessor route and signed request shape.
        vi.spyOn(axios, 'post').mockImplementationOnce(async (url, body) => {
            expect(url).toBe('https://home.example/v1/machines/managed/controller/bind-preset-run');
            const parsed = body as { proof: Parameters<typeof verifyMachineInstallationProof>[0]['proof']; homeId: string; controller: typeof controller; runId: string; managedId: string; enrolledMachineId: string };
            expect(verifyMachineInstallationProof({
                proof: parsed.proof,
                publicKey: key.publicKey,
                payload: {
                    version: 1,
                    machineId: parsed.controller.machineId,
                    installationId: parsed.controller.installationId,
                    accountId: 'owner',
                    managedPolicyCensus: { homeId: parsed.homeId },
                },
            })).toBe(true);
            expect(parsed.runId).toBe('run-1');
            expect(parsed.managedId).toBe('managed-1');
            expect(parsed.enrolledMachineId).toBe('guest-1');
            return { status: 200, data: { bound: true } };
        });
        await expect(bindPresetAcquiredMachine({
            homeId: 'home', controller, custodianAccountId: 'owner',
            privateKey: key.secretKey, token: 'owner-token', serverUrl: 'https://home.example',
            runId: 'run-1', managedId: 'managed-1', enrolledMachineId: 'guest-1',
        })).resolves.toEqual({ bound: true });
    });
    it('schedules distinct admitted Runs once each and aborts a withdrawn Run and outstanding work on stop', async () => {
        const key = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(11));
        const controller = { machineId: 'controller', installationId: 'installation' };
        const admitted = (runId: string) => ({
            homeId: 'home', presetId: 'preset-1', runId, runAccountId: 'owner', revision: 1,
            controller, reason: 'admitted-work',
        } as const);
        let presetAcquisitions = [admitted('run-1'), admitted('run-2')];
        const started: string[] = [];
        const aborted: string[] = [];
        vi.spyOn(axios, 'post').mockImplementation(async () => ({ status: 200, data: { machines: [], targets: [], presetAcquisitions } }));
        const runtime = createDaemonManagedMachinePolicyRuntime({
            readCensus: signal => readManagedMachinePolicyCensus({
                homeId: 'home', controller, custodianAccountId: 'owner',
                privateKey: key.secretKey, token: 'owner-token', serverUrl: 'https://home.example', signal,
            }),
            executePolicy: async () => { throw new Error('No row policy expected'); },
            acquirePresetForRun: async (wake, signal) => {
                started.push(wake.runId);
                await new Promise<void>(resolve => signal.addEventListener('abort', () => {
                    aborted.push(wake.runId);
                    resolve();
                }, { once: true }));
            },
        });
        try {
            await runtime.notifyChanged();
            expect(started).toEqual(['run-1', 'run-2']);
            await runtime.notifyChanged();
            expect(started).toEqual(['run-1', 'run-2']);
            presetAcquisitions = [admitted('run-2')];
            await runtime.notifyChanged();
            expect(aborted).toEqual(['run-1']);
        } finally {
            await runtime.stop();
        }
        expect(aborted).toEqual(['run-1', 'run-2']);
    });
    it('fails closed in adapter acquirePresetForRun on foreign requester or mismatched controller without custodian fallback', async () => {
        const { createDaemonManagedMachineActionAdapter } = await import('./managedMachineActionAdapter');
        const key = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(15));
        const jwtPayload = Buffer.from(JSON.stringify({ sub: 'owner-acct' })).toString('base64url');
        const ownerToken = `hdr.${jwtPayload}.sig`;
        const controller = { machineId: 'controller-1', installationId: 'inst-1' };
        const adapter = createDaemonManagedMachineActionAdapter({
            credentials: { token: ownerToken, encryption: { type: 'legacy', secret: new Uint8Array(32) } },
            machineId: controller.machineId,
            serverBaseUrl: 'https://home.example',
            serverId: 'home-1',
            installationIdentity: { installationId: controller.installationId, privateKey: key.secretKey },
            acquireRuntimeRegistryLease: async () => { throw new Error('Should not acquire driver when refused'); },
        });

        await expect(adapter.acquirePresetForRun({
            homeId: 'home-1',
            presetId: 'preset-1',
            runId: 'run-1',
            runAccountId: 'owner-acct',
            revision: 1,
            controller: { ...controller, installationId: 'retired-installation' },
            reason: 'admitted-work',
        }, new AbortController().signal)).rejects.toMatchObject({ code: 'controller_unavailable' });

        await expect(adapter.acquirePresetForRun({
            homeId: 'home-1',
            presetId: 'preset-1',
            runId: 'run-1',
            runAccountId: 'foreign-requester',
            revision: 1,
            controller,
            reason: 'admitted-work',
        }, new AbortController().signal)).rejects.toMatchObject({ code: 'requester_account_context_unavailable' });
    });
});
