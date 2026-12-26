import { Socket } from 'socket.io-client';
import { SESSION_MESSAGE_REPLY_MUTATE_EVENT_V1, SESSION_MESSAGE_REPLY_RELEASE_SOURCE_TURN_EVENT_V1 } from '@happier-dev/protocol/sessions/messages/sessionMessageReplyV1';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

const { createBundledPluginPublicationFsFixture } = await vi.hoisted(async () =>
    import('@/plugins/projection/registry/builtIn/locators.testkit'));
vi.mock('node:fs', async importOriginal => {
    const actual = await importOriginal<typeof import('node:fs')>();
    return createBundledPluginPublicationFsFixture(actual);
});

import { ExecutionRunGetResponseSchema, ExecutionRunStartResponseSchema } from '@happier-dev/protocol';
import { EXECUTION_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { createEmptyActionAutomationPort } from '@/testkit/actionTransportDeps';
import * as daemonControl from '@/daemon/controlClient';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { gcExecutionRunMarkers, readExecutionRunMarker, reconcileRetainedExecutionRunRecord } from '@/daemon/executionRunRegistry';
import { reattestRunningExecutionRunConnectedServices } from '@/daemon/connectedServices/runs/rehydrateExecutionRunTargets';
import { withSessionInputRequestV1, type SessionInputRequestV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { readRetainedExecutionRunRecord } from '@/daemon/executionRunRegistry';
import { NON_BYPASSING_SESSION_PERMISSION_MODES } from '@happier-dev/protocol/runtime/permissionIntentV1';
import { resolveExecutionRunPolicy } from '@/agent/executionRuns/policy/executionRunPolicy';
import { createExecutionRunRpcActionExecutor } from '@/rpc/handlers/executionRuns/dispatchExecutionRunRpcAction';
import { runRequesterAttributionCase, withAdmittedSessionRun, type AdmittedSessionRunFixture } from './testkit/admittedSessionRun.composed';
import type { ExecutionRunProviderLaunchServices } from './runtime/providerLaunch';
import { createNativeSessionBoundary } from './testkit/nativeSessionContext';
import { resolveExecutionRunInitialInputLocalId } from './initialInput';
import * as sessionRpcTransport from '@/session/transport/rpc/sessionRpc';

async function enqueuePersonMessage(
    fixture: AdmittedSessionRunFixture,
    runId: string,
    localId: string,
    request: SessionInputRequestV1 = { v: 1, producer: 'happierApp', caller: { kind: 'host' }, permission: {} },
) {
    const response = await fetch(`${fixture.serverHttpBaseUrl}/v2/sessions/${fixture.session.sessionId}/execution-runs/${runId}/pending`, {
        method: 'POST', headers: { authorization: `Bearer ${fixture.credentials.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ v: 1, localId, targetMachineId: fixture.requesterWorkAttributionV1.machineId,
            content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: localId },
                meta: withSessionInputRequestV1({}, request) } } }),
    });
    expect(response.status, await response.text()).toBe(200);
}

function admittedRunActions(fixture: AdmittedSessionRunFixture) {
    const bridge = fixture.bridge;
    if (!bridge) throw new Error('Expected the attached Session Run owner');
    const context = {
        cwd: fixture.directory, sessionId: fixture.session.sessionId,
        ...fixture.requesterWorkAttributionV1,
        runtimeAccountId: fixture.requesterWorkAttributionV1.accountId,
        readRequesterWorkAttributionV1: async () => fixture.requesterWorkAttributionV1,
    };
    const actions = createExecutionRunRpcActionExecutor({ manager: bridge, context,
        isExecutionRunsEnabled: () => true,
        policy: resolveExecutionRunPolicy({ defaults: { boundedTimeoutMs: null, reviewBoundedTimeoutMs: null, maxTurns: null } }),
    });
    // The Session's action adapter names its own Account on every start.
    const { runtimeAccountId } = context;
    return { actions, bridge, context, runtimeAccountId };
}

it('opens a carried guest conversation on the Session’s inherited Z.AI GLM-4.7 model', { timeout: 75_000 }, async () => {
    const prepareHome = vi.spyOn(daemonControl, 'requestExecutionRunConnectedServicesMaterialization')
        .mockImplementation(async request => ({ ok: true, result: { activationId: 'guest-run-activation', env: {},
            connectedServicesBindings: request.connectedServices } }));
    const releaseHome = vi.spyOn(daemonControl, 'releaseExecutionRunConnectedServices').mockResolvedValue({ ok: true, released: true });
    onTestFinished(() => { releaseHome.mockRestore(); prepareHome.mockRestore(); });
    const modelSelection = { providerConnectionId: 'pc_zai', agentTargetKey: 'agent:test.c42.attribution/agent', modelId: 'glm-4.7' };
    const prepareLaunch = vi.fn<ExecutionRunProviderLaunchServices['prepareLaunch']>(async () => ({ environment: {}, unsetEnvKeys: [], additionalRedactionValues: [],
        sanitizeDiagnosticText: (value: string) => value, revalidateBeforeCommit: async () => ({ ok: true as const }), cleanupOnExit: null }));
    await runRequesterAttributionCase('protected child', false, { directOwner: true, resume: true, computerOwnerAccountId: 'computer-owner',
        parentModel: { modelId: modelSelection.modelId, modelSelection }, providerLaunch: { prepareLaunch }, run: async fixture => {
            const native = createNativeSessionBoundary();
            fixture.nativeOpen.mockImplementation(native.open);
            const { actions, bridge, runtimeAccountId } = admittedRunActions(fixture);
            const sessionId = fixture.session.sessionId;
            const launchOrigin = { kind: 'session' as const, sessionId, draftCorrelationId: 'guest-draft' };
            const input = {
                sessionId, intent: 'delegate', backendTarget: { kind: 'agent', identity: fixture.agentIdentity },
                permissionMode: 'read_only', retentionPolicy: 'resumable',
                runClass: 'long_lived', ioMode: 'streaming', launchOrigin,
            };
            const startFor = async (accountId: string) => {
                const actionAutomationPort = createEmptyActionAutomationPort(accountId);
                try {
                    return await actions.execute(EXECUTION_RUN_START_ACTION_ID_V1, input, { surface: 'ui', authority: 'account_automation',
                        actionCaller: { kind: 'host' }, admittedSessionRunStarter: { sessionId, accountId }, actionAutomationPort,
                        requesterWorkAttributionV1: { ...fixture.requesterWorkAttributionV1, accountId } });
                } finally {
                    actionAutomationPort.dispose();
                }
            };
            await expect(startFor('another-account')).resolves.toMatchObject({ ok: false, errorCode: 'execution_run_invalid_action_input' });
            const started = await startFor(runtimeAccountId);
            if (!started.ok) throw new Error(JSON.stringify(started));
            const { runId } = ExecutionRunStartResponseSchema.parse(started.result);
            try {
                await vi.waitFor(() => expect(native.opens, JSON.stringify(bridge.getPublic(runId)?.error))
                    .toMatchObject([{ configuration: { model: { value: 'glm-4.7' } } }]), { timeout: 15_000 });
                expect(prepareLaunch.mock.calls[0]?.[0]).toMatchObject({ selection: modelSelection });
                expect(bridge.get(runId)?.launch?.launchOrigin).toEqual(launchOrigin);
            } finally {
                await bridge.stop(runId);
            }
        },
    });
});

describe('present-user attached Run admission', () => {
    it.each([false, true])('retains the authenticated caller with narrowed permissions %s', async narrowed => {
        await withAdmittedSessionRun({ parentRuntime: true, run: async fixture => {
            const native = createNativeSessionBoundary();
            fixture.nativeOpen.mockImplementation(native.open);
            const raw = await fixture.rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_START, {
                sessionId: fixture.session.sessionId, intent: 'delegate', backendTarget: { kind: 'agent', identity: fixture.agentIdentity },
                instructions: 'Inspect the captured changes.', permissionMode: 'read_only', retentionPolicy: 'ephemeral',
                runClass: 'bounded', ioMode: 'request_response', modelSelection: null, connectedServices: null,
            }, { verifiedPeerAuthority: 'present_user', localActionContext: {
                surface: 'rpc', authority: 'present_user',
                ...(narrowed ? { callerPermissionMode: 'read_only', agentStartWorkspaceWrites: 'deny' } as const : {}),
            } });
            expect(raw, JSON.stringify(raw)).toMatchObject({ runId: expect.any(String) });
            const started = ExecutionRunStartResponseSchema.parse(raw);
            try {
                await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
                expect(native.opens).toMatchObject([{ sessionId: fixture.session.sessionId,
                    configuration: { permissionIntent: { value: 'read-only' } } }]);
                native.complete();
                await fixture.rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_WAIT, { runId: started.runId },
                    { verifiedPeerAuthority: 'present_user' });
                const result = ExecutionRunGetResponseSchema.parse(await fixture.rpc.invokeLocal(
                    SESSION_RPC_METHODS.EXECUTION_RUN_GET, { runId: started.runId }, { verifiedPeerAuthority: 'present_user' }));
                expect(result.run).toMatchObject({ status: 'succeeded', permissionMode: 'read_only' });
                // Its report wakes the Session in the Session's own mode for the owner, and within any limit the caller had.
                expect((await readRetainedExecutionRunRecord(started.runId))?.state.launch?.workPermissionAuthority)
                    .toEqual({ kind: 'admittedSessionInputV1', admittedPermissionCeiling: narrowed ? 'read-only' : 'yolo' });
            } finally {
                await fixture.rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_STOP, { runId: started.runId },
                    { verifiedPeerAuthority: 'present_user' });
            }
        } });
    });
});

it.each(['authenticatedAccount', 'authenticatedMachine'] as const)(
    'settles a starter’s first and later %s Pending messages with the kept Run permission', { timeout: 75_000 }, async issuer => {
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true,
        verifiedRunPendingSender: issuer, run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const sessionId = fixture.session.sessionId;
        const { actions, bridge, runtimeAccountId } = admittedRunActions(fixture);
        const launchOrigin = { kind: 'session' as const, sessionId, draftCorrelationId: 'owner-draft' };
        const rawStart = await actions.execute('execution.run.start', {
            sessionId, intent: 'delegate', backendTarget: { kind: 'agent', identity: fixture.agentIdentity },
            permissionMode: 'workspace_write', retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming',
            launchOrigin,
            modelSelection: null, connectedServices: null,
        }, { surface: 'rpc', authority: 'present_user', runtimeAccountId, executionRunLaunchOrigin: launchOrigin,
            rpcSessionAuthorization: { kind: 'session.write', authority: 'sessionOwner', sessionId } });
        if (!rawStart.ok) throw new Error(JSON.stringify(rawStart));
        const started = ExecutionRunStartResponseSchema.parse(rawStart.result);
        try {
            for (const localId of ['first', 'later']) {
                await enqueuePersonMessage(fixture, started.runId, localId);
                await vi.waitFor(() => expect(native.inputs.at(-1)).toMatchObject({ inputIds: [localId],
                    causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'safe-yolo' } }));
                await vi.waitFor(async () => {
                    const status = await fixture.session.readDurableProviderInputAcceptanceV1(localId, started.runId);
                    expect(status, `Durable provider acceptance for ${localId}`).toBe('accepted');
                });
                native.complete(`Completed ${localId}`);
                await vi.waitFor(() => expect(bridge.getPublic(started.runId))
                    .toMatchObject({ status: 'running', turnInFlight: false }));
            }
            expect(native.inputs).toHaveLength(2);
        } finally {
            await bridge.stop(started.runId);
        }
    } });
});

it.each([
    { sender: 'unverified owner', modes: ['read-only'], models: null, refused: 'permission_mode_not_granted' },
    { sender: 'unverified owner', modes: null, models: [{ agentTargetKey: 'agent:other:agent', providerConnectionId: null, modelId: 'other-model' }], refused: 'model_not_granted' },
    { sender: 'unverified owner', modes: ['read-only', 'safe-yolo'], models: null, refused: null },
    // A collaborator's receipt carries what sharing allows, which has never been compared with the Run.
    { sender: 'shared editor', modes: ['read-only'], models: null, refused: null },
    { sender: 'shared editor', modes: NON_BYPASSING_SESSION_PERMISSION_MODES, models: null, refused: null },
] as const)('takes a message with limits (%j) only within them, and keeps the Run open', { timeout: 75_000 }, async limits => {
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true, runPendingSender: limits.sender,
        runPendingLimits: { models: limits.models && [...limits.models], permissionModes: limits.modes && [...limits.modes] },
        run: async fixture => {
            const native = createNativeSessionBoundary();
            fixture.nativeOpen.mockImplementation(native.open);
            const { actions, bridge, runtimeAccountId } = admittedRunActions(fixture);
            const sessionId = fixture.session.sessionId;
            const launchOrigin = { kind: 'session' as const, sessionId, draftCorrelationId: 'owner-draft' };
            const result = await actions.execute('execution.run.start', {
                sessionId, intent: 'delegate', backendTarget: { kind: 'agent', identity: fixture.agentIdentity },
                permissionMode: 'workspace_write', retentionPolicy: 'resumable', runClass: 'long_lived',
                ioMode: 'streaming', launchOrigin, modelSelection: null, connectedServices: null,
            }, { surface: 'rpc', authority: 'present_user', runtimeAccountId, executionRunLaunchOrigin: launchOrigin,
                rpcSessionAuthorization: { kind: 'session.write', authority: 'sessionOwner', sessionId } });
            if (!result.ok) throw new Error(JSON.stringify(result));
            const { runId } = ExecutionRunStartResponseSchema.parse(result.result);
            // A wait for a message ends when the message is refused, whether it began before or after that.
            const waitForInput = async () => await actions.execute('execution.run.get', { sessionId, runId, waitForInputId: 'limited-input' }, {
                surface: 'rpc', authority: 'present_user', runtimeAccountId, rpcSessionAuthorization: { kind: 'session.write', authority: 'sessionOwner', sessionId } });
            const waiting = limits.refused ? waitForInput() : null;
            try {
                await enqueuePersonMessage(fixture, runId, 'limited-input');
                if (limits.refused) {
                    const pendingUrl = `${fixture.serverHttpBaseUrl}/v2/sessions/${sessionId}/execution-runs/${runId}/pending`;
                    await vi.waitFor(async () => expect(await (await fetch(pendingUrl, {
                        headers: { authorization: `Bearer ${fixture.credentials.token}` } })).json()).toMatchObject({ pending: [
                        { localId: 'limited-input', deliveryStatus: { status: 'blocked', runtimeIssueV1: { code: limits.refused } } }] }), { timeout: 30_000 });
                    expect(native.inputs).toEqual([]);
                    for (const wait of [waiting, waitForInput()]) {
                        const ended = await Promise.race([wait, new Promise(resolve => setTimeout(() => resolve('still waiting'), 5_000))]);
                        expect(ended, JSON.stringify(ended)).toMatchObject({ ok: false, errorCode: limits.refused });
                    }
                } else {
                    await vi.waitFor(() => expect(native.inputs).toMatchObject([{ inputIds: ['limited-input'] }]), { timeout: 30_000 });
                    native.complete('Done');
                }
                await vi.waitFor(() => expect(bridge.getPublic(runId)).toMatchObject({ status: 'running', turnInFlight: false }));
                // What the Run reports back works in the Session, whose own mode is Full access, within these limits.
                if (!limits.refused) await vi.waitFor(async () => expect(limits.modes)
                    .toContain((await readRetainedExecutionRunRecord(runId))?.state.launch?.workPermissionAuthority?.admittedPermissionCeiling));
            } finally {
                await bridge.stop(runId);
            }
        } });
});

it.each(['shared editor', 'unverified owner', 'plugin caller'] as const)(
    'settles a non-starter (%s) at the current Session ceiling on a person-started Run',
    { timeout: 75_000 },
    async sender => {
        await withAdmittedSessionRun({
            parentRuntime: true, directOwner: true, resume: true, runPendingSender: sender,
            parentMetadata: { permissionMode: 'plan', permissionModeUpdatedAt: 1 },
            run: async fixture => {
                const native = createNativeSessionBoundary();
                fixture.nativeOpen.mockImplementation(native.open);
                const sessionId = fixture.session.sessionId;
                const { actions, bridge, runtimeAccountId } = admittedRunActions(fixture);
                const launchOrigin = { kind: 'session' as const, sessionId, draftCorrelationId: 'owner-draft' };
                const result = await actions.execute('execution.run.start', {
                    sessionId, intent: 'delegate', backendTarget: { kind: 'agent', identity: fixture.agentIdentity },
                    permissionMode: 'workspace_write', retentionPolicy: 'resumable', runClass: 'long_lived',
                    ioMode: 'streaming', launchOrigin, modelSelection: null, connectedServices: null,
                }, { surface: 'rpc', authority: 'present_user', runtimeAccountId, executionRunLaunchOrigin: launchOrigin,
                    rpcSessionAuthorization: { kind: 'session.write', authority: 'sessionOwner', sessionId } });
                if (!result.ok) throw new Error(JSON.stringify(result));
                const { runId } = ExecutionRunStartResponseSchema.parse(result.result);
                try {
                    const localId = 'non-starter-input';
                    expect(bridge.getPublic(runId)).toMatchObject({ permissionMode: 'workspace_write' });
                    await enqueuePersonMessage(fixture, runId, localId, sender === 'plugin caller'
                        ? { v: 1, producer: 'pluginSession', caller: { kind: 'plugin',
                            pluginId: fixture.agentIdentity.pluginId, contributionLocalId: fixture.agentIdentity.localId }, permission: {} }
                        : undefined);
                    await vi.waitFor(() => expect(native.inputs).toEqual([
                        expect.objectContaining({ inputIds: [localId],
                            causalPermissionAuthority: expect.objectContaining({
                                kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'plan',
                            }) }),
                    ]), { timeout: 30_000 });
                    await vi.waitFor(async () => expect(await fixture.session.readDurableProviderInputAcceptanceV1(localId, runId))
                        .toBe('accepted'));
                    native.complete('Completed the non-starter’s input');
                    await vi.waitFor(() => expect(bridge.getPublic(runId))
                        .toMatchObject({ status: 'running', turnInFlight: false }));
                } finally {
                    await bridge.stop(runId);
                }
            },
        });
    },
);

it('keeps the outside source for a Run’s own instructions and drops it for a collaborator’s message', { timeout: 75_000 }, async () => {
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true, runPendingSender: 'shared editor', run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const { actions, bridge, context, runtimeAccountId } = admittedRunActions(fixture);
        const sessionId = fixture.session.sessionId;
        const caller = { kind: 'session', sessionId, starterDepth: 0, turnDepth: 0 } as const;
        const admitted = { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' } as const;
        const outside = { ...admitted, sourceAuthority: { kind: 'mediatedExternal', mediatorPluginId: fixture.agentIdentity.pluginId,
            sourceRef: 'conversation-1', sourceRevisionOrEpoch: '1', admittedPermissionCeiling: 'read-only', remoteApprovalMaxScope: 'request' } } as const;
        const started = await actions.execute('execution.run.start', {
            sessionId, intent: 'delegate', backendTarget: { kind: 'agent', identity: fixture.agentIdentity }, instructions: 'Answer the chat.',
            permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming',
            modelSelection: null, connectedServices: null,
        }, { surface: 'agent', authority: 'account_automation', runtimeAccountId, actionCaller: caller, callerPermissionMode: 'read-only',
            defaultSessionId: sessionId, defaultSessionMachineId: context.machineId, causalPermissionAuthority: outside,
            agentStartContext: { caller, baseline: { machineId: context.machineId, directory: context.cwd },
                ledSubtreeSessionIds: [], workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'read-only' } });
        if (!started.ok) throw new Error(JSON.stringify(started));
        const { runId } = ExecutionRunStartResponseSchema.parse(started.result);
        const turn = async (localId: string, authority: typeof admitted | typeof outside) => {
            await vi.waitFor(() => expect(native.inputs.at(-1)).toMatchObject({ inputIds: [localId] }), { timeout: 30_000 });
            expect(native.inputs.at(-1)?.causalPermissionAuthority).toEqual(authority);
            await vi.waitFor(async () => expect(await fixture.session.readDurableProviderInputAcceptanceV1(localId, runId)).toBe('accepted'));
            native.complete(`Completed ${localId}`);
            await vi.waitFor(() => expect(bridge.getPublic(runId)).toMatchObject({ status: 'running', turnInFlight: false }));
            await vi.waitFor(async () => expect((await readRetainedExecutionRunRecord(runId))?.state.launch?.workPermissionAuthority).toEqual(authority));
        };
        try {
            await turn(resolveExecutionRunInitialInputLocalId(runId), outside);
            // An API message names the same producer as the host's own input.
            await enqueuePersonMessage(fixture, runId, 'collaborator',
                { v: 1, producer: 'sessionAction', caller: { kind: 'host' }, permission: { requestedPermissionCeiling: 'read-only' } });
            await turn('collaborator', admitted);
        } finally {
            await bridge.stop(runId);
        }
    } });
});

it('keeps the Session ceiling for a person’s Pending input to an agent-started Run', { timeout: 75_000 }, async () => {
    await withAdmittedSessionRun({
        parentRuntime: true, directOwner: true, resume: true, verifiedRunPendingSender: 'authenticatedAccount',
        parentMetadata: { permissionMode: 'safe-yolo', permissionModeUpdatedAt: 1 },
        run: async fixture => {
            const native = createNativeSessionBoundary();
            fixture.nativeOpen.mockImplementation(native.open);
            const sessionId = fixture.session.sessionId;
            const { actions, bridge, context, runtimeAccountId } = admittedRunActions(fixture);
            const caller = { kind: 'session', sessionId, starterDepth: 0, turnDepth: 0 } as const;
            const rawStart = await actions.execute('execution.run.start', {
                sessionId, intent: 'delegate', backendTarget: { kind: 'agent', identity: fixture.agentIdentity },
                instructions: 'Agent launch', permissionMode: 'workspace_write', retentionPolicy: 'resumable',
                runClass: 'long_lived', ioMode: 'streaming', modelSelection: null, connectedServices: null,
            }, { surface: 'agent', authority: 'account_automation', runtimeAccountId, actionCaller: caller,
                callerPermissionMode: 'safe-yolo', defaultSessionId: sessionId,
                defaultSessionMachineId: context.machineId,
                agentStartContext: { caller, baseline: { machineId: context.machineId, directory: context.cwd },
                    ledSubtreeSessionIds: [], workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'safe-yolo' } });
            if (!rawStart.ok) throw new Error(JSON.stringify(rawStart));
            const { runId } = ExecutionRunStartResponseSchema.parse(rawStart.result);
            try {
                const initialId = resolveExecutionRunInitialInputLocalId(runId);
                await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
                expect(native.inputs[0]).toMatchObject({ inputIds: [initialId],
                    causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'safe-yolo' } });
                await vi.waitFor(async () => expect(await fixture.session.readDurableProviderInputAcceptanceV1(initialId, runId))
                    .toBe('accepted'));
                native.complete('Completed the agent’s initial input');
                await vi.waitFor(() => expect(bridge.getPublic(runId)).toMatchObject({
                    status: 'running', turnInFlight: false, permissionMode: 'workspace_write',
                }));
                await fixture.session.updateMetadata(metadata => ({ ...metadata, permissionMode: 'default', permissionModeUpdatedAt: Date.now() }));
                await enqueuePersonMessage(fixture, runId, 'person-follow-up');
                await vi.waitFor(() => expect(native.inputs).toHaveLength(2), { timeout: 30_000 });
                expect(native.inputs[1]).toMatchObject({ inputIds: ['person-follow-up'],
                    causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' } });
                await vi.waitFor(async () => expect(await fixture.session.readDurableProviderInputAcceptanceV1('person-follow-up', runId))
                    .toBe('accepted'));
                expect(native.inputs).toHaveLength(2);
                native.complete('Completed the person’s follow-up');
                await vi.waitFor(() => expect(bridge.getPublic(runId)).toMatchObject({ status: 'running', turnInFlight: false }));
            } finally {
                await bridge.stop(runId);
            }
        },
    });
});

it('starts a kept Run at once while Home does not answer reads of it', { timeout: 75_000 }, async () => {
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true, run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const { actions, bridge, runtimeAccountId } = admittedRunActions(fixture);
        const unanswered: string[] = [];
        const home = vi.spyOn(sessionRpcTransport, 'callSessionRpc').mockImplementation(async request => {
            unanswered.push(request.method);
            return await new Promise(() => {});
        });
        const started = await actions.execute('execution.run.start', {
            sessionId: fixture.session.sessionId, intent: 'delegate', backendTarget: { kind: 'agent', identity: fixture.agentIdentity },
            instructions: 'Begin.', permissionMode: 'read_only', retentionPolicy: 'resumable',
            runClass: 'long_lived', ioMode: 'streaming', modelSelection: null, connectedServices: null,
        }, { surface: 'rpc', authority: 'present_user', runtimeAccountId, defaultSessionId: fixture.session.sessionId });
        if (!started.ok) throw new Error(JSON.stringify(started));
        const { runId } = ExecutionRunStartResponseSchema.parse(started.result);
        try {
            await vi.waitFor(() => expect({ messages: native.inputs.length, unanswered }).toEqual({ messages: 1, unanswered: [] }), { timeout: 15_000 });
        } finally {
            home.mockRestore();
            await bridge.stop(runId);
        }
    } });
});

it.each([
    { end: 'Stop', turn: 'working' }, { end: 'Stop', turn: 'finished' },
    { end: 'daemon end', turn: 'working' }, { end: 'daemon end', turn: 'finished' },
] as const)('ends a kept Run while Home has not confirmed its message ($end, turn $turn)', { timeout: 75_000 }, async ({ end, turn }) => {
    const transcript: unknown[] = [];
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true,
        verifiedRunPendingSender: 'authenticatedAccount', observeLiveTranscript: () => {},
        observeTranscriptObservation: row => transcript.push(row), run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const { bridge } = admittedRunActions(fixture);
        const { runId } = await fixture.start({ instructions: 'Begin.', intent: 'delegate', permissionMode: 'read_only',
            retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming' });
        await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
        await vi.waitFor(async () => expect(await fixture.session.readDurableProviderInputAcceptanceV1(
            resolveExecutionRunInitialInputLocalId(runId), runId)).toBe('accepted'));
        native.complete('Answer Home has confirmed.');
        await vi.waitFor(() => expect(bridge.getPublic(runId)).toMatchObject({ status: 'running', turnInFlight: false }));

        // Home takes the next message but never says whether it stored the Agent's acceptance.
        vi.spyOn(fixture.session, 'readDurableProviderInputAcceptanceV1').mockResolvedValue('unknown');
        await enqueuePersonMessage(fixture, runId, 'unconfirmed');
        await vi.waitFor(() => expect(native.inputs).toHaveLength(2), { timeout: 30_000 });
        if (turn === 'finished') native.complete('Answer behind the unconfirmed message.');
        else native.emit({ kind: 'message-delta', text: 'Answer behind the unconfirmed message.' });

        const ended = end === 'Stop' ? bridge.stop(runId) : bridge.dispose();
        const outcome = await Promise.race([ended.then(() => 'ended'),
            new Promise(resolve => { setTimeout(resolve, 10_000, 'still waiting for Home'); })]);
        expect(outcome).toBe('ended');
        if (end === 'daemon end') {
            expect(bridge.getPublic(runId)).toMatchObject({
                status: 'failed', error: { code: 'execution_run_host_lost' },
            });
        } else {
            expect(bridge.getPublic(runId)).toMatchObject({ status: 'cancelled' });
        }
        expect(JSON.stringify(transcript)).toContain('Answer Home has confirmed.');
        expect(JSON.stringify(transcript)).not.toContain('Answer behind the unconfirmed message.');
    } });
});

it.each(['request_response', 'streaming'] as const)(
    'writes each answer of a kept Run into its conversation once (%s)', { timeout: 75_000 }, async ioMode => {
    const transcript: unknown[] = [];
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true, verifiedRunPendingSender: 'authenticatedAccount',
        observeLiveTranscript: () => {}, observeTranscriptObservation: row => transcript.push(row), run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const { bridge } = admittedRunActions(fixture);
        const { runId, sidechainId } = await fixture.start({ instructions: 'Begin.', intent: 'delegate', permissionMode: 'read_only',
            retentionPolicy: 'resumable', runClass: 'long_lived', ioMode });
        const rowsWith = (text: string) => new Set(transcript.map(row => row as { localId?: string; sidechainId?: string })
            .filter(row => row.sidechainId === sidechainId && JSON.stringify(row).includes(text)).map(row => row.localId)).size;
        const written = () => [rowsWith('The first answer.'), rowsWith('The second answer.')];

        await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
        native.complete('The first answer.');
        await vi.waitFor(() => expect(written()).toEqual([1, 0]));
        await enqueuePersonMessage(fixture, runId, 'second-question');
        await vi.waitFor(() => expect(native.inputs).toHaveLength(2), { timeout: 30_000 });
        native.complete('The second answer.');
        await vi.waitFor(() => expect(written()).toEqual([1, 1]));

        await expect(bridge.stop(runId)).resolves.toMatchObject({ ok: true, status: 'cancelled' });
        expect(written()).toEqual([1, 1]);
    } });
});

it('stops a kept Run when Home confirms its first message only after Stop was pressed', { timeout: 75_000 }, async () => {
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true, run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const { bridge } = admittedRunActions(fixture);
        const homeAnswers = Promise.withResolvers<void>();
        const read = fixture.session.readDurableProviderInputAcceptanceV1.bind(fixture.session);
        vi.spyOn(fixture.session, 'readDurableProviderInputAcceptanceV1').mockImplementation(async (...args) => {
            await homeAnswers.promise;
            return await read(...args);
        });
        const { runId } = await fixture.start({ instructions: 'Begin.', intent: 'delegate', permissionMode: 'read_only',
            retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming' });
        await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
        const stopping = bridge.stop(runId);
        homeAnswers.resolve();
        await expect(stopping).resolves.toMatchObject({ ok: true, status: 'cancelled' });
    } });
});

it('stops a one-shot Run while Home has not confirmed a message added to it', { timeout: 75_000 }, async () => {
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, verifiedRunPendingSender: 'authenticatedAccount', run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const { bridge } = admittedRunActions(fixture);
        const { runId } = await fixture.start({ instructions: 'Begin.', intent: 'delegate', permissionMode: 'read_only',
            retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'streaming' });
        await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
        vi.spyOn(fixture.session, 'readDurableProviderInputAcceptanceV1').mockResolvedValue('unknown');
        await enqueuePersonMessage(fixture, runId, 'unconfirmed');
        native.complete(JSON.stringify({ summary: 'First draft.', deliverables: [] }));
        await vi.waitFor(() => expect(native.inputs).toHaveLength(2), { timeout: 30_000 });
        const outcome = await Promise.race([bridge.stop(runId),
            new Promise(resolve => { setTimeout(resolve, 10_000, 'still waiting for Home'); })]);
        expect(outcome).toMatchObject({ ok: true, status: 'cancelled' });
    } });
});

it('keeps what the Agent wrote for a confirmed message when the person stops the Run', { timeout: 75_000 }, async () => {
    const transcript: unknown[] = [];
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true, observeLiveTranscript: () => {},
        observeTranscriptObservation: row => transcript.push(row), run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const { bridge } = admittedRunActions(fixture);
        const { runId } = await fixture.start({ instructions: 'Begin.', intent: 'delegate', permissionMode: 'read_only',
            retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming' });
        await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
        await vi.waitFor(async () => expect(await fixture.session.readDurableProviderInputAcceptanceV1(
            resolveExecutionRunInitialInputLocalId(runId), runId)).toBe('accepted'));
        native.emit({ kind: 'message-delta', text: 'Half of the answer.' });
        await expect(bridge.stop(runId)).resolves.toMatchObject({ ok: true, status: 'cancelled' });
        await vi.waitFor(() => expect(JSON.stringify(transcript)).toContain('Half of the answer.'));
    } });
});

it.each([
    { end: 'Stop', run: 'kept' }, { end: 'daemon end', run: 'kept' }, { end: 'Stop', run: 'one-shot' },
] as const)('ends a $run Run once its finished answer is stored here, and Home still gets it once ($end)', { timeout: 75_000 }, async ({ end, run }) => {
    const transcript: unknown[] = [];
    const homeAnswers = Promise.withResolvers<void>();
    let homeIsSilent = false;
    const answer = run === 'kept' ? 'Answer Home has not acknowledged.'
        : JSON.stringify({ summary: 'Answer Home has not acknowledged.', deliverables: [] });
    const answerRows = () => transcript.filter(row => JSON.stringify(row).includes('Answer Home has not acknowledged.')
        && !JSON.stringify(row).includes('tool-result'));
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true, observeLiveTranscript: () => {},
        beforeTranscriptAck: async () => { if (homeIsSilent) await homeAnswers.promise; },
        observeTranscriptObservation: row => transcript.push(row), run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const { bridge } = admittedRunActions(fixture);
        const { runId } = await fixture.start({ instructions: 'Begin.', intent: 'delegate', permissionMode: 'read_only',
            ioMode: 'streaming', ...(run === 'kept' ? { retentionPolicy: 'resumable', runClass: 'long_lived' }
                : { retentionPolicy: 'ephemeral', runClass: 'bounded' }) });
        try {
            await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
            if (run === 'kept') await vi.waitFor(async () => expect(await fixture.session.readDurableProviderInputAcceptanceV1(
                resolveExecutionRunInitialInputLocalId(runId), runId)).toBe('accepted'));
            homeIsSilent = true;
            native.complete(answer);
            await vi.waitFor(() => expect(answerRows()).not.toEqual([]), { timeout: 15_000 });

            const ended = end === 'Stop' ? bridge.stop(runId) : bridge.dispose();
            const outcome = await Promise.race([ended.then(() => 'ended'),
                new Promise(resolve => { setTimeout(resolve, 10_000, 'still waiting for Home'); })]);
            expect(outcome).toBe('ended');
            expect(bridge.getPublic(runId)?.status).not.toBe('running');
            if (end === 'daemon end') {
                expect(bridge.getPublic(runId)).toMatchObject({
                    status: 'failed', error: { code: 'execution_run_host_lost' },
                });
            } else {
                expect(bridge.getPublic(runId)?.error).toBeUndefined();
            }

            homeAnswers.resolve();
            if (run === 'kept') {
                // The end of the turn is stored behind the answer. It tells a waiting sender that the reply is not linked.
                await vi.waitFor(() => expect(transcript).toContainEqual(expect.objectContaining({
                    localId: expect.stringMatching(/:task_complete$/) })), { timeout: 15_000 });
                expect(JSON.stringify(transcript.find(row => /:task_complete"/.test(JSON.stringify(row)))))
                    .toContain('happierExecutionRunReplyRefusalsV1');
            }
            expect(new Set(answerRows().map(row => (row as { localId?: string }).localId)).size).toBe(1);
        } finally { homeAnswers.resolve(); }
    } });
});

it.each([
    { end: 'Stop', turn: 'working', silent: SESSION_MESSAGE_REPLY_RELEASE_SOURCE_TURN_EVENT_V1 },
    { end: 'Stop', turn: 'working', silent: SESSION_MESSAGE_REPLY_MUTATE_EVENT_V1 },
    { end: 'Stop', turn: 'finished', silent: SESSION_MESSAGE_REPLY_RELEASE_SOURCE_TURN_EVENT_V1 },
    { end: 'daemon end', turn: 'finished', silent: SESSION_MESSAGE_REPLY_RELEASE_SOURCE_TURN_EVENT_V1 },
] as const)('ends a kept Run while Home does not answer $silent ($end, turn $turn)', { timeout: 75_000 }, async ({ end, turn, silent }) => {
    const transcript: unknown[] = [];
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, resume: true, observeLiveTranscript: () => {},
        observeTranscriptObservation: row => transcript.push(row),
        registerHomeRoutes: home => {
            home.get('/v2/sessions/:id/messages/reply-capability', async () => ({ v: 1, protocolVersions: [1] }));
        }, run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const homeAnswers = Promise.withResolvers<void>();
        let asked = 0;
        // Home keeps the connection and answers everything else.
        const send = Socket.prototype.emitWithAck;
        const wire = vi.spyOn(Socket.prototype, 'emitWithAck').mockImplementation(async function (this: Socket, event, ...args) {
            if (event === silent) { asked += 1; await homeAnswers.promise; }
            return await send.call(this, event, ...args);
        });
        const { bridge } = admittedRunActions(fixture);
        const { runId } = await fixture.start({ instructions: 'Begin.', intent: 'delegate', permissionMode: 'read_only',
            retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming' });
        try {
            await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
            await vi.waitFor(async () => expect(await fixture.session.readDurableProviderInputAcceptanceV1(
                resolveExecutionRunInitialInputLocalId(runId), runId)).toBe('accepted'));
            if (turn === 'finished') {
                native.complete('Finished answer.');
                await vi.waitFor(() => expect(asked).toBe(1), { timeout: 15_000 });
            } else native.emit({ kind: 'message-delta', text: 'Half of the answer.' });

            const ended = end === 'Stop' ? bridge.stop(runId) : bridge.dispose();
            const outcome = await Promise.race([ended.then(() => 'ended'),
                new Promise(resolve => { setTimeout(resolve, 10_000, 'still waiting for Home'); })]);
            expect(outcome).toBe('ended');
            expect(bridge.getPublic(runId)?.status).not.toBe('running');
            // Home was asked, also when the Run no longer waits for its answer.
            await vi.waitFor(() => expect(asked).toBe(1));
            if (turn === 'finished') {
                const terminalRows = () => transcript.filter(row => String(Reflect.get(row as object, 'localId')).endsWith(':task_complete'));
                await vi.waitFor(() => expect(terminalRows()).toHaveLength(1), { timeout: 15_000 });
                expect(JSON.stringify(terminalRows())).toContain('"error":"unavailable"');
                // Home finishes the call after the Run ended: the sender was told once, and stays told once.
                homeAnswers.resolve();
                await Promise.all(wire.mock.results.map(call => call.value));
                await new Promise(resolve => { setTimeout(resolve, 500); });
                expect(terminalRows()).toHaveLength(1);
            }
        } finally { homeAnswers.resolve(); wire.mockRestore(); }
    } });
});

it.each(['daemon end', 'Stop', 'Stop after an answered message'] as const)('keeps the finished answer of a one-task Run when Home went silent just before it ($0)', { timeout: 75_000 }, async end => {
    const transcript: unknown[] = [];
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, observeLiveTranscript: () => {},
        verifiedRunPendingSender: 'authenticatedAccount',
        observeTranscriptObservation: row => transcript.push(row), run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const homeAnswers = Promise.withResolvers<void>();
        let homeIsSilent = false;
        const unanswered: string[] = [];
        // The connection stays open and nothing is refused; Home only stops answering.
        const send = Socket.prototype.emitWithAck;
        const wire = vi.spyOn(Socket.prototype, 'emitWithAck').mockImplementation(async function (this: Socket, event, ...args) {
            if (homeIsSilent) { unanswered.push(event); await homeAnswers.promise; }
            return await send.call(this, event, ...args);
        });
        const { bridge } = admittedRunActions(fixture);
        const { runId } = await fixture.start({ instructions: 'Begin.', intent: 'delegate', permissionMode: 'read_only',
            retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'streaming' });
        try {
            await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
            if (end === 'Stop after an answered message') {
                // This answer also belongs to a sender, so its own row and the end of the turn are stored too.
                await enqueuePersonMessage(fixture, runId, 'one more thing');
                native.complete(JSON.stringify({ summary: 'First answer.', deliverables: [] }));
                await vi.waitFor(() => expect(native.inputs).toHaveLength(2), { timeout: 30_000 });
            }
            homeIsSilent = true;
            native.complete(JSON.stringify({ summary: 'Finished while Home was silent.', deliverables: [] }));
            await vi.waitFor(() => expect(unanswered).not.toEqual([]), { timeout: 15_000 });
            await new Promise(resolve => { setTimeout(resolve, 1_000); });
            expect(bridge.getPublic(runId)?.status).toBe('running');

            const ended = end === 'daemon end' ? bridge.dispose() : bridge.stop(runId);
            const outcome = await Promise.race([ended.then(() => 'ended'),
                new Promise(resolve => { setTimeout(resolve, 10_000, 'still waiting for Home'); })]);
            expect({ outcome, unanswered }).toMatchObject({ outcome: 'ended' });
            expect(bridge.getPublic(runId)?.status).toBe('succeeded');
            expect((await readRetainedExecutionRunRecord(runId))?.state).toMatchObject({
                status: 'succeeded', summary: 'Finished while Home was silent.' });

            homeIsSilent = false;
            homeAnswers.resolve();
            await vi.waitFor(() => expect(transcript.filter(row => JSON.stringify(row).includes('tool-result'))).toHaveLength(1), { timeout: 15_000 });
            expect(JSON.stringify(transcript)).toContain('Finished while Home was silent.');
            expect(JSON.stringify(transcript)).not.toContain('Cancelled');
        } finally { homeIsSilent = false; homeAnswers.resolve(); wire.mockRestore(); }
    } });
});

it.each(['nothing waits', 'a message waits'] as const)('ends a one-task Run by its finished answer when its host was killed while Home was silent ($0)', { timeout: 75_000 }, async waiting => {
    await withAdmittedSessionRun({ parentRuntime: true, directOwner: true, verifiedRunPendingSender: 'authenticatedAccount', run: async fixture => {
        const native = createNativeSessionBoundary();
        fixture.nativeOpen.mockImplementation(native.open);
        const homeAnswers = Promise.withResolvers<void>();
        let homeIsSilent = false;
        const send = Socket.prototype.emitWithAck;
        const wire = vi.spyOn(Socket.prototype, 'emitWithAck').mockImplementation(async function (this: Socket, event, ...args) {
            if (homeIsSilent) await homeAnswers.promise;
            return await send.call(this, event, ...args);
        });
        const { bridge } = admittedRunActions(fixture);
        // The process is this test's own; only its supervision is told that the host is gone.
        const findAfterHostWasKilled = () => reconcileRetainedExecutionRunRecord(runId, { nowMs: Date.now(), isPidAlive: () => false });
        const { runId } = await fixture.start({ instructions: 'Begin.', intent: 'delegate', permissionMode: 'read_only',
            retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'streaming' });
        try {
            await vi.waitFor(() => expect(native.inputs).toHaveLength(1), { timeout: 30_000 });
            homeIsSilent = true;
            if (waiting === 'a message waits') await enqueuePersonMessage(fixture, runId, 'one more thing');
            native.complete(JSON.stringify({ summary: 'Finished while Home was silent.', deliverables: [] }));
            await vi.waitFor(async () => expect((await readRetainedExecutionRunRecord(runId))?.state).toMatchObject({
                status: 'running', finishedAtMs: expect.any(Number) }), { timeout: 15_000 });
            if (waiting === 'nothing waits') {
                const found = await findAfterHostWasKilled();
                expect(found).toMatchObject({ state: { status: 'succeeded', summary: 'Finished while Home was silent.',
                    latestToolResult: { status: 'succeeded', summary: 'Finished while Home was silent.' } } });
                expect((found as { state: object }).state).not.toHaveProperty('error');
                return;
            }
            // The Run itself still runs, for its marker and for everybody who looks at it.
            expect((await readExecutionRunMarker(runId))?.status).toBe('running');
            expect(await readExecutionRunMarker(runId)).not.toHaveProperty('finishedAtMs');
            expect(bridge.getPublic(runId)?.status).toBe('running');
            expect(bridge.getPublic(runId)).not.toHaveProperty('finishedAtMs');
            homeIsSilent = false;
            homeAnswers.resolve();
            // The message is still taken, and from then on the first answer is no longer what the Run ends with.
            await vi.waitFor(() => expect(native.inputs).toHaveLength(2), { timeout: 30_000 });
            await vi.waitFor(async () => expect((await readRetainedExecutionRunRecord(runId))?.state.finishedAtMs).toBeUndefined());
            // A restarted daemon sweeps the markers and then gives the Run its accounts back.
            expect(await gcExecutionRunMarkers({ nowMs: Date.now() + 365 * 24 * 60 * 60 * 1_000, terminalTtlMs: 0,
                isPidAlive: () => true, isPidSafeHappyProcess: async () => true })).toEqual({ removedRunIds: [] });
            const registration = { v: 1 as const, runKey: runId, agentId: 'codex', materializationKey: runId,
                activationId: '11111111-1111-4111-8111-111111111111',
                connectedServicesBindings: { v: 2 as const, bindingsByServiceId: { 'happier.agent.codex/openai-codex':
                    { source: 'connected' as const, selection: 'profile' as const, profileId: 'team' } } },
                connectedServiceSelectionsEnv: { HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify([
                    { kind: 'profile', serviceId: 'happier.agent.codex/openai-codex', profileId: 'team' }]) },
                sessionDirectory: '/workspace', materializedRoot: `/managed/materialized/${runId}/codex` };
            const marker = (await readExecutionRunMarker(runId))!;
            const adopt = vi.fn(async () => true);
            await expect(reattestRunningExecutionRunConnectedServices({ runId, runnerPid: process.pid, registration, adopt,
                proveRunnerLive: () => true, markers: [{ ...marker, executionRunConnectedServicesCleanupReceiptV1: {
                    v: 1, activationId: registration.activationId, runKey: runId, agentId: registration.agentId } }],
            })).resolves.toBe(true);
            expect(adopt).toHaveBeenCalledOnce();
            expect(await findAfterHostWasKilled()).toMatchObject({ state: { status: 'failed', error: { code: 'execution_run_host_lost' } } });
        } finally { homeIsSilent = false; homeAnswers.resolve(); wire.mockRestore(); }
    } });
});
