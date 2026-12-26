import { randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import tweetnacl from 'tweetnacl';
import { afterAll, afterEach, expect, it, onTestFailed, vi } from 'vitest';
import {
    type AutomationAccountCurrentnessWitnessV1, type WorkflowDefinitionV1, type SessionTurnV1,
    SessionPendingEnqueueByMachineRequestV1Schema, SessionPendingEnqueueByMachineResponseV1Schema,
    SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1,
    EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES, WorkflowRunListRequestV1Schema,
    sealWorkflowCheckpointStoredEnvelopeV1, sealWorkflowProgressStoredEnvelopeV1,
    serializeWorkflowStoredContentEnvelopeV1, parseWorkflowStoredContentEnvelopeV1,
    openWorkflowAcceptedSnapshotStoredEnvelopeV1, WorkflowRunRecipientCensusResponseV1Schema,
    resolveWorkflowRunDataKeyV1, createAccountScopedCryptoMaterialSnapshotV1, WorkflowRunStartRequestV1Schema, WorkflowRunStartResultV1Schema,
    decodeBase64, encodeBase64,
} from '@happier-dev/protocol';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { getActionSpec, projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { bindExternalActionExecutionAuthorizationHttpPathV1, ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { sealExternalActionRequestV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { sealOwnResourceDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { admitHeldWorkflowRunEncryptionV1, type HeldWorkflowRunV1, type WorkflowRunAccountEncryptionV1 } from '@happier-dev/protocol/workflows/workflowRunDataKeyV1';
import { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1 } from '@happier-dev/protocol/account/settings/sessionAgentSpawnPolicyV1';
import { DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } from '@happier-dev/protocol/account/settings/sessionAgentStartAllowListsV1';
import { AccountEncryptionCurrentnessResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { requireAccountSealCurrentnessProofV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { SessionSpawnNewInputV2Schema, projectSessionSpawnNewActionInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { SessionTurnsProjectionV1Schema, buildSessionTurnsProjectionV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnV1';
import { prepareOwnedWorkflowReplaySourceV1 } from '@happier-dev/protocol/actions/executor/workflowRunActions';
import { matchesWorkflowRequesterConfirmationInputV1 } from '@happier-dev/protocol/workflows/actionsV1';
import { sealExternalActionRequesterAccountContextV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { deriveAccountXWingDraft11PublicKey, loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { openInstalledRequesterAccountContext } from '../../../../apps/cli/src/daemon/externalActions/openInstalledControllerCodec';
import { createWorkflowRunActionOwner } from '../../../../apps/cli/src/session/actions/workflowRunActions';
import { createAutomationClaimClient } from '../../../../apps/cli/src/daemon/automation/automationClaimClient';
import { legacyPidSessionTrackingKey } from '../../../../apps/cli/src/daemon/sessions/sessionTrackingKey';
import { startAutomationWorker } from '../../../../apps/cli/src/daemon/automation/automationWorker';
import { resolveAutomationWorkerAccountEncryption } from '../../../../apps/cli/src/plugins/runtime/automations/automationAccountCurrentness';
import { createCliWorkflowTriggerActions } from '../../../../apps/cli/src/session/actions/workflowTriggers';
import { createWorkflowRequesterCustody, listWorkflowRequesterCredentialScopes, reconcileWorkflowRequesterCredentialScope,
    retainWorkflowRequesterCredentials } from '../../../../apps/cli/src/daemon/workflows/requesterCustody';
import { getAutomationDefinition } from '../../../../apps/cli/src/api/automations';
import { createWorkflowDefinitionActions } from '@happier-dev/protocol/actions/executor/workflowDefinitions';
import { createWorkflowRunStorageClient } from '../../../../apps/cli/src/daemon/workflows/workflowRunStorageClient';
import { createProductionDaemonWorkflowRuntime } from '../../../../apps/cli/src/daemon/workflows/daemonRuntime';
import { prepareWorkflowSessionRequester, runObservedWorkflowSessionStartup } from '../../../../apps/cli/src/daemon/workflows/workflowSessionStartup';
import { createWorkflowRunMachineTransport } from '../../../../apps/cli/src/daemon/workflows/workflowMachineTransport';
import { pluginReloadController } from '../../../../apps/cli/src/plugins/runtime/reload/singleton';
import { resolveExecutablePluginRuntimeRegistry } from '../../../../apps/cli/src/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import { RpcHandlerManager } from '../../../../apps/cli/src/api/rpc/RpcHandlerManager';
import { registerActionOperationRpcHandlers } from '../../../../apps/cli/src/daemon/actionOperations/actionOperationRpcHandlers';
import { ACTION_OPERATION_RPC_METHODS_V1, ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/v1';
import { createHostActionOperationRuntime } from '../../../../apps/cli/src/daemon/actionOperations/createHostActionOperationRuntime';
import { createMachineSessionSpawnRpcHandler } from '../../../../apps/cli/src/session/actions/sessionLifecycleActions';
import { awaitTrackedRunnerAgentSessionOpen } from '../../../../apps/cli/src/daemon/agentRuntime/runnerAgentSessionOpenAttestation';
import { buildCommittedLaunchMetadata } from '../../../../apps/cli/src/agent/runtime/createSessionMetadata';
import { createInitialHostRuntimeActivityMutation } from '../../../../apps/cli/src/agent/runtime/session/activity/createHostRuntimeActivityProjection';
import { createTestMetadata } from '../../../../apps/cli/src/testkit/backends/sessionMetadata';
import { createApiSessionSocketStub } from '../../../../apps/cli/src/testkit/backends/apiSessionSocketHarness';
import { ApiClient } from '../../../../apps/cli/src/api/api';
import { resolveExternalActionServerRequestHeaders } from '../../../../apps/cli/src/api/externalActionExecutionAuthorization';
import { ApiMachineClient } from '../../../../apps/cli/src/api/apiMachine';
import { authorizeMachineRpcRequest, readMachineRpcAdmissionCurrent } from '../../../../apps/cli/src/api/machine/machineRpcAuthorization';
import { createFilesystemEffectAdmission } from '../../../../apps/cli/src/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';
import { registerCapabilitiesHandlers } from '../../../../apps/cli/src/rpc/handlers/capabilities';
import { registerDaemonContributionRegistryProjectionHandler } from '../../../../apps/cli/src/rpc/handlers/daemonContributionRegistryProjection';
import { registerSessionCreationTargetPreparationRpc } from '../../../../apps/cli/src/session/creation/registerSessionCreationTargetPreparationRpc';
import { runWithServerHttpBaseUrl } from '../../../../apps/cli/src/api/client/serverHttpBaseUrl';
import type { TranscriptMessageLookupResult } from '../../../../apps/cli/src/api/session/transcriptMessageLookup';
import { findTranscriptEncryptedMessageByLocalIdV2 } from '../../../../apps/cli/src/api/session/transcriptMessageLookup';
import { readSessionMessageReply } from '../../../../apps/cli/src/session/services/sessionMessageReply';
import { bindHeldWorkflowRun, decodeStoredCredentials, type StoredCredentials } from '../../../../apps/cli/src/persistence';
import { prepareHeldWorkflowSessionStart } from '../../../../apps/cli/src/daemon/workflows/heldWorkflowSessionStart';

const localConfiguration = vi.hoisted(() => ({ paths: {} as Record<string, string> }));
// Isolate the daemon's OS configuration paths; custody, identity-file reads and
// installation signing remain real beneath this environment adapter.
vi.mock('../../../../apps/cli/src/configuration', async importOriginal => {
    const actual = await importOriginal<typeof import('../../../../apps/cli/src/configuration')>();
    return { ...actual, configuration: new Proxy(actual.configuration, {
        get(target, key, receiver) {
            return typeof key === 'string' && key in localConfiguration.paths
                ? localConfiguration.paths[key] : Reflect.get(target, key, receiver);
        },
    }) };
});

type Machine = Readonly<{ id: string; installationId: string; keys: tweetnacl.SignKeyPair; token: string }>;
interface SharedServer {
    readonly accountId: string;
    readonly custodianAccountId: string;
    readonly token: string;
    readonly homeId: string;
    readonly baseUrl: string;
    readonly guest: { accountId: string; token: string; currentness: AutomationAccountCurrentnessWitnessV1;
        encryption: Extract<NonNullable<StoredCredentials['encryption']>, { type: 'dataKey' }> | null;
        signInFor(machineId: string): Promise<string> };
    readonly currentness: AutomationAccountCurrentnessWitnessV1;
    readonly foreign: { accountId: string; token: string };
    readonly machines: readonly Machine[];
    readonly installationXWingSeeds: ReadonlyMap<string, Uint8Array>;
    publisherHeader(input: { machineId: string; path: string; body: unknown }): string;
    claimGuestRun(machineId: string): Promise<{ runId: string; attempt: number; revision: number }>;
    revokeGuest(machineId: string): Promise<unknown>;
    shareSession(machineId: string, accessLevel: 'view' | 'edit'): Promise<string>;
    announceMessageDelivery(machineId: string): Promise<void>;
    countSessionMessages(sessionId: string): Promise<number>;
    readEffects(): Promise<{ runs: Array<{ id: string; accountId: string; state: string; errorCode: string | null }>;
        sessions: Array<{ id: string; accountId: string }>;
        keyRecipients: Array<{ runId: string; recipientAccountId: string }> }>;
    close(): Promise<void>;
}

// Server's @/* aliases remain in its owner compiler, as in approvedOperation.composed.
const serverTestkitPath = '../../../../apps/server/sources/testkit/workflowSharedMachineServer.testkit';
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
    vi.restoreAllMocks();
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    localConfiguration.paths = {};
});
afterAll(async () => { await pluginReloadController.shutdown(); });

it('keeps a guest sign-in through a reconnect during its late save, and settles a scheduled occurrence once the computer lost it', async () => {
    const f = await fixture();
    const { home, serverId } = await prepareDaemonHome(f);
    const attribution = { serverId, accountId: f.server.guest.accountId,
        machineId: f.machine.id, installationId: f.machine.installationId };
    const order: string[] = [];
    let retainedPath = '';
    const actions = createCliWorkflowTriggerActions({ credentials: f.credentials, serverHttpBaseUrl: f.server.baseUrl,
        resolveWorkflow: async () => ({ definition: f.definition }),
        workflowRequesterCustody: {
            retain: async ({ scopeId, automationId }) => {
                if (!automationId) throw new Error('scheduled_custody_association_missing');
                const retained = await retainWorkflowRequesterCredentials({ happyHomeDir: home, scopeId, automationId,
                    credentials: f.credentials, attribution, homeServerIdentityId: f.server.homeId });
                retainedPath = retained.path;
                await access(retained.path);
                order.push('custody-retained');
                expect(await runWithServerHttpBaseUrl(f.server.baseUrl, () => getAutomationDefinition({
                    token: f.credentials.token, automationId }))).toBeNull();
                await reconcileWorkflowRequesterCredentialScope({ ...attribution, happyHomeDir: home, scopeId,
                    homeServerIdentityId: f.server.homeId, serverHttpBaseUrl: f.server.baseUrl });
                // Home doesn't know this trigger yet, so the reconnect can't tell a running save from a deleted trigger.
                await access(retained.path);
                order.push('reconnect-kept-custody');
            },
            retire: async () => { throw new Error('late_save_must_not_request_retirement'); },
        } });
    // The sign-in a save brings to somebody else's computer. The schedule starts nothing there without it.
    await f.server.guest.signInFor(f.machine.id);
    const saved = await actions.add({ target: { kind: 'inline', definition: f.definition },
        project: { machineId: f.machine.id, directory: f.directory }, trigger: { kind: 'schedule', enabled: true,
            schedule: { kind: 'interval', everyMs: 60_000, scheduleExpr: null, timezone: null } } });
    order.push('late-save-committed');
    await rm(retainedPath);
    expect(await listWorkflowRequesterCredentialScopes({ ...attribution, happyHomeDir: home }))
        .toMatchObject({ status: 'ready', bindings: [] });
    const automation = await runWithServerHttpBaseUrl(f.server.baseUrl, () => getAutomationDefinition({
        token: f.credentials.token, automationId: saved.set.automationId }));
    const schedule = automation?.triggers.find(trigger => trigger.id === saved.triggerId && trigger.kind === 'schedule');
    if (!schedule || schedule.kind !== 'schedule' || schedule.nextRunAt === null) throw new Error('saved_schedule_due_time_missing');
    const scheduleWorkerPath = '../../../../apps/server/sources/app/automations/automationScheduleWorker';
    const scheduler = await import(scheduleWorkerPath) as { runAutomationScheduleWorkerPass(input: { now: Date }): Promise<{ progressed: boolean }> };
    expect(await scheduler.runAutomationScheduleWorkerPass({ now: new Date(schedule.nextRunAt) })).toMatchObject({ progressed: true });
    const admitted = (await f.server.readEffects()).runs;
    expect(admitted).toEqual([expect.objectContaining({ accountId: f.server.guest.accountId, state: 'queued' })]);
    const runId = admitted[0]!.id;
    order.push('scheduled-occurrence-admitted');
    const requests: Array<{ path: string; body: unknown; response: unknown }> = [];
    const post = axios.post.bind(axios);
    vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
        const response = await post(url, body, config);
        requests.push({ path: new URL(String(url)).pathname, body, response: response.data });
        return response;
    });
    await runWithServerHttpBaseUrl(f.server.baseUrl, async () => {
        const worker = startAutomationWorker({ token: f.server.token, credentials: { token: f.server.token, encryption: null },
            machineId: f.machine.id, requesterHomeServerIdentityId: f.server.homeId,
            requesterWorkAttributionV1: { ...attribution, accountId: f.server.accountId },
            env: { ...process.env, HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1' } });
        cleanups.push(async () => worker.stop());
        // The daemon starts it with the first connection of its computer.
        void worker.resume();
        // Let the incumbent startup catch-up finish its empty custodian claim
        // before observing the later guest wake's network effects.
        await expect.poll(() => requests.find(request => request.path.endsWith('/runs/claim')))
            .toMatchObject({ response: { run: null } });
        requests.length = 0;
        const machine = new ApiMachineClient(f.machine.token, { id: f.machine.id, encryptionMode: 'plain', metadata: null,
            metadataVersion: 0, daemonState: null, daemonStateVersion: 0, dataEncryptionKey: 'plain' });
        cleanups.push(() => machine.shutdown());
        const wakes: unknown[] = [];
        // Match daemon bootstrap: register the existing worker consumer before
        // connecting. With no local scope, only the server's signed-install
        // reconnect replay can deliver this missed private assignment.
        machine.onUpdate(update => {
            if (update.body.t !== 'automation-run-updated') return false;
            wakes.push(update.body);
            worker.handleServerUpdate(update);
            return true;
        });
        const firstConnectionAttempt = new Promise<{ phase: string; error: string | null }>(resolve => {
            machine.onConnectionStateChange(state => {
                if (state.phase === 'online' || state.phase === 'offline' || state.phase === 'auth_failed')
                    resolve({ phase: state.phase, error: state.lastErrorMessage });
            });
        });
        machine.connect();
        expect(await firstConnectionAttempt).toEqual({ phase: 'online', error: null });
        await expect.poll(async () => (await f.server.readEffects()).runs).toEqual([
            expect.objectContaining({ id: runId, state: 'failed', errorCode: 'requester_custody_unavailable' }),
        ]);
        await expect.poll(() => requests).toEqual([{ path: `/v3/automations/runs/${runId}/requester-custody-unavailable`,
            body: { machineId: f.machine.id }, response: { recorded: true } }]);
        expect(wakes).toContainEqual(expect.objectContaining({ runId, automationId: saved.set.automationId,
            requesterScope: { kind: 'workflow_trigger', id: saved.triggerId }, targetMachineId: f.machine.id }));
        worker.stop();
        await machine.shutdown();
    });
    expect(order).toEqual(['custody-retained', 'reconnect-kept-custody', 'late-save-committed', 'scheduled-occurrence-admitted']);
    expect(requests).toEqual([{ path: `/v3/automations/runs/${runId}/requester-custody-unavailable`,
        body: { machineId: f.machine.id }, response: { recorded: true } }]);
    expect(JSON.stringify(requests)).not.toContain('SHARED_MACHINE_PRIVATE_PROMPT');
    expect((await f.server.readEffects()).sessions).toEqual([]);
});

it('settles missing requester custody through the signed custodian endpoint without returning Run content', async () => {
    const f = await fixture();
    await f.admit();
    const initial = await f.server.readEffects();
    const runId = initial.runs[0]!.id;
    const responseBodies: unknown[] = [];
    const post = axios.post.bind(axios);
    vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
        const response = await post(url, body, config);
        if (String(url).endsWith('/requester-custody-unavailable')) responseBodies.push(response.data);
        return response;
    });
    await runWithServerHttpBaseUrl(f.server.baseUrl, async () => {
        const foreignInstallation = f.server.machines[1]!;
        const wrongPublisher = createAutomationClaimClient({ token: f.server.token,
            createPublisherHeader: async ({ path, body }) => f.server.publisherHeader({ machineId: foreignInstallation.id, path, body }) });
        await expect(wrongPublisher.reportRequesterCustodyUnavailable({ machineId: f.machine.id, runId }))
            .rejects.toMatchObject({ response: { status: 401, data: null } });
        expect((await f.server.readEffects()).runs).toEqual(initial.runs);
        const client = createAutomationClaimClient({ token: f.server.token,
            createPublisherHeader: async ({ path, body }) => f.server.publisherHeader({ machineId: f.machine.id, path, body }) });
        await client.reportRequesterCustodyUnavailable({ machineId: f.machine.id, runId });
    });
    expect(responseBodies).toHaveLength(1);
    expect(JSON.stringify(responseBodies)).not.toContain('SHARED_MACHINE_PRIVATE_PROMPT');
    expect(responseBodies[0]).not.toHaveProperty('acceptedEnvelope');
    expect(responseBodies[0]).not.toHaveProperty('keyCensus');
    const effects = await f.server.readEffects();
    expect(effects.runs).toEqual([expect.objectContaining({ id: runId, accountId: f.server.guest.accountId,
        state: 'failed', errorCode: 'requester_custody_unavailable' })]);
    expect(effects.sessions).toEqual([]);
    const outsider = createWorkflowRunStorageClient({ token: f.server.token, serverHttpBaseUrl: f.server.baseUrl });
    await expect(outsider.execute({ operation: 'get', runId })).rejects.toMatchObject({ response: { status: 404 } });
});

it('keeps encrypted requester content and recipient keys private in both Account directions', async () => {
    const f = await fixture('e2ee');
    await f.admit();
    const effects = await f.server.readEffects();
    const runId = effects.runs[0]!.id;
    expect(effects.keyRecipients).toEqual([{ runId, recipientAccountId: f.server.guest.accountId }]);
    const stored = await f.storage.execute({ operation: 'get', runId });
    if (!stored || typeof stored !== 'object' || !('acceptedEnvelope' in stored) || !('keyCensus' in stored))
        throw new Error('guest_run_snapshot_unavailable');
    const envelope = parseWorkflowStoredContentEnvelopeV1(stored.acceptedEnvelope);
    if (!envelope) throw new Error('guest_run_snapshot_envelope_invalid');
    expect(envelope.t).toBe('encrypted');
    expect(JSON.stringify(stored)).not.toContain('SHARED_MACHINE_PRIVATE_PROMPT');
    const census = WorkflowRunRecipientCensusResponseV1Schema.parse(stored.keyCensus);
    const openedKey = await resolveWorkflowRunDataKeyV1({ encryption: f.encryption, census });
    expect(openedKey.kind).toBe('available');
    if (openedKey.kind !== 'available') throw new Error('guest_run_key_unavailable');
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ ...openedKey.encryption.runCrypto,
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: f.server.guest.accountId, runId }, envelope });
    expect(opened.kind).toBe('available');
    expect(JSON.stringify(opened)).toContain('SHARED_MACHINE_PRIVATE_PROMPT');
    const unrelatedKey = tweetnacl.box.keyPair();
    const unrelatedMaterial = createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
        material: { type: 'dataKey', machineKey: unrelatedKey.secretKey, contentRoot: tweetnacl.randomBytes(32) }, dataKeyPublicKey: unrelatedKey.publicKey });
    expect(await resolveWorkflowRunDataKeyV1({ encryption: { witness: { mode: 'e2ee' }, material: unrelatedMaterial }, census }))
        .toEqual({ kind: 'unavailable', reason: 'waiting_for_keys' });
    for (const token of [f.server.token, f.server.foreign.token]) {
        const outsider = createWorkflowRunStorageClient({ token, serverHttpBaseUrl: f.server.baseUrl });
        await expect(outsider.execute({ operation: 'get', runId })).rejects.toMatchObject({ response: { status: 404 } });
    }
    await f.admitCustodian();
    const custodianRun = (await f.server.readEffects()).runs.find(run => run.accountId === f.server.accountId);
    expect(custodianRun).toBeDefined();
    await expect(f.storage.execute({ operation: 'get', runId: custodianRun!.id }))
        .rejects.toMatchObject({ response: { status: 404 } });
    const ownRun = await f.custodianStorage.execute({ operation: 'get', runId: custodianRun!.id });
    expect(ownRun).toMatchObject({ run: { id: custodianRun!.id } });
    const guestList = await f.storage.execute({ operation: 'list', request: WorkflowRunListRequestV1Schema.parse({}),
        pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
    expect(JSON.stringify(guestList)).toContain(runId);
    expect(JSON.stringify(guestList)).not.toContain(custodianRun!.id);
});

it('reruns an encrypted guest’s earlier Run on the shared Machine', async () => {
    const f = await fixture('e2ee');
    const original = WorkflowRunStartResultV1Schema.parse(await f.admit()).run;
    const sourceKey = f.readHeldRun()?.birth.runDataKey;
    if (!sourceKey) throw new Error('guest_source_key_unavailable');

    const start = await f.prepareGuestStart(undefined, original.id);
    const replay = WorkflowRunStartResultV1Schema.parse(await start());
    expect(replay.admission).toBe('created');
    expect(replay.run.id).not.toBe(original.id);
    expect(f.readHeldRun()?.birth.runDataKey === sourceKey).toBe(false);

    const effects = await f.server.readEffects();
    expect(effects.runs).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: original.id, accountId: f.server.guest.accountId }),
        expect.objectContaining({ id: replay.run.id, accountId: f.server.guest.accountId }),
    ]));
    expect(effects.keyRecipients).toHaveLength(2);
    expect(effects.keyRecipients).toEqual(expect.arrayContaining([original.id, replay.run.id]
        .map(runId => ({ runId, recipientAccountId: f.server.guest.accountId }))));
    const stored = await f.storage.execute({ operation: 'get', runId: replay.run.id });
    if (!stored || typeof stored !== 'object' || !('acceptedEnvelope' in stored) || !('keyCensus' in stored))
        throw new Error('guest_rerun_snapshot_unavailable');
    const openedKey = await resolveWorkflowRunDataKeyV1({
        encryption: f.encryption, census: WorkflowRunRecipientCensusResponseV1Schema.parse(stored.keyCensus),
    });
    if (openedKey.kind !== 'available') throw new Error('guest_rerun_key_unavailable');
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ ...openedKey.encryption.runCrypto,
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: f.server.guest.accountId, runId: replay.run.id },
        envelope: parseWorkflowStoredContentEnvelopeV1(stored.acceptedEnvelope) });
    expect(opened.kind).toBe('available');
    expect(JSON.stringify(opened)).toContain('SHARED_MACHINE_PRIVATE_PROMPT');
    expect(JSON.stringify(stored).includes(sourceKey)).toBe(false);
});

