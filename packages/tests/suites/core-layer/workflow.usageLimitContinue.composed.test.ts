import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import { afterEach, expect, it } from 'vitest';
import { WorkflowActionOutputSchemasV1, WorkflowRunStartRequestV1Schema, type AutomationAccountCurrentnessWitnessV1,
    type WorkflowDefinitionV1 } from '@happier-dev/protocol';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { bindExternalActionExecutionAuthorizationHttpPathV1, ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { ExecutionRunGetResponseSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { createWorkflowRunActionOwner } from '../../../../apps/cli/src/session/actions/workflowRunActions';
import { createWorkflowRunStorageClient } from '../../../../apps/cli/src/daemon/workflows/workflowRunStorageClient';
import { createProductionWorkflowRunCoordinator } from '../../../../apps/cli/src/daemon/workflows/production';
import { observeWorkflowInvocationRecoveryEvidence } from '../../../../apps/cli/src/daemon/workflows/invocationRecoveryObserver';
import { resolveExternalActionServerRequestHeaders } from '../../../../apps/cli/src/api/externalActionExecutionAuthorization';
import { runWithServerHttpBaseUrl } from '../../../../apps/cli/src/api/client/serverHttpBaseUrl';
import { createGitWorkflowWorkspaceTestDependencies } from '../../../../apps/cli/src/daemon/workflows/workflowWorkspace.testkit';
import { createUnavailableActionTransportDeps } from '../../../../apps/cli/src/testkit/actionTransportDeps';

type Claim = Readonly<{ runId: string; attempt: number; revision: number }>;
interface SharedServer {
    readonly accountId: string; readonly token: string; readonly homeId: string; readonly baseUrl: string;
    readonly currentness: AutomationAccountCurrentnessWitnessV1;
    readonly guest: { accountId: string; token: string; currentness: AutomationAccountCurrentnessWitnessV1 };
    readonly machines: readonly { id: string; installationId: string; token: string; keys: { secretKey: Uint8Array } }[];
    publisherHeader(input: { machineId: string; path: string; body: unknown }): string;
    claim(machineId: string): Promise<Claim>;
    claimGuestRun(machineId: string): Promise<Claim>;
    close(): Promise<void>;
}
// Server's @/* aliases remain in its owner compiler.
const serverTestkitPath = '../../../../apps/server/sources/testkit/workflowSharedMachineServer.testkit';
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

const step = (id: string) => ({ kind: 'step' as const, id, document: { text: id, references: [], attachments: [] }, input: [],
    result: { kind: 'text' as const } });

it.each([
    ['the owner', 'same_conversation'], ['the owner', 'fresh_agent'],
    ['a guest', 'same_conversation'], ['a guest', 'fresh_agent'],
] as const)('goes on from the step that hit a usage limit when %s presses Continue once, after a daemon restart too (%s)', async (person, conversation) => {
    const { startWorkflowSharedMachineServer } = await import(serverTestkitPath) as { startWorkflowSharedMachineServer(): Promise<SharedServer> };
    const server = await startWorkflowSharedMachineServer();
    cleanups.push(() => server.close());
    const directory = await mkdtemp(join(tmpdir(), 'workflow-usage-limit-'));
    cleanups.push(() => rm(directory, { recursive: true, force: true }));
    const machine = server.machines[0]!;
    const guest = person === 'a guest';
    const account = guest ? server.guest : server;
    const runId = randomUUID();
    const target = { kind: 'machine' as const, machineId: machine.id, project: { machineId: machine.id, directory } };
    const definition: WorkflowDefinitionV1 = { version: 1, inputs: [], defaults: {
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        connectedServices: { v: 2, bindingsByServiceId: { 'happier.agent.claude/claude-subscription': { source: 'native' },
            'happier.agent.claude/anthropic': { source: 'native' } } },
    }, blocks: [step('before'), step('limited'), step('after')] };
    const input = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition }, executionTarget: { kind: 'detached_run' } });
    const makeStorage = (resolveAuthorizationHeaders?: Parameters<typeof createWorkflowRunStorageClient>[0]['resolveAuthorizationHeaders']) =>
        createWorkflowRunStorageClient({ token: account.token, machineId: machine.id, serverHttpBaseUrl: server.baseUrl,
            createPublisherHeader: async ({ path, body }) => server.publisherHeader({ machineId: machine.id, path, body }),
            ...(resolveAuthorizationHeaders ? { resolveAuthorizationHeaders } : {}) });
    const storage = makeStorage();

    // The Agent and its account are the only substitute: the limited step fails until the limit is over.
    let limited = true;
    const asked: string[] = [];
    const runs = new Map<string, ReturnType<typeof ExecutionRunGetResponseSchema.parse>['run']>();
    const answer = (nativeRunId: string, localInputId: string, text: string) => {
        asked.push(text);
        const stopped = limited && text === 'limited';
        const issue = { v: 1 as const, scope: 'primary_session' as const, status: 'failed' as const, code: 'usage_limit',
            source: 'usage_limit' as const, occurredAt: 100, sanitizedPreview: 'Usage limit reached',
            usageLimit: { v: 1 as const, resetAtMs: 200, retryAfterMs: null, quotaScope: 'account' as const, recoverability: 'wait' as const } };
        runs.set(nativeRunId, ExecutionRunGetResponseSchema.parse({ run: { runId: nativeRunId, callId: 'call', sidechainId: 'sidechain', intent: 'agent',
            backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, permissionMode: 'read_only', retentionPolicy: 'resumable',
            runClass: 'long_lived', ioMode: 'request_response', status: 'running', startedAtMs: 1, lifecycle: { v: 1, state: 'current' },
            interaction: { kind: 'retained_agent_session.v1', capabilities: { open: ['create'], delivery: ['newTurn'], cancel: true } },
            ...(stopped ? { error: { code: 'usage_limit', message: 'Usage limit reached', runtimeIssueV1: issue } } : {}),
            inputTurns: { occurrenceId: `occurrence-${nativeRunId}`, last: { turnId: `turn-${localInputId}`, inputIds: [localInputId],
                ...(stopped ? { state: 'failed' } : { state: 'completed', result: { kind: 'text', value: `${text} done` } }) } },
        } }).run);
    };
    const labelOf = (text: string) => ['before', 'limited', 'after'].find(label => text.includes(label)) ?? text;
    const getRun = async (nativeRunId: string) => {
        const run = runs.get(nativeRunId);
        if (!run) throw new Error('unknown_native_run');
        return { run };
    };
    const actionExecutor = createActionExecutor({ ...createUnavailableActionTransportDeps(),
        executionRunCheckProtocolV2: async () => ({ ok: true, exactMachineId: machine.id }),
        executionRunStart: async (_sessionId, request) => {
            const nativeRunId = `native-${runs.size + 1}`;
            answer(nativeRunId, String(request.localInputId), labelOf(String(request.instructions)));
            return { runId: nativeRunId, callId: 'call', sidechainId: 'sidechain' };
        },
        detachedExecutionRunSend: async (_sessionId, request) => {
            answer(request.runId, String(request.localInputId), labelOf(String(request.message)));
            return { ok: true };
        },
        executionRunGet: async (_sessionId, request) => await getRun(request.runId),
    });
    if (account.currentness.mode !== 'plain' || account.currentness.contentKeyFingerprint !== null) {
        throw new Error('Expected the plain Account currentness witness');
    }
    const encryption = { kind: 'available' as const, witness: { ...account.currentness, mode: 'plain' as const, contentKeyFingerprint: null } };
    const makeOwner = (selected: typeof storage) => createWorkflowRunActionOwner({ storage: selected, resolveAccountId: async () => account.accountId,
        resolveEncryption: async () => encryption,
        definitions: { get: async () => { throw new Error('inline_source_has_no_definition'); } },
        resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
        prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: machine.id, directory, checkoutRootPath: directory } } }),
        isAcceptedAuthorizationCurrent: async () => true,
        observeRecovery: ({ run, progress }) => observeWorkflowInvocationRecoveryEvidence({ runId: run.id, machineId: run.machineId, progress,
            credentials: { token: account.token, encryption: null }, getRun: request => getRun(request.runId) }) });
    const context = { surface: 'ui' as const, authority: 'present_user' as const, actionCaller: { kind: 'host' as const }, callerPermissionMode: 'safe-yolo' as const };

    let startStorage = storage;
    if (guest) {
        // The guest's own device asks the Home for this start; the shared computer admits it with the Home's answer.
        const actionId = 'workflow.run.start' as const;
        const minted = await axios.post<unknown>(`${server.baseUrl}${bindExternalActionExecutionAuthorizationHttpPathV1(actionId)}`, {
            v: 1, machineId: machine.id, envelope: { v: 1, requestId: randomUUID(), target, input },
            workflowRequesterConfirmation: { runId, inputDigest: computeActionInputApprovalDigestV1(actionId, input),
                requesterDisclosure: { custodianAccountId: server.accountId, effectiveAccessClass: 'full' } } },
        { headers: { Authorization: `Bearer ${account.token}` } });
        const { installationRecipient: _installation, ...authorization } = ExternalActionExecutionAuthorizationV1Schema.parse(minted.data);
        startStorage = makeStorage(({ method, path, body }) => {
            const signed = resolveExternalActionServerRequestHeaders({ context: { surface: 'cli', authority: 'present_user',
                externalActionExecutionAuthorization: authorization, externalActionTarget: target }, effectActionId: actionId,
                method, path, body, daemonToken: machine.token, serverIdentityId: server.homeId,
                privateKey: machine.keys.secretKey, installationId: machine.installationId });
            if (!signed.ok) throw new Error(signed.reason);
            return signed.headers;
        });
    }
    const home = <T>(run: () => Promise<T>) => runWithServerHttpBaseUrl(server.baseUrl, run);
    await home(() => makeOwner(startStorage).execute({ actionId: 'workflow.run.start', input, context: { ...context, externalActionTarget: target } }));
    const owner = makeOwner(storage);

    /** A daemon that has just started: nothing survives from the one before but what the Home stores. */
    const runOnNewDaemon = async () => {
        const claim = guest ? await server.claimGuestRun(machine.id) : await server.claim(machine.id);
        const snapshot = await storage.execute({ operation: 'get', runId }) as { acceptedEnvelope: string };
        const coordinate = createProductionWorkflowRunCoordinator({ token: account.token, accountId: account.accountId, machineId: machine.id, storage,
            resolveAccountEncryption: async () => encryption, isAcceptedAuthorizationCurrent: async () => true,
            resolveControllerContext: async () => ({ surface: 'cli', authority: 'account_automation', callerPermissionMode: 'yolo' }),
            onCommittedTransition: async () => {},
            // The folder is an ordinary one; the daemon's plugin process, which would look into it, is outside this test.
            prepareAcceptedWorkspaceTarget: async () => ({ ok: true, workspaceTarget: { project: { machineId: machine.id, directory, checkoutRootPath: directory } } }),
            workspaceScm: createGitWorkflowWorkspaceTestDependencies(),
            execution: { credentials: { token: account.token, encryption: null }, serverId: server.homeId,
                machineAdmissionTransport: async () => { throw new Error('a_background_step_sends_no_session_message'); },
                resolveExistingSessionConversation: async () => null,
                detachedRun: { actionExecutor, buildActionContext: () => ({ surface: 'agent', authority: 'account_automation' }) } } });
        return await home(() => coordinate({ runId, attempt: claim.attempt, expectedRevision: claim.revision,
            acceptedEnvelope: snapshot.acceptedEnvelope, accountCurrentness: account.currentness }));
    };
    await expect(runOnNewDaemon()).resolves.toMatchObject({ state: 'interrupted', reason: 'usage_limit' });
    expect(asked).toEqual(['before', 'limited']);

    const { run } = WorkflowActionOutputSchemasV1['workflow.run.get'].parse(await home(() => owner.execute({ actionId: 'workflow.run.get', input: { runId }, context })));
    const { invocations } = WorkflowActionOutputSchemasV1['workflow.run.invocations.list'].parse(await home(() => owner.execute({
        actionId: 'workflow.run.invocations.list', input: { runId }, context })));
    const details = await Promise.all(invocations.map(async row => WorkflowActionOutputSchemasV1['workflow.run.invocations.get'].parse(await home(() =>
        owner.execute({ actionId: 'workflow.run.invocations.get', input: { runId, invocationId: row.id }, context }))).invocation));
    const { index, recoveryAvailability } = details.find(item => item.progress.invocationPath.blockId === 'limited')!;
    // Watching the stopped answer again would change nothing, so only the ways that go on are offered.
    expect(recoveryAvailability).toMatchObject({ reattach: { kind: 'unavailable' }, retry: { kind: 'available' },
        continueSameConversation: { kind: 'available' }, continueFreshAgent: { kind: 'available' } });
    if (recoveryAvailability?.retry.kind !== 'available') throw new Error('retry_unavailable');

    limited = false;
    await home(() => owner.execute({ actionId: 'workflow.run.invocations.retry', context: { ...context, actionRequestId: 'pressed-once' },
        input: { runId, expectedRevision: run.revision, invocation: { recordId: index.id }, conversation,
            causalInvocationIds: recoveryAvailability.retry.kind === 'available' ? [...recoveryAvailability.retry.causalInvocationIds] : [],
            input: { kind: 'original' } } }));
    await expect(runOnNewDaemon()).resolves.toMatchObject({ state: 'succeeded' });
    // The step before isn't repeated.
    expect(asked).toEqual(['before', 'limited', 'limited', 'after']);
    // The steps share one Agent; only the person's choice of a fresh one starts another.
    expect(runs.size).toBe(conversation === 'same_conversation' ? 1 : 2);
});
