import { installationRecipientAnswerFixture, installationXWingFixture } from '../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { createOtherComputerSignInTokenForTests } from '@/dev/testkit/fixtures/otherComputerSignIn';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import {
    API_TOKEN_FULL_GRANT_V1} from '@happier-dev/protocol/auth/apiTokenGrant';
import { ApprovalRequestSchema, type ApprovalRequest,
} from '@happier-dev/protocol/approvals/approvalRequestV1';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent} from '@happier-dev/protocol/storage/artifactStoredContent';
import { DEFAULT_SESSION_CAPABILITIES} from '@happier-dev/protocol/features/payload/capabilities/sessionCapabilities';
import {
    MACHINE_PLAIN_DATA_KEY_MARKER} from '@happier-dev/protocol/machines/machineStoredContent';
import { buildApprovalRequestArtifactHeaderV1} from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import {
    type AccountApiTokenSummaryV1} from '@happier-dev/protocol/auth/accountApiTokens';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1 } from '@happier-dev/protocol/account/encryptionMode';
import { ApprovalRequestV2Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { PENDING_INPUT_PROTOCOL_VERSION_V4 } from '@happier-dev/protocol/clientCompatibility/primitives';
import { SOCKET_RPC_EVENTS, type SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import tweetnacl from 'tweetnacl';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { computeExternalActionRequestEnvelopeDigestV1, signExternalActionApprovalInputV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import type { ExternalActionExecutionAuthorizationV1, ExternalActionRequestEnvelopeV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { answerDiscussionThreadForTests, createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { TestWebCryptoWorker } from '@/dev/testkit/harness/webCryptoWorkerBoundary';
import { ArtifactActionOutputSchemasV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { deriveDocCommentDiscussionCreationLocalIdV1, DocEditAcceptTransportInputV1Schema,
    DOC_EDIT_PROPOSAL_HTTP_PATHS_V1 } from '@happier-dev/protocol/artifacts/artifactCollaborationActionsV1';
import { decodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { DiscussionDocEditProposalContentV1Schema } from '@happier-dev/protocol/discussions/content';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { installLocalStorageMock, installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { projectPrivateLabelForRecipientV1, sealPrivateLabelV1 } from '@happier-dev/protocol/crypto/privateLabelV1';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';

vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock().module);
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());

vi.mock('socket.io-client', async (importOriginal) => (
    await import('@/dev/testkit/harness/serverAccountConnectionHarness')
).createSocketIoClientBoundary(importOriginal));
import { getActionSpec, type ActionExecutorContext } from '@happier-dev/protocol/actions';
import { ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionExecutionAuthorizationV1Schema,
    ExternalActionRequestEnvelopeV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { openExternalActionRequesterAccountContextV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { createPluginInstallationReviewFixture } from '@happier-dev/protocol/testing/pluginInstallationReviewFixture';
import { buildWidgetSurfaceArtifactIdV1 } from '@happier-dev/protocol/widgets/widgetSurfaceArtifactV1';
import { TargetActionApprovalRequestV1Schema } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { buildTargetActionApprovalArtifactHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';

// Only HTTP, device credentials and Socket.IO network acknowledgements are replaced.
// Home/Account policy, Sync, scoped RPC, the Artifact codec and versioned CAS remain real.
const persistedStorage = installLocalStorageMock();
persistedStorage.store.set('demo-profile', 'Northstar');
persistedStorage.store.set('demo-tab', 'checkout');
afterAll(persistedStorage.restore);
vi.stubEnv('EXPO_PUBLIC_HAPPIER_DEMO_BUILD', '0');
try {
    await import('@/boot/installDemoStorageAtEntry');
    expect(globalThis.localStorage.getItem('demo-profile')).toBe('Northstar');
} finally {
    vi.unstubAllEnvs();
}
const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
const { Modal } = await import('@/modal');
const outgoing: SocketRpcRequestPayload[] = [];
const rpcUsedRestoredCredential: boolean[] = [];
let rpcResult: unknown = { ok: true };
let rpcAcknowledgement: unknown;
let rpcResponder: ((payload: SocketRpcRequestPayload) => unknown | Promise<unknown>) | null = null;
let decisionReceiver: ((input: unknown) => Promise<unknown>) | null = null;
installDisconnectedServerSocketBoundary((socket) => {
    configureConnectedServerSocketBoundary(socket);
    vi.spyOn(socket, 'timeout').mockReturnValue(socket);
    socket.emitWithAck = vi.fn<typeof socket.emitWithAck>(async (event, payload: SocketRpcRequestPayload) => {
        // Sync also acknowledges subscriptions; only RPC envelopes are Action effects.
        if (event === SOCKET_RPC_EVENTS.CALL) {
            outgoing.push(payload);
            const auth = socket.auth;
            rpcUsedRestoredCredential.push(typeof auth === 'object' && auth.token === connection.credentials.token);
        }
        if (event === SOCKET_RPC_EVENTS.CALL && rpcAcknowledgement instanceof Error) throw rpcAcknowledgement;
        if (event === SOCKET_RPC_EVENTS.CALL && rpcAcknowledgement !== undefined) return rpcAcknowledgement;
        return { ok: true, result: decisionReceiver && payload.method.endsWith(':' + RPC_METHODS.APPROVAL_REQUEST_DECIDE)
            ? await decisionReceiver(payload.params) : event === SOCKET_RPC_EVENTS.CALL && rpcResponder ? await rpcResponder(payload) : rpcResult };
    });
});
const apiTokenLabel = sealPrivateLabelV1({ mode: 'plain', binding: { entity: 'account_api_token', field: 'label',
    id: 'dd03e74b-4aae-4a0a-81ee-1c23ddc4525d' }, value: 'CI deploy' });
const apiTokenSummary = {
    tokenId: 'dd03e74b-4aae-4a0a-81ee-1c23ddc4525d', label: projectPrivateLabelForRecipientV1({
        stored: apiTokenLabel, recipientAccountId: 'account-ada' }), displayPrefix: 'hap_v1_dd03e74b',
    createdAt: '2026-08-22T12:00:00.000Z', lastUsedAt: null, expiresAt: '2026-11-20T12:00:00.000Z',
    hasEncryptionAccess: false, hasUnattendedTeamAccess: false, grant: API_TOKEN_FULL_GRANT_V1,
    parentTokenId: null, activeChildCount: 0, embedConfig: null,
} satisfies AccountApiTokenSummaryV1;
const token = 'hap_v1_' + apiTokenSummary.tokenId + '_' + 'A'.repeat(43);
type Executor = ReturnType<typeof import('./defaultActionExecutor').createDefaultActionExecutor>;
type StoreState = ReturnType<ReturnType<typeof import('@/sync/domains/state/storage').getStorage>['getState']>;
let initialState: StoreState;
let executor: Executor;
let homeId: string;
let webLocks: ReturnType<typeof installWebLockManagerMock>;
let connection: Awaited<ReturnType<typeof restoreServerAccountForTest>>;
const context = () => ({ surface: 'ui' as const, serverId: homeId });
const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(29));
const retainedInvocations: { abort: AbortController; settled: Promise<unknown> }[] = [];

async function connectPermissionTransport(): Promise<void> {
    const { apiSocket } = await import('@/sync/api/session/apiSocket');
    await new Promise<void>((resolve) => {
        const unsubscribe = apiSocket.onStatusChange(status => {
            if (status === 'connected') {
                queueMicrotask(() => { unsubscribe(); resolve(); });
            }
        });
    });
}

function publishSessionResponseMachine(): void {
    const machine = createPlainMachineRowFixture({ id: 'machine-1', accountId: 'account-a' });
    homes.answer(homeId, `/v1/machines/${machine.id}`, { body: { machine } });
}

async function invitationApproval(actionId: 'teams.invitations.create' | 'teams.invitations.reissue' | 'account.name.set' | 'ui.voice_global.get' | 'memory.remember', signed = true, publicProposal = false,
    carrierActionId?: ExternalActionExecutionAuthorizationV1['binding']['actionId'], reviewedInput?: ExternalActionRequestEnvelopeV1['input']) {
    const input: ExternalActionRequestEnvelopeV1['input'] = reviewedInput ?? (actionId === 'ui.voice_global.get' ? {} : actionId === 'account.name.set' ? { name: 'Captain' } : actionId === 'teams.invitations.create'
        ? { v: 1, teamId: 'team-a', role: 'member', historyAccess: 'from_membership', recipientEmail: null, requestKey: 'create-request' }
        : { v: 1, teamId: 'team-a', invitationId: 'old-invitation', recipientEmail: null, requestKey: 'reissue-request' });
    const caller = { kind: 'session' as const, sessionId: 's1', starterDepth: 0, turnDepth: 0 };
    const target = { kind: 'machine' as const, machineId: 'machine-exact' };
    const requestId = `proposal-${actionId}`;
    const proposalInput = { actionId, actionArgs: input, summary: 'Set my name', createdBy: { surface: 'agent' } };
    const authorization: ExternalActionExecutionAuthorizationV1 = {
        v: 1, token: 'signed-proposal-fixture', installationRecipient: installationRecipientAnswerFixture(installation, 'installation-1'), binding: {
            serverIdentityId: 'srv_approval_home', accountId: 'account-a',
            authentication: { kind: 'account', tokenEpoch: 0 },
            machineId: target.machineId, custodianAccountId: 'account-a', installationId: 'installation-1',
            actionId: carrierActionId ?? (publicProposal ? 'approval.request.create' : actionId), requestId, target,
            requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1({ v: 1, requestId, target,
                input: publicProposal ? proposalInput : input }),
            sessionActionOrigin: { v: 1, caller, sourceTurnId: 'turn-1', callerPermissionMode: null, requestId },
            sessionActionSource: { machineId: target.machineId, installationId: 'installation-1' },
        },
    };
    const { createPlainMachineRowFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const machineRow = { ...createPlainMachineRowFixture({ id: target.machineId, accountId: 'account-a' }),
        installationId: 'installation-1', installationPublicKey: encodeBase64(installation.publicKey, 'base64'),
        revokedAt: null, replacedByMachineId: null, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER };
    homes.answer(homeId, '/v1/machines', { body: [machineRow] });
    // The original Account Machine is read by id (a532f4a1e0): it is the same Home row, installation identity included.
    homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine: { ...machineRow, kind: 'persistent' } } });
    if (!signed) {
        // Retained host-CLI approvals remain replayable; current CLI admission
        // does not grant automation permission to create a fresh invitation proposal.
        const artifactId = `retained-${requestId}`;
        await seedApproval(artifactId, ApprovalRequestSchema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'cli' }, requestedSurface: 'cli',
            approval: { flow: 'deferred', result: 'required' },
            executionOriginV1: {
                v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                serverId: 'creator-cli-profile', serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                machineId: target.machineId, actionId, requestId,
            },
            actionId, actionArgs: input, summary: 'Retained Account proposal',
        }));
        return { artifactId, input, proposed: { ok: true, result: { kind: 'approval_request_created', artifactId } } };
    }
    const proposed = await executor.execute(publicProposal ? 'approval.request.create' : actionId,
        publicProposal ? proposalInput : input, {
        surface: 'agent', authority: 'account_automation', serverId: homeId,
        actionCaller: caller, actionRequestId: requestId,
            ...(!publicProposal ? { defaultSessionId: 's1' } : {}), defaultSessionMachineId: target.machineId, callerPermissionMode: null,
            sessionInputSource: { sourceSessionId: 's1', sourceTurnId: 'turn-1', via: 'action' as const },
            externalActionTarget: target, externalActionExecutionAuthorization: authorization,
            signExternalActionApprovalInput: (args: Parameters<NonNullable<import('@happier-dev/protocol/actions/executor/types').ActionExecutorContext['signExternalActionApprovalInput']>>[0]) =>
                signExternalActionApprovalInputV1({ authorizationToken: args.authorization.token,
                    actionId: args.actionId, input: args.input, target: args.target, privateKey: installation.secretKey }),
    });
    expect(proposed, proposed.ok ? undefined : proposed.errorCode).toMatchObject({ ok: true,
        result: publicProposal ? { artifactId: expect.any(String) } : { kind: 'approval_request_created' } });
    if (!proposed.ok || !proposed.result || typeof proposed.result !== 'object'
        || !('artifactId' in proposed.result) || typeof proposed.result.artifactId !== 'string') throw new Error('expected_approval');
    return { artifactId: proposed.result.artifactId, input, proposed };
}

function approvalRequest(actionId: 'session.title.set' | 'session.stop' = 'session.title.set'): ApprovalRequest {
    return ApprovalRequestSchema.parse({
        v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
        createdBy: { surface: 'mcp', sessionId: 's1' }, requestedSurface: 'mcp',
        executionOriginV1: {
            v: 1, authority: 'account_automation', surface: 'mcp', caller: { kind: 'host' },
            serverId: homeId, sessionId: 's1', target: { kind: 'session', sessionId: 's1' },
            actionId, requestId: 'request-' + actionId,
        },
        actionId, actionArgs: actionId === 'session.stop' ? { sessionId: 's1' } : { sessionId: 's1', title: 'Renamed from approval' },
        summary: actionId === 'session.stop' ? 'Stop session' : 'Set session title',
    });
}
async function seedApproval(id: string, request: ApprovalRequest): Promise<void> {
    const response = await homes.artifacts(homeId).handle('/v1/artifacts', {
        method: 'POST', body: JSON.stringify({
            id, header: encodePlainArtifactStoredContent(buildApprovalRequestArtifactHeaderV1(request)),
            body: encodePlainArtifactStoredContent({ body: JSON.stringify(request) }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
        }),
    });
    expect(response?.ok).toBe(true);
}
function answerApprovalResultDelivery(artifactId: string): void {
    homes.answer(homeId, '/v2/sessions/s1/pending', { select: input => {
        expect(input).toMatchObject({ localId: `approval-result:${artifactId}`, requestedAction: { v: 1, kind: 'enqueue' } });
        return { body: { requestedAction: { v: 1, kind: 'enqueue' }, pending: { localId: `approval-result:${artifactId}` } } };
    } });
}
function liveCliConfidentialApproval() {
    return ApprovalRequestV2Schema.parse({
        v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
        createdBy: { surface: 'cli' }, requestedSurface: 'cli', approval: { flow: 'blocking', result: 'required' },
        executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
            serverId: 'cli-only-profile', serverIdentityId: 'srv_approval_home', accountId: 'account-a',
            actionId: 'secrets.create', requestId: 'cli-private-request' },
        actionId: 'secrets.create', actionArgs: { name: 'Reviewed credential', kind: 'token' }, summary: 'Create credential',
    });
}
function persistedApproval(id: string): ApprovalRequest {
    return ApprovalRequestSchema.parse(JSON.parse(homes.artifacts(homeId).readPlainBody(id) ?? 'null'));
}
async function setVoiceApprovalDelegation(enabled: boolean): Promise<void> {
    const { storage } = await import('@/sync/domains/state/storage');
    const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
    const { settingsParse } = await import('@/sync/domains/settings/settings');
    const current = storage.getState().settings;
    const settings = settingsParse({ ...current, ...normalizeVoiceSettingsLocalDelta({
        voice: { ...current.voice, canApproveRequests: enabled },
    }, current) });
    storage.setState({ settings });
    homes.answer(homeId, '/v2/account/settings', { body: { content: { t: 'plain', v: settings }, version: 1 } });
    expect(storage.getState().settings.voice.canApproveRequests).toBe(enabled);
}
function expectReusableApproval(id: string): void {
    expect(persistedApproval(id)).toMatchObject({
        status: 'approved', decision: { kind: 'approve' },
    });
    expect(persistedApproval(id).execution).toBeUndefined();
    expect(outgoing).toEqual([]);
    // Tuple mutations PATCH the Session row; metadata-upgrades is a legitimate
    // background GET. Legacy Socket metadata writes are covered by outgoing.
    expect(homes.requests.filter(({ path, input }) => path === '/v2/sessions/s1' && input !== null)).toEqual([]);
}

// Load the real owners after boundary installation, outside timed per-test hooks.
await import('@/sync/syncEngine');
await import('./defaultActionExecutor');

describe('createDefaultActionExecutor approvals', () => {
    it.each(['approve', 'approve_then_close', 'reject', 'cancel', 'stop', 'dismiss'] as const)('presents the Voice carrier native confirmation and settles %s', async outcome => {
        const { executeWithInPlaceApprovalReview } = await import('@/components/approvals/executeWithInPlaceApprovalReview');
        const { executeSessionSpawnNewAction } = await import('./sessionSpawnNewAction');
        const { SessionCreationKeyV1Schema } = await import('@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1');
        const { bindMachineAccessActionHttpRequestV1 } = await import('@happier-dev/protocol/actions');
        const { createDeferred } = await import('@/dev/testkit');
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
        const { ActionExecuteFailureSchema } = await import('@happier-dev/protocol/actions/actionExecutionResult');
        const { HomeSessionDefaultsProjectionV1Schema } = await import('@happier-dev/protocol/home/governance/projection');
        const { ActionAutomationIndexV1Schema, AUTOMATION_ACTION_INDEX_HTTP_PATH_V1, createActionAutomationPortV1 } = await import('@happier-dev/protocol/actions/executor/actionAutomationAdmission');
        const executionTarget = { serverId: 'srv_approval_home', machineId: 'machine-exact' };
        const input = { creationKey: SessionCreationKeyV1Schema.parse('voice-pending-approval'),
            executionTarget, sessionPlacement: { kind: 'machine' as const, target: executionTarget },
            directory: { kind: 'path' as const, path: '/voice-root' },
            agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } };
        const receipt = { type: 'success', disposition: 'created', sessionId: 'voice-carrier',
            executionTarget: input.executionTarget, organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'notRequested' } };
        const spawnAcknowledgement = createDeferred<typeof receipt>();
        const spawning = createDeferred<void>();
        const spawn = vi.fn(async () => {
            spawning.resolve();
            return outcome === 'approve_then_close' ? spawnAcknowledgement.promise : receipt;
        });
        const actionAutomationIndex = ActionAutomationIndexV1Schema.parse({ v: 1, rows: [] });
        const receivingExecutor = createActionExecutor({
            actionAutomations: createActionAutomationPortV1({
                accountId: 'account-a',
                seed: async () => actionAutomationIndex,
                settle: async () => {},
            }),
            sessionSpawnNewDirectoryApprovalPreflight: async ({ input: admitted }) => ({ type: 'approval_required',
                approval: { v: 1, executionTarget: admitted.executionTarget, directory: input.directory.path } }),
            sessionSpawnNew: spawn,
        });
        const { machine } = await answerExternalActionAccountForHome(homes, homeId, {
            actionId: 'session.spawn_new', machineId: input.executionTarget.machineId, tokenEpoch: 0,
            execute: async (received, { invocation, authorization, target, signal }) => {
                const result = await receivingExecutor.execute('session.spawn_new', received, {
                    surface: invocation.surface, authority: invocation.authority, actionCaller: invocation.caller,
                    presentUserConfirmation: invocation.presentUserConfirmation, ...(signal ? { signal } : {}),
                    actionRequestId: authorization.binding.requestId,
                    runtimeAccountId: authorization.binding.accountId,
                    serverId: homeId,
                    serverIdentityId: authorization.binding.serverIdentityId,
                    externalActionTarget: target,
                    externalActionExecutionAuthorization: authorization,
                    sessionCreationDefaults: invocation.sessionCreationDefaults,
                });
                return result.ok ? result.result : result;
            },
            failure: value => {
                const parsed = ActionExecuteFailureSchema.safeParse(value);
                return parsed.success ? parsed.data : null;
            },
        });
        homes.answer(homeId, 'POST /v1/home/governance/get', { body: HomeSessionDefaultsProjectionV1Schema.parse({ homeDefaults: null }) });
        homes.answer(homeId, `GET ${AUTOMATION_ACTION_INDEX_HTTP_PATH_V1}`, { body: actionAutomationIndex });
        homes.answer(homeId, '/v1/machines', { body: [machine] });
        const access = bindMachineAccessActionHttpRequestV1('machines.access.grants.list', { serverId: homeId, machineId: machine.id });
        homes.answer(homeId, access.path, { body: { machineId: machine.id, custodian: machine.access!.custodian,
            access: machine.access, canManage: true, grants: [], ownDirectGrant: false, ownAccessSources: [] } });
        const cancellation = new AbortController();
        const { Modal: nativeModal } = await import('@/modal/ModalManager');
        const shown = createDeferred<string>();
        // Delegate the canonical testkit's presentation boundary to the real
        // Modal owner; only its mounted host is replaced for this journey.
        vi.mocked(Modal.confirm).mockImplementation(nativeModal.confirm);
        const unregister = nativeModal.registerProvider({
            showModal: config => { shown.resolve(config.type); return 'voice-confirmation'; },
            hideModal: () => {}, hideAllModals: () => {}, updateCustomModalProps: () => {},
        });
        const originalArtifacts = homes.artifacts(homeId).list().map(row => row.id);
        const dismissed = vi.fn();
        const pending = executeWithInPlaceApprovalReview({ actionId: 'session.spawn_new', signal: cancellation.signal,
            onDismissed: dismissed, execute: (retained, signal) => executeSessionSpawnNewAction(input,
                { ...context(), authority: 'present_user', actionCaller: { kind: 'host' },
                    actionRequestId: 'voice-pending-approval', signal }, retained) });
        retainedInvocations.push({ abort: cancellation, settled: pending.catch(() => null) });
        try {
            expect(await Promise.race([shown.promise, pending.then(result => {
                const errorCode = result.ok
                    ? result.result.type === 'error' ? result.result.code : result.result.type
                    : result.errorCode;
                throw new Error(`Carrier settled before presenting native confirmation (${errorCode})`);
            })])).toBe('confirm');
            // 02102e614e separates a person's product confirmation from agent approvals.
            expect(homes.artifacts(homeId).list().map(row => row.id)).toEqual(originalArtifacts);
            expect(spawn).not.toHaveBeenCalled();
            if (outcome === 'approve' || outcome === 'approve_then_close') {
                nativeModal.resolveConfirm('voice-confirmation', true);
                if (outcome === 'approve_then_close') {
                    await Promise.race([spawning.promise, pending.then(result => {
                        throw new Error(`Carrier settled before the approved spawn (${JSON.stringify(result)})`);
                    })]);
                    nativeModal.resolveConfirm('voice-confirmation', false);
                    expect(dismissed).not.toHaveBeenCalled();
                    spawnAcknowledgement.resolve(receipt);
                }
                const settled = await pending;
                expect(settled, JSON.stringify(settled)).toMatchObject({ ok: true, result: { type: 'success', sessionId: 'voice-carrier' } });
                expect(spawn).toHaveBeenCalledOnce();
            } else if (outcome === 'stop') {
                cancellation.abort();
                await expect(pending).resolves.toMatchObject({ ok: false, errorCode: 'cancelled' });
                expect(dismissed).not.toHaveBeenCalled();
                expect(spawn).not.toHaveBeenCalled();
            } else {
                const refused = pending.then(result => {
                    // The runtime must stop before its spawn adapter observes the refusal.
                    expect(dismissed).toHaveBeenCalledOnce();
                    return result;
                });
                nativeModal.resolveConfirm('voice-confirmation', false);
                expect(await refused).toMatchObject({ ok: false, errorCode: 'approval_canceled' });
                expect(spawn).not.toHaveBeenCalled();
            }
            expect(homes.artifacts(homeId).list().map(row => row.id)).toEqual(originalArtifacts);
        } finally {
            spawnAcknowledgement.resolve(receipt);
            cancellation.abort();
            nativeModal.resolveConfirm('voice-confirmation', false);
            unregister();
        }
    });

    it('executes a stored Account approval in the approving app regardless of plugin origin', async () => {
        const artifactId = 'plugin-account-placement';
        await seedApproval(artifactId, ApprovalRequestSchema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'system', pluginId: 'acme.reviewer', contributionLocalId: 'review' },
            requestedSurface: 'plugin', approval: { flow: 'deferred', result: 'required' },
            executionOriginV1: {
                v: 1, authority: 'account_automation', surface: 'plugin',
                caller: { kind: 'plugin', pluginId: 'acme.reviewer', contributionLocalId: 'review',
                    sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-1', installSource: 'archive' } },
                serverId: homeId, serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                machineId: 'machine-exact', actionId: 'account.name.set', requestId: 'plugin-account-request',
            },
            actionId: 'account.name.set', actionArgs: { name: 'Captain' }, summary: 'Set my name',
        }));
        homes.answer(homeId, '/v1/account/profile', { body: { name: 'Captain', firstName: 'Captain', lastName: null, timestamp: 10 } });
        const result = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        expect(result).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
        expect(persistedApproval(artifactId).status).toBe('executed');
        expect(homes.requestsFor('/v1/account/profile').filter(request => request.input !== null)).toHaveLength(1);
        expect(outgoing).toEqual([]);
    });

    it.each(['open', 'approved'] as const)('runs an Account Action once when two Apps approve its %s request at the same instant', async status => {
        const artifactId = `same-instant-${status}`;
        const { v: _v, ...request } = ApprovalRequestV2Schema.parse(approvalRequest());
        await seedApproval(artifactId, ApprovalRequestSchema.parse({ v: 2, ...request, status,
            ...(status === 'approved' ? { decision: { kind: 'approve', decidedAtMs: 1 } } : {}),
            approval: { flow: 'deferred', result: 'required' },
            executionOriginV1: { ...request.executionOriginV1, accountId: 'account-a', serverIdentityId: 'srv_approval_home', target: undefined,
                actionId: 'account.name.set', requestId: artifactId },
            actionId: 'account.name.set', actionArgs: { name: 'Captain' }, summary: 'Set my name' }));
        let finish!: () => void;
        const running = new Promise<void>(resolve => { finish = resolve; });
        homes.answer(homeId, '/v1/account/profile', { respondAfter: running,
            body: { name: 'Captain', firstName: 'Captain', lastName: null, timestamp: 10 } });
        const { createDefaultActionExecutor } = await import('./defaultActionExecutor');
        const otherApp = createDefaultActionExecutor({ resolveServerIdForSessionId: () => homeId });
        // Even the same millisecond must not make one App take the other's start for its own.
        const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
        onTestFinished(() => { clock.mockRestore(); });
        const presses = [executor, otherApp].map(app =>
            app.execute('approval.request.decide', { artifactId, decision: 'approve' }, context()));
        // The App that came second answers while the Action still runs, and leaves the record to the App that runs it.
        expect(await Promise.race(presses)).toMatchObject({ ok: false, errorCode: 'approval_execution_outcome_unknown' });
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'executing' });
        finish();
        expect((await Promise.all(presses)).filter(result => result.ok)).toHaveLength(1);
        expect(homes.requestsFor('/v1/account/profile').filter(entry => entry.input !== null)).toHaveLength(1);
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', execution: { ok: true } });
    });

    it('delivers signed live CLI consent to its original daemon instead of an unpublished terminal relay', async () => {
        const artifactId = 'signed-cli-live';
        const original = liveCliConfidentialApproval();
        const target = { kind: 'machine' as const, machineId: 'machine-exact' };
        const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({
            v: 1, token: 'signed-live-cli-proof', installationRecipient: installationRecipientAnswerFixture(installation, 'installation-1'), binding: {
                accountId: 'account-a', authentication: { kind: 'account', tokenEpoch: 0 },
                serverIdentityId: 'srv_approval_home', machineId: target.machineId,
                installationId: 'installation-1', custodianAccountId: 'account-a', accountEncryptionMode: 'plain',
                actionId: original.actionId, requestId: original.executionOriginV1.requestId, target,
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1({
                    v: 1, requestId: original.executionOriginV1.requestId, target, input: projectNativeJsonValueForTransport(original.actionArgs),
                }),
            },
        });
        await seedApproval(artifactId, ApprovalRequestV2Schema.parse({ ...original, executionOriginV1: {
            ...original.executionOriginV1, machineId: target.machineId, target,
            externalActionExecutionAuthorization: authorization,
            externalActionInputSignature: signExternalActionApprovalInputV1({ authorizationToken: authorization.token,
                actionId: original.actionId, input: original.actionArgs, target, privateKey: installation.secretKey }),
        } }));
        homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine: {
            ...createPlainMachineRowFixture({ id: target.machineId, accountId: 'account-a' }), kind: 'persistent',
        } } });
        homes.answer(homeId, '/v1/actions/approval.request.decide', { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
            expect(envelope.target).toEqual(target);
            expect(envelope.input).toMatchObject({ artifactId, decision: 'approve' });
            return { body: { v: 1, actionId: 'approval.request.decide', requestId: envelope.requestId,
                execution: { ok: true, result: { ok: true, status: 'approved' } } } };
        } });
        expect(await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context()))
            .toMatchObject({ ok: true, result: { status: 'approved' } });
        expect(homes.requestsFor('/v1/actions/approval.request.decide')).toHaveLength(1);
        expect(outgoing).toEqual([]);
    });

    it.each(['ui', 'voice'] as const)('replays a live CLI approval from %s in a normal build with retained Demo keys', async surface => {
        const { liveCliApprovalOriginScope, LIVE_CLI_APPROVAL_DECIDE_METHOD } = await import('@happier-dev/protocol/approvals/approvalRequestV1');
        const artifactId = 'live-cli-confidential';
        const originRequestId = 'cli-private-request';
        await seedApproval(artifactId, liveCliConfidentialApproval());
        if (surface === 'voice') await setVoiceApprovalDelegation(true);
        // The live receiver releases its own retained waiter; completion arrives through the incumbent Artifact projection.
        rpcResult = { ok: true, result: { ok: true, status: 'approved' } };
        const result = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' },
            { ...context(), surface, authority: 'present_user', actionCaller: { kind: 'host' } });
        expect(result).toEqual(rpcResult);
        expect(outgoing).toHaveLength(1);
        expect(outgoing[0]).toMatchObject({ method: `${liveCliApprovalOriginScope(originRequestId)}:${LIVE_CLI_APPROVAL_DECIDE_METHOD}`,
            params: { artifactId, decision: 'approve', serverIdentityId: 'srv_approval_home', originServerId: 'cli-only-profile' } });
        expect(outgoing[0]?.params).toEqual({ artifactId, decision: 'approve', serverIdentityId: 'srv_approval_home', originServerId: 'cli-only-profile' });
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'approved',
            decision: { kind: 'approve', authority: 'present_user' } });
        expect(persistedApproval(artifactId).execution).toBeUndefined();
        expect(rpcUsedRestoredCredential).toEqual([true]);
        expect(globalThis.localStorage.getItem('demo-profile')).toBe('Northstar');
    });

    it.each(['reject', 'cancel'] as const)('settles live CLI %s through the incumbent Artifact owner without origin RPC', async decision => {
        const artifactId = 'live-cli-declined';
        await seedApproval(artifactId, liveCliConfidentialApproval());
        const status = decision === 'reject' ? 'rejected' : 'canceled';
        expect(await executor.execute('approval.request.decide', { artifactId, decision },
            { ...context(), authority: 'present_user', actionCaller: { kind: 'host' } }))
            .toMatchObject({ ok: true, result: { status } });
        expect(persistedApproval(artifactId).status).toBe(status);
        expect(outgoing).toEqual([]);
    });

    it.each(['refused', 'malformed'] as const)('keeps the live CLI claim available after an unconfirmed %s reply without fallback', async reply => {
        const artifactId = 'live-cli-confidential-refusal';
        await seedApproval(artifactId, liveCliConfidentialApproval());
        rpcResult = reply === 'refused'
            ? { ok: false, errorCode: 'approval_origin_unavailable', error: 'approval_origin_unavailable' }
            : { status: 'executed' };
        const result = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' },
            { ...context(), authority: 'present_user', actionCaller: { kind: 'host' } });
        expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode: 'approval_execution_outcome_unknown' });
        expect(outgoing).toHaveLength(1);
        const request = persistedApproval(artifactId);
        expect(request).toMatchObject({ status: 'approved', decision: { kind: 'approve' } });
        expect(request.execution).toBeUndefined();
        expect(homes.requestsFor('/v2/account/settings').filter(request => request.input !== null)).toEqual([]);
    });

    it('closes a request whose terminal is gone after Approve, and says why', async () => {
        const { presentRecordedApprovalFailure } = await import('@/components/tools/shell/approvals/approvalFailurePresentation');
        const { t } = await import('@/text');
        const artifactId = 'live-cli-terminal-gone';
        await seedApproval(artifactId, liveCliConfidentialApproval());
        // Home's own answer once no terminal is registered for this request.
        rpcAcknowledgement = { ok: false, error: 'approval_origin_unavailable', errorCode: 'approval_origin_unavailable', effectAttempted: false,
            failureCause: { phase: 'approval.origin.decide', errorClass: 'RpcError', errorCode: 'target_unavailable',
                nativeErrorReason: 'unregistered', httpStatus: null } };
        const result = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' },
            { ...context(), authority: 'present_user', actionCaller: { kind: 'host' } });
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'failed' } });
        const request = persistedApproval(artifactId);
        expect(request).toMatchObject({ status: 'failed', execution: { ok: false, errorCode: 'approval_origin_unavailable', effectAttempted: false } });
        if (!request.execution) throw new Error('Expected the recorded refusal');
        expect(presentRecordedApprovalFailure(request.execution).reason).toBe(t('approvals.liveOriginUnavailable'));
    });

    it.each(['automation', 'session'] as const)('refuses %s authority for a live CLI approval without origin traffic', async rejected => {
        const { replayLiveCliApproval } = await import('./liveCliApprovalReplay');
        const { captureLazyActionAccountContext } = await import('./actionAccountContext');
        const account = await captureLazyActionAccountContext(homeId);
        const callerContext: ActionExecutorContext = { ...context(),
            authority: rejected === 'automation' ? 'account_automation' : 'present_user',
            actionCaller: rejected === 'session'
                ? { kind: 'session', sessionId: 's1', starterDepth: 0, turnDepth: 0 } : { kind: 'host' } };
        try {
            expect(await replayLiveCliApproval({ account, artifactId: 'live-cli-forbidden',
                request: liveCliConfidentialApproval(), decision: 'approve', context: callerContext }))
                .toMatchObject({ ok: false, errorCode: 'present_user_required' });
            expect(outgoing).toEqual([]);
        } finally { account.dispose(); }
    });

    it('retains a live CLI approval receipt when invocation cancellation arrives after acknowledgement', async () => {
        const { replayLiveCliApproval } = await import('./liveCliApprovalReplay');
        const { captureLazyActionAccountContext } = await import('./actionAccountContext');
        const cancellation = new AbortController();
        const account = await captureLazyActionAccountContext(homeId, cancellation.signal);
        const receipt = { ok: true, result: { ok: true, status: 'approved' } };
        // Cancellation occurs during admitted ACK decoding, after the shared ACK owner settled the call.
        rpcAcknowledgement = { ok: true, get result() { cancellation.abort(); return receipt; } };
        try {
            await expect(replayLiveCliApproval({ account, artifactId: 'live-cli-cancel-after-ack',
                request: liveCliConfidentialApproval(), decision: 'approve',
                context: { ...context(), authority: 'present_user', actionCaller: { kind: 'host' } },
                signal: cancellation.signal,
            })).resolves.toEqual(receipt);
            expect(outgoing).toHaveLength(1);
        } finally { account.dispose(); }
    });

    it.each(['direct', 'admitted run'] as const)('keeps the applied %s Voice receipt and requires a tap for the next decision after the preference changes', async origin => {
        const { createDefaultActionExecutor } = await import('./defaultActionExecutor');
        const voiceExecutor = origin === 'direct' ? executor : createDefaultActionExecutor({
            admittedVoiceBinding: {
                readInvocation: () => ({ caller: { kind: 'host' }, surface: 'voice', authority: 'present_user' }),
                sessionAddress: null,
            },
        });
        await seedApproval('voice-live-preference', liveCliConfidentialApproval());
        await seedApproval('voice-live-next', liveCliConfidentialApproval());
        await setVoiceApprovalDelegation(true);
        const receipt = { ok: true, result: { ok: true, status: 'approved' } };
        // The Socket.IO boundary applies an external Account settings update
        // before returning the already-applied remote decision acknowledgement.
        rpcAcknowledgement = { then: async (resolve: (value: unknown) => void) => {
            await setVoiceApprovalDelegation(false);
            resolve({ ok: true, result: receipt });
        } };
        const voiceContext = { ...context(), surface: 'voice' as const, actionCaller: { kind: 'host' as const } };
        expect(await voiceExecutor.execute('approval.request.decide', {
            artifactId: 'voice-live-preference', decision: 'approve',
        }, voiceContext)).toEqual(receipt);
        expect(await voiceExecutor.execute('approval.request.decide', {
            artifactId: 'voice-live-next', decision: 'approve',
        }, voiceContext)).toMatchObject({ ok: false, errorCode: 'present_user_required' });
        expect(persistedApproval('voice-live-next').status).toBe('open');
        expect(outgoing).toHaveLength(1);
    });

    it.each(['before_dispatch', 'after_reply'] as const)('admits live CLI consent once and preserves an applied receipt (%s)', async phase => {
        const { replayLiveCliApproval } = await import('./liveCliApprovalReplay');
        const { captureLazyActionAccountContext } = await import('./actionAccountContext');
        const account = await captureLazyActionAccountContext(homeId);
        const dispatched: boolean[] = [];
        rpcAcknowledgement = { ok: true, result: { ok: true, result: { status: 'executed' } } };
        try {
            const pending = replayLiveCliApproval({ account, artifactId: 'live-cli-authority',
                request: liveCliConfidentialApproval(), decision: 'approve',
                context: { ...context(), authority: phase === 'before_dispatch' ? 'account_automation' : 'present_user', actionCaller: { kind: 'host' } },
                onReplayDispatched: (value = true) => { dispatched.push(value); },
            });
            if (phase === 'before_dispatch') await expect(pending).resolves.toMatchObject({ ok: false, errorCode: 'present_user_required' });
            else {
                await expect(pending).resolves.toMatchObject({ ok: true, result: { status: 'executed' } });
                await expect(replayLiveCliApproval({ account, artifactId: 'next-live-cli-authority',
                    request: liveCliConfidentialApproval(), decision: 'approve',
                    context: { ...context(), authority: 'account_automation', actionCaller: { kind: 'host' } },
                })).resolves.toMatchObject({ ok: false, errorCode: 'present_user_required' });
            }
            expect(outgoing).toHaveLength(phase === 'before_dispatch' ? 0 : 1);
            expect(dispatched).toEqual(phase === 'before_dispatch' ? [] : [true]);
        } finally { account.dispose(); }
    });

    it.each(['approve', 'reject'] as const)('keeps a suspended admitted Voice %s through its decision CAS', async decision => {
        const { artifactId } = await invitationApproval('account.name.set', false);
        homes.answer(homeId, '/v1/account/profile', { body: { name: 'Captain', firstName: 'Captain', lastName: null, timestamp: 10 } });
        let reached!: () => void;
        let release!: () => void;
        const readReached = new Promise<void>(resolve => { reached = resolve; });
        const readRelease = new Promise<void>(resolve => { release = resolve; });
        const path = '/v1/artifacts/' + artifactId;
        homes.answer(homeId, 'GET ' + path, { select: async () => {
            reached(); await readRelease;
            const response = await homes.artifacts(homeId).handle(path, { method: 'GET' });
            if (!response) throw new Error('Missing approval boundary response');
            return { body: await response.json() };
        } });
        const pending = executor.execute('approval.request.decide', { artifactId, decision }, { surface: 'voice', serverId: homeId });
        try {
            await Promise.race([readReached, pending.then(result => { throw new Error('No held read: ' + JSON.stringify(result)); })]);
            await setVoiceApprovalDelegation(false);
        } finally { release(); }
        expect(await pending).toMatchObject({ ok: true });
        expect(persistedApproval(artifactId).status).toBe(decision === 'approve' ? 'executed' : 'rejected');
    });

    it('keeps admitted Voice cancellation of approved unclaimed work through its decision CAS', async () => {
        const { artifactId } = await invitationApproval('account.name.set', false);
        const initial = persistedApproval(artifactId);
        const approved = ApprovalRequestSchema.parse({ ...initial, status: 'approved', updatedAtMs: initial.updatedAtMs,
            decision: { kind: 'approve', decidedAtMs: initial.updatedAtMs, authority: 'present_user', decidingAccountId: 'account-a' } });
        await seedApproval(artifactId, approved);
        let reached!: () => void;
        let release!: () => void;
        const readReached = new Promise<void>(resolve => { reached = resolve; });
        const readRelease = new Promise<void>(resolve => { release = resolve; });
        const path = '/v1/artifacts/' + artifactId;
        homes.answer(homeId, 'GET ' + path, { select: async () => {
            reached(); await readRelease;
            const response = await homes.artifacts(homeId).handle(path, { method: 'GET' });
            if (!response) throw new Error('Missing approval boundary response');
            return { body: await response.json() };
        } });
        const pending = executor.execute('approval.request.decide', { artifactId, decision: 'cancel' }, { surface: 'voice', serverId: homeId });
        try {
            await Promise.race([readReached, pending.then(result => {
                throw new Error('No held cancellation CAS read: ' + JSON.stringify(result));
            })]);
            await setVoiceApprovalDelegation(false);
            release();
            const result = await pending;
            const { storage } = await import('@/sync/domains/state/storage');
            expect(storage.getState().settings.voice.canApproveRequests).toBe(false);
            expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
            expect(persistedApproval(artifactId).status).toBe('canceled');
            expect(outgoing).toEqual([]);
        } finally {
            release();
            await pending;
        }
    });

    it.each(['approve', 'reject'] as const)('keeps an admitted Voice %s when the preference changes before execution', async decision => {
        const { artifactId } = await invitationApproval('account.name.set', false);
        homes.answer(homeId, '/v1/account/profile', { body: { name: 'Captain', firstName: 'Captain', lastName: null, timestamp: 10 } });
        const prepared = await executor.prepare('approval.request.decide', { artifactId, decision }, { surface: 'voice', serverId: homeId });
        expect(prepared.kind).toBe('ready');
        if (prepared.kind !== 'ready') throw new Error('Expected an admitted decision');
        await setVoiceApprovalDelegation(false);
        expect(await prepared.invocation.run()).toMatchObject({ ok: true });
        expect(persistedApproval(artifactId).status).toBe(decision === 'approve' ? 'executed' : 'rejected');
        expect(await executor.execute('approval.request.decide', { artifactId, decision }, { surface: 'voice', serverId: homeId }))
            .toMatchObject({ ok: false, errorCode: 'present_user_required' });
    });

    it('retains a Voice approval receipt when delegation is revoked after its effect was issued', async () => {
        const { artifactId } = await invitationApproval('account.name.set', false);
        let issued!: () => void;
        let release!: () => void;
        const effectIssued = new Promise<void>(resolve => { issued = resolve; });
        const effectReply = new Promise<void>(resolve => { release = resolve; });
        homes.answer(homeId, 'POST /v1/account/profile', { select: async () => {
            issued(); await effectReply;
            return { body: { name: 'Captain', firstName: 'Captain', lastName: null, timestamp: 10 } };
        } });
        const pending = executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, { surface: 'voice', serverId: homeId });
        try {
            await Promise.race([effectIssued, pending.then(result => { throw new Error('Effect was not issued: ' + JSON.stringify(result)); })]);
            expect(persistedApproval(artifactId)).toMatchObject({ decision: { kind: 'approve' } });
            await setVoiceApprovalDelegation(false);
        } finally { release(); }
        expect(await pending).toMatchObject({ ok: true, result: { status: 'executed' } });
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', decision: { kind: 'approve' } });
        expect(homes.requestsFor('/v1/account/profile').filter(request => request.input !== null)).toHaveLength(1);
    });

    it.each(['approve', 'reject'] as const)('lets the Voice agent %s an existing request once by default', async decision => {
        const { artifactId } = await invitationApproval('account.name.set', false);
        homes.answer(homeId, '/v1/account/profile', { body: { name: 'Captain', firstName: 'Captain', lastName: null, timestamp: 10 } });
        const voiceContext = { surface: 'voice' as const, serverId: homeId };
        const first = await executor.execute('approval.request.decide', { artifactId, decision }, voiceContext);
        expect(first).toMatchObject({ ok: true });
        expect(persistedApproval(artifactId)).toMatchObject({
            status: decision === 'approve' ? 'executed' : 'rejected',
            decision: { kind: decision, decidingAccountId: 'account-a' },
        });
        expect(await executor.execute('approval.request.decide', { artifactId, decision }, voiceContext)).toMatchObject({ ok: true });
        expect(homes.requestsFor('/v1/account/profile').filter(request => request.input !== null))
            .toHaveLength(decision === 'approve' ? 1 : 0);
    });

    it.each(['voice', 'agent', 'mcp'] as const)('retains the decision floor for %s when Voice delegation is off', async surface => {
        const { storage } = await import('@/sync/domains/state/storage');
        const current = storage.getState();
        storage.setState({ settings: { ...current.settings,
            voice: { ...current.settings.voice, canApproveRequests: false } } });
        const request = { artifactId: 'artifact-1', decision: 'reject' as const };
        const result = await executor.execute('approval.request.decide', request, { surface, serverId: homeId,
            authority: 'present_user', actionCaller: { kind: 'host' } });
        expect(result).toMatchObject({ ok: false, errorCode: 'present_user_required' });
        expect(persistedApproval('artifact-1').status).toBe('open');
        expect(outgoing).toEqual([]);
    });

    it.each(['agent', 'mcp'] as const)('does not delegate decisions to %s even with Voice enabled', async surface => {
        expect(await executor.execute('approval.request.decide', { artifactId: 'artifact-1', decision: 'reject' }, {
            surface, serverId: homeId, authority: 'present_user', actionCaller: { kind: 'host' },
        })).toMatchObject({ ok: false, errorCode: 'present_user_required' });
        expect(persistedApproval('artifact-1').status).toBe('open');
    });

    it('reuses one ordinary built-in acquisition for family routing and the first decision CAS', async () => {
        const result = await executor.execute('approval.request.decide', { artifactId: 'artifact-1', decision: 'reject' }, context());
        expect(result, JSON.stringify({ result, paths: homes.requests.map(request => request.path) }))
            .toMatchObject({ ok: true, result: { status: 'rejected' } });
        const requests = homes.requestsFor('/v1/artifacts/artifact-1');
        const firstWrite = requests.findIndex(request => request.input !== null);
        expect(firstWrite).toBeGreaterThan(0);
        // The acquired row carries the expected versions; no second pre-write GET.
        expect(requests.slice(0, firstWrite).filter(request => request.input === null)).toHaveLength(1);
        expect(persistedApproval('artifact-1')).toMatchObject({ status: 'rejected' });
        expect(outgoing).toEqual([]);
    });

    it('rejects a malformed approval family after one initial acquisition without effects', async () => {
        const artifact = homes.artifacts(homeId).read('artifact-1');
        if (!artifact) throw new Error('Missing approval fixture');
        homes.artifacts(homeId).replaceStoredRow({ ...artifact,
            body: encodePlainArtifactStoredContent({ body: JSON.stringify({ ...approvalRequest(), v: 99 }) }),
        });
        const result = await executor.execute('approval.request.decide', { artifactId: 'artifact-1', decision: 'approve' }, context());
        expect(result, JSON.stringify({ result, paths: homes.requests.map(request => request.path) }))
            .toMatchObject({ ok: false, errorCode: 'approval_not_found' });
        expect(homes.requestsFor('/v1/artifacts/artifact-1')).toHaveLength(1);
        expect(outgoing).toEqual([]);
    });

    it('does not accept a caller-authored initial approval body', async () => {
        expect(await executor.execute('approval.request.decide', {
            artifactId: 'artifact-missing', decision: 'approve', initialRead: { request: approvalRequest() },
        }, context())).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
        expect(homes.requestsFor('/v1/artifacts/artifact-missing')).toEqual([]);
        expect(outgoing).toEqual([]);
    });

    it.each([false, true])('rechecks Account custody after a held execution claim (retired: %s)', async retired => {
        const { artifactId } = await invitationApproval('account.name.set', false);
        homes.answer(homeId, '/v1/account/profile', { body: { name: 'Captain', firstName: 'Captain', lastName: null, timestamp: 10 } });
        let claimReached!: () => void;
        let releaseClaim!: () => void;
        const reached = new Promise<void>(resolve => { claimReached = resolve; });
        const release = new Promise<void>(resolve => { releaseClaim = resolve; });
        const artifacts = homes.artifacts(homeId);
        artifacts.beforeNextUpdate(async () => { claimReached(); await release; });
        const pending = executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        try {
            await Promise.race([reached, pending.then(result => { throw new Error(`Claim not reached: ${JSON.stringify(result)}`); })]);
            if (retired) {
                const { TokenStorage } = await import('@/auth/storage/tokenStorage');
                const profile = (await import('@/sync/domains/server/serverProfiles')).getServerProfileById(homeId);
                if (!profile) throw new Error('Expected original Home fixture');
                await TokenStorage.removeCredentialsForServerUrl(profile.serverUrl, { serverId: homeId });
            }
        } finally { releaseClaim(); }
        await pending;
        expect(homes.requestsFor('/v1/account/profile').filter(request => request.input !== null)).toHaveLength(retired ? 0 : 1);
        expect(outgoing).toEqual([]);
        if (retired) expect(persistedApproval(artifactId).status).not.toBe('executed');
        else expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', execution: { ok: true } });
    });

    it.each(['applied', 'refused'] as const)('forwards one opaque native permission choice without Account reads and preserves its $0 receipt', async outcome => {
        const { getStorage } = await import('@/sync/domains/state/storage');
        publishSessionResponseMachine();
        await connectPermissionTransport();
        const { AUTHORING_MEMORY_ROUTE_V1 } = await import('@happier-dev/protocol/account/authoringMemory');
        const { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } = await import('@happier-dev/protocol/projects/projectAccountRowsV1');
        // Socket readiness precedes the restored Account's initial inventory reads.
        await vi.waitFor(() => {
            expect(homes.requestsFor(AUTHORING_MEMORY_ROUTE_V1)).not.toHaveLength(0);
            expect(homes.requestsFor(`${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`)).not.toHaveLength(0);
        });
        const before = getStorage().getState().sessions.s1;
        const nativeChoice = { requirementId: 'native-requirement', choiceId: 'vendor-choice', feedback: 'Use the offered option' };
        rpcResult = outcome === 'applied' ? { ok: true, requestId: 'req-1' }
            : { ok: false, errorCode: 'permission_request_not_found', requestId: 'req-1' };
        const requestsBefore = homes.requests.length;
        await expect(executor.execute('session.permission.respond', {
            sessionId: 's1', requestId: 'req-1', turnId: 'turn-1', nativeChoice,
        }, context())).resolves.toMatchObject(outcome === 'applied' ? { ok: true }
            : { ok: false, errorCode: 'permission_request_not_found' });
        expect(outgoing.filter(request => typeof request.method === 'string')).toEqual([
            expect.objectContaining({ method: 's1:' + RPC_METHODS.SESSION_PERMISSION_RESPOND,
                params: expect.objectContaining({ id: 'req-1', turnId: 'turn-1', nativeChoice }) }),
        ]);
        expect(homes.requests.slice(requestsBefore).filter(request => request.path.startsWith('/v1/account/'))).toEqual([]);
        expect(getStorage().getState().sessions.s1).toBe(before);
    });
    it.each([
        { decision: 'approve', remote: false, live: true }, { decision: 'reject', remote: false, live: false },
        { decision: 'approve', remote: true, live: false }, { decision: 'approve', remote: false, live: false },
    ] as const)('records a public $decision decision for a live target Action (remote: $remote, live: $live)', async ({ decision, remote, live }) => {
        const artifactId = `account-target-${decision}`;
        const request = TargetActionApprovalRequestV1Schema.parse({
            v: 1, kind: 'plugin_target_action', status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'cli' }, requestedSurface: 'cli',
            qualifiedActionId: 'acme.account-actions/actions/write', input: { key: 'personal', value: 'reviewed' },
            secretInputPaths: [], approvalInputCustody: 'live_only',
            sourceCustody: { kind: 'account_release', pluginId: 'acme.account-actions', version: '1.0.0',
                archiveDigestSha256: `sha256:${'a'.repeat(64)}` },
            policyFingerprint: 'b'.repeat(64), subjectFingerprint: 'c'.repeat(64), summary: 'Write personal value',
            ...(remote ? { replayPlacement: { serverId: homeId, machineId: 'machine-exact' }, executionOriginV1: {
                v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                serverId: homeId, serverIdentityId: 'srv_approval_home', accountId: 'account-a', machineId: 'machine-exact',
                actionId: 'action.invoke', requestId: 'target-live-request', target: { kind: 'machine', machineId: 'machine-exact' },
            } } : {}),
        });
        const seeded = await homes.artifacts(homeId).handle('/v1/artifacts', { method: 'POST', body: JSON.stringify({
            id: artifactId, header: encodePlainArtifactStoredContent(buildTargetActionApprovalArtifactHeaderV1(request)),
            body: encodePlainArtifactStoredContent({ body: JSON.stringify(request) }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
        }) });
        expect(seeded?.ok).toBe(true);
        let original: Promise<unknown> | null = null;
        if (live) {
            const { getSharedBlockingApprovalCoordinator } = await import('@happier-dev/protocol/actions/blockingApprovalCoordinator');
            const abort = new AbortController();
            original = getSharedBlockingApprovalCoordinator().waitForDecision({ artifactId, request, signal: abort.signal });
            retainedInvocations.push({ abort, settled: original.catch(() => null) });
        }
        if (remote) {
            homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine: {
                ...createPlainMachineRowFixture({ id: 'machine-exact', accountId: 'account-a' }), kind: 'persistent',
            } } });
            homes.answer(homeId, '/v1/actions/approval.request.decide', { select: body => {
                const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
                expect(envelope.target).toEqual({ kind: 'machine', machineId: 'machine-exact' });
                return { body: { v: 1, actionId: 'approval.request.decide', requestId: envelope.requestId,
                    execution: { ok: true, result: { ok: true, status: 'approved' } } } };
            } });
        }
        const result = await executor.execute('approval.request.decide', { artifactId, decision }, context());
        if (decision === 'approve' && !remote && !live) {
            expect(result).toMatchObject({ ok: false, errorCode: 'approval_origin_unavailable', details: { reason: 'live_invocation_unavailable' } });
            expect(TargetActionApprovalRequestV1Schema.parse(JSON.parse(homes.artifacts(homeId).readPlainBody(artifactId) ?? 'null')))
                .toMatchObject({ status: 'failed', execution: { ok: false, effectAttempted: false } });
            expect(outgoing).toEqual([]);
            return;
        }
        expect(result, JSON.stringify({ result, paths: homes.requests.map(request => request.path) }))
            .toMatchObject({ ok: true, result: { status: decision === 'approve' ? 'approved' : 'rejected' } });
        if (remote) {
            expect(homes.requestsFor('/v1/actions/approval.request.decide')).toHaveLength(1);
            expect(homes.requestsFor(`/v1/artifacts/${artifactId}`).filter(request => request.input !== null)).toEqual([]);
            expect(outgoing).toEqual([]);
            return;
        }
        expect(TargetActionApprovalRequestV1Schema.parse(JSON.parse(homes.artifacts(homeId).readPlainBody(artifactId) ?? 'null')))
            .toMatchObject({ status: decision === 'approve' ? 'approved' : 'rejected', decision: { kind: decision } });
        if (original) await expect(original).resolves.toMatchObject({
            decision: 'approve', request: { status: 'approved', decision: { kind: 'approve' } },
        });
        const requests = homes.requestsFor(`/v1/artifacts/${artifactId}`);
        const firstWrite = requests.findIndex(request => request.input !== null);
        expect(firstWrite).toBeGreaterThan(0);
        expect(requests.slice(0, firstWrite).filter(request => request.input === null)).toHaveLength(1);
        expect(outgoing).toEqual([]);
    });

    it.each(['account-a', 'another-account'])('routes a live terminal target approval only for the original Account (%s)', async originAccountId => {
        const { liveCliApprovalOriginScope, LIVE_CLI_APPROVAL_DECIDE_METHOD } = await import('@happier-dev/protocol/approvals/approvalRequestV1');
        const artifactId = 'terminal-target-approval';
        const requestId = 'terminal-target-request';
        const originServerId = 'cli-only-profile';
        const request = TargetActionApprovalRequestV1Schema.parse({
            v: 1, kind: 'plugin_target_action', status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'cli' }, requestedSurface: 'cli',
            qualifiedActionId: 'acme.account-actions/actions/write', input: { key: 'personal', value: 'reviewed' },
            secretInputPaths: [], approvalInputCustody: 'live_only',
            sourceCustody: { kind: 'account_release', pluginId: 'acme.account-actions', version: '1.0.0',
                archiveDigestSha256: `sha256:${'a'.repeat(64)}` },
            policyFingerprint: 'b'.repeat(64), subjectFingerprint: 'c'.repeat(64), summary: 'Write personal value',
            executionOriginV1: {
                v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                serverId: originServerId, serverIdentityId: 'srv_approval_home', accountId: originAccountId,
                actionId: 'action.invoke', requestId, machineId: 'installation-custodian-machine',
            },
        });
        const seeded = await homes.artifacts(homeId).handle('/v1/artifacts', { method: 'POST', body: JSON.stringify({
            id: artifactId, header: encodePlainArtifactStoredContent(buildTargetActionApprovalArtifactHeaderV1(request)),
            body: encodePlainArtifactStoredContent({ body: JSON.stringify(request) }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
        }) });
        expect(seeded?.ok).toBe(true);
        rpcResult = { ok: true, result: { status: 'approved' } };
        const result = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' },
            { ...context(), authority: 'present_user', actionCaller: { kind: 'host' } });
        if (originAccountId !== 'account-a') {
            expect(result).toMatchObject({ ok: false, errorCode: 'approval_stale' });
            expect(outgoing).toEqual([]);
        } else {
            expect(result).toEqual(rpcResult);
            expect(outgoing).toHaveLength(1);
            expect(outgoing[0]).toMatchObject({ method: `${liveCliApprovalOriginScope(requestId)}:${LIVE_CLI_APPROVAL_DECIDE_METHOD}` });
            expect(outgoing[0]?.params).toEqual({
                artifactId, decision: 'approve', serverIdentityId: 'srv_approval_home', originServerId,
            });
        }
        expect(homes.artifacts(homeId).readPlainBody(artifactId)).toBe(JSON.stringify(request));
    });

    it.each(['origin_profile', 'portable_home', 'independent_device'] as const)('executes unsigned deferred CLI Doc comments and proposals in the approving app without a daemon replay (%s)', async decidingProfile => {
        expect(homeId).not.toBe(connection.serverId);
        expect(connection.serverId).toBe('srv_approval_home');
        const originServerId = decidingProfile === 'independent_device' ? 'creator-cli-only-profile' : homeId;
        if (decidingProfile === 'independent_device') {
            const { getServerProfileById, resolveServerProfileScopeIdForIdentifier } = await import('@/sync/domains/server/serverProfiles');
            expect(getServerProfileById(originServerId)).toBeNull();
            expect(resolveServerProfileScopeIdForIdentifier(originServerId)).toBe(originServerId);
        }
        const created = await executor.execute('artifact.create', { header: { kind: 'markdown', title: 'Reviewed Doc' }, body: 'Review this passage.' }, context());
        expect(created).toMatchObject({ ok: true });
        if (!created.ok) throw new Error('Expected source Artifact');
        const doc = ArtifactActionOutputSchemasV1['artifact.create'].parse(created.result);
        const target = { ref: { kind: 'doc' as const, artifactId: doc.artifactId, serverId: originServerId }, revision: doc.revision,
            range: { start: 0, end: 19 }, quote: 'Review this passage' };
        const network = answerDiscussionThreadForTests(homes, homeId, { accountId: 'account-a', loseCreate: false, loseFirstRejoin: false });
        const requests = [
            { actionId: 'doc.comment.reply', actionArgs: { target, localId: 'cli-comment',
                content: { v: 1, parts: [{ t: 'text', text: 'Please clarify' }] } } },
            { actionId: 'doc.edit.propose', actionArgs: { target, localId: 'cli-proposal',
                discussionRef: { serverId: originServerId, discussionId: 'committed-thread' }, baseRevision: doc.revision,
                before: target.quote, after: 'Review the exact passage', reason: 'Clarify the basis' } },
        ] as const;
        for (const { actionId, actionArgs } of requests) {
            const artifactId = `unsigned-cli-${actionId}`;
            await seedApproval(artifactId, ApprovalRequestSchema.parse({
                v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
                createdBy: { surface: 'cli' }, requestedSurface: 'cli', approval: { flow: 'deferred', result: 'optional' },
                executionOriginV1: { v: 1, authority: 'present_user', surface: 'cli', caller: { kind: 'host' },
                    serverId: originServerId, serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                    machineId: 'recorded-cli-machine', target: { kind: 'machine', machineId: 'recorded-cli-machine' },
                    actionId, requestId: `request-${actionId}` },
                actionId, actionArgs, summary: 'Reviewed CLI Doc write',
            }));
            const decided = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, {
                surface: 'ui', serverId: decidingProfile === 'origin_profile' ? homeId : connection.serverId,
            });
            expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
            expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', execution: { ok: true,
                result: { message: { localId: actionArgs.localId, messageRef: { discussion: {
                    serverId: connection.serverId, discussionId: 'committed-thread',
                } } } } } });
        }
        expect(network.stored()?.discussion.creationLocalId).toBe(deriveDocCommentDiscussionCreationLocalIdV1({
            ref: target.ref, localId: 'cli-comment',
        }));
        expect(network.messages.map(message => message.localId)).toEqual(['cli-comment', 'cli-proposal']);
        if (decidingProfile === 'independent_device') {
            const committed = network.messages[1]!;
            if (committed.content.t !== 'plain') throw new Error('Expected the plain codec fixture');
            expect(DiscussionDocEditProposalContentV1Schema.parse(committed.content.v).proposal.target.ref.serverId).toBe(originServerId);
            const proposalRef = { kind: 'discussion' as const, discussion: {
                serverId: connection.serverId, discussionId: committed.discussionId,
            }, messageId: committed.id };
            const disposition = { state: 'accepted', acceptedRevision: { ...doc.revision, bodyVersion: doc.revision.bodyVersion + 1 },
                decidedBy: { accountId: 'account-a', atMs: 3 } } as const;
            homes.answer(homeId, `POST ${DOC_EDIT_PROPOSAL_HTTP_PATHS_V1.accept}`, { select: input => {
                const packet = DocEditAcceptTransportInputV1Schema.parse(input);
                expect(packet).toMatchObject({ proposalRef, expectedRevision: doc.revision });
                expect(packet.preparation?.doc.ref).toEqual({ kind: 'doc', artifactId: doc.artifactId, serverId: connection.serverId });
                expect(decodePlainArtifactStoredContent(packet.preparation!.body)).toEqual({ body: 'Review the exact passage.' });
                return { body: { proposalRef, docEditProposalDispositionV1: disposition } };
            } });
            // The person opens the committed C3 proposal; no creator-local profile exists on this device.
            const accepted = await executor.execute('doc.edit.accept', { proposalRef, expectedRevision: doc.revision }, {
                surface: 'ui', serverId: connection.serverId,
            });
            expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true, result: { proposalRef, docEditProposalDispositionV1: disposition } });
            expect(homes.requestsFor(DOC_EDIT_PROPOSAL_HTTP_PATHS_V1.accept)).toHaveLength(1);
            const parentReply = await executor.execute('doc.comment.reply', {
                target: { ...target, ref: { ...target.ref, serverId: connection.serverId } },
                parentMessageRef: { kind: 'discussion', discussion: proposalRef.discussion, messageId: network.messages[0]!.id },
                localId: 'ui-parent-reply', content: { v: 1, parts: [{ t: 'text', text: 'Reply on the original passage' }] },
            }, { surface: 'ui', serverId: connection.serverId });
            expect(parentReply, JSON.stringify(parentReply)).toMatchObject({ ok: true, result: { message: {
                localId: 'ui-parent-reply', replyTarget: { kind: 'message', messageId: network.messages[0]!.id },
                content: { v: 1, parts: [{ t: 'text', text: 'Reply on the original passage' }] },
            } } });
            expect(await executor.execute('doc.comment.reply', { target: { ...target,
                ref: { ...target.ref, serverId: 'unbound-other-device-profile' } }, localId: 'unbound-comment',
                content: { v: 1, parts: [{ t: 'text', text: 'Must not publish' }] } }, {
                surface: 'ui', serverId: connection.serverId,
            })).toMatchObject({ ok: false, errorCode: 'server_target_mismatch' });
            expect(network.messages.map(message => message.localId)).toEqual(['cli-comment', 'cli-proposal', 'ui-parent-reply']);
        }
        expect(outgoing).toEqual([]);
        expect(homes.requestsFor('/v1/actions/approval.request.decide')).toEqual([]);
    });
    it.each([true, false])('W04 delivers widget-area consent without checking the origin (live waiter: %s)', async live => {
        const { getSharedBlockingApprovalCoordinator } = await import('@happier-dev/protocol/actions/blockingApprovalCoordinator');
        const coordinator = getSharedBlockingApprovalCoordinator();
        const artifactId = 'w04-mounted-area';
        const machineId = 'machine-exact';
        const { createPlainMachineRowFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        homes.answer(homeId, `/v1/machines/${machineId}`, { body: { machine: {
            ...createPlainMachineRowFixture({ id: machineId, accountId: 'account-a' }),
            kind: 'persistent', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
        } } });
        const surface = { serverId: homeId, accountId: 'account-a', owner: {
            kind: 'pluginArea' as const, pluginId: 'external.widgets', pageId: 'overview', area: 'pinned' } };
        const request = ApprovalRequestSchema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'system', pluginId: 'external.widgets', contributionLocalId: 'overview' },
            requestedSurface: 'plugin', approval: { flow: 'blocking', result: 'required' },
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'plugin',
                caller: { kind: 'plugin', pluginId: 'external.widgets', contributionLocalId: 'overview',
                    sourceCustody: { kind: 'development', registeredRootId: '/external/widgets' } },
                serverId: homeId, serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                machineId, actionId: 'widgets.item.add', requestId: 'w04-add' },
            actionId: 'widgets.item.add', summary: 'Add followed widget', actionArgs: {
                surface,
                instance: { v: 1, id: 'followed', definition: { kind: 'builtin', id: 'session_summary' },
                    bindings: { session: { kind: 'context', slot: 'session' } } },
            },
        });
        await seedApproval(artifactId, request);
        // A Machine cannot rebuild this app-local invocation's followed page values.
        const cancellation = new AbortController();
        const pending = live ? coordinator.waitForDecision({ artifactId, request, signal: cancellation.signal }) : null;
        const completed = pending?.catch(() => null);
        try {
            expect(coordinator.getLiveWaiterCount(artifactId)).toBe(live ? 1 : 0);
            const decided = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
            expect(decided, JSON.stringify(decided)).toMatchObject(live ? { ok: true }
                : { ok: false, errorCode: 'approval_origin_unavailable', effectAttempted: false });
            if (live) expectReusableApproval(artifactId);
            else {
                // No window here can finish this Ask, so it records nothing and stays open for the window that waits on it.
                expect(persistedApproval(artifactId)).toMatchObject({ status: 'open' });
                expect(decided).toMatchObject({ details: { reason: 'live_invocation_unavailable' } });
                expect(outgoing).toEqual([]);
            }
            expect(coordinator.getLiveWaiterCount(artifactId)).toBe(0);
            if (completed) await expect(completed).resolves.toMatchObject({ decision: 'approve', request: { status: 'approved' } });
            expect(homes.requestsFor('/v1/actions/approval.request.decide')).toEqual([]);
            expect(outgoing).toEqual([]);
            // Decision delivery owns no widget effect. In particular, withdrawn
            // custody cannot create the area's domain Artifact while settling.
            expect(homes.artifacts(homeId).readPlainBody(buildWidgetSurfaceArtifactIdV1(surface))).toBeNull();
        } finally {
            cancellation.abort();
            await completed;
        }
    });

    it.each([false, true])('settles shared Memory Keep both in the approving app without CLI requester custody (signed Session: %s)', async signed => {
        const { captureLazyActionAccountContext } = await import('./actionAccountContext');
        const { createUiPromptLibraryArtifactStore } = await import('@/sync/ops/promptLibrary/promptLibraryArtifactStore');
        const { createMemoryDocInLibrary, readMemoryDocInLibrary } = await import('@happier-dev/protocol/prompts/library/promptLibraryActionOperations');
        const { MemoryRememberInputV1Schema } = await import('@happier-dev/protocol/prompts/library/memoryActionsV1');
        const account = await captureLazyActionAccountContext(homeId);
        try {
            const store = createUiPromptLibraryArtifactStore(account.workflowArtifacts, account);
            const originalText = 'Verify webhook signatures before acknowledging payment events.';
            const reviewedText = 'Verify webhook signatures before acknowledging payment events; retain an idempotency key.';
            const created = await createMemoryDocInLibrary({ store, request: { title: 'Team Memory', text: originalText },
                randomId: () => 'original-fact', nowMs: () => 1, sourceSessionRef: null });
            const before = await readMemoryDocInLibrary({ store, artifactId: created.artifactId });
            homes.answer(homeId, `/v1/artifacts/${created.artifactId}/access/grants`, { body: {
                artifactId: created.artifactId, ownerAccountId: 'account-a', access: 'owner', grants: [{
                    principal: { kind: 'team', teamId: 'team-a' }, accessLevel: 'view',
                    createdByAccountId: 'account-a', createdAt: 1, display: { name: 'Team' },
                }],
            } });
            homes.answer(homeId, `/v1/public-shares?subjectKind=artifact&subjectId=${created.artifactId}`, { body: { publicShares: [] } });
            const input = MemoryRememberInputV1Schema.parse({ ref: { kind: 'doc', artifactId: created.artifactId, serverId: homeId },
                expectedRevision: before.revision, text: reviewedText,
                duplicateChoice: { kind: 'keep_both', expectedRevision: before.revision } });
            let artifactId: string;
            if (signed) {
                ({ artifactId } = await invitationApproval('memory.remember', true, false, undefined, input));
                answerApprovalResultDelivery(artifactId);
            } else {
                const proposed = await executor.execute('memory.remember', input, {
                    surface: 'cli', authority: 'account_automation', serverId: homeId,
                    actionCaller: { kind: 'host' }, actionRequestId: 'unsigned-memory-remember',
                });
                expect(proposed, JSON.stringify(proposed)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
                if (!proposed.ok) throw new Error(proposed.error);
                const { ActionApprovalRequestCreatedResultSchema } = await import('@happier-dev/protocol/actions/actionExecutionResult');
                ({ artifactId } = ActionApprovalRequestCreatedResultSchema.parse(proposed.result));
            }
            const origin = persistedApproval(artifactId);
            const decide = () => executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());

            const decided = await decide();
            expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
            await decide();

            const after = await readMemoryDocInLibrary({ store, artifactId: created.artifactId });
            if (!('body' in after)) throw new Error('Expected the Memory document index');
            expect(after.body.index.map(fact => fact.text)).toEqual([originalText, reviewedText]);
            expect(after.revision).toEqual({ headerVersion: before.revision.headerVersion + 1, bodyVersion: before.revision.bodyVersion + 1 });
            expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', execution: { ok: true },
                executionOriginV1: origin.v === 2 ? origin.executionOriginV1 : undefined });
            expect(outgoing).toEqual([]);
            expect(homes.requestsFor('/v1/actions/approval.request.decide')).toEqual([]);
        } finally { account.dispose(); }
    });

    it.each([
        { actionId: 'mcp.servers.signIn.start', input: { serverId: 'oauth-server' }, currentInventory: 'none' },
        { actionId: 'teams.credentials.externalKeys.create', input: {
            resourceId: 'resource-1', teamMembershipId: 'membership-1', keyId: '123e4567-e89b-42d3-a456-426614174000',
            label: { content: { t: 'plain', v: 'CLI key' }, recipients: [] },
        }, currentInventory: 'current' },
        { actionId: 'teams.credentials.externalKeys.create', input: {
            resourceId: 'resource-1', teamMembershipId: 'membership-1', keyId: '123e4567-e89b-42d3-a456-426614174000',
            label: { content: { t: 'plain', v: 'CLI key' }, recipients: [] },
        }, currentInventory: 'failed-refresh' },
    ] as const)('returns blocking $actionId approval to the live originating daemon ($currentInventory inventory)', async ({ actionId, input, currentInventory }) => {
        const { createPlainMachineRowFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const machineId = 'machine-exact';
        const machineRow = { ...createPlainMachineRowFixture({ id: machineId, accountId: 'account-a' }),
            installationId: 'installation-1', installationPublicKey: encodeBase64(installation.publicKey, 'base64'),
            revokedAt: null, replacedByMachineId: null, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER };
        homes.answer(homeId, '/v1/machines', { body: [machineRow] });
        homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine: {
            ...createPlainMachineRowFixture({ id: machineId, accountId: 'account-a' }),
            id: machineId, kind: 'persistent', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
        } } });
        if (currentInventory !== 'none') {
            const { sync } = await import('@/sync/sync');
            await sync.refreshMachines();
            if (currentInventory === 'failed-refresh') {
                homes.answer(homeId, '/v1/machines', { status: 503, body: {} });
                await expect(sync.refreshMachines()).rejects.toThrow();
                // A failed list does not revoke an already admitted own-Machine
                // row. Keep the HTTP failure installed through the decision.
                const { resolveFreshMachineAdministrationExecutionTarget } = await import('@/sync/domains/machines/administration/useTargetSelection');
                expect(resolveFreshMachineAdministrationExecutionTarget({ serverIdentityId: 'srv_approval_home', machineId }, {
                    intent: 'retry', accountScope: { serverId: homeId, accountId: 'account-a' },
                })).toMatchObject({ machine: { id: machineId, availability: { kind: 'available' },
                    access: { accessState: 'ready', custodian: { accountId: 'account-a' } } } });
            }
            homes.requests.length = 0;
        }
        const artifactId = `blocking-${actionId}`;
        const target = { kind: 'machine' as const, machineId };
        const requestId = `request-${actionId}`;
        const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'signed-live-daemon', installationRecipient: installationRecipientAnswerFixture(installation, 'installation-1'), binding: {
            accountId: 'account-a', authentication: { kind: 'account', tokenEpoch: 0 }, serverIdentityId: 'srv_approval_home',
            machineId, installationId: 'installation-1', custodianAccountId: 'account-a', accountEncryptionMode: 'plain',
            actionId, requestId, target, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1({ v: 1, requestId, target,
                input: projectNativeJsonValueForTransport(input) }),
        } });
        await seedApproval(artifactId, ApprovalRequestSchema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'cli' }, requestedSurface: 'cli',
            approval: { flow: 'blocking', result: 'required' },
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                serverId: homeId, serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                machineId, actionId, requestId, target, externalActionExecutionAuthorization: authorization,
                externalActionInputSignature: signExternalActionApprovalInputV1({ authorizationToken: authorization.token,
                    actionId, input, target, privateKey: installation.secretKey }) },
            actionId, actionArgs: getActionSpec(actionId).inputSchema.parse(input), summary: 'Live result requested by CLI',
        }));
        homes.answer(homeId, '/v1/actions/approval.request.decide', { select: body => {
            // Only the remote daemon acknowledgement is substituted. The app's
            // replay decision, Home proof, strict request and Artifact CAS are real.
            const carried = ExternalActionRequestEnvelopeV1Schema.parse(body);
            expect(getActionSpec('approval.request.decide').inputSchema.parse(carried.input))
                .toEqual({ artifactId, decision: 'approve', serverIdentityId: 'srv_approval_home', originServerId: homeId });
            expect(carried.target).toEqual({ kind: 'machine', machineId });
            return { body: { v: 1, actionId: 'approval.request.decide', requestId: carried.requestId,
                execution: { ok: true, result: { ok: true, status: 'approved' } } } };
        } });

        const result = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());

        expect(result, JSON.stringify({ result, paths: homes.requests.map(request => request.path),
            methods: outgoing.map(request => request.method) })).toMatchObject({ ok: true, result: { status: 'approved' } });
        expect(homes.requestsFor('/v1/actions/approval.request.decide')).toHaveLength(1);
        const machineReads = homes.requests.filter(request => request.path.startsWith('/v1/machines'));
        if (currentInventory === 'none') expect(machineReads.length).toBeGreaterThan(0);
        else expect(machineReads).toHaveLength(0);
        expect(outgoing).toEqual([]);
        // The daemon holding the waiter records the decision and resumes the original caller; the app writes
        // nothing itself, so there is one place that decides and the caller is not stranded with redacted history.
        // The daemon side of this order (record approve, run once, end executed) is proven through its real
        // executor in the Workflow Ask and signed SDK cases (coordinator.actionApproval, remoteDecider.composed).
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'open' });
        expect(persistedApproval(artifactId)).not.toHaveProperty('execution');
    });

    it.each([
        { surface: 'ui', decision: 'reject', status: 'rejected' },
        { surface: 'voice', decision: 'reject', status: 'rejected' },
        { surface: 'ui', decision: 'cancel', status: 'canceled' },
        { surface: 'voice', decision: 'cancel', status: 'canceled' },
    ] as const)('publishes a $status deferred Override from $surface through the asking Session Machine', async ({ surface, decision, status }) => {
        const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
        const artifactId = 'deferred-override-result';
        const machineId = 'requester-machine';
        const selected = { automationId: 'review', triggerId: 'before', triggerRevision: 1, workflowId: 'workflow',
            workflowRevision: 1, ownerAccountId: 'account-a', actionIds: ['session.title.set'],
            phase: 'before', mode: 'wait', onFailure: 'ask' };
        const run = { automationId: selected.automationId, triggerId: selected.triggerId, runId: 'failed-check' };
        const original = approvalRequest();
        if (original.v !== 2) throw new Error('Expected a current approval');
        await seedApproval(artifactId, ApprovalRequestV2Schema.parse({
            ...original, createdBy: { surface: 'agent', sessionId: 's1' }, requestedSurface: 'agent',
            approval: { flow: 'deferred', result: 'optional' },
            executionOriginV1: { ...original.executionOriginV1, surface: 'agent', machineId: 'effect-machine',
                requesterSessionMachineId: machineId, accountId: 'account-a',
                serverIdentityId: 'srv_approval_home', caller: { kind: 'session', sessionId: 's1', starterDepth: 0, turnDepth: 0 } },
            automaticChecks: { phase: 'override', humanApprovalRequired: false, selectionStatus: 'ready', subjects: [],
                selected: [selected], consents: [], notices: [], runs: [run],
                results: [{ ...run, outcome: 'failed', reason: 'command_failed' }] },
        }));
        const machine = { ...createPlainMachineRowFixture({ id: machineId, accountId: 'account-a' }), kind: 'persistent',
            dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER };
        homes.answer(homeId, '/v1/machines', { body: [machine] });
        homes.answer(homeId, '/v1/machines/' + machineId, { body: { machine } });
        await connectPermissionTransport();
        const transcript = new Map<string, unknown>();
        const origin = createActionExecutor({
            approvalsGet: async ({ artifactId }) => persistedApproval(artifactId),
            approvalsUpdate: async () => { throw new Error('Terminal replay must preserve the decision'); },
            sessionSendMessage: async ({ sessionId, localId, message }) => {
                transcript.set(sessionId + ':' + localId, JSON.parse(message));
                return { status: 'accepted', localId };
            },
        });
        rpcResponder = ({ method, params }) => {
            expect(method).toBe(machineId + ':' + RPC_METHODS.APPROVAL_REQUEST_REPLAY_APPROVED);
            expect(params).toEqual({ artifactId });
            return origin.replayApprovedApprovalRequest({ artifactId, callerAuthority: 'present_user',
                currentAccount: { accountId: 'account-a', serverId: homeId, serverIdentityId: 'srv_approval_home' } });
        };

        const result = await executor.execute('approval.request.decide', { artifactId, decision }, { ...context(), surface });
        expect(persistedApproval(artifactId)).toMatchObject({ status });
        const delivered = transcript.get('s1:approval-result:' + artifactId);
        expect(delivered, JSON.stringify(result)).toMatchObject({ artifactId, status });
        if (decision === 'reject') {
            expect(persistedApproval(artifactId)).toMatchObject({ decision: { kind: decision } });
            expect(delivered).toMatchObject({ execution: { ok: false, effectAttempted: false,
                errorCode: 'action_interception_rejected', details: { message: 'command_failed' } } });
        } else {
            expect(delivered).not.toHaveProperty('execution');
        }
        expect(result).toMatchObject({ ok: true, result: { status, delivery: { status: 'accepted' } } });
    });

    it.each([
        { name: 'answered', actionId: 'discussion.create', lost: false },
        { name: 'answered', actionId: 'discussion.second_opinion.start', lost: false },
        { name: 'connection lost while it ran', actionId: 'discussion.second_opinion.start', lost: true },
    ] as const)('returns an approved $actionId to the approver and to the Session that asked ($name)', async ({ actionId, lost }) => {
        const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        const artifactId = `session-discussion-${lost ? 'lost' : 'answered'}-${actionId}`;
        const machineId = 'machine-exact';
        const original = approvalRequest();
        if (original.v !== 2) throw new Error('Expected a current approval');
        const discussion = { serverId: 'srv_approval_home', discussionId: 'discussion-1' };
        const source = { kind: 'session', message: { kind: 'session', session: { serverId: 'srv_approval_home', sessionId: 's1' }, messageId: 'answer' } };
        const actionArgs = actionId === 'discussion.create' ? { title: 'Release', creationLocalId: 'create-1',
            firstMessage: { localId: 'first-1', content: { v: 1, parts: [{ t: 'text', text: 'What should we check?' }] } } }
            : { intent: 'ask', title: 'Release', question: 'Is this right?', source,
                reviewers: [{ selection: { kind: 'session', session: { serverId: 'srv_approval_home', sessionId: 'reviewer' } } }],
                retry: { creationLocalId: 'create-1', quoteLocalId: 'quote-1', questionLocalId: 'ask-1' },
                confirmedPreview: { source, sourceContentReady: true, sourceAudienceAccountIds: ['account-a'], discussionAudienceAccountIds: ['account-a'],
                    missingDiscussionSourceAccountIds: [], discussionDisclosure: { ok: true }, canGrantSource: true, reviewers: [] } };
        expect(getActionSpec(actionId).inputSchema.safeParse(actionArgs).error).toBeUndefined();
        const answer = actionId === 'discussion.create' ? { ok: true, discussion }
            : { status: 'asked', mode: 'ask', discussion, messageRef: { kind: 'discussion', discussion, messageId: 'message-1' }, grantedAccountIds: [] };
        const open = ApprovalRequestV2Schema.parse({
            ...original, createdBy: { surface: 'agent', sessionId: 's1' }, requestedSurface: 'agent', approval: { flow: 'deferred', result: 'optional' },
            executionOriginV1: { ...original.executionOriginV1, surface: 'agent', serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                machineId, requesterSessionMachineId: machineId, target: { kind: 'machine', machineId }, actionId,
                caller: { kind: 'session', sessionId: 's1', starterDepth: 0, turnDepth: 0 } },
            actionId, actionArgs, summary: 'Ask in a Discussion',
        });
        await seedApproval(artifactId, open);
        const machine = { ...createPlainMachineRowFixture({ id: machineId, accountId: 'account-a' }), kind: 'persistent',
            installationId: 'installation-1', installationPublicKey: encodeBase64(installation.publicKey, 'base64'),
            dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER };
        homes.answer(homeId, '/v1/machines', { body: [machine] });
        homes.answer(homeId, '/v1/machines/' + machineId, { body: { machine } });
        await connectPermissionTransport();
        // The computer saves its request at the Home; the approver's screen is not part of that.
        let version = 1;
        const save = async (change: Partial<typeof open>) => {
            const next = ApprovalRequestV2Schema.parse({ ...open, ...change, decision: { kind: 'approve', decidedAtMs: 2, authority: 'present_user' } });
            const saved = await homes.artifacts(homeId).handle(`/v1/artifacts/${artifactId}`, { method: 'POST', body: JSON.stringify({
                header: encodePlainArtifactStoredContent(buildApprovalRequestArtifactHeaderV1(next)),
                body: encodePlainArtifactStoredContent({ body: JSON.stringify(next) }), expectedHeaderVersion: version, expectedBodyVersion: version }) });
            expect(await saved?.json()).toMatchObject({ success: true });
            version++;
        };
        const execution = { executedAtMs: 3, ok: true as const, result: answer };
        homes.answer(homeId, '/v1/actions/approval.request.decide', { select: async body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
            await save({ status: lost ? 'executing' : 'executed', ...(lost ? {} : { execution }) });
            return lost ? { dispatchThenFail: true } : { body: { v: 1, actionId: 'approval.request.decide', requestId: envelope.requestId,
                execution: { ok: true, result: { ok: true, status: 'executed', execution } } } };
        } });
        const received: unknown[] = [];
        const origin = createActionExecutor({
            approvalsGet: async () => persistedApproval(artifactId), approvalsUpdate: async () => ({ ok: true }),
            sessionSendMessage: async ({ sessionId, localId, message }) => {
                received.push({ sessionId, localId, message: JSON.parse(message) });
                return { status: 'accepted', localId };
            },
        });
        rpcResponder = ({ method }) => {
            expect(method).toBe(`${machineId}:${RPC_METHODS.APPROVAL_REQUEST_REPLAY_APPROVED}`);
            return origin.replayApprovedApprovalRequest({ artifactId, callerAuthority: 'present_user',
                currentAccount: { accountId: 'account-a', serverId: homeId, serverIdentityId: 'srv_approval_home' } });
        };

        const deciding = executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        if (lost) {
            await vi.waitFor(() => expect(persistedApproval(artifactId).status).toBe('executing'));
            expect(await Promise.race([deciding, new Promise(resolve => setTimeout(resolve, 100, 'still running'))])).toBe('still running');
            await save({ status: 'executed', execution });
            publishHomeAccountChange(homeId, [artifactId], { changeKinds: ['artifact'] });
        }
        const result = await deciding;

        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed',
            execution: { ok: true, result: { discussion } }, delivery: { status: 'accepted' } } });
        expect(received).toEqual([{ sessionId: 's1', localId: `approval-result:${artifactId}`, message: expect.objectContaining({
            artifactId, actionId, status: 'executed', execution: expect.objectContaining({ ok: true, result: expect.objectContaining({ discussion }) }) }) }]);
        expect(homes.requestsFor('/v1/actions/approval.request.decide')).toHaveLength(1);
    });

    /** A finished signed request as settlement leaves it: the inputs are cleared, the recorded result stays. */
    async function seedFinishedSessionAsk(input: Readonly<{ artifactId: string; requesterAccountId?: string; managed?: boolean;
        online?: boolean; withoutSignIn?: boolean; role?: 'use' | 'manage'; delivery?: unknown; undecided?: boolean; stopped?: boolean }>): Promise<void> {
        const { createSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const { createPlainSessionWithDisplayRecordFixture } = await import('@/dev/testkit/fixtures/sessionDisplayFixtures');
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { resolveMachineReachability } = await import('@/sync/domains/machines/reachability/machineReachability');
        const { storage } = await import('@/sync/domains/state/storage');
        const session = createSessionFixture({ id: 's1', serverId: connection.serverId, active: !input.stopped,
            metadata: { machineId: 'machine-exact', path: '/repo', host: 'tester.local' } });
        storage.setState({ sessions: { s1: session } });
        const sessionAnswer = { body: { session: createPlainSessionWithDisplayRecordFixture({ id: 's1', active: !input.stopped, metadata: session.metadata }) } };
        homes.answer(homeId, '/v2/sessions/s1', sessionAnswer);
        homes.answer(homeId, '/v2/sessions/s1?accessProjectionVersion=1', sessionAnswer);
        const machine = createMachineFixture({ id: 'machine-exact', active: input.online === true, activeAt: Date.now(),
            presenceProtocolVersion: 1, storageMode: 'plain', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
            managedMachineRef: input.managed ? { homeId: 'srv_approval_home', managedId: 'managed-a' } : null,
            ...(input.withoutSignIn ? { access: { custodian: { accountId: 'account-b', displayName: 'Owner' }, role: input.role ?? 'manage',
                resourceMode: 'plain' as const, accessState: 'ready' as const, sessionStart: 'scoped' as const } } : {}) });
        const row = createPlainMachineRowFixture({ id: 'machine-exact', accountId: 'account-a', machine });
        homes.answer(homeId, '/v1/machines', { body: [row] });
        homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine: row } });
        storage.getState().applyMachines([machine], true, { sourceServerId: connection.serverId });
        if (!input.online) {
            const stored = storage.getState().machines['machine-exact'];
            if (!stored) throw new Error('Expected the stored Machine');
            expect(resolveMachineReachability({ serverId: connection.serverId, accountId: 'account-a' }, stored)).toBe('unreachable');
        }
        const { buildSettledSignedSessionApprovalOrigin } = await import('@/dev/testkit/fixtures/signedSessionApprovalOrigin');
        await seedApproval(input.artifactId, ApprovalRequestV2Schema.parse({
            v: 2, status: input.undecided ? 'open' : 'executed', createdAtMs: 1, updatedAtMs: 2,
            createdBy: { surface: 'agent', sessionId: 's1' }, requestedSurface: 'agent',
            approval: { flow: 'deferred', result: 'optional' },
            executionOriginV1: buildSettledSignedSessionApprovalOrigin({ serverId: homeId, serverIdentityId: 'srv_approval_home',
                accountId: 'account-a', requesterAccountId: input.requesterAccountId, sessionId: 's1', machineId: 'machine-exact',
                installationId: 'installation-1', installationPrivateKey: installation.secretKey, reason: 'Investigating' }),
            actionId: 'session.status.set_reason', actionArgs: input.undecided ? { sessionId: 's1', reason: 'Investigating' } : null, summary: 'Set status',
            ...(input.undecided ? {} : { decision: { kind: 'approve', decidedAtMs: 1, authority: 'present_user' },
                execution: { executedAtMs: 2, ok: true, result: { ok: true, sessionId: 's1', reason: 'Investigating', version: 2 } } }),
            ...(input.delivery === undefined ? {} : { delivery: input.delivery }),
        }));
    }
    function answerHomeQueue(artifactId: string): unknown[] {
        const queued: unknown[] = [];
        homes.answer(homeId, '/v2/sessions/s1/pending', { select: input => {
            queued.push(input);
            return { body: { requestedAction: { v: 1, kind: 'enqueue' }, pending: { localId: `approval-result:${artifactId}` } } };
        } });
        return queued;
    }
    const awayDelivery = { status: 'rejected', code: 'session_input_target_unavailable', effectAttempted: false,
        failureCause: { phase: 'approval.result.delivery', errorClass: 'Error', errorCode: 'machine_offline', httpStatus: null } };
    const unsureDelivery = (artifactId: string) => ({ status: 'outcomeUnknown', localId: `approval-result:${artifactId}`,
        code: 'session_input_settlement_outcome_unknown' });
    const sendAgain = (artifactId: string) => executor.execute('approval.request.decide', { artifactId, decision: 'approve' },
        { ...context(), authority: 'present_user' as const });

    it.each([
        { name: 'done', decision: 'approve', outcome: { status: 'executed', execution: { executedAtMs: 3, ok: true, result: { ticket: 7 } } } },
        { name: 'failed', decision: 'approve', outcome: { status: 'failed', execution: { executedAtMs: 3, ok: false, errorCode: 'ticket_closed', error: 'ticket_closed' } } },
        { name: 'declined', decision: 'reject', outcome: { status: 'rejected' } },
        { name: 'unsigned Ask from a guest with Full access', decision: 'approve', guest: true,
            outcome: { status: 'executed', execution: { executedAtMs: 3, ok: true, result: { ticket: 7 } } } },
    ] as const)('returns what the computer answered for a plugin Action to the Session that asked, once ($name)', async scenario => {
        const { decision, outcome } = scenario;
        const guest = 'guest' in scenario;
        const { buildSettledSignedSessionApprovalOrigin } = await import('@/dev/testkit/fixtures/signedSessionApprovalOrigin');
        const artifactId = 'plugin-session-ask';
        // The Session and its computer are the ones of the other finished request.
        await seedFinishedSessionAsk({ artifactId: 'other-request', withoutSignIn: guest, online: guest, role: 'use' });
        if (guest) {
            // The foreign computer lacks this Account's material on the private daemon replay RPC.
            rpcResponder = () => ({ ok: false, errorCode: 'requester_account_material_unavailable',
                error: 'requester_account_material_unavailable', effectAttempted: false });
        }
        const invoke = { action: { pluginId: 'acme.tickets', localId: 'write' }, input: { title: 'private operand' } };
        const { externalActionExecutionAuthorization, requesterSessionMachineId, ...unsignedOrigin } =
            buildSettledSignedSessionApprovalOrigin({ serverId: homeId, serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                sessionId: 's1', machineId: 'machine-exact', installationId: 'installation-1', installationPrivateKey: installation.secretKey,
                reason: '', invoke });
        const open = TargetActionApprovalRequestV1Schema.parse({
            v: 1, kind: 'plugin_target_action', status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'agent', sessionId: 's1' }, requestedSurface: 'agent', qualifiedActionId: 'acme.tickets/actions/write',
            input: invoke.input, secretInputPaths: [], sourceCustody: { kind: 'development', registeredRootId: 'tickets' },
            policyFingerprint: 'b'.repeat(64), subjectFingerprint: 'c'.repeat(64), summary: 'Write a ticket',
            replayPlacement: { serverId: homeId, machineId: 'machine-exact', defaultSessionId: 's1' },
            executionOriginV1: { ...unsignedOrigin, sessionId: 's1',
                ...(guest ? {} : { externalActionExecutionAuthorization, requesterSessionMachineId }) },
        });
        const content = (request: typeof open) => ({ header: encodePlainArtifactStoredContent(buildTargetActionApprovalArtifactHeaderV1(request)),
            body: encodePlainArtifactStoredContent({ body: JSON.stringify(request) }) });
        const artifacts = homes.artifacts(homeId);
        expect((await artifacts.handle('/v1/artifacts', { method: 'POST', body: JSON.stringify({ id: artifactId, ...content(open),
            dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER }) }))?.ok).toBe(true);
        const settled = TargetActionApprovalRequestV1Schema.parse({ ...open, ...outcome, updatedAtMs: 3,
            decision: { kind: decision, decidedAtMs: 2, authority: 'present_user', decidingAccountId: 'account-a' } });
        // The computer runs the Action and saves its request before it answers this app.
        const settleOnComputer = async () => {
            const saved = await artifacts.handle(`/v1/artifacts/${artifactId}`, { method: 'POST', body: JSON.stringify({ ...content(settled),
                expectedHeaderVersion: 1, expectedBodyVersion: 1 }) });
            expect(await saved?.json()).toMatchObject({ success: true });
            return { ok: true, ...outcome };
        };
        if (guest) {
            const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
            await answerExternalActionAccountForHome(homes, homeId, {
                actionId: 'approval.request.decide', machineId: 'machine-exact', sessionId: 's1', tokenEpoch: 0,
                custodian: { accountId: 'account-b', displayName: 'Owner' }, sharedMachineRole: 'use', accessClass: 'full', sessionStart: 'scoped',
                requesterInvocation: 'credentials',
                execute: async input => {
                    expect(input).toMatchObject({ artifactId, decision });
                    return await settleOnComputer();
                },
            });
        } else {
            homes.answer(homeId, '/v1/actions/approval.request.decide', { select: async body => {
                const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
                return { body: { v: 1, actionId: 'approval.request.decide', requestId: envelope.requestId,
                    execution: { ok: true, result: await settleOnComputer() } } };
            } });
        }
        const queued = answerHomeQueue(artifactId);

        const result = await executor.execute('approval.request.decide', { artifactId, decision }, { ...context(), authority: 'present_user' });

        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: outcome.status, delivery: { status: 'accepted' } } });
        expect(queued).toEqual([expect.objectContaining({ localId: `approval-result:${artifactId}`, requestedAction: { v: 1, kind: 'enqueue' } })]);
        expect(homes.requestsFor('/v1/actions/approval.request.decide')).toHaveLength(1);
        if (guest) expect(outgoing).toEqual([]);
        const message = JSON.parse((queued[0] as { content: { v: { content: { text: string } } } }).content.v.content.text);
        expect(message).toMatchObject({ artifactId, actionId: 'acme.tickets/actions/write', status: outcome.status });
        expect(message.execution?.errorCode).toBe('execution' in outcome && outcome.execution?.ok === false ? 'ticket_closed' : undefined);
        expect(JSON.stringify(queued)).not.toContain('private operand');
        expect(JSON.parse(artifacts.readPlainBody(artifactId)!)).toMatchObject({ status: outcome.status, delivery: { status: 'accepted' } });
    });

    it('keeps a finished result at the Home once while the computer is away, as host input of the Account that asked', async () => {
        const artifactId = 'deferred-session-result';
        await seedFinishedSessionAsk({ artifactId });
        const queued = answerHomeQueue(artifactId);
        for (let attempt = 0; attempt < 2; attempt++) {
            const result = await executor.replayApprovedApprovalRequest({ artifactId, callerAuthority: 'present_user',
                currentAccount: { accountId: 'account-a', serverId: homeId, serverIdentityId: 'srv_approval_home' } });
            expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true },
                delivery: { status: 'accepted' } } });
        }
        expect(queued).toEqual([expect.objectContaining({ localId: `approval-result:${artifactId}`,
            targetMachineId: 'machine-exact', requestedAction: { v: 1, kind: 'enqueue' } })]);
        // The daemon derives the requester of an Account-queued message from its sender and refuses one that names it.
        expect(queued[0]).toMatchObject({ content: { t: 'plain', v: { role: 'user', meta: {
            sentFrom: 'cli', source: 'ui', happierProvenanceV1: { v: 1, kind: 'host', producer: 'happierMcp' },
            happierInputRequestV1: { v: 1, producer: 'happierMcp', caller: { kind: 'host' }, permission: {} } } } } });
        expect(JSON.stringify(queued[0])).not.toContain('actionRequestAttributionV1');
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', execution: { ok: true }, delivery: { status: 'accepted' } });
        expect(outgoing).toEqual([]);
        // Keeping it at the Home asks the computer for nothing, not even for its Action description.
        expect(homes.requests.filter(request => request.path.startsWith('/v1/actions/'))).toEqual([]);
    });

    it.each([false, true])('leaves a finished result at the Home for a computer that runs the Session without the sign-in (managed: %s)', async managed => {
        const artifactId = 'result-without-sign-in';
        await seedFinishedSessionAsk({ artifactId, online: true, withoutSignIn: true, managed });
        const queued = answerHomeQueue(artifactId);
        const result = await executor.replayApprovedApprovalRequest({ artifactId, callerAuthority: 'present_user',
            currentAccount: { accountId: 'account-a', serverId: homeId, serverIdentityId: 'srv_approval_home' } });
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed', delivery: { status: 'accepted' } } });
        expect(queued).toEqual([expect.objectContaining({ localId: `approval-result:${artifactId}`, requestedAction: { v: 1, kind: 'enqueue' } })]);
        expect(outgoing).toEqual([]);
    });

    it('never queues a result under the approving Account when another Account asked', async () => {
        const artifactId = 'result-kept-on-its-route';
        await seedFinishedSessionAsk({ artifactId, requesterAccountId: 'account-b' });
        const queued = answerHomeQueue(artifactId);
        // Pressing again while the computer is still away keeps the answer, so the person can press once more.
        for (let attempt = 0; attempt < 2; attempt++) {
            const result = await sendAgain(artifactId);
            expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed', delivery: { status: 'rejected' } } });
        }
        expect(queued).toEqual([]);
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', delivery: { status: 'rejected' } });
    });

    it.each(['rejected', 'outcomeUnknown'] as const)('sends only the answer again after %s, also on two quick presses', async status => {
        const artifactId = `send-again-${status}`;
        await seedFinishedSessionAsk({ artifactId, delivery: status === 'rejected' ? awayDelivery : unsureDelivery(artifactId) });
        const before = persistedApproval(artifactId);
        const queued = answerHomeQueue(artifactId);
        const results = await Promise.all([sendAgain(artifactId), sendAgain(artifactId)]);
        for (const result of results) {
            expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed', delivery: { status: 'accepted' } } });
        }
        expect(queued.length).toBeGreaterThan(0);
        expect(new Set(queued.map(input => (input as { localId: string }).localId))).toEqual(new Set([`approval-result:${artifactId}`]));
        const after = persistedApproval(artifactId);
        expect(after).toMatchObject({ status: 'executed', delivery: { status: 'accepted' } });
        // The Action's one run is untouched: same recorded execution, no Machine call, no Action request.
        expect(after).toMatchObject({ execution: before.execution, decision: before.decision });
        expect(outgoing).toEqual([]);
        expect(homes.requestsFor('/v1/actions/session.status.set_reason')).toEqual([]);
    });

    it.each([
        ['action.spec.get', false], ['session.message.send', false], ['action.spec.get', true], ['session.message.send', true],
    ] as const)('keeps the answer at the Home when the computer drops off at %s (cloud computer: %s)', async (refusedAt, managed) => {
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { actionSpecToActionDefinitionV1 } = await import('@happier-dev/protocol/actions/actionCatalog');
        const { ActionExecuteFailureSchema } = await import('@happier-dev/protocol/actions/actionExecutionResult');
        const artifactId = `dropped-off-${refusedAt}-${managed}`;
        await seedFinishedSessionAsk({ artifactId, online: true, managed });
        const queued = answerHomeQueue(artifactId);
        // The Home's answer while it still lists the computer as online but its connection is gone.
        const away = { ok: false as const, errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE, error: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE };
        rpcAcknowledgement = away;
        for (const actionId of ['action.spec.get', 'session.message.send'] as const) {
            await answerExternalActionAccountForHome(homes, homeId, { actionId, machineId: 'machine-exact', tokenEpoch: 0,
                execute: () => actionId === refusedAt ? away : { actionSpec: actionSpecToActionDefinitionV1(
                    getActionSpec('session.message.send'), { surface: 'ui', includeOutputSchema: false }) },
                failure: value => {
                    const failure = ActionExecuteFailureSchema.safeParse(value);
                    return failure.success ? failure.data : null;
                } });
        }
        const result = await sendAgain(artifactId);
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed', delivery: { status: 'accepted' } } });
        expect(homes.requestsFor(`/v1/actions/${refusedAt}`).length).toBeGreaterThan(0);
        expect(queued).toHaveLength(1);
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', delivery: { status: 'accepted' } });
    });

    it('keeps a finished answer at Home when the App loses the Computer schema response', async () => {
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const artifactId = 'result-after-schema-connection-loss';
        await seedFinishedSessionAsk({ artifactId, online: true });
        const before = persistedApproval(artifactId);
        const queued = answerHomeQueue(artifactId);
        await answerExternalActionAccountForHome(homes, homeId, {
            actionId: 'action.spec.get', machineId: 'machine-exact', tokenEpoch: 0,
            execute: () => { throw new Error('The disconnected response boundary owns this request'); },
        });
        // The network drops a read response. The production transport supplies its reachability cause.
        homes.answer(homeId, 'POST /v1/actions/action.spec.get', { dispatchThenFail: true });

        const result = await sendAgain(artifactId);

        expect(homes.requestsFor('/v1/actions/action.spec.get')).toHaveLength(1);
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed', delivery: { status: 'accepted' } } });
        expect(queued).toEqual([expect.objectContaining({ localId: `approval-result:${artifactId}` })]);
        expect(persistedApproval(artifactId)).toMatchObject({ execution: before.execution, decision: before.decision,
            delivery: { status: 'accepted' } });
        expect(homes.requestsFor('/v1/actions/session.message.send')).toEqual([]);
        expect(outgoing).toEqual([]);
    });

    it.each([
        ['reject', false, false, 'rejected'], ['reject', true, false, 'rejected'], ['cancel', true, false, 'canceled'], ['reject', true, true, 'rejected'],
    ] as const)('tells the Agent of a %s once when the App loses the computer after the decision (cloud computer: %s, asleep: %s)', async (decision, managed, stopped, status) => {
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const artifactId = `declined-${decision}-${managed}-${stopped}`;
        await seedFinishedSessionAsk({ artifactId, online: true, managed, stopped, undecided: true });
        const queued = answerHomeQueue(artifactId);
        await answerExternalActionAccountForHome(homes, homeId, {
            actionId: 'action.spec.get', machineId: 'machine-exact', tokenEpoch: 0,
            execute: () => { throw new Error('The disconnected response boundary owns this request'); },
        });
        homes.answer(homeId, 'POST /v1/actions/action.spec.get', { dispatchThenFail: true });

        const decide = () => executor.execute('approval.request.decide', { artifactId, decision }, { ...context(), authority: 'present_user' });
        const result = await decide();

        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status, delivery: { status: 'accepted' } } });
        await decide();
        expect(queued).toEqual([expect.objectContaining({ localId: `approval-result:${artifactId}`, requestedAction: { v: 1, kind: 'enqueue' } })]);
        const message = JSON.parse((queued[0] as { content: { v: { content: { text: string } } } }).content.v.content.text);
        expect(message).toMatchObject({ artifactId, status });
        // The computer's own route would have woken it for this message, so the Home is asked to.
        expect((queued[0] as { resumeWhenAvailable?: boolean }).resumeWhenAvailable).toBe(stopped ? true : undefined);
        expect(persistedApproval(artifactId)).toMatchObject({ status, delivery: { status: 'accepted' } });
        expect(homes.requestsFor('/v1/actions/session.status.set_reason')).toEqual([]);
    });

    it('refuses the asking agent that tries to send its own result again', async () => {
        const artifactId = 'agent-send-again';
        await seedFinishedSessionAsk({ artifactId, delivery: awayDelivery });
        const queued = answerHomeQueue(artifactId);
        const result = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, {
            surface: 'agent', authority: 'account_automation', serverId: homeId, defaultSessionId: 's1',
            actionCaller: { kind: 'session', sessionId: 's1', starterDepth: 0, turnDepth: 0 }, actionRequestId: 'agent-press' });
        expect(result.ok).toBe(false);
        expect(queued).toEqual([]);
        expect(persistedApproval(artifactId)).toMatchObject({ delivery: awayDelivery });
    });

    it.each([
        ['the same text is already there', true, 'alreadyAccepted'],
        ['a different text is there', false, 'rejected'],
    ] as const)('after an unsure first send that did arrive, sending again runs nothing and compares the text: %s', async (_case, same, status) => {
        const artifactId = 'answer-already-there';
        await seedFinishedSessionAsk({ artifactId, delivery: unsureDelivery(artifactId) });
        const before = persistedApproval(artifactId);
        const localId = `approval-result:${artifactId}`;
        let sent = '';
        homes.answer(homeId, '/v2/sessions/s1/pending', { select: input => {
            sent = (input as { content: { v: { content: { text: string } } } }).content.v.content.text;
            return { status: 400, body: { error: 'session_input_idempotency_conflict', code: 'session_input_idempotency_conflict' } };
        } });
        homes.answer(homeId, `/v2/sessions/s1/messages/by-local-id/${encodeURIComponent(localId)}`, { select: () => ({ body: { message: {
            id: 'message-1', seq: 1, localId, createdAt: 3, updatedAt: 3,
            content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: same ? sent : 'Something else' } } } } } }) });
        const result = await sendAgain(artifactId);
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed', delivery: { status } } });
        expect(persistedApproval(artifactId)).toMatchObject({ delivery: { status } });
        // The Home refused a second copy under the same key, and the Action's one run is untouched.
        expect(persistedApproval(artifactId)).toMatchObject({ execution: before.execution, decision: before.decision });
        expect(outgoing).toEqual([]);
        expect(homes.requestsFor('/v1/actions/session.status.set_reason')).toEqual([]);
    });

    it('replays a signed Session client proposal with the approving app authority and no daemon carrier', async () => {
        const { artifactId } = await invitationApproval('ui.voice_global.get', true, true);
        answerApprovalResultDelivery(artifactId);
        const { captureActionAccountContext } = await import('./actionAccountContext');
        const { normalizeActionsSettingsV1 } = await import('@happier-dev/protocol/actions/actionSettings');
        const { storage } = await import('@/sync/domains/state/storage');
        const { settingsParse } = await import('@/sync/domains/settings/settings');
        const account = await captureActionAccountContext(homeId);
        try {
            // A newer external Settings fact disables agent ingress; it must not
            // veto the approving person's separate UI invocation of the proposal.
            const settings = normalizeActionsSettingsV1(storage.getState().settings.actionsSettingsV1);
            const next = settingsParse({ ...storage.getState().settings, actionsSettingsV1: { ...settings,
                actions: { ...settings.actions, 'ui.voice_global.get': { disabledSurfaces: ['agent', 'mcp'] } } } });
            const previousVersion = storage.getState().settingsVersion;
            if (previousVersion === null) throw new Error('expected_settings_baseline');
            const version = previousVersion + 1;
            homes.answer(homeId, '/v2/account/settings', { body: { content: { t: 'plain', v: next }, version } });
            storage.getState().applySettingsForScope(account.accountLifetime.scope, next, version);
        } finally { account.dispose(); }
        const approved = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, result: {
            status: 'executed', execution: { ok: true, result: { voice: { status: 'disconnected' } } },
        } });
        expect(persistedApproval(artifactId)).toMatchObject({ executionOriginV1: {
            authority: 'account_automation', caller: { kind: 'session' }, externalActionExecutionAuthorization: expect.any(Object),
        } });
        expect(outgoing).toEqual([]);
    });
    it.each(['deleted', 'archived', 'stopped', 'lost acknowledgement'] as const)(
        'settles an app-run Ask separately from delivery to its Session (%s)', async state => {
            const { artifactId } = await invitationApproval('ui.voice_global.get', true, true);
            const { createPlainSessionWithDisplayRecordFixture } = await import('@/dev/testkit/fixtures/sessionDisplayFixtures');
            const detail = state === 'deleted' ? { status: 404, body: { error: 'Session not found' } } : { body: {
                session: createPlainSessionWithDisplayRecordFixture({
                    id: 's1', active: state === 'lost acknowledgement',
                    archivedAt: state === 'archived' ? 10 : null,
                    metadata: { machineId: 'machine-exact', path: '/repo', host: 'tester.local',
                        ...(state === 'stopped' ? { sessionExplicitStopV1: {
                            v: 1, cause: 'explicit_stop', requestId: 'person-stop', requestedAtMs: 10,
                        } } : {}) },
                }),
            } };
            for (const path of ['/v2/sessions/s1', '/v2/sessions/s1?accessProjectionVersion=1']) {
                homes.answer(homeId, path, detail);
            }
            const { actionSpecToActionDefinitionV1 } = await import('@happier-dev/protocol/actions/actionCatalog');
            const { projectActionFailureCauseV1 } = await import('@happier-dev/protocol/actions/actionExecutionResult');
            for (const actionId of ['action.spec.get', 'session.message.send'] as const) {
                homes.answer(homeId, `POST /v1/actions/${actionId}/execution-authorization`, { select: body => {
                    const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                    return { body: { v: 1, token: 'result-root', installationRecipient: installationRecipientAnswerFixture(installation, 'installation-1'), binding: { actionId, machineId: 'machine-exact',
                        accountId: 'account-a', serverIdentityId: 'srv_approval_home', custodianAccountId: 'account-a',
                        accountEncryptionMode: 'plain', installationId: 'installation-1', authentication: { kind: 'account', tokenEpoch: 0 },
                        requestId: envelope.requestId, target: envelope.target,
                        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } } };
                } });
            }
            homes.answer(homeId, 'POST /v1/actions/action.spec.get', { select: body => {
                const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                return { body: { v: 1, actionId: 'action.spec.get', requestId: envelope.requestId, execution: { ok: true,
                    result: { actionSpec: actionSpecToActionDefinitionV1(getActionSpec('session.message.send'),
                        { surface: 'mcp', includeOutputSchema: false }) } } } };
            } });
            const outcome = { status: 'held', code: 'session_input_target_unavailable', localId: `approval-result:${artifactId}`,
                failureCause: projectActionFailureCauseV1({ code: 'held_by_person' }, 'session.message.send', { allowUnknownErrorCode: true }) };
            const dispatched: unknown[] = [];
            homes.answer(homeId, 'POST /v1/actions/session.message.send', { select: body => {
                const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                dispatched.push('input' in request.envelope ? request.envelope.input : undefined);
                expect(openExternalActionRequesterAccountContextV1({ authorization: request.executionAuthorization,
                    purpose: { kind: 'external_action' }, machineId: 'machine-exact', installationId: 'installation-1',
                    serverIdentityId: 'srv_approval_home', installationXWing: installationXWingFixture(installation.secretKey),
                    includeInvocation: true })?.invocation).toMatchObject({ caller: { kind: 'host' }, authority: 'account_automation' });
                if (state === 'lost acknowledgement') throw new TypeError('Failed to fetch');
                return { body: { v: 1, actionId: 'session.message.send', requestId: request.envelope.requestId,
                    execution: { ok: true, result: outcome } } };
            } });
            const decided = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
            const unavailable = state === 'deleted' || state === 'archived';
            const delivery = unavailable ? { status: 'rejected', effectAttempted: false,
                code: state === 'archived' ? 'session_input_archived' : 'session_input_target_unavailable' }
                : state === 'stopped' ? outcome : { status: 'outcomeUnknown' };
            expect(outgoing).toEqual([]);
            expect(homes.requestsFor('/v2/sessions/s1/pending')).toHaveLength(0);
            if (unavailable) expect(dispatched).toEqual([]);
            else expect(dispatched).toEqual([expect.objectContaining({
                sessionId: 's1', localId: `approval-result:${artifactId}`, requestedAction: { v: 1, kind: 'enqueue' },
            })]);
            expect(decided).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true }, delivery } });
            if (state !== 'lost acknowledgement') {
                expect(await executor.execute('approval.request.get', { artifactId }, context())).toMatchObject({
                    ok: true, result: { request: { status: 'executed', delivery } },
                });
            }
        },
    );

    it('settles a worker link created on another device through this reader profile and portable Home WorkspaceRef', async () => {
        const { computeWorkspaceSyncPolicyDigest } = await import('@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas');
        const { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } = await import('@happier-dev/protocol/projects/projectAccountRowsV1');
        const { createPlainProjectAccountRowListFixture } = await import('@/dev/testkit/fixtures/projectAccountRows');
        const artifactId = 'cross-device-worker-link';
        const policy = { v: 1 as const, selection: 'all_files' as const, extraIgnorePatterns: [], extraIncludePatterns: [] };
        const original = ApprovalRequestV2Schema.parse({ v: 2, status: 'outcome_unknown', createdAtMs: 1, updatedAtMs: 2,
            createdBy: { surface: 'agent' }, requestedSurface: 'agent', summary: 'Link worker',
            actionId: 'workspace.sync.relationship.create', actionArgs: {
                v: 1, sourceWorkspaceRefId: 'source', targetMachineId: 'worker', targetPath: '/copy', mode: 'keep_synced',
                contentPolicy: { ...policy, policyDigest: computeWorkspaceSyncPolicyDigest(policy) },
                destinationIntent: 'materialize_from_source_workspace', purpose: 'worker_clean_copy',
            }, executionOriginV1: { v: 1, authority: 'account_automation', surface: 'agent', caller: { kind: 'host' },
                serverId: 'creating-device-only-profile', serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                actionId: 'workspace.sync.relationship.create', requestId: 'original-link-operation' },
            decision: { kind: 'approve', decidedAtMs: 1 },
            execution: { executedAtMs: 2, ok: false, effectAttempted: true, errorCode: 'RPC_OUTCOME_UNKNOWN' },
        });
        await seedApproval(artifactId, original);
        homes.answer(homeId, `POST ${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: createPlainProjectAccountRowListFixture({ workspaceRefs: [{
            id: 'source', serverId: 'srv_approval_home', machineId: 'controller', rootPath: '/source',
            label: null, createdAtMs: 1, lastOpenedAtMs: null,
        }] }) });
        const machine = createPlainMachineRowFixture({ id: 'controller', accountId: 'account-a' });
        homes.answer(homeId, '/v1/machines', { body: [machine] });
        homes.answer(homeId, '/v1/machines/controller', { body: { machine } });
        rpcResult = { outcome: 'succeeded', relationshipId: 'committed-link', controllerMachineId: 'controller',
            sourceWorkspaceRefId: 'source', targetWorkspaceRefId: 'copy' };
        expect(await executor.execute('approval.request.get', { artifactId }, context()))
            .toMatchObject({ ok: true, result: { request: { status: 'executed', execution: { result: rpcResult } } } });
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', executionOriginV1: original.executionOriginV1 });
        expect(outgoing.map(request => request.method)).toEqual([`controller:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATION_OBSERVE}`]);
    });
    beforeEach(async () => {
        vi.mocked(Modal.confirm).mockReset().mockResolvedValue(false);
        webLocks = installWebLockManagerMock();
        installHomeGovernanceBoundaries(homes);
        const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
        setRuntimeFetch(homes.request);
        const { loadSyncSingletonForTests } = await import('@/dev/testkit/harness/syncSingletonLoader');
        await loadSyncSingletonForTests();
        const { getStorage } = await import('@/sync/domains/state/storage');
        initialState = getStorage().getState();
        homeId = await homes.addHome({
            name: 'Approval Home', serverUrl: 'https://approval-actions.test',
            serverIdentityId: 'srv_approval_home', accountId: 'account-a', currentAccount: true,
        });
        const baseFeatures = createRootLayoutFeaturesResponse();
        const features = createRootLayoutFeaturesResponse({ capabilities: { session: {
            ...baseFeatures.capabilities.session, pendingInput: { protocolVersion: PENDING_INPUT_PROTOCOL_VERSION_V4 },
        } } });
        homes.answer(homeId, '/v1/features', { body: features });
        homes.answer(homeId, '/v1/features/authenticated', { body: features });
        homes.answer(homeId, '/v2/cursor', { body: { cursor: '0' } });
        const accountCredential = homes.findByServerUrl('https://approval-actions.test')?.token;
        if (!accountCredential) throw new Error('missing_current_account_credential');
        globalThis.localStorage.setItem('demo-profile', 'Northstar');
        globalThis.localStorage.setItem('demo-tab', 'checkout');
        connection = await restoreServerAccountForTest({ serverUrl: 'https://approval-actions.test',
            serverIdentityId: 'srv_approval_home', accountId: 'account-a', request: homes.request,
            additionalRequestOrigins: ['https://post-actions.test'],
            credentials: { token: accountCredential } });
        getStorage().getState().applySettingsForScope({ serverId: connection.serverId, accountId: 'account-a' }, getStorage().getState().settings, 0);
        const { createSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const s1 = createSessionFixture({ id: 's1', serverId: connection.serverId, active: true });
        getStorage().setState({ sessions: { s1 } });
        // A Session-called Action reads its caller's approval-profile selection from the Home once at admission
        // (docs/actions.md "Saved approval profiles"); serve the seeded caller Session as a current tuple
        // (display projection included) so that read resolves without display backfill writes.
        const { createPlainSessionWithDisplayRecordFixture } = await import('@/dev/testkit/fixtures/sessionDisplayFixtures');
        const s1Answer = { body: { session: createPlainSessionWithDisplayRecordFixture({ id: 's1', active: true, metadata: s1.metadata }) } };
        homes.answer(homeId, '/v2/sessions/s1', s1Answer);
        homes.answer(homeId, '/v2/sessions/s1?accessProjectionVersion=1', s1Answer);
        const { createDefaultActionExecutor } = await import('./defaultActionExecutor');
        executor = createDefaultActionExecutor({ resolveServerIdForSessionId: () => homeId });
        await seedApproval('artifact-1', approvalRequest());
        homes.requests.length = 0;
        outgoing.length = 0;
        rpcUsedRestoredCredential.length = 0;
        rpcResult = { ok: true };
        rpcAcknowledgement = undefined;
        rpcResponder = null;
        decisionReceiver = null;
    });
    afterEach(async () => {
        for (const invocation of retainedInvocations) invocation.abort.abort();
        await Promise.all(retainedInvocations.splice(0).map(invocation => invocation.settled));
        await connection.dispose();
        const { serverScopedRpcSocketPool } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcSocketPool');
        const { resetScopedMachineTransportCacheForTests } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcPool');
        await serverScopedRpcSocketPool.stopAll();
        resetScopedMachineTransportCacheForTests();
        await homes.reset();
        const { resetRuntimeFetch } = await import('@/utils/system/runtimeFetch');
        resetRuntimeFetch();
        const { getStorage } = await import('@/sync/domains/state/storage');
        getStorage().setState(initialState, true);
        vi.restoreAllMocks();
        webLocks.restore();
    });

    it('discovers a private addressed Discussion draft through the same captured-Home queue, Inbox identity and detail read', async () => {
        homes.answer(homeId, '/v1/discussions/discussion/participants', { body: {
            discussionId: 'discussion', ownerAccountId: 'account-a', access: 'owner', grants: [],
            participants: [{ participant: { kind: 'session', sessionId: 's1' }, answerPolicy: 'drafts_for_approval', createdAt: 1 }],
        } });
        const proposed = await executor.execute('discussion.reply', {
            discussionId: 'discussion', localId: 'private-answer',
            content: { v: 1, parts: [{ t: 'text', text: 'Private answer requiring review' }] },
            replyTarget: { kind: 'message', messageId: 'question' },
        }, { surface: 'agent', authority: 'account_automation', serverId: homeId,
            actionCaller: { kind: 'host' }, actionRequestId: 'draft-discovery',
            defaultSessionId: 's1', defaultSessionMachineId: 'machine-exact',
            discussionReplyReturn: { serverId: 'srv_approval_home', requestLocalId: 'question/1', acceptedTurnId: 'original-turn' } });
        expect(proposed, JSON.stringify(proposed)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
        const { ActionApprovalRequestCreatedResultSchema } = await import('@happier-dev/protocol/actions/actionExecutionResult');
        if (!proposed.ok) throw new Error(proposed.error);
        const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(proposed.result);
        const request = persistedApproval(artifactId);
        expect(request).toMatchObject({ v: 2, discussionDraftReview: true, status: 'open' });
        // A newer unrelated row forces limit:1 to follow the Artifact cursor,
        // rather than treating the first structural page as the approval queue.
        const account = await (await import('./actionAccountContext')).captureLazyActionAccountContext(homeId);
        try {
            const unrelatedId = await account.createArtifact({ title: 'Unrelated document' }, 'Not an approval');
            const unrelated = homes.artifacts(homeId).read(unrelatedId);
            const draft = homes.artifacts(homeId).read(artifactId);
            if (!unrelated || !draft) throw new Error('Missing stored Artifact');
            homes.artifacts(homeId).replaceStoredRow({ ...unrelated, updatedAt: Math.max(unrelated.updatedAt, draft.updatedAt + 1) });
        } finally { account.dispose(); }
        const otherHome = await homes.addHome({ name: 'Focused elsewhere', serverUrl: 'https://other-discovery.test',
            serverIdentityId: 'srv_other_discovery', accountId: 'account-b', currentAccount: true });
        homes.requests.length = 0;
        const listed = await executor.execute('approval.request.list', { status: 'open', limit: 1 }, context());
        expect(listed, JSON.stringify(listed)).toMatchObject({ ok: true, result: { items: [{ artifactId, actionId: 'discussion.reply', status: 'open' }],
            queryPlan: { kind: 'approval_artifact_header_scan', backingStore: 'ArtifactStore', serverLimit: 1, hydratedTranscripts: false } } });
        const detail = await executor.execute('approval.request.get', { artifactId }, context());
        expect(detail).toMatchObject({ ok: true, result: { artifactId, request: {
            actionId: 'discussion.reply', status: 'open', discussionDraftReview: true,
            actionArgs: request.actionArgs, automaticChecks: { phase: 'consent' },
        } } });
        if (!detail.ok) throw new Error(detail.error);
        expect(detail.result).not.toHaveProperty('request.automaticChecks.subjects');
        const original = await (await import('./actionAccountContext')).captureLazyActionAccountContext(homeId);
        try {
            // The detail hook reads through this same captured Account owner.
            const artifact = await original.fetchArtifact(artifactId);
            if (!artifact) throw new Error('Missing private approval');
            const { isOpenApprovalInboxArtifact, readOpenApprovalDiscussionAttention } = await import('@/sync/domains/artifacts/approvalArtifacts');
            expect(isOpenApprovalInboxArtifact(artifact)).toBe(true);
            expect(readOpenApprovalDiscussionAttention(artifact)).toMatchObject({ discussionId: 'discussion', reason: 'draft_waiting' });
            const { readOpenApprovalInboxEntry } = await import('@/sync/domains/artifacts/approvalArtifactAdmission');
            const admittedApproval = readOpenApprovalInboxEntry(artifact);
            if (!admittedApproval) throw new Error('Missing admitted private approval');
            const { buildInboxItems } = await import('@/components/inbox/inboxItems');
            const rows = buildInboxItems({ workGroups: [{ key: 'other', root: { kind: 'other' },
                items: [{ kind: 'approval', key: `approval:${artifactId}`, artifact, approval: admittedApproval }] }],
                sessionPresentation: { sessionsNeedingAttention: [], readySessions: [], markAllReadTargets: [], pendingRequestHydrationTargets: [] },
                workflowServerId: null, accountServerId: original.serverId, notices: [] });
            expect(rows).toHaveLength(1);
            const row = rows[0]!;
            // UI SYSTEM ORCH ruling 12-14: the request's Home is addressed as this device's profile, never by raw identity.
            expect(row.focus).toEqual({ kind: 'approval', serverId: homeId, id: artifactId });
            expect(row.pageRoute).toBe(`/inbox/approvals/${artifactId}?serverId=${encodeURIComponent(homeId)}`);
        } finally { original.dispose(); }
        expect(homes.requests.filter(entry => entry.serverId === otherHome)).toEqual([]);
        expect(homes.requests.filter(entry => entry.path.startsWith('/v1/sessions') || entry.path.includes('/messages'))).toEqual([]);
        expect(outgoing).toEqual([]);
    });

    it('discovers only the exact Workflow Run publication through the public approval Action and private Artifact store', async () => {
        const { createWorkflowPublicationApprovalArtifact } = await import('@/dev/testkit/fixtures/workflowPublicationApprovalFixture');
        for (const [id, runId] of [['workflow-approval-a', 'workflow-a'], ['workflow-approval-b', 'workflow-b']] as const) {
            const artifact = createWorkflowPublicationApprovalArtifact({ id, runId,
                scope: { serverId: 'srv_approval_home', accountId: 'account-a' } });
            if (typeof artifact.body !== 'string') throw new Error('Expected producer approval body');
            await seedApproval(id, ApprovalRequestSchema.parse(JSON.parse(artifact.body)));
        }
        const foreign = createWorkflowPublicationApprovalArtifact({ id: 'foreign-home-approval', runId: 'workflow-a',
            scope: { serverId: 'srv_foreign_home', accountId: 'account-a' } });
        await seedApproval(foreign.id, ApprovalRequestSchema.parse(JSON.parse(foreign.body)));
        const listed = await executor.execute('approval.request.list', {
            status: 'open', workflowRunId: 'workflow-a',
        }, context());
        expect(listed).toEqual({ ok: true, result: expect.objectContaining({
            items: [expect.objectContaining({ artifactId: 'workflow-approval-a', actionId: 'discussion.reply', status: 'open' })],
        }) });
        expect(outgoing).toEqual([]);
    });

    it.each(['reject', 'cancel'] as const)('settles the original private Discussion draft on its captured Home after %s', async decision => {
        const artifactId = 'private-discussion-draft';
        const terminal = decision === 'reject' ? 'rejected' : 'canceled';
        await seedApproval(artifactId, ApprovalRequestSchema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'agent', sessionId: 's1' }, requestedSurface: 'agent',
            discussionDraftReview: true, approval: { flow: 'deferred', result: 'required' },
            executionOriginV1: {
                v: 1, authority: 'account_automation', surface: 'agent', caller: { kind: 'host' },
                serverId: homeId, serverIdentityId: 'srv_approval_home', accountId: 'account-a', sessionId: 's1',
                machineId: 'machine-exact', actionId: 'discussion.reply', requestId: 'private-answer',
                discussionReplyReturn: { serverId: 'srv_approval_home', requestLocalId: 'question/1', acceptedTurnId: 'original-turn' },
            },
            actionId: 'discussion.reply', summary: 'Review private answer', actionArgs: {
                discussionId: 'discussion', localId: 'draft-answer',
                content: { v: 1, parts: [{ t: 'text', text: 'Private draft answer' }] },
                replyTarget: { kind: 'message', messageId: 'question' },
            },
        }));
        const otherHomeId = await homes.addHome({ name: 'Other Home', serverUrl: 'https://other-approval.test',
            serverIdentityId: 'other-home', accountId: 'account-b', currentAccount: true });
        const path = '/v2/sessions/s1/messages/by-local-id/question%2F1/reply';
        let refuse = true;
        // The failed mutation is followed by a read of the original input to resolve a lost acknowledgement.
        homes.answer(homeId, `GET ${path}`, { body: { v: 1, status: 'unavailable' } });
        const statusAtMutation: ApprovalRequest['status'][] = [];
        homes.answer(homeId, `POST ${path}`, { select: () => {
            statusAtMutation.push(persistedApproval(artifactId).status);
            return refuse ? { status: 409, body: { v: 1, ok: false, error: 'conflict' } }
                : { body: { v: 1, ok: true, progress: { v: 1, mode: 'return', discussion: {
                    discussionId: 'discussion', messageId: 'question', throughSeq: 1, participantSessionId: 's1',
                }, acceptedTurnId: 'original-turn', disposition: 'released', outcome: { kind: 'declined' } } } };
        } });
        homes.requests.length = 0;
        const decide = () => executor.execute('approval.request.decide', { artifactId, decision }, context());
        expect(await decide()).toMatchObject({ ok: false, errorCode: 'conflict' });
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'open' });
        refuse = false;
        expect(await decide()).toMatchObject({ ok: true, result: { status: terminal } });
        expect(persistedApproval(artifactId)).toMatchObject({ status: terminal });
        const mutation = { kind: 'discussion_review', discussionId: 'discussion', messageId: 'question',
            acceptedTurnId: 'original-turn', decision };
        expect(homes.requestsFor(path).map(({ serverId, method, input }) => ({ serverId, method, input }))).toEqual([
            { serverId: homeId, method: 'POST', input: mutation },
            { serverId: homeId, method: 'GET', input: null },
            { serverId: homeId, method: 'POST', input: mutation },
        ]);
        expect(statusAtMutation).toEqual(['open', 'open']);
        expect(homes.requests.filter(request => request.serverId === otherHomeId)).toEqual([]);
        expect(homes.requests.filter(request => request.path.startsWith('/v1/discussions'))).toEqual([]);
        expect(outgoing).toEqual([]);
    });


    it('exposes the approval replay entry point through the app client executor', async () => {
        await expect(executor.replayApprovedApprovalRequest({ artifactId: 'artifact-missing' }))
            .resolves.toMatchObject({ ok: false, errorCode: 'approval_not_found' });
    });
    it.each(['approve', 'reject'] as const)('sends strict exact-daemon decision input for a contributed Action (%s)', async (decision) => {
        const { createPlainMachineRowFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine: {
            ...createPlainMachineRowFixture({ id: 'machine-exact', accountId: 'account-a' }),
            kind: 'persistent', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
        } } });
        const { replayApprovalRequestAtExactDaemon } = await import('./defaultActionExecutor');
        const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
        const { createActionExecutorBoundaryFixture } = await import('@/dev/testkit/fixtures/actionExecutorBoundary');
        const { captureLazyActionAccountContext } = await import('./actionAccountContext');
        const { writeApprovalRequestArtifact } = await import('./approvalArtifactWriter');
        const { approvalArtifactBodyMatchesHeaderV1 } = await import('@happier-dev/protocol/approvals/approvalArtifactHeaderV1');
        const artifactId = 'contributed-approval';
        const original = approvalRequest();
        if (original.v !== 2) throw new Error('Expected current approval');
        await seedApproval(artifactId, ApprovalRequestSchema.parse({ ...original,
            createdBy: { surface: 'system', pluginId: 'acme.reviewer', contributionLocalId: 'review' },
            requestedSurface: 'plugin', executionOriginV1: { ...original.executionOriginV1,
                serverId: 'creator-profile', serverIdentityId: 'srv_approval_home', machineId: 'machine-exact',
                surface: 'plugin', caller: { kind: 'plugin', pluginId: 'acme.reviewer', contributionLocalId: 'review',
                    sourceCustody: { kind: 'development', registeredRootId: 'reviewer-root' } },
            },
        }));
        const account = await captureLazyActionAccountContext(homeId);
        const read = (id: string) => account.fetchArtifact(id);
        const receiver = createActionExecutor(createActionExecutorBoundaryFixture({
            approvalsGet: async ({ artifactId }) => {
                const artifact = await read(artifactId);
                if (!artifact?.header || typeof artifact.body !== 'string') return null;
                const matched = approvalArtifactBodyMatchesHeaderV1(artifact.header, artifact.body);
                return matched?.family === 'built_in' ? matched.request : null;
            },
            approvalsUpdate: async ({ artifactId, request }) => writeApprovalRequestArtifact({ artifactId, request, read,
                write: (basis, header, body) => account.updateArtifact(artifactId, header, body, basis) }),
        }));
        decisionReceiver = input => receiver.execute('approval.request.decide', input, {
            surface: 'ui', authority: 'present_user', serverId: homeId, runtimeAccountId: 'account-a',
            serverIdentityId: 'srv_approval_home',
        });
        try {
            // The receiving decision owner must reject the old producer's extra
            // field before touching the Artifact; no permissive transport stub.
            expect(await decisionReceiver({ artifactId, decision, serverId: homeId }))
                .toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
            expect(persistedApproval(artifactId).status).toBe('open');
            // This daemon has no live plugin-generation authority. Its refusal
            // precedes the claim, so consent remains reusable without a receipt.
            await expect(replayApprovalRequestAtExactDaemon({ artifactId, decision,
                executionTarget: { serverId: homeId, machineId: 'machine-exact',
                    serverIdentityId: 'srv_approval_home', originServerId: 'creator-profile' },
            })).resolves.toMatchObject(decision === 'approve'
                ? { ok: false, effectAttempted: false, errorCode: 'approval_stale', details: { reason: 'currentness_owner_unavailable' } }
                : { ok: true, result: { status: 'rejected' } });
            expect(persistedApproval(artifactId).status).toBe(decision === 'approve' ? 'approved' : 'rejected');
            expect(persistedApproval(artifactId).execution).toBeUndefined();
            const request = outgoing.find(entry => entry.method === 'machine-exact:' + RPC_METHODS.APPROVAL_REQUEST_DECIDE);
            expect(request).toBeDefined();
            expect(getActionSpec('approval.request.decide').inputSchema.safeParse(request?.params).success).toBe(true);
            expect(request?.params).toEqual({ artifactId, decision,
                serverIdentityId: 'srv_approval_home', originServerId: 'creator-profile' });
        } finally { decisionReceiver = null; account.dispose(); }
    });
    it.each([true, false])('replays the exact CLI relation proposal once only on its current Home (%s)', async (currentHome) => {
        const artifactId = 'cli-relation-approval';
        const input = { sessionId: 's1', managerSessionId: 'lead', expectedManagerSessionId: null };
        const origin = {
            v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
            serverId: 'creator-cli-profile', serverIdentityId: currentHome ? 'srv_approval_home' : 'srv_foreign_home',
            accountId: 'account-a', machineId: 'creator-machine',
            actionId: 'session.manager.set', requestId: 'reviewed-relation-request',
        } as const;
        const { captureLazyActionAccountContext } = await import('./actionAccountContext');
        const account = await captureLazyActionAccountContext(homeId);
        try {
            expect(account.accountId).toBe('account-a');
            expect(account.serverIdentityId).toBe('srv_approval_home');
            const { isApprovalExecutionOriginCurrentForAccountContext } = await import('./defaultActionExecutor');
            expect(isApprovalExecutionOriginCurrentForAccountContext({ origin,
                accountServerId: account.serverId, accountId: account.accountId })).toBe(currentHome);
        } finally { account.dispose(); }
        await seedApproval(artifactId, ApprovalRequestSchema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'cli' }, requestedSurface: 'cli', executionOriginV1: origin,
            actionId: 'session.manager.set', actionArgs: input, summary: 'Put session under lead',
        }));
        const path = '/v1/sessions/s1/manager';
        homes.answer(homeId, path, { body: { ok: true, sessionId: 's1', managerSessionId: 'lead', attachedAt: 1 } });
        homes.answer(homeId, '/v1/auth/ping', { body: {} });
        // Plain source content needs no daemon key transfer after the committed edge.
        const sessionAnswer = { body: { session: {
            id: 's1', seq: 1, createdAt: 1, updatedAt: 1, active: false, activeAt: 1,
            archivedAt: null, metadata: '{}', metadataVersion: 1, agentState: null,
            agentStateVersion: 0, pendingCount: 0, pendingVersion: 0,
            dataEncryptionKey: null, encryptionMode: 'plain',
        } } };
        homes.answer(homeId, '/v2/sessions/s1', sessionAnswer);
        homes.answer(homeId, '/v2/sessions/s1?accessProjectionVersion=1', sessionAnswer);
        const decide = () => executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        const decided = await decide();
        expect(decided, JSON.stringify(decided)).toMatchObject(currentHome
            ? { ok: true, result: { status: 'executed', execution: { ok: true } } }
            : { ok: false, effectAttempted: false, errorCode: 'approval_stale' });
        if (!currentHome) expectReusableApproval(artifactId);
        await decide();
        expect(homes.requestsFor(path)).toHaveLength(currentHome ? 1 : 0);
        if (currentHome) {
            expect(homes.requestsFor(path)[0]?.input).toEqual({ managerSessionId: 'lead', expectedManagerSessionId: null });
            expect(homes.requestsFor(path)[0]?.token === homes.findByServerUrl('https://approval-actions.test')?.token).toBe(true);
        }
        expect(persistedApproval(artifactId)).toMatchObject({ executionOriginV1: origin });
        expect(outgoing).toEqual([]);
    });
    it.each([false, true])('executes a signed self-name request once in the approving app (public proposal: %s)', async publicProposal => {
        const { artifactId, input } = await invitationApproval('account.name.set', true, publicProposal);
        answerApprovalResultDelivery(artifactId);
        expect(persistedApproval(artifactId)).toMatchObject({ createdBy: { sessionId: 's1' },
            approval: { flow: 'deferred', result: 'required' } });
        const path = '/v1/account/profile';
        const output = { name: 'Captain', firstName: 'Captain', lastName: null, timestamp: 10 };
        homes.answer(homeId, path, { body: output });
        const decide = () => executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        const decided = await decide();
        expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
        await decide();
        const mutations = homes.requestsFor(path).filter(request => request.input !== null);
        expect(mutations).toHaveLength(1);
        expect(mutations[0]?.input).toEqual(input);
        expect(mutations[0]?.token === homes.findByServerUrl('https://approval-actions.test')?.token).toBe(true);
        expect(outgoing).toEqual([]);
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', execution: { ok: true, result: output } });
        const stored = persistedApproval(artifactId);
        // Stored origins are read as JSON; admit the authorization through its owner schema before reading it.
        expect(stored.v === 2 && ExternalActionExecutionAuthorizationV1Schema.parse(stored.executionOriginV1.externalActionExecutionAuthorization).binding.actionId)
            .toBe(publicProposal ? 'approval.request.create' : 'account.name.set');
    });

    it('refuses a self-name proposal borrowing an unrelated read carrier', async () => {
        const { artifactId } = await invitationApproval('account.name.set', true, true, 'teams.list');
        const refused = { ok: false, effectAttempted: false, errorCode: 'approval_stale', details: { reason: 'credential_changed' } };
        // Its signature can never become valid, so the refusal ends the request.
        expect(await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context()))
            .toMatchObject({ ok: true, result: { ok: true, status: 'failed', execution: refused } });
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'failed', execution: refused });
        expect(homes.requestsFor('/v1/account/profile').filter(request => request.input !== null)).toEqual([]);
        expect(outgoing).toEqual([]);
    });

    it.each([
        { actionId: 'teams.invitations.create', signed: true },
        { actionId: 'teams.invitations.reissue', signed: true },
        { actionId: 'teams.invitations.create', signed: false },
        { actionId: 'teams.invitations.reissue', signed: false },
    ] as const)(
        'gives the deciding person the live $actionId result (signed Session: $signed)', async ({ actionId, signed }) => {
            const { artifactId, input, proposed } = await invitationApproval(actionId, signed);
            const invitation = { id: 'invitation-a', teamId: 'team-a', state: 'active', role: 'member',
                historyAccess: 'from_membership', recipientEmailMask: null, expiresAt: 2, createdAt: 1,
                createdByAccountId: 'account-a', acceptedByAccountId: null, lastEmailDelivery: null };
            const joinUrl = 'https://approval-actions.test/join/live-result-sentinel';
            const output = actionId === 'teams.invitations.create' ? { invitation, joinUrl }
                : { previous: { ...invitation, id: 'old-invitation', state: 'revoked' }, replacement: invitation, joinUrl };
            const path = `/v1/teams/invitations/${actionId.endsWith('create') ? 'create' : 'reissue'}`;
            homes.answer(homeId, path, { body: output });
            const decide = () => executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
            const human = await decide();
            expect(human).toMatchObject({ ok: true, result: { liveExecution: { ok: true, result: output } } });
            expect(homes.requestsFor(path)).toHaveLength(1);
            expect(homes.requestsFor(path)[0]?.input).toEqual(input);
            expect(homes.requestsFor(path)[0]?.token === homes.findByServerUrl('https://approval-actions.test')?.token).toBe(true);
            expect(outgoing).toEqual([]);
            expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', decision: { kind: 'approve', authority: 'present_user' } });
            const repeated = await decide();
            const agent = await executor.execute('approval.request.get', { artifactId }, {
                surface: 'agent', authority: 'account_automation', serverId: homeId, actionCaller: { kind: 'host' },
            });
            for (const safe of [proposed, repeated, agent, persistedApproval(artifactId)]) {
                expect(JSON.stringify(safe).includes(joinUrl)).toBe(false);
            }
            expect(homes.requestsFor(path)).toHaveLength(1);
        },
    );
    it.each(['reject', 'cancel'] as const)('does not execute a signed invitation after %s', async decision => {
        const { artifactId } = await invitationApproval('teams.invitations.create');
        await expect(executor.execute('approval.request.decide', { artifactId, decision }, context()))
            .resolves.toMatchObject({ ok: true, result: { status: decision === 'reject' ? 'rejected' : 'canceled' } });
        expect(homes.requestsFor('/v1/teams/invitations/create')).toEqual([]);
        expect(outgoing).toEqual([]);
    });
    it.each(['ordinary', 'earlier body read', 'bulk inventory'] as const)('prepares a private Discussion Post using only exact reads, without joining prior work (%s)', async priorWork => {
        const heldEarlierRead = priorWork === 'earlier body read';
        const heldInventory = priorWork === 'bulk inventory';
        const secret = new Uint8Array(32).fill(73);
        const credentials = { token: createAccountTokenForTests('account-a', { currentAccount: true }),
            secret: encodeBase64(secret, 'base64url') };
        // A captured background Home has no Account-restoration traffic to
        // confuse with the decision's own transport work.
        homeId = await homes.addHome({ name: 'Post Home', serverUrl: 'https://post-actions.test',
            serverIdentityId: 'srv_post_home', accountId: 'account-a', currentAccount: true, active: false,
            ...(heldInventory ? { credentials, accountEncryptionMode: 'e2ee' as const } : {}) });
        const artifactId = 'unsigned-native-private-discussion';
        let machine = createPlainMachineRowFixture({ id: 'machine-exact', accountId: 'account-a' });
        const request = ApprovalRequestSchema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'agent', sessionId: 's1' }, requestedSurface: 'agent',
            discussionDraftReview: true, approval: { flow: 'deferred', result: 'required' },
            executionOriginV1: {
                v: 1, authority: 'account_automation', surface: 'agent',
                caller: { kind: 'session', sessionId: 's1', starterDepth: 0, turnDepth: 0 },
                serverId: 'creator-cli-profile', serverIdentityId: 'srv_post_home', accountId: 'account-a',
                sessionId: 's1', machineId: 'machine-exact', actionId: 'discussion.reply', requestId: 'private-native-answer',
                discussionReplyReturn: { serverId: 'srv_post_home', requestLocalId: 'discussion-follow-v1:question',
                    acceptedTurnId: 'native-turn-question' },
            },
            actionId: 'discussion.reply', summary: 'Review private answer', actionArgs: {
                discussionId: 'discussion', localId: 'private-native-answer',
                content: { v: 1, parts: [{ t: 'text', text: 'Reviewed native answer' }] },
                replyTarget: { kind: 'message', messageId: 'question' },
            },
        });
        const { Encryption } = await import('@/sync/encryption/encryption');
        const { ArtifactEncryption } = await import('@/sync/encryption/artifactEncryption');
        const { decryptArtifactListItems } = await import('@/sync/engine/artifacts/syncArtifacts');
        const encryption = heldInventory ? await Encryption.create(secret) : null;
        const dataKey = new Uint8Array(32).fill(74);
        const artifactEncryption = new ArtifactEncryption(dataKey);
        if (encryption) {
            const { createLegacyAccountEncryptionCurrentnessFixture } = await import('@/dev/testkit/fixtures/accountEncryptionCurrentness');
            homes.answer(homeId, ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, {
                body: createLegacyAccountEncryptionCurrentnessFixture({ secret }),
            });
            machine = { ...machine, access: { ...machine.access!, resourceMode: 'e2ee' },
                dataEncryptionKey: encodeBase64(await encryption.encryptEncryptionKey(dataKey, { suite: 'legacy', purpose: 'artifact' }), 'base64'),
                metadata: await artifactEncryption.encryptHeader({ host: 'post-machine', platform: 'linux' }) };
            const response = await homes.artifacts(homeId).handle('/v1/artifacts', { method: 'POST', body: JSON.stringify({
                id: artifactId, header: await artifactEncryption.encryptHeader(buildApprovalRequestArtifactHeaderV1(request)),
                body: await artifactEncryption.encryptBody({ body: JSON.stringify(request) }),
                dataEncryptionKey: encodeBase64(await encryption.encryptEncryptionKey(dataKey, { suite: 'legacy', purpose: 'artifact' }), 'base64'),
            }) });
            expect(response?.ok).toBe(true);
        } else await seedApproval(artifactId, request);
        homes.answer(homeId, '/v1/machines?includeRevoked=true', { body: [machine] });
        homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine } });
        // Home inventories are unavailable; neither is an admission prerequisite.
        homes.answer(homeId, 'GET /v1/artifacts', { status: 503, body: { error: 'inventory_unavailable' } });
        homes.answer(homeId, 'POST /v2/sessions/query', { status: 503, body: { error: 'inventory_unavailable' } });
        const { ExternalActionResponseEnvelopeV1Schema, ExternalActionRequestEnvelopeV2Schema } = await import('@happier-dev/protocol/actions/externalActionApi');
        const { openExternalActionRequestV2, prepareExternalActionResponseV2 } = await import('@happier-dev/protocol/actions/externalActionEncryption');
        const path = '/v1/actions/approval.request.decide';
        // The exact daemon owns consent/CAS and publication. A transport refusal
        // cannot leave browser-recorded consent stranded before that owner.
        const readPostRequest = (body: unknown) => {
            const sealed = heldInventory ? ExternalActionRequestEnvelopeV2Schema.parse(body) : null;
            const binding = sealed ? { serverIdentityId: 'srv_post_home', accountId: 'account-a',
                authentication: { kind: 'account' as const, tokenEpoch: 0 }, actionId: 'approval.request.decide' as const,
                requestId: sealed.requestId, target: { kind: 'machine' as const, machineId: 'machine-exact' } } : null;
            const material = { type: 'dataKey' as const, machineKey: encryption?.getContentPrivateKey() ?? secret };
            const envelope = sealed && binding ? { ...sealed,
                input: openExternalActionRequestV2({ projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, envelope: sealed, binding, material })?.input }
                : ExternalActionRequestEnvelopeV1Schema.parse(body);
            return { sealed, binding, material, envelope };
        };
        homes.answer(homeId, path, { select: body => {
            const { sealed, binding, material, envelope } = readPostRequest(body);
            if (sealed && binding) return { body: prepareExternalActionResponseV2({ binding, request: sealed,
                executedMachineId: 'machine-exact', material, randomBytes: tweetnacl.randomBytes,
                execution: { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' } }).response };
            return { body: ExternalActionResponseEnvelopeV1Schema.parse({ v: 1, actionId: 'approval.request.decide',
                requestId: envelope.requestId, execution: { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' } }) };
        } });
        const { captureLazyActionAccountContext } = await import('./actionAccountContext');
        let inventory: ReturnType<typeof decryptArtifactListItems> | undefined;
        let inventorySettled = false;
        if (encryption) {
            TestWebCryptoWorker.instances = [];
            TestWebCryptoWorker.hold = true;
            vi.stubGlobal('Worker', TestWebCryptoWorker);
            vi.stubGlobal('window', { location: { href: 'https://post-actions.test/' } });
            const header = await artifactEncryption.encryptHeader({ v: 1, kind: 'artifact.legacy' });
            const artifacts = await Promise.all(Array.from({ length: 500 }, async (_, index) => ({
                id: `inventory-${index}`, ownerAccountId: 'account-a', access: 'owner' as const,
                encryptionMode: 'e2ee' as const, header, headerVersion: 1,
                dataEncryptionKey: encodeBase64(await encryption.encryptEncryptionKey(dataKey, { suite: 'legacy', purpose: 'artifact' }), 'base64'),
                seq: index, createdAt: 0, updatedAt: 0,
            })));
            inventory = decryptArtifactListItems({ artifacts, encryption, artifactDataKeys: new Map(), includeBody: false })
                .then(rows => { inventorySettled = true; return rows; });
            await vi.waitFor(() => expect(TestWebCryptoWorker.instances[0]?.pendingReplies).toHaveLength(1));
            // Only the OS reply for the already-dispatched inventory stays held.
            TestWebCryptoWorker.hold = false;
        }
        const earlierAccount = heldEarlierRead ? await captureLazyActionAccountContext(homeId) : null;
        let releaseEarlier!: () => void;
        const release = new Promise<void>(resolve => { releaseEarlier = resolve; });
        let earlier: ReturnType<NonNullable<typeof earlierAccount>['fetchArtifact']> | undefined;
        if (earlierAccount) {
            let acquired!: () => void;
            const acquiredRead = new Promise<void>(resolve => { acquired = resolve; });
            let reads = 0;
            const artifactPath = '/v1/artifacts/' + artifactId;
            homes.answer(homeId, 'GET ' + artifactPath, { select: async () => {
                const response = await homes.artifacts(homeId).handle(artifactPath, { method: 'GET' });
                if (!response) throw new Error('Missing approval boundary response');
                const body: unknown = await response.json();
                if (++reads === 1) { acquired(); await release; }
                return { body };
            } });
            earlier = earlierAccount.fetchArtifact(artifactId);
            await Promise.race([acquiredRead, earlier.then(() => { throw new Error('Expected suspended earlier read'); })]);
        }
        homes.requests.length = 0;
        const pending = executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        let result: Awaited<typeof pending>;
        try {
            // The older acquisition stays suspended until after dispatch. This
            // count fails if consent borrows a read acquired before the click.
            await vi.waitFor(() => expect(homes.requestsFor(path)).toHaveLength(1));
            if (heldInventory) {
                expect(inventorySettled).toBe(false);
                expect(TestWebCryptoWorker.instances).toHaveLength(2);
            }
            result = await pending;
        } finally {
            TestWebCryptoWorker.hold = false;
            for (const worker of TestWebCryptoWorker.instances) {
                for (const reply of worker.pendingReplies.splice(0)) await reply();
            }
            if (inventory) {
                const rows = await inventory;
                expect(rows.filter(row => row?.isDecrypted)).toHaveLength(500);
            }
            releaseEarlier();
            await earlier;
            earlierAccount?.dispose();
            await pending;
            if (heldInventory) {
                for (const worker of TestWebCryptoWorker.instances) {
                    worker.onerror?.({ error: new Error('Test Worker retired'), preventDefault() {} } as ErrorEvent);
                    worker.terminate();
                }
                vi.unstubAllGlobals();
            }
        }
        // The captured mode permits opening the approval. Only E2EE dispatch
        // also reads fresh write policy before sealing the outgoing request.
        expect(homes.requests.filter(entry => entry.serverId === homeId).map(entry => entry.path).sort()).toEqual([
            ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1,
            ...(heldInventory ? [ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1] : []),
            '/v2/account/settings',
            '/v1/artifacts/' + artifactId,
            '/v1/machines/read-batch',
            path,
        ].sort());
        const { envelope } = readPostRequest(homes.requestsFor(path)[0]?.input);
        expect(envelope.target).toEqual({ kind: 'machine', machineId: 'machine-exact' });
        expect(envelope.input).toEqual({ artifactId, decision: 'approve',
            serverIdentityId: 'srv_post_home', originServerId: 'creator-cli-profile' });
        expect(result, JSON.stringify({ result, requests: homes.requests.map(({ serverId, serverUrl, path }) => ({ serverId, serverUrl, path })) }))
            .toMatchObject({ ok: false, errorCode: 'target_unavailable' });
        const storedBody = heldInventory
            ? (await artifactEncryption.decryptBody(homes.artifacts(homeId).read(artifactId)!.body!))?.body
            : homes.artifacts(homeId).readPlainBody(artifactId);
        if (typeof storedBody !== 'string') throw new Error('Expected retained approval text');
        const stored = ApprovalRequestSchema.parse(JSON.parse(storedBody));
        expect(stored).toMatchObject({ status: 'open', executionOriginV1: request.executionOriginV1 });
        expect(stored.decision).toBeUndefined();
        expect(stored.execution).toBeUndefined();
        expect(homes.requestsFor(path)).toHaveLength(1);
        expect(homes.requests.filter(entry => entry.path.startsWith('/v1/discussions'))).toEqual([]);
        expect(outgoing).toEqual([]);
    });
    it('keeps a signed Session Machine effect on the exact daemon replay path', async () => {
        const { artifactId } = await invitationApproval('teams.invitations.create');
        const original = persistedApproval(artifactId);
        if (original.v !== 2 || !original.executionOriginV1.externalActionExecutionAuthorization
            || !original.executionOriginV1.target) throw new Error('expected_signed_origin');
        const actionId = 'paths.list_recent';
        const input = { machineId: 'machine-exact', limit: 10 };
        const origin = original.executionOriginV1;
        const authorization = ExternalActionExecutionAuthorizationV1Schema.parse(original.executionOriginV1.externalActionExecutionAuthorization);
        const target = original.executionOriginV1.target;
        const machineRequest = ApprovalRequestSchema.parse({ ...original, actionId, actionArgs: input,
            executionOriginV1: { ...origin, actionId,
                externalActionExecutionAuthorization: { ...authorization, binding: { ...authorization.binding, actionId,
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1({
                        v: 1, requestId: origin.requestId, target, input,
                    }),
                } },
                externalActionInputSignature: signExternalActionApprovalInputV1({ authorizationToken: authorization.token,
                    actionId, input, target, privateKey: installation.secretKey }),
            },
        });
        await seedApproval('signed-machine-approval', machineRequest);
        const { ExternalActionRequestEnvelopeV1Schema, ExternalActionResponseEnvelopeV1Schema } = await import('@happier-dev/protocol/actions/externalActionApi');
        const path = '/v1/actions/approval.request.decide';
        // The current Account transport addresses the original Machine through
        // Home. Only that remote execution boundary is substituted here.
        homes.answer(homeId, path, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
            expect(envelope.target).toEqual({ kind: 'machine', machineId: 'machine-exact' });
            expect(envelope.input).toMatchObject({ artifactId: 'signed-machine-approval', decision: 'approve' });
            return { body: ExternalActionResponseEnvelopeV1Schema.parse({ v: 1, actionId: 'approval.request.decide',
                requestId: envelope.requestId, execution: { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' } }) };
        } });
        await expect(executor.execute('approval.request.decide', { artifactId: 'signed-machine-approval', decision: 'approve' }, context()))
            .resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable' });
        expect(persistedApproval('signed-machine-approval')).toEqual(machineRequest);
        expect(homes.requestsFor(path)).toHaveLength(1);
        await executor.execute('approval.request.decide', { artifactId: 'signed-machine-approval', decision: 'approve' }, context());
        expect(homes.requestsFor(path)).toHaveLength(2);
        expect(outgoing).toEqual([]);
        expect(homes.requestsFor('/v1/teams/invitations/create')).toEqual([]);
    });
    it('lets the daemon holding the Agent URL invocation record the approval', async () => {
        const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
        const { createBlockingApprovalCoordinator } = await import('@happier-dev/protocol/actions/blockingApprovalCoordinator');
        const { approvalArtifactBodyMatchesHeaderV1 } = await import('@happier-dev/protocol/approvals/approvalArtifactHeaderV1');
        const { captureLazyActionAccountContext } = await import('./actionAccountContext');
        const { writeApprovalRequestArtifact } = await import('./approvalArtifactWriter');
        const artifactId = 'agent-url-approval';
        const machineId = 'machine-exact';
        const input = { url: 'https://example.test/approved' };
        const coordinator = createBlockingApprovalCoordinator();
        const account = await captureLazyActionAccountContext(homeId);
        const read = () => account.fetchArtifact(artifactId);
        const openUrl = vi.fn(async () => ({ status: 'opened' as const }));
        const daemon = createActionExecutor({
            approvalsCreate: async ({ request }) => { await seedApproval(artifactId, request); return { artifactId }; },
            approvalsGet: async () => {
                const artifact = await read();
                if (!artifact?.header || typeof artifact.body !== 'string') return null;
                const matched = approvalArtifactBodyMatchesHeaderV1(artifact.header, artifact.body);
                return matched?.family === 'built_in' ? matched.request : null;
            },
            approvalsUpdate: async ({ request }) => {
                const result = await writeApprovalRequestArtifact({ artifactId, request, read,
                    write: (basis, header, body) => account.updateArtifact(artifactId, header, body, basis) });
                if (result.ok) coordinator.notifyApprovalUpdated({ artifactId, request });
                return result;
            },
            approvalsWaitForDecision: async args => {
                const result = await coordinator.waitForDecision({ ...args });
                return { ...result, request: ApprovalRequestV2Schema.parse(result.request) };
            },
            approvalsResolveBlockingDecision: args => coordinator.resolveBlockingDecision(args),
            isApprovalExecutionOriginCurrent: async () => true,
            externalUrlOpen: openUrl,
        });
        const abort = new AbortController();
        const originalCall = daemon.execute('links.openExternal', input, {
            surface: 'agent', authority: 'account_automation', serverId: homeId, serverIdentityId: 'srv_approval_home',
            runtimeAccountId: 'account-a', defaultSessionId: 's1', defaultSessionMachineId: machineId,
            actionCaller: { kind: 'session', sessionId: 's1', starterDepth: 0, turnDepth: 0 },
            actionRequestId: 'agent-url-invocation', signal: abort.signal,
            actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'links.openExternal': { approvalRequiredSurfaces: ['agent'] } } }),
        });
        const settled = originalCall.catch(() => null);
        const statusesAtMachine: ApprovalRequest['status'][] = [];
        const machine = { ...createPlainMachineRowFixture({ id: machineId, accountId: 'account-a' }), kind: 'persistent' };
        homes.answer(homeId, `/v1/machines/${machineId}`, { body: { machine } });
        const { createMachineReadBatchResponseFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        homes.answer(homeId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, id => id === machineId ? machine : null).json(),
        }) });
        homes.answer(homeId, '/v1/actions/approval.request.decide', { select: async body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
            expect(envelope.target).toEqual({ kind: 'machine', machineId });
            expect(envelope.input).toMatchObject({ artifactId, decision: 'approve' });
            statusesAtMachine.push(persistedApproval(artifactId).status);
            const execution = statusesAtMachine.length === 1
                ? { ok: false as const, errorCode: 'target_unavailable', error: 'target_unavailable', effectAttempted: false }
                : await daemon.execute('approval.request.decide', envelope.input, {
                    surface: 'rpc', authority: 'present_user', actionCaller: { kind: 'host' },
                    serverId: homeId, serverIdentityId: 'srv_approval_home', runtimeAccountId: 'account-a',
                });
            return { body: { v: 1, actionId: 'approval.request.decide', requestId: envelope.requestId, execution } };
        } });
        try {
            await vi.waitFor(() => expect(coordinator.getLiveWaiterCount(artifactId)).toBe(1));
            const original = persistedApproval(artifactId);
            const decide = () => executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
            expect(original.status).toBe('open');
            expect(await decide()).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
            expect(statusesAtMachine).toEqual(['open']);
            expect(persistedApproval(artifactId)).toEqual(original);
            expect(openUrl).not.toHaveBeenCalled();

            expect(await decide()).toMatchObject({ ok: true });
            expect(statusesAtMachine).toEqual(['open', 'open']);
            expect(await originalCall).toMatchObject({ ok: true, result: { status: 'opened' } });
            expect(openUrl).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(input));
            expect(persistedApproval(artifactId)).toMatchObject({ status: 'executed', execution: { ok: true } });
        } finally {
            abort.abort();
            coordinator.dispose();
            await settled;
            account.dispose();
        }
    });
    it('keeps a deferred Ask open when Home cannot route its decision to the Machine', async () => {
        const artifactId = 'missing-origin-machine';
        await seedApproval(artifactId, ApprovalRequestV2Schema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1, summary: 'Review original Machine read',
            createdBy: { surface: 'cli' }, requestedSurface: 'cli',
            approval: { flow: 'deferred', result: 'required' },
            actionId: 'paths.list_recent', actionArgs: { machineId: 'machine-exact', limit: 10 },
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                serverId: homeId, serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                machineId: 'machine-exact', actionId: 'paths.list_recent', requestId: 'missing-origin-request' },
        }));
        homes.answer(homeId, '/v1/machines/machine-exact', { status: 404, body: { error: 'not_found' } });

        const result = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());

        expect(result).toMatchObject({ ok: false, errorCode: 'access_denied' });
        const stillOpen = persistedApproval(artifactId);
        expect(stillOpen.status).toBe('open');
        expect(stillOpen.decision).toBeUndefined();
        expect(stillOpen.execution).toBeUndefined();
        expect(homes.requestsFor('/v1/actions/approval.request.decide')).toEqual([]);
    });
    // UI SYSTEM ruling (14 Dec): the origin daemon's definitive refusal closes the request as failed with its reason;
    // "approved" for something that never ran would not be true (`actionExecutor.ts` "Preserve a definitive refusal").
    it('closes an approval as failed with the origin daemon\'s refusal when its requester Account differs from the deciding app', async () => {
        const artifactId = 'remote-origin-admission';
        await seedApproval(artifactId, ApprovalRequestV2Schema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1, summary: 'Review original Machine read',
            createdBy: { surface: 'agent' }, requestedSurface: 'agent',
            actionId: 'paths.list_recent', actionArgs: { machineId: 'machine-exact', limit: 10 },
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'agent', caller: { kind: 'host' },
                serverId: 'origin-profile', serverIdentityId: 'srv_approval_home', accountId: 'original-requester',
                machineId: 'machine-exact', actionId: 'paths.list_recent', requestId: 'remote-origin-request' },
        }));
        homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine: {
            ...createPlainMachineRowFixture({ id: 'machine-exact', accountId: 'account-a' }), kind: 'persistent',
        } } });
        const { ExternalActionRequestEnvelopeV1Schema, ExternalActionResponseEnvelopeV1Schema } = await import('@happier-dev/protocol/actions/externalActionApi');
        const path = '/v1/actions/approval.request.decide';
        homes.answer(homeId, path, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
            expect(envelope.target).toEqual({ kind: 'machine', machineId: 'machine-exact' });
            return { body: ExternalActionResponseEnvelopeV1Schema.parse({ v: 1, actionId: 'approval.request.decide',
                requestId: envelope.requestId, execution: { ok: false, effectAttempted: false,
                    errorCode: 'credential_scope_denied', error: 'credential_scope_denied' } }) };
        } });
        const decided = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'failed' } });
        expect(homes.requestsFor(path)).toHaveLength(1);
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'failed',
            execution: { ok: false, effectAttempted: false, errorCode: 'credential_scope_denied' } });
    });
    it('records the authenticated Home effect failure and does not retry it on a repeated decision', async () => {
        const { artifactId } = await invitationApproval('teams.invitations.create', false);
        const path = '/v1/teams/invitations/create';
        homes.answer(homeId, path, { status: 403, body: { error: 'permission_denied' } });
        const decide = () => executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        await expect(decide()).resolves.toMatchObject({ ok: true });
        expect(persistedApproval(artifactId)).toMatchObject({ status: 'failed',
            decision: { kind: 'approve', authority: 'present_user' }, execution: { ok: false } });
        await decide();
        expect(homes.requestsFor(path)).toHaveLength(1);
        expect(outgoing).toEqual([]);
    });
    it.each(['input', 'actionId', 'requester'] as const)('refuses a tampered signed approval %s', async field => {
        const { artifactId } = await invitationApproval('teams.invitations.create');
        const original = persistedApproval(artifactId);
        const tampered = { ...original,
            ...(field === 'input' ? { actionArgs: { ...original.actionArgs as Record<string, unknown>, teamId: 'other-team' } }
                : field === 'actionId' ? { actionId: 'teams.invitations.reissue' }
                : { createdBy: { surface: 'agent', sessionId: 'other-session' } }),
        };
        // Replace the network's stored bytes, including its index, to model tampering before a read.
        const replaced = await homes.artifacts(homeId).handle(`/v1/artifacts/${artifactId}`, {
            method: 'POST', body: JSON.stringify({
                header: encodePlainArtifactStoredContent(buildApprovalRequestArtifactHeaderV1(tampered as ApprovalRequest)),
                body: encodePlainArtifactStoredContent({ body: JSON.stringify(tampered) }),
                expectedHeaderVersion: homes.artifacts(homeId).list().find(row => row.id === artifactId)?.headerVersion,
                expectedBodyVersion: homes.artifacts(homeId).list().find(row => row.id === artifactId)?.bodyVersion,
            }),
        });
        expect(replaced?.ok).toBe(true);
        await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, context());
        expect(homes.requestsFor('/v1/teams/invitations/create')).toEqual([]);
        expect(homes.requestsFor('/v1/teams/invitations/reissue')).toEqual([]);
        expect(outgoing).toEqual([]);
        expect(JSON.parse(homes.artifacts(homeId).readPlainBody(artifactId)!).status).not.toBe('executed');

    });
    it('admits the original Account signed HTTP approval decision at foreign Machine custody', async () => {
        const machineId = 'foreign-controller';
        const installationId = 'foreign-installation';
        const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
        const credential = homes.findByServerUrl('https://approval-actions.test')?.token;
        if (!credential) throw new Error('missing_original_account_credential');
        const foreignMachine = { ...createPlainMachineRowFixture({ id: machineId, accountId: 'foreign-owner' }), kind: 'persistent', active: true, accessClass: 'full',
            installationId, installationPublicKey: encodeBase64(installation.publicKey), revokedAt: null,
            replacedByMachineId: null, dataEncryptionKey: null, runnerContentKeyBinding: null,
            access: { custodian: { accountId: 'foreign-owner', displayName: 'Owner' }, role: 'manage',
                resourceMode: 'plain', accessState: 'ready' } } as const;
        homes.answer(homeId, '/v1/machines', { body: [foreignMachine] });
        homes.answer(homeId, `/v1/machines/${machineId}`, { body: { machine: foreignMachine } });
        const actionId = 'machines.managed.rebuild';
        const nativeInput = { homeId: 'srv_approval_home', managedMachineId: 'foreign-child', kind: 'rebuild',
            expectedRevision: 4, reviewedEffectDigest: 'a'.repeat(64) };
        const originalEnvelope = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: 'original-native-request',
            target: { kind: 'machine', machineId }, input: nativeInput });
        const originalRoot = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'original-native-home-root', installationRecipient: installationRecipientAnswerFixture(installation, installationId), binding: {
            accountId: 'account-a', authentication: { kind: 'account', tokenEpoch: 0 }, serverIdentityId: 'srv_approval_home',
            machineId, installationId, custodianAccountId: 'foreign-owner', accountEncryptionMode: 'plain',
            actionId, requestId: originalEnvelope.requestId, target: originalEnvelope.target,
            requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(originalEnvelope),
        } });
        await seedApproval('foreign-native-approval', ApprovalRequestSchema.parse({ v: 2, status: 'open', createdAtMs: 1,
            updatedAtMs: 1, createdBy: { surface: 'system' }, requestedSurface: 'ui', actionId, actionArgs: nativeInput,
            approval: { result: 'required', flow: 'deferred' }, summary: 'Reviewed rebuild', executionOriginV1: {
                v: 1, authority: 'present_user', surface: 'ui', caller: { kind: 'host' }, serverId: homeId,
                serverIdentityId: 'srv_approval_home', accountId: 'account-a', machineId, target: originalEnvelope.target,
                actionId, requestId: originalEnvelope.requestId, externalActionExecutionAuthorization: originalRoot,
                externalActionInputSignature: 's'.repeat(86),
            } }));
        let decisionRequestId: string | undefined;
        homes.answer(homeId, '/v1/actions/approval.request.decide/execution-authorization', { select: body => {
            const mint = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            decisionRequestId = mint.envelope.requestId;
            expect(decisionRequestId).toBeTruthy();
            expect(mint.envelope).toMatchObject({ requestId: decisionRequestId, target: originalEnvelope.target });
            return { body: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'fresh-decision-home-root', installationRecipient: installationRecipientAnswerFixture(installation, installationId), binding: {
                accountId: 'account-a', authentication: { kind: 'account', tokenEpoch: 0 }, serverIdentityId: 'srv_approval_home',
                machineId, installationId, custodianAccountId: 'foreign-owner', accountEncryptionMode: 'plain',
                actionId: 'approval.request.decide', requestId: decisionRequestId, target: mint.envelope.target,
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(mint.envelope),
            } }) };
        } });
        const nativeResult = { kind: 'conflict', currentRevision: 5 };
        homes.answer(homeId, '/v1/actions/approval.request.decide', { select: body => {
            const carried = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            expect(openExternalActionRequesterAccountContextV1({ authorization: carried.executionAuthorization,
                purpose: { kind: 'external_action' }, machineId, installationId, serverIdentityId: 'srv_approval_home',
                installationXWing: installationXWingFixture(installation.secretKey) })).toEqual({ token: createOtherComputerSignInTokenForTests('account-a', machineId) });
            if (carried.envelope.v !== 1) throw new Error('expected_plain_account_envelope');
            // The remote HTTP/daemon boundary uses the real canonical Action admission schema.
            const admitted = getActionSpec('approval.request.decide').inputSchema.safeParse(carried.envelope.input);
            if (!admitted.success) return { body: { v: 1, actionId: 'approval.request.decide', requestId: decisionRequestId,
                execution: { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' } } };
            expect(admitted.data).toEqual({ artifactId: 'foreign-native-approval', decision: 'approve',
                serverIdentityId: 'srv_approval_home', originServerId: homeId });
            const pending = persistedApproval('foreign-native-approval');
            expect(pending).toMatchObject({ status: 'open', executionOriginV1: {
                requestId: 'original-native-request', externalActionExecutionAuthorization: originalRoot } });
            expect(pending.decision).toBeUndefined();
            expect(JSON.stringify(carried)).not.toContain(credential);
            return { body: { v: 1, actionId: 'approval.request.decide', requestId: decisionRequestId,
                execution: { ok: true, result: nativeResult } } };
        } });
        const { createFrontDoorActionExecute } = await import('./frontDoorRuntimeActionExecutor');
        const result = await createFrontDoorActionExecute(executor)('approval.request.decide', {
            artifactId: 'foreign-native-approval', decision: 'approve',
        }, { ...context(), expectedAccountId: 'account-a' });
        expect(result, JSON.stringify({ result, paths: homes.requests.map(request => request.path) }))
            .toEqual({ ok: true, result: nativeResult });
        expect(outgoing).toEqual([]);
        const sent = homes.requestsFor('/v1/actions/approval.request.decide');
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ serverId: homeId, token: credential });
    });
    it('routes durable review-comment actions through the shared HTTP action executor', async () => {
        const path = '/v1/reviews/comments?projectId=project-1&states=open&includeHistory=false&limit=50&stored=true';
        homes.answer(homeId, path, { body: { items: [], cursor: null } });
        await expect(executor.execute('reviews.comments.list', { projectId: 'project-1', states: ['open'] }, context()))
            .resolves.toEqual({ ok: true, result: { items: [], cursor: null } });
        expect(homes.requestsFor(path)).toHaveLength(1);
    });
    it('routes permission grants and reversible webhook setup directly for the present person', async () => {
        vi.mocked(Modal.confirm).mockResolvedValue(true);
        homes.answer(homeId, '/v1/plugins/permissions/grants/list', { body: { grants: [], pendingRequests: [] } });
        await expect(executor.execute('plugins.permissions.grants.list', { pluginId: 'example.plugin' }, context()))
            .resolves.toEqual({ ok: true, result: { grants: [], pendingRequests: [] } });
        expect(homes.requestsFor('/v1/plugins/permissions/grants/list')[0]?.input).toMatchObject({ pluginId: 'example.plugin' });
        const input = {
            webhookContribution: { pluginId: 'example.github', localId: 'events' },
            targetMaterialization: { machineId: 'machine-1', materializationId: 'materialization-1', pluginId: 'example.github' },
            sourceInstanceId: 'channel:github:primary', setup: { kind: 'accountEndpointV1', credential: 'serverGenerated' },
            idempotencyKey: 'ensure-github-primary-0001',
        } as const;
        homes.answer(homeId, '/v1/plugins/webhooks/endpoints/ensure', { body: {
            webhookEndpointId: 'wh_ep_AAAAAAAAAAAAAAAAAAAAAA', revision: 1,
            publicUrl: 'https://example.test/v1/plugins/webhooks/opaque-route', readiness: 'ready',
        } });
        await expect(executor.execute('plugin.webhook.endpoint.ensure', input, context()))
            .resolves.toMatchObject({ ok: true, result: { readiness: 'ready' } });
        expect(homes.requestsFor('/v1/plugins/webhooks/endpoints/ensure')[0]?.input).toEqual(input);
        expect(Modal.confirm).not.toHaveBeenCalled();
    });
    it('routes Account plugin erase recovery through one shared policy confirmation without forwarding generic retry identity metadata', async () => {
        vi.mocked(Modal.confirm).mockResolvedValue(true);
        homes.answer(homeId, '/v1/plugins/data/account-erase', { body: { status: 'erased', changed: false } });
        const { createPluginAccountDataEraseRecoveryController } = await import('@/components/settings/plugins/pluginAccountDataEraseRecoveryController');
        const { createFrontDoorActionExecute } = await import('./frontDoorRuntimeActionExecutor');
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const controller = createPluginAccountDataEraseRecoveryController({
            execute: createFrontDoorActionExecute(executor), modal: Modal,
            captureActiveAccountScopeLifetime: captureActiveServerAccountScopeLifetime,
        });
        await controller.eraseKnownPlugin('example.orphaned-plugin');
        expect(homes.requestsFor('/v1/plugins/data/account-erase')[0]?.input).toEqual({ pluginId: 'example.orphaned-plugin' });
        expect(Modal.confirm).toHaveBeenCalledTimes(1);
    });
    it('cancels permanent Account plugin erase before issuing the destructive request', async () => {
        vi.mocked(Modal.confirm).mockResolvedValue(false);
        homes.answer(homeId, '/v1/plugins/data/account-erase', { body: { status: 'erased', changed: false } });
        const result = await executor.execute('account.plugins.data.erase', { pluginId: 'example.orphaned-plugin' }, context());
        expect(homes.requestsFor('/v1/plugins/data/account-erase')).toEqual([]);
        expect(result).toMatchObject({ ok: false, errorCode: 'approval_canceled' });
    });
    it('routes the host-present current-Account sign-out-everywhere action', async () => {
        vi.mocked(Modal.confirm).mockResolvedValue(true);
        homes.answer(homeId, '/v1/auth/sessions/sign-out-everywhere', { body: { status: 'signed_out' } });
        await expect(executor.execute('account.sessions.signOutEverywhere', {}, { ...context(), actionCaller: { kind: 'host' } }))
            .resolves.toEqual({ ok: true, result: { status: 'signed_out' } });
        expect(homes.requestsFor('/v1/auth/sessions/sign-out-everywhere')[0]?.input).toEqual({});
        expect(Modal.confirm).not.toHaveBeenCalled();
    });
    it('routes current-Account API-token Actions through their scoped transport with no caller-selected Account', async () => {
        vi.mocked(Modal.confirm).mockResolvedValue(true);
        const { AUTOMATION_ACTION_INDEX_HTTP_PATH_V1 } = await import('@happier-dev/protocol/automations/automationActionTriggerV1');
        const { PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH } = await import('@happier-dev/protocol/crypto/privateLabelRecipientCensusV1');
        const { createPlainAccountEncryptionCurrentnessFixture } = await import('@/dev/testkit/fixtures/accountEncryptionCurrentness');
        homes.answer(homeId, AUTOMATION_ACTION_INDEX_HTTP_PATH_V1, { body: { v: 1, rows: [] } });
        homes.answer(homeId, '/v1/account/encryption/currentness', { body: createPlainAccountEncryptionCurrentnessFixture() });
        homes.answer(homeId, PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH, { body: { contentEncryptionMode: 'plain', recipients: [] } });
        const input = { tokenId: apiTokenSummary.tokenId, label: 'CI deploy', expiresAt: apiTokenSummary.expiresAt };
        homes.answer(homeId, '/v1/auth/api-tokens/create', { body: { token, apiToken: apiTokenSummary } });
        homes.answer(homeId, '/v1/auth/api-tokens/list', { body: { tokens: [apiTokenSummary] } });
        homes.answer(homeId, '/v1/auth/api-tokens/revoke', { body: { revoked: true } });
        homes.answer(homeId, '/v1/auth/api-tokens/revoke-all', { body: { revokedCount: 1 } });
        const ctx = { ...context(), actionCaller: { kind: 'host' as const }, authority: 'present_user' as const };
        await expect(executor.execute('account.apiTokens.create', input, ctx)).resolves.toEqual({ ok: true, result: { token, apiToken: apiTokenSummary } });
        await expect(executor.execute('account.apiTokens.list', {}, ctx)).resolves.toEqual({ ok: true, result: { tokens: [apiTokenSummary] } });
        await expect(executor.execute('account.apiTokens.revoke', { tokenId: apiTokenSummary.tokenId }, ctx)).resolves.toEqual({ ok: true, result: { revoked: true } });
        await expect(executor.execute('account.apiTokens.revokeAll', {}, ctx)).resolves.toEqual({ ok: true, result: { revokedCount: 1 } });
        expect(homes.requestsFor(PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH)[0]?.input).toEqual({
            owner: { kind: 'account', accountId: 'account-a' },
        });
        expect(homes.requestsFor('/v1/auth/api-tokens/create')[0]?.input).toMatchObject({ ...input, label: apiTokenLabel });
        for (const request of homes.requests.filter(({ path }) => path.startsWith('/v1/auth/api-tokens/'))) {
            expect(request.serverId).toBe(homeId);
            expect(request.input).not.toHaveProperty('accountId');
        }
    });
    it('preserves the canonical Action preparation lifecycle for current-Account API-token Actions', async () => {
        homes.answer(homeId, '/v1/auth/api-tokens/list', { body: { tokens: [apiTokenSummary] } });
        const prepared = await executor.prepare('account.apiTokens.list', {}, { ...context(), actionCaller: { kind: 'host' } });
        expect(prepared.kind).toBe('ready');
        expect(homes.requestsFor('/v1/auth/api-tokens/list')).toEqual([]);
        if (prepared.kind !== 'ready') throw new Error('expected_ready_action');
        await expect(prepared.invocation.run()).resolves.toEqual({ ok: true, result: { tokens: [apiTokenSummary] } });
    });
    it.each([
        { decision: 'allow', errorCode: 'permission_actor_unattributable' },
        { decision: 'deny', errorCode: 'permission_request_not_found' },
        { decision: 'abort', errorCode: 'permission_response_invalid' },
    ] as const)('preserves a refused $decision response without optimistic settlement ($errorCode)', async ({ decision, errorCode }) => {
        const { getStorage } = await import('@/sync/domains/state/storage');
        publishSessionResponseMachine();
        await connectPermissionTransport();
        getStorage().setState(state => ({ sessions: {
            ...state.sessions,
            s1: { ...state.sessions.s1, thinking: true },
        } }));
        const before = getStorage().getState().sessions.s1;
        rpcResult = { ok: false, errorCode, requestId: 'req-1' };
        await expect(executor.execute('session.permission.respond', {
            sessionId: 's1', requestId: 'req-1', turnId: 'turn-1', decision,
        }, context())).resolves.toMatchObject({ ok: false, errorCode });
        // Presence subscriptions may accompany connection setup; only the
        // permission RPC is allowed here, never a composed abort after refusal.
        expect(outgoing.filter(request => typeof request.method === 'string')).toEqual([
            expect.objectContaining({ method: 's1:' + RPC_METHODS.SESSION_PERMISSION_RESPOND, params: expect.objectContaining({ id: 'req-1', turnId: 'turn-1', approved: decision === 'allow' }) }),
        ]);
        expect(getStorage().getState().sessions.s1).toBe(before);
    });
    it.each(['permission', 'user-action'] as const)('refuses an unapplied %s response before local recovery or composed abort', async family => {
        const { getStorage } = await import('@/sync/domains/state/storage');
        const store = getStorage();
        store.getState().applySessions([{ ...store.getState().sessions.s1, thinking: true }]);
        store.getState().markSessionOptimisticThinking('s1');
        const original = store.getState().sessions.s1;
        rpcResult = { ok: false, errorCode: 'permission_request_not_found', requestId: 'missing-request' };
        const { sessionRespondToPermission, sessionAllowWithAnswers } = await import('../sessions');
        const pending = family === 'permission'
            ? sessionRespondToPermission('s1', { id: 'missing-request', approved: false, decision: 'abort' }, { serverId: homeId })
            : sessionAllowWithAnswers('s1', 'missing-request', { question: ['answer'] }, { serverId: homeId });
        await expect(pending).rejects.toMatchObject({ rpcErrorCode: 'permission_request_not_found' });
        expect(store.getState().sessions.s1).toBe(original);
        expect(outgoing.map(request => request.method)).toEqual(['s1:' + (family === 'permission'
            ? RPC_METHODS.SESSION_PERMISSION_RESPOND : RPC_METHODS.SESSION_USER_ACTION_ANSWER)]);
    });
    it('projects successful void permission RPC responses through the canonical Action output', async () => {
        publishSessionResponseMachine();
        await connectPermissionTransport();
        rpcResult = undefined;
        await expect(executor.execute('session.permission.respond', { sessionId: 's1', requestId: 'req-1', decision: 'allow' }, context()))
            .resolves.toEqual({ ok: true, result: { ok: true } });
    });
    it.each(['permission', 'user-action'] as const)('retains an unconfirmed %s answer when the transport loses its typed reply', async family => {
        publishSessionResponseMachine();
        await connectPermissionTransport();
        // An untyped failed acknowledgement cannot establish whether the responder applied the answer.
        rpcAcknowledgement = { ok: false, error: 'Reply unavailable' };
        const result = family === 'permission'
            ? executor.execute('session.permission.respond', {
                sessionId: 's1', requestId: 'req-1', turnId: 'turn-1', decision: 'approved',
            }, context())
            : executor.execute('session.user_action.answer', {
                sessionId: 's1', requestId: 'req-1', answers: [{ question: 'Continue?', values: ['Yes'] }],
            }, context());
        await expect(result).resolves.toMatchObject({ ok: false, errorCode: RPC_ERROR_CODES.OUTCOME_UNKNOWN });
        expect(outgoing.filter(request => request.method === 's1:' + (family === 'permission'
            ? RPC_METHODS.SESSION_PERMISSION_RESPOND : RPC_METHODS.SESSION_USER_ACTION_ANSWER)))
            .toHaveLength(1);
    });
    it('preserves a permission transport refusal that proves the answer was not applied', async () => {
        publishSessionResponseMachine();
        await connectPermissionTransport();
        rpcAcknowledgement = { ok: false, error: 'No responder', errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE };
        await expect(executor.execute('session.permission.respond', {
            sessionId: 's1', requestId: 'req-1', decision: 'approved',
        }, context())).resolves.toMatchObject({ ok: false, errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE });
    });
    it.each(['permission', 'user-action'] as const)('retains an unconfirmed %s answer when its issued request is cancelled', async family => {
        publishSessionResponseMachine();
        await connectPermissionTransport();
        const controller = new AbortController();
        rpcAcknowledgement = new Promise(() => {});
        const pending = family === 'permission'
            ? executor.execute('session.permission.respond', {
                sessionId: 's1', requestId: 'req-1', turnId: 'turn-1', decision: 'approved',
            }, { ...context(), signal: controller.signal })
            : executor.execute('session.user_action.answer', {
                sessionId: 's1', requestId: 'req-1', answers: [{ question: 'Continue?', values: ['Yes'] }],
            }, { ...context(), signal: controller.signal });
        const method = 's1:' + (family === 'permission'
            ? RPC_METHODS.SESSION_PERMISSION_RESPOND : RPC_METHODS.SESSION_USER_ACTION_ANSWER);
        await vi.waitFor(() => expect(outgoing.filter(request => request.method === method)).toHaveLength(1));
        controller.abort();
        const result = await pending;
        expect(result).toMatchObject({ ok: false, errorCode: RPC_ERROR_CODES.OUTCOME_UNKNOWN });
        if (result.ok) throw new Error('Expected an unconfirmed answer');
        const { readPermissionActionDisposition } = await import('@/components/tools/shell/permissions/permissionActionFailure');
        expect(readPermissionActionDisposition({ code: result.errorCode })).toBe('outcomeUnknown');
        expect(outgoing.filter(request => request.method === method)).toHaveLength(1);
    });
    it('keeps an applied permission receipt when its Account retires as the reply is admitted', async () => {
        publishSessionResponseMachine();
        await connectPermissionTransport();
        const { retireActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        // Retire the real Account at the network reply's admission checkpoint,
        // after the transport received it, rather than mocking a currentness owner.
        rpcResult = { get ok() { retireActiveServerAccountScopeLifetime(); return true; } };
        await expect(executor.execute('session.permission.respond', {
            sessionId: 's1', requestId: 'req-1', decision: 'approved', mode: 'acceptEdits',
        }, context())).resolves.toEqual({ ok: true, result: { ok: true } });
        const { getStorage } = await import('@/sync/domains/state/storage');
        expect(getStorage().getState().sessions.s1?.permissionMode).not.toBe('acceptEdits');
    });
    it('routes owner remote grant management through the canonical session Action transport', async () => {
        rpcResult = { grants: [], nextCursor: null };
        await expect(executor.execute('session.permission.remote.grants.list', { sessionId: 's1' }, context()))
            .resolves.toEqual({ ok: true, result: { grants: [], nextCursor: null } });
        expect(outgoing.at(-1)).toMatchObject({ method: 's1:session.permission.remote.grants.list', params: { sessionId: 's1', limit: 50 } });
    });
    it.each(['applied', 'refused'] as const)('routes user-action answers through the canonical session user-action RPC method (%s)', async outcome => {
        publishSessionResponseMachine();
        rpcResult = outcome === 'refused'
            ? { ok: false, errorCode: 'permission_response_invalid', requestId: 'user-action-1' } : undefined;
        const result = await executor.execute('session.user_action.answer', {
            sessionId: 's1', requestId: 'user-action-1', decision: 'approve',
            answers: [{ question: 'Where should this run?', values: ['Washington, D.C.', 'Virginia', 'A custom, exact answer'] }],
            reason: ' approved from UI ', updatedPermissions: { allowedTools: ['shell'] },
        }, { ...context(), actionRequestId: 'answer-action-1' });
        expect(result).toEqual(outcome === 'refused'
            ? { ok: false, errorCode: 'permission_response_invalid', error: 'permission_response_invalid', requestId: 'answer-action-1' }
            : { ok: true, result: { ok: true } });
        expect(outgoing.at(-1)).toMatchObject({ method: 's1:' + RPC_METHODS.SESSION_USER_ACTION_ANSWER, params: {
            id: 'user-action-1', approved: true, answers: { 'Where should this run?': ['Washington, D.C.', 'Virginia', 'A custom, exact answer'] },
            reason: 'approved from UI', updatedPermissions: { allowedTools: ['shell'] },
        } });
    });
    it('answers a delegated conversation question on the parent Session with its exact occurrence', async () => {
        publishSessionResponseMachine();
        await connectPermissionTransport();
        const { SessionUserActionAnswerRpcParamsV1Schema } = await import('@happier-dev/protocol/sessions/permissions/respondRpcParamsV1');
        const { createAppSessionTranscriptActions } = await import('@/components/sessions/transcript/source/appSessionTranscriptActions');
        const method = 's1:' + RPC_METHODS.SESSION_USER_ACTION_ANSWER;
        const expected = {
            id: 'side-conversation-question', turnId: 'worker-turn', requestCreatedAt: 1_760_000_000_007,
            approved: true, answers: { format: ['Plain text'] },
        };
        rpcResponder = ({ method: incomingMethod, params }) => {
            const parsed = SessionUserActionAnswerRpcParamsV1Schema.safeParse(params);
            return incomingMethod === method && parsed.success
                ? { ok: true }
                : { ok: false, errorCode: 'invalid_parameters' };
        };

        await expect(createAppSessionTranscriptActions('s1', homeId).answerUserAction({
            id: expected.id, turnId: expected.turnId, requestCreatedAt: expected.requestCreatedAt, answers: expected.answers,
        })).resolves.toBeUndefined();
        expect(outgoing.filter(request => request.method === method)).toEqual([
            expect.objectContaining({ params: expect.objectContaining(expected) }),
        ]);
    });
    it('refuses a Session-called Action with a typed result when its caller Session cannot be read', async () => {
        // The caller's approval-profile selection is unknown, so admission fails closed instead of rejecting.
        const unavailable = { status: 503, body: { error: 'unavailable' } };
        homes.answer(homeId, '/v2/sessions/s1', unavailable);
        homes.answer(homeId, '/v2/sessions/s1?accessProjectionVersion=1', unavailable);
        const result = await executor.execute('ui.voice_global.get', {}, { surface: 'agent', authority: 'account_automation',
            serverId: homeId, defaultSessionId: 's1', actionCaller: { kind: 'session', sessionId: 's1', starterDepth: 0, turnDepth: 0 } });
        expect(result).toMatchObject({ ok: false, errorCode: 'approval_context_unavailable' });
    });
    it('routes session.message.send through the active readiness barrier to the owning Machine', async () => {
        const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
        const { machine } = await answerExternalActionAccountForHome(homes, homeId, {
            machineId: 'machine-1', actionId: 'session.message.send', tokenEpoch: 0,
            execute(input) {
                expect(input).toMatchObject({ sessionId: 's1', message: 'Hello from action', localId: 'ui-input-1' });
                return { status: 'accepted', localId: 'ui-input-1' };
            },
        });
        homes.answer(homeId, '/v1/machines', { body: [machine] });
        const result = await executor.execute('session.message.send', {
            sessionId: 's1', message: 'Hello from action', localId: 'ui-input-1',
        }, context());
        expect(result, JSON.stringify(result)).toMatchObject({
            ok: true, result: { status: 'accepted', localId: 'ui-input-1' },
        });
        expect(homes.requestsFor('/v1/actions/session.message.send').filter(request => request.method === 'POST')).toHaveLength(1);
        expect(homes.requestsFor('/v2/sessions/s1/pending')).toHaveLength(0);
    });
    it('retains an Account approval with missing Home identity before replay', async () => {
        await expect(executor.execute('approval.request.decide', { artifactId: 'artifact-1', decision: 'approve' }, context()))
            .resolves.toMatchObject({ ok: false, effectAttempted: false, errorCode: 'approval_stale' });
        expectReusableApproval('artifact-1');
    });
    it('requires an exact Home scope before creating a surfaced UI approval', async () => {
        await homes.requireUiApproval(homeId, 'review.start');
        const signedOutHome = await homes.addHome({ name: 'Signed out', serverUrl: 'https://signed-out-approval.test', accountId: null, active: false });
        await expect(executor.execute('review.start', { sessionId: 's1', reviewers: [{ kind: 'engine', engineId: 'codex' }], instructions: 'Needs approval' }, {
            surface: 'ui', serverId: signedOutHome,
        })).resolves.toMatchObject({ ok: false, errorCode: 'action_home_signed_out' });
        expect(homes.artifacts(signedOutHome).list()).toEqual([]);
        expect(outgoing).toEqual([]);
    });
    it('does not use local Session cache absence to bypass exact-daemon approval replay', async () => {
        // Stop is Machine-placed; title changes now belong to the Account owner.
        await seedApproval('artifact-stop-no-cache', approvalRequest('session.stop'));
        const { getStorage } = await import('@/sync/domains/state/storage');
        getStorage().setState({ sessions: {} });
        await expect(executor.execute('approval.request.decide', { artifactId: 'artifact-stop-no-cache', decision: 'approve' }, context()))
            .resolves.toMatchObject({ ok: false, effectAttempted: false, errorCode: 'approval_origin_unavailable' });
        expectReusableApproval('artifact-stop-no-cache');
    });
    it('does not replay an approved MCP stop locally without its exact daemon origin', async () => {
        await seedApproval('artifact-stop', approvalRequest('session.stop'));
        await expect(executor.execute('approval.request.decide', { artifactId: 'artifact-stop', decision: 'approve' }, context()))
            .resolves.toMatchObject({ ok: false, effectAttempted: false, errorCode: 'approval_origin_unavailable' });
        expectReusableApproval('artifact-stop');
    });
    it('retains a legacy directory approval when immutable execution origin is unavailable', async () => {
        await seedApproval('artifact-directory-spawn', ApprovalRequestSchema.parse({
            v: 1, status: 'open', createdAtMs: 1, updatedAtMs: 1, createdBy: { surface: 'mcp' }, requestedSurface: 'mcp',
            actionId: 'session.spawn_new', actionArgs: {
                creationKey: 'api:directory-approval-1', executionTarget: { serverId: homeId, machineId: 'machine-target' },
                directory: '/repo/new-directory', organizationPlacement: { folderId: null, tagIds: [] },
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
                initialInput: { text: 'Inspect this repository.' },
            },
            sessionCreationDirectoryApproval: { v: 1, executionTarget: { serverId: homeId, machineId: 'machine-target' }, directory: '/repo/new-directory' },
            summary: 'Create session', serverId: homeId,
        }));
        await expect(executor.execute('approval.request.decide', { artifactId: 'artifact-directory-spawn', decision: 'approve' }, context()))
            .resolves.toMatchObject({ ok: false, effectAttempted: false, errorCode: 'approval_stale' });
        expectReusableApproval('artifact-directory-spawn');
    });
    it('does not let an approval built from a stale open read overwrite a rejection committed before its write', async () => {
        let rejected: unknown;
        homes.artifacts(homeId).beforeNextUpdate(async () => {
            rejected = await executor.execute('approval.request.decide', { artifactId: 'artifact-1', decision: 'reject' }, context());
        });
        const approved = await executor.execute('approval.request.decide', { artifactId: 'artifact-1', decision: 'approve' }, context());
        expect(rejected).toMatchObject({ ok: true, result: { status: 'rejected' } });
        expect(approved).toMatchObject({ ok: false });
        expect(persistedApproval('artifact-1')).toMatchObject({ status: 'rejected', decision: { kind: 'reject' } });
        expect(outgoing).toEqual([]);
    });
    it('routes V2 replay by the current profile while carrying stable Home and immutable origin evidence', async () => {
        homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine: {
            ...createPlainMachineRowFixture({ id: 'machine-exact', accountId: 'account-a' }),
            id: 'machine-exact', kind: 'persistent', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
        } } });
        const { replayApprovedApprovalRequestAtExactDaemon } = await import('./defaultActionExecutor');
        await replayApprovedApprovalRequestAtExactDaemon({ artifactId: 'approval-cross-device', executionTarget: {
            serverId: homeId, serverIdentityId: 'srv_approval_home', originServerId: 'creator-local-home', machineId: 'machine-exact',
        } });
        expect(outgoing).toMatchObject([{ method: 'machine-exact:' + RPC_METHODS.APPROVAL_REQUEST_REPLAY_APPROVED,
            timeoutMs: null, params: { artifactId: 'approval-cross-device' } }]);
        expect(homes.requestsFor('/v1/machines/read-batch')[0]?.serverId).toBe(homeId);
    });
    it.each([
        { surface: 'cli', reply: 'success' }, { surface: 'ui', reply: 'success' },
        { surface: 'ui', reply: 'pre_effect' }, { surface: 'ui', reply: 'older_daemon' },
        { surface: 'ui', reply: 'malformed' }, { surface: 'ui', reply: 'lost' },
    ] as const)('replays an approved daemon-retained plugin install without issuing a second decision Action ($surface/$reply)', async ({ surface, reply }) => {
        homes.answer(homeId, '/v1/machines/machine-exact', { body: { machine: {
            ...createPlainMachineRowFixture({ id: 'machine-exact', accountId: 'account-a' }),
            id: 'machine-exact', kind: 'persistent', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
        } } });
        const pendingReview = {
            kind: 'reviewRequired' as const,
            reviewKind: 'installation' as const,
            pendingChangeId: 'pending-plugin-install',
            reason: 'firstInstall' as const,
            currentVersion: null,
            authorityExpansion: [],
            review: createPluginInstallationReviewFixture({ pluginId: 'acme.plugin', version: '1.0.0' }),
        };
        const actionArgs = { path: '/plugins/acme', dev: true };
        const target = { kind: 'machine' as const, machineId: 'machine-exact' };
        const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({
            v: 1, token: 'plugin-install-home-proof', installationRecipient: installationRecipientAnswerFixture(installation, 'installation-1'), binding: {
                accountId: 'account-a', authentication: { kind: 'account', tokenEpoch: 0 },
                serverIdentityId: 'srv_approval_home', machineId: target.machineId,
                installationId: 'installation-1', custodianAccountId: 'account-a', accountEncryptionMode: 'plain',
                actionId: 'plugins.install', requestId: 'plugin-install-request', target,
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1({
                    v: 1, requestId: 'plugin-install-request', target, input: actionArgs,
                }),
            },
        });
        await seedApproval('approval-plugin-install', ApprovalRequestSchema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: surface === 'ui' ? 'system' : 'cli' }, requestedSurface: surface,
            approval: { flow: 'deferred', result: 'optional' },
            executionOriginV1: {
                v: 1, authority: 'present_user', surface, caller: { kind: 'host' },
                serverId: homeId, serverIdentityId: 'srv_approval_home', accountId: 'account-a',
                machineId: 'machine-exact', actionId: 'plugins.install', requestId: 'plugin-install-request',
                target, externalActionExecutionAuthorization: authorization,
                externalActionInputSignature: signExternalActionApprovalInputV1({
                    authorizationToken: authorization.token, actionId: 'plugins.install', input: actionArgs,
                    target, privateKey: installation.secretKey,
                }),
            },
            actionId: 'plugins.install', actionArgs,
            summary: 'Install plugin', preview: { actionId: 'plugins.install',
                actionArgs: { path: '/plugins/acme', dev: true }, summary: 'Install plugin',
                pluginInstall: { permissionsDisclosure: 'daemonEvaluated', pendingReview } },
        }));
        rpcResult = { ok: true, result: { status: 'executed', execution: { ok: true,
            result: { ok: true, kind: 'plugins_install', outcome: 'applied' } } } };
        if (reply === 'pre_effect' || reply === 'older_daemon' || reply === 'malformed') {
            rpcResult = { ok: false, errorCode: 'approval_context_unavailable', error: 'approval_context_unavailable',
                ...(reply === 'pre_effect' ? { effectAttempted: false }
                    : reply === 'malformed' ? { effectAttempted: 'false' } : {}) };
        }
        if (reply === 'lost') rpcAcknowledgement = new Error('Replay acknowledgement lost');
        const decided = await executor.execute('approval.request.decide', {
            artifactId: 'approval-plugin-install', decision: 'approve',
        }, context());
        if (reply === 'success') {
            expect(decided).toMatchObject({ ok: true, result: { status: 'executed' } });
        } else if (reply === 'pre_effect') {
            const recordedRefusal = {
                status: 'failed',
                execution: { ok: false, effectAttempted: false, errorCode: 'approval_context_unavailable' },
            };
            expect(decided).toMatchObject({ ok: true, result: recordedRefusal });
            expect(persistedApproval('approval-plugin-install')).toMatchObject(recordedRefusal);
        } else {
            expect(decided).toMatchObject({ ok: false, errorCode: 'approval_execution_outcome_unknown' });
            const request = persistedApproval('approval-plugin-install');
            expect(request).toMatchObject({ status: 'approved', decision: { kind: 'approve' } });
            expect(request.execution).toBeUndefined();
        }
        expect(outgoing).toMatchObject([{ method: 'machine-exact:' + RPC_METHODS.APPROVAL_REQUEST_REPLAY_APPROVED,
            params: { artifactId: 'approval-plugin-install' } }]);
        expect(homes.requestsFor('/v1/actions/approval.request.decide')).toEqual([]);
    });

    it('completes an App-owned E2EE approval decision within 3 Artifact HTTP requests without recipient prep or document provenance init, and falls back on version_mismatch', async () => {
        const { Encryption } = await import('@/sync/encryption/encryption');
        const { ArtifactEncryption } = await import('@/sync/encryption/artifactEncryption');
        const { encodeBase64: uiEncodeBase64 } = await import('@/encryption/base64');
        const { createLegacyAccountEncryptionCurrentnessFixture } = await import('@/dev/testkit/fixtures/accountEncryptionCurrentness');
        const { createDefaultActionExecutor } = await import('./defaultActionExecutor');

        const secret = new Uint8Array(32).fill(41);
        const secretBase64Url = uiEncodeBase64(secret, 'base64url');
        const e2eeToken = createAccountTokenForTests('account-e2ee', { currentAccount: true });
        const e2eeHomeId = await homes.addHome({
            name: 'E2EE Approval Home',
            serverUrl: 'https://post-actions.test',
            serverIdentityId: 'srv_e2ee_approval_home',
            accountId: 'account-e2ee',
            accountEncryptionMode: 'e2ee',
            currentAccount: true,
            active: false,
            credentials: { token: e2eeToken, secret: secretBase64Url },
        });
        homes.answer(e2eeHomeId, '/v1/account/encryption/currentness', {
            body: createLegacyAccountEncryptionCurrentnessFixture({ secret }),
        });
        homes.answer(e2eeHomeId, '/v1/account/profile', {
            body: { name: 'Captain E2EE', firstName: 'Captain', lastName: 'E2EE', timestamp: 10 },
        });
        const encryption = await Encryption.create(secret);
        const dataKey = ArtifactEncryption.generateDataEncryptionKey();
        const codec = new ArtifactEncryption(dataKey);
        const encryptedDataKey = uiEncodeBase64(await encryption.encryptEncryptionKey(dataKey, { suite: 'legacy', purpose: 'artifact' }), 'base64');

        const seedE2eeApproval = async (artifactId: string, requestId: string) => {
            const request = ApprovalRequestSchema.parse({
                v: 2,
                status: 'open',
                createdAtMs: 1,
                updatedAtMs: 1,
                createdBy: { surface: 'cli' },
                requestedSurface: 'cli',
                approval: { flow: 'deferred', result: 'required' },
                executionOriginV1: {
                    v: 1,
                    authority: 'account_automation',
                    surface: 'cli',
                    caller: { kind: 'host' },
                    serverId: e2eeHomeId,
                    serverIdentityId: 'srv_e2ee_approval_home',
                    accountId: 'account-e2ee',
                    machineId: 'machine-exact',
                    actionId: 'account.name.set',
                    requestId,
                },
                actionId: 'account.name.set',
                actionArgs: { name: 'Captain E2EE' },
                summary: 'Set my name (E2EE)',
            });
            // Seed CLI-created E2EE approval artifact with NO provenanceDataEncryptionKey.
            const created = await homes.artifacts(e2eeHomeId).handle('/v1/artifacts', {
                method: 'POST',
                body: JSON.stringify({
                    id: artifactId,
                    header: await codec.encryptHeader(buildApprovalRequestArtifactHeaderV1(request)),
                    body: await codec.encryptBody({ body: JSON.stringify(request) }),
                    dataEncryptionKey: encryptedDataKey,
                }),
            });
            expect(created?.ok).toBe(true);
            return request;
        };

        const artifactId = 'e2ee-app-approval-1';
        await seedE2eeApproval(artifactId, 'e2ee-app-req-1');
        const e2eeExecutor = createDefaultActionExecutor({ resolveServerIdForSessionId: () => e2eeHomeId });
        const requestStart = homes.requests.length;

        const decided = await e2eeExecutor.execute('approval.request.decide', {
            artifactId,
            decision: 'approve',
        }, { surface: 'ui', serverId: e2eeHomeId });

        expect(decided).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
        const artifactHttp = homes.requests
            .slice(requestStart)
            .filter(req => req.serverId === e2eeHomeId && req.path.startsWith(`/v1/artifacts/${artifactId}`));
        const recipientCalls = artifactHttp.filter(req => req.path.includes('/access/recipients') || req.path.includes('/access/key-envelopes'));
        const artifactGets = artifactHttp.filter(req => req.path === `/v1/artifacts/${artifactId}` && req.method === 'GET');
        const artifactPosts = artifactHttp.filter(req => req.path === `/v1/artifacts/${artifactId}` && req.method === 'POST');
        expect(recipientCalls).toEqual([]);
        expect(artifactGets).toHaveLength(1);
        expect(artifactPosts).toHaveLength(2);
        expect(artifactHttp).toHaveLength(3);

        const storedRow = homes.artifacts(e2eeHomeId).read(artifactId);
        expect(storedRow?.provenanceDataEncryptionKey ?? null).toBeNull();
        if (!storedRow?.body) throw new Error('Expected the stored Approval content');
        const openedBody = await codec.decryptBody(storedRow.body);
        expect(ApprovalRequestSchema.parse(JSON.parse(openedBody!.body as string))).toMatchObject({
            status: 'executed',
            execution: { ok: true },
        });

        // Also verify version_mismatch mid-flow clears cached basis and refreshes cleanly via fresh GET.
        const artifactId2 = 'e2ee-app-approval-2';
        const open2 = await seedE2eeApproval(artifactId2, 'e2ee-app-req-2');
        let postSeen = 0;
        homes.artifacts(e2eeHomeId).beforeNextUpdate(async () => {
            postSeen += 1;
            const rejected = ApprovalRequestSchema.parse({
                ...open2,
                status: 'rejected',
                updatedAtMs: 5,
                decision: { kind: 'reject', decidedAtMs: 5 },
            });
            // Competing writer commits rejection before approve POST lands.
            const res = await homes.artifacts(e2eeHomeId).handle(`/v1/artifacts/${artifactId2}`, {
                method: 'POST',
                body: JSON.stringify({
                    header: await codec.encryptHeader(buildApprovalRequestArtifactHeaderV1(rejected)),
                    body: await codec.encryptBody({ body: JSON.stringify(rejected) }),
                    expectedHeaderVersion: 1,
                    expectedBodyVersion: 1,
                }),
            });
            expect(res?.ok).toBe(true);
        });
        const conflictStart = homes.requests.length;
        const raced = await e2eeExecutor.execute('approval.request.decide', {
            artifactId: artifactId2,
            decision: 'approve',
        }, { surface: 'ui', serverId: e2eeHomeId });
        expect(postSeen).toBe(1);
        expect(raced).toMatchObject({ ok: false });
        const conflictGets = homes.requests
            .slice(conflictStart)
            .filter(req => req.serverId === e2eeHomeId && req.path === `/v1/artifacts/${artifactId2}` && req.method === 'GET');
        // Initial GET + post-conflict fresh GET receipt observation.
        expect(conflictGets.length).toBeGreaterThanOrEqual(2);
    });
});