it('tells an encrypted guest at the next Session step that the computer was taken away', async () => {
    const f = await fixture('e2ee');
    const { serverId } = await prepareDaemonHome(f);
    await f.admit();
    const heldRun = f.readHeldRun();
    if (!heldRun) throw new Error('guest_run_key_unavailable');
    const token = await f.server.guest.signInFor(f.machine.id);
    const currentness = await axios.get<unknown>(`${f.server.baseUrl}/v1/account/encryption/currentness`, { headers: { Authorization: `Bearer ${token}` } });
    const recipient = requireAccountSealCurrentnessProofV1(AccountEncryptionCurrentnessResponseSchema.parse(currentness.data));
    const credentials = bindHeldWorkflowRun({ token, encryption: null,
        accountXWingPublicKey: new Uint8Array(Buffer.from(recipient.binding.xWingDraft11Pk, 'base64url')) }, heldRun);
    const creationKey = `workflow:${heldRun.runId}:private-step`;
    const input = projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({ creationKey,
        executionTarget: { serverId, machineId: f.machine.id }, directory: { kind: 'path', path: f.directory },
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } }));
    const mint = vi.spyOn(axios, 'post');
    const start = () => runWithServerHttpBaseUrl(f.server.baseUrl, () => prepareHeldWorkflowSessionStart({ credentials, runId: heldRun.runId,
        creationKey, workDepth: 1, admission: { input, context: { surface: 'cli', authority: 'account_automation' } }, serverId,
        serverIdentityId: f.server.homeId, serverHttpBaseUrl: f.server.baseUrl, machineId: f.machine.id,
        installation: { installationId: f.machine.installationId, publicKey: Buffer.from(f.machine.keys.publicKey).toString('base64url'),
            privateKey: f.machine.keys.secretKey }, isCurrent: async () => true, isAcceptedStep: () => true }));
    // With access the Home signs this step. This test's computer has no sealing key, so nothing starts.
    await expect(start()).rejects.toMatchObject({ code: 'credential_scope_denied' });
    expect(await mint.mock.results.at(-1)!.value).toMatchObject({ status: 200 });
    await f.server.revokeGuest(f.machine.id);
    await expect(start()).rejects.toMatchObject({ code: 'machine_access_withdrawn' });
});

async function fixture(mode: 'plain' | 'e2ee' = 'plain', laterBlocks: WorkflowDefinitionV1['blocks'] = []) {
    const module = await import(serverTestkitPath) as { startWorkflowSharedMachineServer(input?: { encryptedGuest?: true }): Promise<SharedServer> };
    const server = await module.startWorkflowSharedMachineServer(mode === 'e2ee' ? { encryptedGuest: true } : {});
    cleanups.push(() => server.close());
    const directory = await mkdtemp(join(tmpdir(), 'workflow-shared-machine-'));
    cleanups.push(() => rm(directory, { recursive: true, force: true }));
    const machine = server.machines[0]!;
    const credentials: StoredCredentials = { token: server.guest.token, encryption: server.guest.encryption };
    const encryption = await runWithServerHttpBaseUrl(server.baseUrl, () => resolveAutomationWorkerAccountEncryption({
        token: credentials.token, credentials }));
    if (encryption.kind !== 'available') throw new Error('guest_account_encryption_unavailable');
    const storage = createWorkflowRunStorageClient({ token: credentials.token, machineId: machine.id,
        serverHttpBaseUrl: server.baseUrl,
        createPublisherHeader: async ({ path, body }) => server.publisherHeader({ machineId: machine.id, path, body }) });
    const definition = { version: 1, inputs: [], defaults: {
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        connectedServices: { v: 2, bindingsByServiceId: {
            'happier.agent.claude/claude-subscription': { source: 'native' },
            'happier.agent.claude/anthropic': { source: 'native' },
        } },
    }, blocks: [{ kind: 'step', id: 'private-step', document: {
        text: 'SHARED_MACHINE_PRIVATE_PROMPT', references: [], attachments: [],
    }, input: [], result: { kind: 'text' } }, ...laterBlocks],
    finalOutput: { kind: 'result', producer: { blockId: 'private-step', scope: { kind: 'current' } }, path: [] } } satisfies WorkflowDefinitionV1;
    const makeOwner = (accountId: string, selectedStorage: typeof storage, selectedEncryption: WorkflowRunAccountEncryptionV1,
        workflowRequesterCustody?: Parameters<typeof createWorkflowRunActionOwner>[0]['workflowRequesterCustody']) => createWorkflowRunActionOwner({ resolveAccountId: async () => accountId, storage: selectedStorage,
        ...(workflowRequesterCustody ? { workflowRequesterCustody } : {}),
        definitions: createWorkflowDefinitionActions({ encodeListCursor: () => { throw new Error('inline_workflow_has_no_saved_source'); }, artifactStore: {
            read: async () => { throw new Error('inline_workflow_has_no_saved_source'); },
            list: async () => { throw new Error('inline_workflow_has_no_saved_source'); },
            create: async () => { throw new Error('inline_workflow_has_no_saved_source'); },
            update: async () => { throw new Error('inline_workflow_has_no_saved_source'); },
            delete: async () => { throw new Error('inline_workflow_has_no_saved_source'); },
        } }),
        resolveEncryption: async () => selectedEncryption,
        resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
            readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
        prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
            project: { machineId: machine.id, directory, checkoutRootPath: directory },
        } }),
    });
    const custodianStorage = createWorkflowRunStorageClient({ token: server.token, machineId: machine.id,
        serverHttpBaseUrl: server.baseUrl,
        createPublisherHeader: async ({ path, body }) => server.publisherHeader({ machineId: machine.id, path, body }) });
    const custodianEncryption = await runWithServerHttpBaseUrl(server.baseUrl, () => resolveAutomationWorkerAccountEncryption({
        token: server.token, credentials: { token: server.token, encryption: null } }));
    if (custodianEncryption.kind !== 'available') throw new Error('custodian_account_encryption_unavailable');
    const custodianOwner = makeOwner(server.accountId, custodianStorage, custodianEncryption);
    const target = { kind: 'machine' as const, machineId: machine.id, project: { machineId: machine.id, directory } };
    const admitWith = (selectedOwner: ReturnType<typeof makeOwner>, input = WorkflowRunStartRequestV1Schema.parse({
        runId: randomUUID(), source: { kind: 'inline', definition },
    })) =>
        runWithServerHttpBaseUrl(server.baseUrl, () => selectedOwner.execute({
        actionId: 'workflow.run.start', input,
        context: { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' },
            callerPermissionMode: 'safe-yolo', externalActionTarget: target } }));
    let heldRun: HeldWorkflowRunV1 | undefined;
    /** The guest's own device asks Home for this start; the shared computer then admits the Run with Home's answer and its own signature. */
    const prepareGuestStart = async (workflowRequesterCustody?: Parameters<typeof makeOwner>[3], sourceRunId?: string) => {
        const actionId = 'workflow.run.start' as const;
        const runId = randomUUID();
        const requestId = randomUUID();
        const source = sourceRunId ? { kind: 'inline', replay: { runId: sourceRunId },
            definition: { version: 1, defaults: {}, blocks: [{ kind: 'code', id: 'alternate', code: 'return true;', input: [] }] },
        } : { kind: 'inline', definition };
        const input = WorkflowRunStartRequestV1Schema.parse({ runId, source });
        const transportMaterial = { type: 'dataKey' as const, machineKey: tweetnacl.randomBytes(32) };
        const envelope = mode === 'plain' ? { v: 1 as const, requestId, target, input } : sealExternalActionRequestV2({
            writePolicy: 'invocation', projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1,
            material: transportMaterial, randomBytes: tweetnacl.randomBytes, input,
            binding: { serverIdentityId: server.homeId, accountId: server.guest.accountId,
                authentication: { kind: 'account', tokenEpoch: 0 }, actionId, requestId, target } });
        const minted = await axios.post<unknown>(`${server.baseUrl}${bindExternalActionExecutionAuthorizationHttpPathV1(actionId)}`, {
            v: 1, machineId: machine.id, envelope, workflowRequesterConfirmation: { runId,
                inputDigest: computeActionInputApprovalDigestV1(actionId, input),
                requesterDisclosure: { custodianAccountId: server.accountId, effectiveAccessClass: 'full' } } },
        { headers: { Authorization: `Bearer ${server.guest.token}` } });
        const { installationRecipient, ...authorization } = ExternalActionExecutionAuthorizationV1Schema.parse(minted.data);
        let guestToken = credentials.token;
        const scopedGuestStorage = (token: string) => createWorkflowRunStorageClient({ token, machineId: machine.id, serverHttpBaseUrl: server.baseUrl,
            createPublisherHeader: async ({ path, body }) => server.publisherHeader({ machineId: machine.id, path, body }),
            resolveAuthorizationHeaders: ({ method, path, body }) => {
                const signed = resolveExternalActionServerRequestHeaders({ context: { surface: 'cli', authority: 'present_user',
                    externalActionExecutionAuthorization: authorization, externalActionTarget: target }, effectActionId: actionId,
                    method, path, body, daemonToken: machine.token, serverIdentityId: server.homeId,
                    privateKey: machine.keys.secretKey, installationId: machine.installationId });
                if (!signed.ok) throw new Error(signed.reason);
                return signed.headers;
            } });
        // The shared computer never holds an encrypted guest's Account keys, only the key of this one Run.
        const runDataKey = tweetnacl.randomBytes(32);
        let guestEncryption: WorkflowRunAccountEncryptionV1 & { heldRun?: HeldWorkflowRunV1 } = encryption.witness.mode === 'e2ee' && server.guest.encryption?.contentRoot
            ? { kind: 'available', witness: encryption.witness, heldRun: { runId, birth: { runDataKey: encodeBase64(runDataKey),
                dataEncryptionKey: encodeBase64(sealOwnResourceDataKeyEnvelopeV1({ purpose: 'workflow-run',
                    contentRoot: server.guest.encryption.contentRoot, dataKey: runDataKey, randomBytes: tweetnacl.randomBytes })),
                launchFacts: { policy: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, workDepthLimit: 3,
                    allowLists: DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } } } } : encryption;
        if (sourceRunId) {
            const contentRoot = server.guest.encryption?.contentRoot;
            const seed = server.installationXWingSeeds.get(machine.id);
            if (!contentRoot || !seed || !installationRecipient?.installationXWingPublicKey || !guestEncryption.heldRun)
                throw new Error('guest_rerun_installation_unavailable');
            const replaySource = await prepareOwnedWorkflowReplaySourceV1({
                accountId: server.guest.accountId, runId: sourceRunId, targetMachineId: authorization.binding.machineId, storage, encryption,
            });
            if (!replaySource) throw new Error('guest_rerun_source_key_unavailable');
            const purpose = { kind: 'external_action' as const };
            const sealed = sealExternalActionRequesterAccountContextV1({ authorization, purpose, transportMaterial,
                credentials: { token: await server.guest.signInFor(machine.id),
                    accountXWingPublicKey: encodeBase64(await deriveAccountXWingDraft11PublicKey(contentRoot)) },
                workflowRunBirth: guestEncryption.heldRun.birth, workflowReplaySourceKey: replaySource.key,
                installationPublicKey: machine.keys.publicKey, installationXWing: {
                    publicKey: decodeBase64(installationRecipient.installationXWingPublicKey, 'base64url'), kem: await loadXWingDraft11(),
                }, randomBytes: tweetnacl.randomBytes,
            });
            await prepareDaemonHome({ directory, machine }, seed);
            const opened = await openInstalledRequesterAccountContext({ authorization: sealed, purpose, machineId: machine.id,
                installationId: machine.installationId, serverIdentityId: server.homeId, installationPrivateKey: machine.keys.secretKey });
            if (!opened?.workflowRunBirth) throw new Error('guest_rerun_box_unavailable');
            const confirmation = sealed.binding.workflowRequesterConfirmation;
            if (!confirmation || !matchesWorkflowRequesterConfirmationInputV1(confirmation, input))
                throw new Error('guest_rerun_request_confirmation_unavailable');
            const signIn = decodeStoredCredentials(opened.credentials);
            if (!signIn) throw new Error('guest_rerun_sign_in_unavailable');
            bindHeldWorkflowRun(signIn, { runId: confirmation.runId, birth: opened.workflowRunBirth,
                ...(opened.workflowReplaySourceKey ? { replaySourceKey: opened.workflowReplaySourceKey } : {}) });
            guestToken = signIn.token;
            const currentness = runWithServerHttpBaseUrl(server.baseUrl, () => resolveAutomationWorkerAccountEncryption({
                token: guestToken, credentials: signIn,
            }));
            const admitted = admitHeldWorkflowRunEncryptionV1(await currentness, signIn.heldWorkflowRun);
            if (admitted.kind !== 'available') throw new Error('guest_rerun_encryption_unavailable');
            guestEncryption = admitted;
        }
        ({ heldRun } = guestEncryption);
        const guestStorage = scopedGuestStorage(guestToken);
        const owner = makeOwner(server.guest.accountId, { ...guestStorage,
            // Signed Workflow Actions send the installation proof on reads and on admission.
            execute: (operation, options) => guestStorage.execute(operation, { ...options, publisherMachineId: machine.id }),
        }, guestEncryption, workflowRequesterCustody);
        return () => admitWith(owner, input);
    };
    return { server, machine, directory, credentials, storage, encryption, definition,
        /** The Run and its key as the guest's device last sent them to the shared computer. */
        readHeldRun: () => heldRun,
        prepareGuestStart, admit: async () => (await prepareGuestStart())(), admitCustodian: () => admitWith(custodianOwner), custodianStorage,
        admitRetainingRequester: async ({ home, serverId }: { home: string; serverId: string }) => (await prepareGuestStart(
            createWorkflowRequesterCustody({ credentials, happyHomeDir: home,
                serverHttpBaseUrl: server.baseUrl, homeServerIdentityId: server.homeId,
                attribution: { serverId, accountId: server.guest.accountId, machineId: machine.id, installationId: machine.installationId } })))(),
    };
}

async function prepareDaemonHome(f: Readonly<{ directory: string; machine: Machine }>, xWingSeed?: Uint8Array) {
    const home = join(f.directory, 'daemon-home');
    await mkdir(home, { recursive: true });
    const serverId = 'shared-machine-composed';
    localConfiguration.paths = { happyHomeDir: home, activeServerId: serverId,
        settingsFile: join(home, 'settings.json'), installationIdentityFile: join(home, 'installation.json'),
        privateKeyFile: join(home, 'credentials.json'), legacyPrivateKeyFile: join(home, 'legacy-credentials.json'),
        activeServerDir: home, serversDir: home, deviceLocalSecretKeyFile: join(home, 'device-secret') };
    await writeFile(localConfiguration.paths.settingsFile!, JSON.stringify({ schemaVersion: 6,
        machineIdByServerId: { [serverId]: f.machine.id } }), { mode: 0o600 });
    await writeFile(localConfiguration.paths.installationIdentityFile!, JSON.stringify({ version: 1,
        installationId: f.machine.installationId, createdAt: Date.now(),
        publicKey: Buffer.from(f.machine.keys.publicKey).toString('base64url'),
        privateKey: Buffer.from(f.machine.keys.secretKey).toString('base64url'),
        ...(xWingSeed ? { xWingSeed: encodeBase64(xWingSeed, 'base64url') } : {}) }), { mode: 0o600 });
    // The coordinator looks at the Run's folder through the daemon's plugin runtime.
    const pluginRuntime = await pluginReloadController.acquireRuntimeRegistry({ resolveRuntimeRegistry: () =>
        resolveExecutablePluginRuntimeRegistry({ pluginIds: ['happier.agent.claude'] }) });
    await pluginRuntime.release();
    return { home, serverId };
}

it.each(['while the Session of a step runs', 'before a step opens its Session', 'before a step writes to the Session of the step before'] as const)(
    'runs a guest Workflow on a shared Machine whose access is withdrawn %s', async withdrawn => {
    const beforeStep = withdrawn === 'before a step opens its Session';
    const sameSession = withdrawn === 'before a step writes to the Session of the step before';
    // Otherwise the later step needs no Session.
    const f = await fixture('plain', [sameSession ? { kind: 'step', id: 'later', document: { text: 'SECOND_PRIVATE_PROMPT', references: [], attachments: [] },
        input: [], result: { kind: 'text' } } : { kind: 'action', id: 'later', actionId: 'machines.list', input: {} }]);
    const daemon = await prepareDaemonHome(f);
    const admitted = await f.admitRetainingRequester(daemon);
    expect(admitted).toMatchObject({ admission: 'created' });
    const runId = (await f.server.readEffects()).runs[0]!.id;
    expect(await listWorkflowRequesterCredentialScopes({ happyHomeDir: daemon.home, serverId: daemon.serverId,
        machineId: f.machine.id, installationId: f.machine.installationId }))
        .toMatchObject({ status: 'ready', bindings: [expect.objectContaining({ sessionId: runId,
            attribution: expect.objectContaining({ accountId: f.server.guest.accountId }) })] });
    for (const token of [f.server.token, f.server.foreign.token]) {
        const outsider = createWorkflowRunStorageClient({ token, serverHttpBaseUrl: f.server.baseUrl });
        await expect(outsider.execute({ operation: 'get', runId })).rejects.toMatchObject({ response: { status: 404 } });
        const listed = await outsider.execute({ operation: 'list', request: WorkflowRunListRequestV1Schema.parse({}),
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES });
        expect(JSON.stringify(listed)).not.toContain(runId);
    }
    const wrongMachine = f.server.machines[1]!;
    const sibling = createWorkflowRunStorageClient({ token: f.credentials.token, machineId: wrongMachine.id,
        serverHttpBaseUrl: f.server.baseUrl,
        createPublisherHeader: async ({ path, body }) => f.server.publisherHeader({ machineId: wrongMachine.id, path, body }) });
    const assertSiblingCannotInitialize = async (claim: { attempt: number; expectedRevision: number }) => {
        const rootId = randomUUID();
        await expect(sibling.execute({ operation: 'initialize', runId, parentAttempt: claim.attempt,
            expectedRevision: claim.expectedRevision, accountCurrentness: f.server.guest.currentness,
            checkpointEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({ mode: 'plain',
                binding: { v: 1, purpose: 'checkpoint', accountId: f.server.guest.accountId, runId },
                checkpoint: { kind: 'happier.workflow-checkpoint.v1', rootRecordId: rootId,
                    nextSequence: '1', frontier: { nextBlockOrdinal: 0, paused: false } } })),
            rootInvocation: { id: rootId, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain',
                binding: { v: 1, purpose: 'invocation_progress', accountId: f.server.guest.accountId, runId,
                    recordId: rootId, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0' },
                progress: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: '$root', scope: [] },
                    blockKind: 'root', attempt: '0', logicalInvocationRecordId: rootId } })) },
        })).rejects.toMatchObject({ response: { status: 401 } });
    };

    const transcripts: TranscriptMessageLookupResult[] = [];
    const turns: SessionTurnV1[] = [];
    const prompts: string[] = [];
    let childId = '';
    let executionCredentials: StoredCredentials | undefined;
    let nativeSession: Awaited<ReturnType<ApiClient['sessionSyncClient']>> | undefined;
    let homeConnection: ApiMachineClient | undefined;
    const boundaries = { nativeLaunches: 0, trackedOpenStatus: null as string | null,
        publisherClaimStatus: null as string | null,
        outcomeReason: null as string | null, startupStates: [] as string[], startupErrorCodes: [] as string[], startupCompleted: false,
        transcriptLookups: 0, turnProjectionReads: 0,
        sessionActive: null as boolean | null, sessionAgentStatePresent: false };
    onTestFailed(() => console.info('Workflow Session boundary diagnostics', { ...boundaries,
        childCreated: childId.length > 0, promptCount: prompts.length, turnCount: turns.length,
        transcriptCount: transcripts.length }));
    // Provider transcript/turn delivery is the network boundary. Session creation,
    // requester ownership, admission, storage, and the exact-input observer stay real.
    const get = axios.get.bind(axios);
    vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
        const parsed = new URL(String(url));
        if (childId && parsed.pathname === `/v1/sessions/${childId}/turns`) {
            boundaries.turnProjectionReads += 1;
            return { status: 200,
                data: SessionTurnsProjectionV1Schema.parse(buildSessionTurnsProjectionV1({ sessionId: childId, updatedAt: Date.now(), turns })) };
        }
        if (childId && parsed.pathname === `/v1/sessions/${childId}/messages`) return { status: 200,
            data: { hasMore: false, messages: transcripts.filter(row => row.seq > Number(parsed.searchParams.get('afterSeq') ?? 0)) } };
        const response = await get(url, config);
        if (childId && parsed.pathname.includes(`/v2/sessions/${childId}/messages/by-local-id/`) && !parsed.pathname.endsWith('/reply')) {
            boundaries.transcriptLookups += 1;
        }
        if (childId && parsed.pathname === `/v2/sessions/${childId}`) {
            const session = response.data?.session;
            boundaries.sessionActive = typeof session?.active === 'boolean' ? session.active : null;
            boundaries.sessionAgentStatePresent = session?.agentState != null;
        }
        return response;
    });
    const operations = createHostActionOperationRuntime({ machineId: f.machine.id,
        custodyBinding: { serverId: daemon.serverId, installationId: f.machine.installationId },
        resolveAccountId: async () => f.server.custodianAccountId });
    // The computer's own receiver: it asks the real Home whether an arriving requester may still use the computer.
    const operationReceiver = new RpcHandlerManager({ scopePrefix: f.machine.id, encryptionMode: 'plain', logger: () => {},
        authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: f.machine.id,
            resolveInstallationId: () => f.machine.installationId, resolveCustodianAccountId: async () => f.server.custodianAccountId,
            verifyMachineAdmission: async ({ context, method, signal }) => readMachineRpcAdmissionCurrent({ context, method,
                privateKey: f.machine.keys.secretKey, daemonToken: f.server.token, serverHttpBaseUrl: f.server.baseUrl,
                ...(signal ? { signal } : {}) }) }) });
    const filesystemEffectAdmission = createFilesystemEffectAdmission({ readAgentIsolation: () => ({ enabled: false,
        status: { kind: 'disabled' }, workspaceRoots: [] }), resolveHomeServerIdentityId: async () => f.server.homeId,
        resolveHostIdentity: async () => ({ custodianAccountId: f.server.custodianAccountId, machineId: f.machine.id,
            installationId: f.machine.installationId }) });
    registerSessionCreationTargetPreparationRpc({ rpcHandlerManager: operationReceiver,
        directoryPreflightAdmission: filesystemEffectAdmission });
    // An installed Agent CLI is the OS boundary: any program that starts will do.
    vi.stubEnv('HAPPIER_CLAUDE_PATH', process.execPath);
    cleanups.push(async () => { vi.unstubAllEnvs(); });
    registerCapabilitiesHandlers(operationReceiver, { filesystemEffectAdmission });
    registerDaemonContributionRegistryProjectionHandler(operationReceiver);
    registerActionOperationRpcHandlers(operationReceiver, operations.handlers);
    const spawnHandler = createMachineSessionSpawnRpcHandler({ serverId: daemon.serverId, handlers: {
        stopSession: async () => ({ status: 'stopped' }),
        // Native runner launch is the OS boundary. Commit its actual row through
        // the ordinary API with the selected requester's credentials.
        spawnSession: async options => {
            boundaries.nativeLaunches += 1;
            if (!executionCredentials) throw new Error('worker_requester_credentials_missing');
            const metadata = buildCommittedLaunchMetadata({ options, directory: f.directory, accountSettings: {} });
            const api = await ApiClient.create(executionCredentials);
            api.setLocalMachineId(f.machine.id);
            const created = await api.getOrCreateSession({ tag: options.sessionCreationTag ?? randomUUID(),
                metadata: createTestMetadata({ ...metadata, machineId: f.machine.id,
                    path: f.directory, permissionMode: 'default', runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} } }),
                state: null, originKind: 'run_step', originRunId: runId, workDepth: 1 });
            if (!created) throw new Error('native_session_row_unavailable');
            childId = created.id;
            // The native runner publishes presence before reporting its Session
            // open. Use its real Session client and acknowledged publisher claim.
            const runnerSession = await api.sessionSyncClient(created, {
                initialRegisteredSessionStateFieldMutations: [createInitialHostRuntimeActivityMutation({
                    sessionId: childId, agentRuntimeApplicability: 'supported',
                })],
                durableMutationDeliveryInitiallyActive: false,
            });
            cleanups.push(() => runnerSession.close());
            const publisherClaim = await runnerSession.claimCurrentSessionPublisherAuthorityForStartup();
            boundaries.publisherClaimStatus = publisherClaim.status;
            expect(publisherClaim).toEqual({ status: 'claimed' });
            await runnerSession.refreshSessionSnapshotFromServerRequired({ reason: 'startup-drain' });
            await runnerSession.activateDurableMutationDelivery();
            nativeSession = runnerSession;
            return { type: 'success', sessionId: childId, sessionCreationOutcome: {
                disposition: 'created', organizationPlacement: { folderId: null, tagIds: [] },
            } };
        },
    }, awaitAgentSessionOpen: async input => {
        const result = await awaitTrackedRunnerAgentSessionOpen({ ...input, subscribeChanges: () => () => {}, getTrackedSessions: () => [{
            pid: 101, trackingKey: legacyPidSessionTrackingKey(101), startedBy: 'daemon', happySessionId: childId,
            agentRuntimeDaemonServiceAuthorityFilePath: '/private/authority.json',
            agentRuntimeDaemonServiceSessionOpenAttestation: { request: { kind: 'create', sessionId: childId, cwd: f.directory }, providerSessionId: 'native' },
        }] });
        boundaries.trackedOpenStatus = result.status;
        return result;
    } });
    const machine = new ApiMachineClient(f.machine.token, { id: f.machine.id, encryptionMode: 'plain', metadata: {
        host: 'shared-machine', platform: process.platform, happyCliVersion: '0.0.0-test', homeDir: daemon.home,
        happyHomeDir: daemon.home, happyLibDir: daemon.home }, metadataVersion: 0, daemonState: null, daemonStateVersion: 0, dataEncryptionKey: 'plain' });
    cleanups.push(() => machine.shutdown());
    Reflect.set(machine, 'socket', createApiSessionSocketStub({ connected: true, emitWithAck: async (event, payload) => {
        if (event !== SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1) throw new Error(`unexpected_provider_event:${event}`);
        const request = SessionPendingEnqueueByMachineRequestV1Schema.parse(payload);
        if (request.content.t !== 'plain') throw new Error('unexpected_encrypted_input');
        const record = request.content.v;
        if (!record || typeof record !== 'object' || Array.isArray(record) || !('content' in record)
            || !record.content || typeof record.content !== 'object' || Array.isArray(record.content)
            || !('text' in record.content) || typeof record.content.text !== 'string') throw new Error('missing_provider_prompt');
        if (!nativeSession || !executionCredentials || !homeConnection) throw new Error('native_session_publisher_missing');
        // The real Home answers a later message.
        if (prompts.length > 0) return { v: 1, result: await homeConnection.enqueueSessionPendingByMachine(request) };
        prompts.push(record.content.text);
        if (!beforeStep) await withdraw();
        const meta = 'meta' in record && record.meta && typeof record.meta === 'object' && !Array.isArray(record.meta)
            ? Object.fromEntries(Object.entries(record.meta)) : undefined;
        // Native transcript observation retains the admitted Workflow metadata;
        // its external observation source does not replace input provenance.
        expect(await nativeSession.enqueueUserTextMessageCommitted(record.content.text, { localId: request.localId,
            ...(meta ? { meta } : {}), provenance: { kind: 'non_dependent', source: 'external' },
            admission: { signal: new AbortController().signal, requireDelivery: true },
        })).toMatchObject({ delivered: true });
        const original = await findTranscriptEncryptedMessageByLocalIdV2({ token: executionCredentials.token,
            serverUrl: f.server.baseUrl, sessionId: childId, localId: request.localId });
        expect(original).toMatchObject({ type: 'found' });
        if (original.type !== 'found') throw new Error('native_original_input_unavailable');
        expect(original.message.content).toMatchObject(request.content);
        expect(await readSessionMessageReply({ credentials: executionCredentials, sessionId: childId, localId: request.localId }))
            .toEqual({ v: 1, status: 'none' });
        const now = Date.now();
        const userSeq = original.message.seq;
        const assistantSeq = userSeq + 1;
        transcripts.push(original.message);
        transcripts.push({ id: 'assistant-message', seq: assistantSeq, localId: null, sidechainId: null, createdAt: now + 1, updatedAt: now + 1,
            content: { t: 'plain', v: { role: 'agent', content: { type: 'output', data: { type: 'assistant', message: {
                role: 'assistant', content: [{ type: 'text', text: 'SHARED_MACHINE_PRIVATE_RESULT' }], stop_reason: 'end_turn',
            } } } } } });
        turns.push({ turnId: 'provider-turn', status: 'completed', startedAt: now, updatedAt: now + 1, terminalAt: now + 1,
            transcriptAnchors: { startUserMessageSeq: userSeq, userMessageSeqs: [userSeq], finalAssistantMessageSeq: assistantSeq, endSeqInclusive: assistantSeq } });
        return SessionPendingEnqueueByMachineResponseV1Schema.parse({ v: 1, result: { status: 'accepted', localId: request.localId } });
    } }));
    const withdraw = async () => {
        // Even a start Home had already signed is refused once the access is gone.
        const nextStart = await f.prepareGuestStart();
        await f.server.revokeGuest(f.machine.id);
        await expect(nextStart()).rejects.toMatchObject({ code: 'target_unavailable', response: { status: 422 } });
    };
    const coordinateForRequester: NonNullable<Parameters<typeof startAutomationWorker>[0]['coordinateWorkflowRun']> = async (claim, requester) => {
        if (requester?.kind !== 'requester') throw new Error('worker_requester_custody_missing');
        const requesterTransport = createWorkflowRunMachineTransport({ runId, credentials: requester.credentials,
            requesterWorkAttributionV1: requester.attribution, machineAdmission: claim.machineAdmission,
            boundary: { serverId: daemon.serverId, serverHttpBaseUrl: f.server.baseUrl, happyHomeDir: daemon.home,
                getObservedServerIdentityId: () => f.server.homeId }, isCurrent: async () => true,
            transport: { machineId: f.machine.id, invoke: (method, input, options) => operationReceiver.invokeLocal(method, input, options) } });
        cleanups.push(() => requesterTransport.dispose());
        const savedSecretOperationContext = await requesterTransport.resolveSavedSecretOperationContext();
        if (!savedSecretOperationContext) throw new Error('guest_settings_unavailable');
        return await createProductionDaemonWorkflowRuntime({ credentials: requester.credentials,
            accountId: requester.attribution.accountId, serverId: daemon.serverId }).createCoordinatorForMachine({
            machineId: f.machine.id, serverIdentityId: f.server.homeId, savedSecretOperationContext,
            installationIdentity: { installationId: f.machine.installationId, privateKey: f.machine.keys.secretKey },
            requesterWorkAttributionV1: requester.attribution,
            machineActionDirectTargetTransport: requesterTransport.transport, runActionOperation: requesterTransport.runActionOperation,
            resolveActionRequesterContext: requesterTransport.resolveActionRequesterContext,
            sessionStartup: async input => {
                const prepared = await prepareWorkflowSessionRequester({ credentials: requester.credentials, attribution: requester.attribution,
                    savedSecretOperationContext,
                    machineAdmission: { actorAccountId: requester.attribution.accountId, custodianAccountId: f.server.custodianAccountId },
                    boundary: { serverId: daemon.serverId, serverHttpBaseUrl: f.server.baseUrl, happyHomeDir: daemon.home,
                        getObservedServerIdentityId: () => f.server.homeId }, verifyMachineAdmissionCurrent: async () => true });
                if (!prepared) throw new Error('workflow_session_requester_unavailable');
                const result = await runObservedWorkflowSessionStartup({ ...input, onObservation: async operation => {
                    boundaries.startupStates.push(operation.state);
                    if (operation.error?.errorCode) boundaries.startupErrorCodes.push(operation.error.errorCode);
                    await input.onObservation?.(operation);
                } }, {
                serverId: daemon.serverId, machineId: f.machine.id, observeExecution: operations.observeExecution,
                // The daemon reaches its own computer directly, as `startDaemon` hands it over.
                machineActionDirectTargetTransport: requesterTransport.transport, runActionOperation: requesterTransport.runActionOperation,
                readMachineMetadataSnapshot: () => machine.getMachineMetadataSnapshot(),
                sessionCreationInstallation: { installationId: f.machine.installationId, privateKey: encodeBase64(f.machine.keys.secretKey, 'base64url') },
                rpcContext: { requesterSessionBootstrap: prepared.admitted },
                transport: operation => ({ spawn: (request, options) => spawnHandler(request, { ...options,
                    localActionContext: operation, requesterSessionBootstrap: prepared.admitted }),
                    resolveSpawnSessionByNonce: async () => { throw new Error('unexpected_replacement_startup'); } }),
                observeOperation: (target, options) => requesterTransport.transport.invoke(ACTION_OPERATION_RPC_METHODS_V2.get,
                    { operationId: target.operationId, ...(options.waitForTerminal ? { waitForTerminal: true } : {}) },
                    options.signal ? { signal: options.signal } : undefined),
                cancelOperation: async target => requesterTransport.transport.invoke(ACTION_OPERATION_RPC_METHODS_V1.cancel,
                    { operationId: target.operationId }),
                cleanupOnFailure: prepared.cleanupOnFailure,
                });
                boundaries.startupCompleted = true;
                return result;
            },
            machineAdmissionTransport: (request, options) => machine.enqueueSessionPendingByMachine(request, options),
        })(claim);
    };
    type Outcome = Awaited<ReturnType<typeof coordinateForRequester>>;
    let complete!: (result: Outcome) => void;
    let fail!: (error: unknown) => void;
    const completion = new Promise<Outcome>((resolve, reject) => { complete = resolve; fail = reject; });
    await runWithServerHttpBaseUrl(f.server.baseUrl, async () => {
        // The guest's requests reach their Run's computer through the Home, on the computer's own connection.
        const connection = new ApiMachineClient(f.machine.token, { id: f.machine.id, encryptionMode: 'plain', metadata: null,
            metadataVersion: 0, daemonState: null, daemonStateVersion: 0, dataEncryptionKey: 'plain' });
        homeConnection = connection;
        cleanups.push(() => connection.shutdown());
        Reflect.set(connection, 'rpcHandlerManager', operationReceiver);
        // Connecting clears what the Home knows of this computer; the fixture announces it below, not this partial daemon.
        Reflect.set(connection, 'resolveCurrentMachineOperationProtocolCapabilitiesForPublication', async () => null);
        const online = new Promise<void>(resolve => { connection.onConnectionStateChange(state => { if (state.phase === 'online') resolve(); }); });
        connection.connect();
        await online;
        const worker = startAutomationWorker({ token: f.server.token, credentials: { token: f.server.token, encryption: null },
            machineId: f.machine.id, requesterHomeServerIdentityId: f.server.homeId,
            requesterWorkAttributionV1: { serverId: daemon.serverId, accountId: f.server.accountId,
                machineId: f.machine.id, installationId: f.machine.installationId },
            env: { ...process.env, HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1' },
            coordinateWorkflowRun: async (claim, requester) => {
                try {
                    if (requester?.kind !== 'requester') throw new Error('worker_requester_custody_missing');
                    expect(requester.attribution.accountId).toBe(f.server.guest.accountId);
                    expect(requester.credentials.token === f.credentials.token).toBe(true);
                    executionCredentials = requester.credentials;
                    await assertSiblingCannotInitialize(claim);
                    await f.server.announceMessageDelivery(f.machine.id);
                    if (beforeStep) await withdraw();
                    const result = await coordinateForRequester(claim, requester);
                    if ('reason' in result) boundaries.outcomeReason = result.reason ?? null;
                    complete(result);
                    return result;
                } catch (error) { fail(error); throw error; }
        } });
        cleanups.push(async () => worker.stop());
        void worker.resume();
        expect(await completion).toMatchObject(beforeStep ? { state: 'failed', reason: 'machine_access_withdrawn' }
            : sameSession ? { state: 'interrupted', reason: 'machine_access_withdrawn' }
            : { state: 'succeeded', finalOutput: 'SHARED_MACHINE_PRIVATE_RESULT',
                finalResult: { kind: 'happier.workflow-final-result.v1', result: { kind: 'text', value: 'SHARED_MACHINE_PRIVATE_RESULT' } } });
        worker.stop();
    });
    if (beforeStep) {
        // A new Session is where the withdrawal takes effect, and the guest reads that on the Run.
        const ended = await f.server.readEffects();
        expect(ended.sessions).toEqual([]);
        expect(ended.runs).toEqual([expect.objectContaining({ id: runId, state: 'failed', errorCode: 'machine_access_withdrawn' })]);
        return;
    }
    expect(prompts).toEqual([expect.stringContaining('SHARED_MACHINE_PRIVATE_PROMPT')]);
    if (sameSession) {
        const ended = await f.server.readEffects();
        expect(ended.sessions).toEqual([{ id: childId, accountId: f.server.guest.accountId }]);
        // The Run keeps what step 1 did, as after every refused message.
        expect(ended.runs).toEqual([expect.objectContaining({ id: runId, state: 'interrupted', errorCode: 'machine_access_withdrawn' })]);
        return;
    }
    const stored = await f.storage.execute({ operation: 'get', runId });
    expect(stored).toMatchObject({ run: { state: 'succeeded' } });
    expect(JSON.stringify(stored)).toContain('SHARED_MACHINE_PRIVATE_RESULT');
    const effects = await f.server.readEffects();
    expect(effects.sessions).toEqual([{ id: childId, accountId: f.server.guest.accountId }]);
    expect(effects.runs).toEqual([expect.objectContaining({ id: runId, accountId: f.server.guest.accountId, state: 'succeeded' })]);
    expect(effects.keyRecipients.every(row => row.recipientAccountId === f.server.guest.accountId)).toBe(true);
    for (const token of [f.server.token, f.server.foreign.token]) {
        await expect(axios.get(`${f.server.baseUrl}/v2/sessions/${childId}`, { headers: { Authorization: `Bearer ${token}` } }))
            .rejects.toMatchObject({ response: { status: 404 } });
    }
});

it.each([['Can steer', 'edit'], ['Can view', 'view']] as const)(
    'sends a message from a scheduled Run and from "Run now" as a guest with %s may', async (_access, level) => {
    const f = await fixture();
    const { home, serverId } = await prepareDaemonHome(f);
    const attribution = { serverId, accountId: f.server.guest.accountId,
        machineId: f.machine.id, installationId: f.machine.installationId };
    const sessionId = await f.server.shareSession(f.machine.id, level);
    const definition = { version: 1, inputs: [], defaults: f.definition.defaults, blocks: [{ kind: 'action', id: 'send',
        actionId: 'session.message.send', input: { sessionId: { kind: 'literal', value: sessionId },
            message: { kind: 'literal', value: 'From the guest Workflow' } } }] } satisfies WorkflowDefinitionV1;
    const actions = createCliWorkflowTriggerActions({ credentials: f.credentials, serverHttpBaseUrl: f.server.baseUrl,
        resolveWorkflow: async () => ({ definition }),
        workflowRequesterCustody: {
            retain: async ({ scopeId, automationId }) => {
                await retainWorkflowRequesterCredentials({ happyHomeDir: home, scopeId, ...(automationId ? { automationId } : {}),
                    credentials: f.credentials, attribution, homeServerIdentityId: f.server.homeId });
            },
            retire: async () => {},
        } });
    // The sign-in a save brings to somebody else's computer. The schedule starts nothing there without it.
    await f.server.guest.signInFor(f.machine.id);
    // A few seconds ahead: the Home gives out a Run only once it is due.
    const dueAt = Date.now() + 5_000;
    const saved = await actions.add({ target: { kind: 'inline', definition },
        project: { machineId: f.machine.id, directory: f.directory }, trigger: { kind: 'schedule', enabled: true,
            schedule: { kind: 'once', scheduledAt: dueAt } } });
    const scheduleWorkerPath = '../../../../apps/server/sources/app/automations/automationScheduleWorker';
    const scheduler = await import(scheduleWorkerPath) as { runAutomationScheduleWorkerPass(input: { now: Date }): Promise<{ progressed: boolean }> };
    await runWithServerHttpBaseUrl(f.server.baseUrl, async () => {
        // The computer is signed in as its owner. Only its daemon composition is assembled here; Home, the connection,
        // the claim, the kept guest sign-in, the coordinator and the message Action are the real ones.
        const machine = new ApiMachineClient(f.machine.token, { id: f.machine.id, encryptionMode: 'plain', metadata: null,
            metadataVersion: 0, daemonState: null, daemonStateVersion: 0, dataEncryptionKey: 'plain' });
        cleanups.push(() => machine.shutdown());
        const online = new Promise<void>(resolve => { machine.onConnectionStateChange(state => { if (state.phase === 'online') resolve(); }); });
        const receiver = new RpcHandlerManager({ scopePrefix: f.machine.id, encryptionMode: 'plain', logger: () => {} });
        const worker = startAutomationWorker({ token: f.server.token, credentials: { token: f.server.token, encryption: null },
            machineId: f.machine.id, requesterHomeServerIdentityId: f.server.homeId,
            requesterWorkAttributionV1: { ...attribution, accountId: f.server.accountId },
            env: { ...process.env, HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1' },
            coordinateWorkflowRun: async (claim, requester) => {
                if (requester?.kind !== 'requester') throw new Error('worker_requester_custody_missing');
                const transport = createWorkflowRunMachineTransport({ runId: claim.runId, credentials: requester.credentials,
                    requesterWorkAttributionV1: requester.attribution, machineAdmission: claim.machineAdmission,
                    boundary: { serverId, serverHttpBaseUrl: f.server.baseUrl, happyHomeDir: home,
                        getObservedServerIdentityId: () => f.server.homeId }, isCurrent: async () => true,
                    transport: { machineId: f.machine.id, invoke: (method, input, options) => receiver.invokeLocal(method, input, options) } });
                try {
                    await f.server.announceMessageDelivery(f.machine.id);
                    const savedSecretOperationContext = await transport.resolveSavedSecretOperationContext();
                    if (!savedSecretOperationContext) throw new Error('guest_settings_unavailable');
                    return await createProductionDaemonWorkflowRuntime({ credentials: requester.credentials,
                        accountId: requester.attribution.accountId, serverId }).createCoordinatorForMachine({
                        machineId: f.machine.id, serverIdentityId: f.server.homeId, savedSecretOperationContext,
                        installationIdentity: { installationId: f.machine.installationId, privateKey: f.machine.keys.secretKey },
                        requesterWorkAttributionV1: requester.attribution,
                        machineAdmissionTransport: (request, options) => machine.enqueueSessionPendingByMachine(request, options),
                        machineActionDirectTargetTransport: transport.transport, runActionOperation: transport.runActionOperation,
                        resolveActionRequesterContext: transport.resolveActionRequesterContext })(claim);
                } finally { await transport.dispose(); }
            } });
        cleanups.push(async () => worker.stop());
        void worker.resume();
        machine.onUpdate(update => {
            if (update.body.t !== 'automation-run-updated') return false;
            worker.handleServerUpdate(update);
            return true;
        });
        machine.connect();
        await online;
        const seen = new Set<string>();
        for (const [road, fire] of [
            ['schedule', async () => {
                await new Promise(resolve => setTimeout(resolve, Math.max(0, dueAt - Date.now()) + 1));
                expect(await scheduler.runAutomationScheduleWorkerPass({ now: new Date() })).toMatchObject({ progressed: true });
            }],
            ['Run now', () => actions.runNow({ automationId: saved.set.automationId })],
        ] as const) {
            const before = await f.server.countSessionMessages(sessionId);
            await fire();
            const fired = async () => (await f.server.readEffects()).runs.filter(run => !seen.has(run.id));
            await expect.poll(async () => (await fired()).map(run => ['succeeded', 'failed', 'interrupted'].includes(run.state)),
                { timeout: 20_000 }).toEqual([true]);
            const [run] = await fired();
            seen.add(run!.id);
            // The refusal is what the guest reads on their Run: ask the Session's owner for "Can steer".
            expect.soft({ road, accountId: run!.accountId, state: run!.state, reason: run!.errorCode,
                messages: await f.server.countSessionMessages(sessionId) - before }).toEqual({ road, accountId: f.server.guest.accountId,
                ...(level === 'edit' ? { state: 'succeeded', reason: null, messages: 1 }
                    : { state: 'interrupted', reason: 'session_access_forbidden', messages: 0 }) });
        }
    });
});
