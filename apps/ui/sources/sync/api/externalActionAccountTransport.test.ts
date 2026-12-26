import type { JsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { PROJECT_TRUST_ACCOUNT_SCOPED_BLOB_KIND_V1, PROJECT_TRUST_ROUTE_V1 } from '@happier-dev/protocol/workspaces/projectSetup/projectTrustRowV1';
import { installationKeysAnswerFixture, installationRecipientAnswerFixture, installationXWingFixture, installationXWingSeedFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { ACCOUNT_SIGN_INS_OTHER_COMPUTER_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/accountSignIns';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { PROMPT_LIBRARY_ROWS_ROUTE_V1 } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { createOtherComputerSignInTokenForTests } from '@/dev/testkit/fixtures/otherComputerSignIn';
import { PROFILE_RECORD_READ_ROUTE_V1, ProfileRecordV1Schema } from '@happier-dev/protocol/profiles/profileRecordV1';
import { SESSION_PRESET_BODY_VERSION } from '@happier-dev/protocol/profiles/v2/schema';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { ACP_CATALOG_ROWS_ROUTE_V1, sealAcpCatalogContentV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { AcpCatalogRecordV1Schema } from '@happier-dev/protocol/acp/catalog/catalogSchemasV1';
import { SavedSecretResourceMaterialsResponseV1Schema } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { createActionExecutorBoundaryFixture } from '@/dev/testkit/fixtures/actionExecutorBoundary';
import { createProviderActionExecuteV1 } from '@happier-dev/protocol/providers/executeProviderActionV1';
import { openExternalActionInvocationTransportKeyV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { DaemonProviderConnectionsDescribeResponseV1Schema } from '@happier-dev/protocol/rpc/providers';
import { projectProviderDescribeV1 } from '@happier-dev/protocol/providers/connections/describeProjectionV1';
import { PROVIDER_CONNECTION_DESCRIBE_ACTION_ID_V1 } from '@happier-dev/protocol/providers/providerActionIdsV1';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, PROVIDER_CONNECTIONS_ROWS_ROUTE_V1,
    ProviderConnectionsCatalogV1Schema, sealProviderConnectionsContentV1 } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { projectDeploymentReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { PluginUiSelectedActionInputCarrierV1Schema } from '@happier-dev/protocol/plugins/ui/selectedActionInput';
import { DATABASE_CAPTURE_QUERIES_LIST_ACTION_ID_V1, DATABASE_INSIGHTS_BRIEF_BUILD_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, EXECUTION_RUN_SEND_ACTION_ID_V1, EXECUTION_RUN_START_ACTION_ID_V1, REVIEW_START_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { MACHINE_PROVISIONERS_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { TokenStorage } from '@/auth/storage/tokenStorage';
import { formatQualifiedPluginActionId, parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { buildManagedSessionDefaultsContext } from '@happier-dev/protocol/teams/managedDefaults';
import { HomeSessionDefaultsProjectionV1Schema } from '@happier-dev/protocol/home/governance/projection';
import { bindCallerInput } from '@happier-dev/protocol/actions/executor/callerInput';
import { answerExternalActionAccountForHome, servedMachineActionRelayInstallationPublicKey, servedMachineActionRelayInstallationRecipient } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { createHash } from 'node:crypto';
import { bindExternalActionExecutionAuthorizationHttpPathV1, projectExternalActionHttpError, projectExternalActionManagedAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/refreshCredential';
import { ActionExecuteFailureSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionOutputDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import { ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionExecutionAuthorizationV1Schema, ExternalActionRequestEnvelopeV1Schema, ExternalActionRequestEnvelopeV2Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { projectExternalActionRegistryAppUpdateEnvelopeAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1, isExternalActionAuthorizationBoundToEnvelope } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { MCP_SERVER_CATALOG_ROWS_ROUTE_V1, sealMcpServerCatalogContentV1 } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { PREDECESSOR_ACCOUNT_WRITE_POLICY_FIXTURE } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { RestrictedSpawnBeforeActionSelectionV1Schema } from '@happier-dev/protocol/automations/automationActionOccurrenceV1';
import nacl from 'tweetnacl';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { createXWingDraft11Recipient, loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { openSessionDataKeyBundleV0, sealSessionDataKeyBundleV0 } from '@happier-dev/protocol/crypto/sessionDataKeyBundleWebCrypto';
import { openMachineSessionSecretGrantV1, SessionSecretGrantRequestV1Schema } from '@happier-dev/protocol/deployments/machineSessionSecretGrantV1';
import { ExternalActionRequesterInvocationV1Schema, openExternalActionRequesterAccountContextV1, openManagedControllerActionCodecV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { SessionSpawnNewInputV2Schema, projectSessionSpawnNewActionInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { projectSessionSpawnNewActionResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { deriveWorkspaceSyncRelationshipId, projectWorkspaceSyncAdmissionInputV1 } from '@happier-dev/protocol/workspaces/workspaceSyncAdmissionV1';
import { isExternalActionInvocationTransportFrameV2, openExternalActionRequestV2, prepareExternalActionResponseV2, projectExternalActionEncryptionBindingV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { createAccountEncryptionCurrentnessFixtureForCredentials } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createPlainSessionCurrentProjectionRecordFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createSessionDataKeyCipher } from '@/sync/encryption/sessionDataKeyCipher';
import { teamSummaryFixture } from '@/dev/testkit/fixtures/teamFixtures';
import { getRandomBytes } from '@/platform/cryptoRandom';
import type { ExternalActionEncryptionBindingV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { initializeRealAppRuntimeForTests } from '@/dev/testkit/harness/realAppRuntimeHarness';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { readSpawnSessionRpcTimeoutMsFromEnv } from '@/sync/domains/session/spawn/spawnSessionRpcTimeout';
import { createHydratedPlainMachineFixture, createMachineFixture, createMachineMetadataFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { act, renderHook } from '@/dev/testkit/hooks/renderHook';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createHostResourceFollowSocketBoundary } from '@/dev/testkit/harness/hostResourceFollowSocketBoundary';
import { keepHyphenatedNameTogether } from '@/utils/sessions/machineDisplayNames';
import { readPresentationNotice, retirePresentationNotice, subscribePresentationNotices } from '@/components/sessions/presentation/presentationNotices';
import { requesterMachineNoticeKey } from '@happier-dev/protocol/machines/managed/requesterMachineNotice';
import { t } from '@/text';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { MACHINE_ACCESS_CLASS_HTTP_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { storage } from '@/sync/domains/state/storageStore';
import { setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { createProjectAccountRowCipherV1 } from '@happier-dev/protocol/projects/projectAccountRowCipherV1';
import { buildProjectAccountRowPhysicalKeyV1, ProjectAccountRowMutationRequestV1Schema, type ProjectAccountRowV1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { computeWorkspaceSyncPolicyDigest, WorkspaceSyncRelationshipV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { ACTION_OPERATION_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';

const disclosureConsent = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ spies: { confirm: disclosureConsent } }).module;
});
// The app's packaged plugin inventory; a case can put one plugin in it as a fresh page load has it.
const packagedPlugins = vi.hoisted(() => ({ cold: undefined as unknown }));
vi.mock('@/sync/domains/plugins/availability/generatedBundledPluginUiArtifacts', () => ({
    get BUNDLED_PLUGIN_UI_APP_DECLARATIONS() { return packagedPlugins.cold ? [packagedPlugins.cold] : []; },
    BUNDLED_PLUGIN_UI_APP_ARTIFACTS: [], BUNDLED_PLUGIN_BRAND_MARKS: [], BUNDLED_PLUGIN_PACKAGED_RESOURCES: [],
}));
// Only authenticated HTTP and device credential IO leave this process.
const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
const { observeRequesterMachineNotices } = await import('@/sync/ops/account/requesterMachineNotice');
const { executeOriginalAccountActionTransport, executeOriginalAccountMachineAction, projectPortableActionHomeInput,
    executeOriginalAccountRequesterOperation, readOriginalAccountActionMachine } = await import('./externalActionAccountTransport');
const { machinePluginUiResourceRead, machinePluginStructuredMessageActionExecute } = await import('@/sync/ops/machineContributionRegistryProjection');
let account: Awaited<ReturnType<typeof captureLazyActionAccountContext>> | null = null;
let serverId: string;

it('projects a selected Machine to the receiving Home identity before sealing the Action', () => {
    const account = { serverId: 'local-home-profile', serverIdentityId: 'srv_home' };
    const draft = { machine: { machineId: 'chosen', serverId: account.serverId }, cwd: '/project' };
    expect(projectPortableActionHomeInput(draft, account)).toEqual({
        ...draft, machine: { ...draft.machine, serverId: account.serverIdentityId },
    });
    expect(draft.machine.serverId).toBe(account.serverId);
    const foreign = { ...draft, machine: { ...draft.machine, serverId: 'srv_other' } };
    expect(projectPortableActionHomeInput(foreign, account)).toBe(foreign);
});

it('projects the Home named by a selected source checkout together with the root Home', () => {
    const account = { serverId: 'local-home-profile', serverIdentityId: 'srv_home' };
    const open = {
        serverId: account.serverId, machineId: 'machine-b',
        source: { kind: 'workspace', workspaceId: 'ws', checkout: { serverId: account.serverId, workspaceId: 'ws', machineId: 'machine-a', rootPath: '/source' } },
    };
    expect(projectPortableActionHomeInput(open, account)).toEqual({
        ...open, serverId: 'srv_home', source: { ...open.source, checkout: { ...open.source.checkout, serverId: 'srv_home' } },
    });
    expect(open.source.checkout.serverId).toBe(account.serverId);
});
const path = '/v1/actions/plugins.uninstall';
const binding: ExternalActionEncryptionBindingV2 = {
    serverIdentityId: 'srv_plugin_transport', accountId: 'owner',
    authentication: { kind: 'account', tokenEpoch: 0 },
    actionId: 'plugins.uninstall', requestId: 'uninstall-1', target: { kind: 'machine', machineId: 'machine-1' },
};

/** This person has not saved a default account for any Agent yet. */
function answerNoAgentDefaults() {
    homes.answer(serverId, 'GET /v1/account/entity-rows/connected-accounts/purposes', { body: { status: 'absent' } });
    homes.answer(serverId, 'POST /v1/account/entity-rows/connected-accounts/purposes', { body: { status: 'updated', revision: 1, cursor: 1 } });
}

beforeEach(async () => {
    await homes.reset();
    disclosureConsent.mockReset().mockResolvedValue(true);
    serverId = await homes.addHome({ name: 'Plugin transport', serverUrl: 'https://plugin-transport.test',
        serverIdentityId: binding.serverIdentityId, accountId: 'owner', currentAccount: true, active: false });
    answerNoAgentDefaults();
    account = await captureLazyActionAccountContext(serverId);
});
afterEach(async () => { account?.dispose(); account = null; vi.useRealTimers(); await homes.reset(); });

const encryptedHomeUrl = 'https://encrypted-action.test';
async function captureEncryptedActionHome(secret: Uint8Array, accountScopedWriteV2At: number | null = null,
    rotated?: Readonly<{
        contentRoot: Uint8Array;
        recoveryLocator: Uint8Array;
        signingKeyFingerprint: string;
        fingerprint: string;
    }>,
    predecessorKey?: Uint8Array) {
    if (!account) throw new Error('Expected captured Account');
    const token = account.credentials.token;
    const predecessor = predecessorKey ? { token, encryption: {
        machineKey: encodeBase64(predecessorKey),
        publicKey: encodeBase64(nacl.box.keyPair.fromSecretKey(predecessorKey).publicKey),
    } } : { token, secret: encodeBase64(secret, 'base64url') };
    const credentials = rotated ? { token: predecessor.token, rotatedContent: {
        contentRoot: encodeBase64(rotated.contentRoot), recoveryLocator: encodeBase64(rotated.recoveryLocator),
    } } : predecessor;
    account.dispose();
    serverId = await homes.addHome({ name: 'Encrypted Action Home', serverUrl: encryptedHomeUrl,
        serverIdentityId: binding.serverIdentityId, accountId: binding.accountId, currentAccount: true,
        accountEncryptionMode: 'e2ee', credentials });
    answerNoAgentDefaults();
    homes.answer(serverId, '/v1/account/encryption/currentness', { body: {
        ...createAccountEncryptionCurrentnessFixtureForCredentials(predecessor), accountScopedWriteV2At,
        ...(rotated ? { signingKeyFingerprint: rotated.signingKeyFingerprint,
            rotatedContentKeyFingerprint: rotated.fingerprint } : {}),
    } });
    account = await captureLazyActionAccountContext(serverId);
    return account;
}

function answerOwnedMachine() {
    const machine = { ...createPlainMachineRowFixture({ id: 'machine-1', accountId: 'owner' }), installationId: 'installation-1' };
    homes.answer(serverId, '/v1/machines/machine-1', { body: { machine } });
}

it.each([
    { name: 'broad chooser', contribution: undefined },
    { name: 'Hetzner Configure', contribution: { pluginId: 'happier.machine.hetzner', localId: 'hetzner' } },
])('carries the requester to the owned controller for the $name provisioner list', async ({ contribution }) => {
    const { executeManagedMachineNativeAction } = await import('./machines/managedMachineOrigination');
    const homeId = binding.serverIdentityId;
    const controller = { machineId: 'machine-1', installationId: 'installation-1' };
    const actionId = MACHINE_PROVISIONERS_LIST_ACTION_ID_V1;
    const requestId = 'owned-controller-provisioner-list';
    const input = { homeId, controller, ...(contribution ? { contribution } : {}) };
    const result = { controller, provisioners: [] };
    const execute = vi.fn(() => result);
    await answerExternalActionAccountForHome(homes, serverId, {
        ...controller, actionId, tokenEpoch: 0, requesterInvocation: 'optional', execute,
    });

    await expect(executeManagedMachineNativeAction({ account: account!, actionId, input,
        context: { surface: 'ui', authority: 'present_user', actionRequestId: requestId },
    })).resolves.toEqual({ ok: true, result });

    expect(execute).toHaveBeenCalledExactlyOnceWith(input, expect.objectContaining({
        authorization: expect.objectContaining({ binding: expect.objectContaining({
            ...controller, accountId: binding.accountId, custodianAccountId: binding.accountId, actionId, requestId,
        }) }),
        invocation: expect.objectContaining({ caller: { kind: 'host' }, surface: 'ui', authority: 'present_user' }),
    }));
    expect(homes.requestsFor(`/v1/actions/${actionId}/execution-authorization`)).toHaveLength(1);
});

it.each(['renewed', 'switched during mint', 'retired during renewal', 'captured Home effect'] as const)(
    'binds a Session Send to its original requester through renewal (%s)', async scenario => {
        const accountId = 'sender';
        const expiringToken = createAccountTokenForTests(accountId, { signInId: 'signin', currentAccount: true,
            ...(scenario === 'switched during mint' ? {} : { expiresAtSeconds: Math.floor(Date.now() / 1000) + 60 }) });
        const renewedToken = createAccountTokenForTests(accountId, { signInId: 'signin', currentAccount: true });
        const renewingHome = await homes.addHome({ name: 'Renewing Send', serverUrl: 'https://renewing-send.test',
            serverIdentityId: 'srv_renewing_send', accountId, active: false,
            credentials: { token: expiringToken, refreshCredential: 'hpr1.signin.secret' } });
        let retiredDuringRenewal = false;
        homes.answer(renewingHome, `POST ${ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1}`, {
            select: async () => {
                if (scenario === 'retired during renewal') {
                    await TokenStorage.removeCredentialsForServerUrl('https://renewing-send.test', { serverId: renewingHome });
                    await homes.switchAccount(renewingHome, accountId, { token: renewedToken, refreshCredential: 'hpr1.signin.next' });
                    retiredDuringRenewal = true;
                }
                return { body: { token: renewedToken, refreshCredential: 'hpr1.signin.next' } };
            },
        });
        const actionId = SESSION_MESSAGE_SEND_ACTION_ID_V1;
        const machineId = 'send-machine';
        const sessionId = 'send-session';
        const daemonOpenedRenewedCredential: boolean[] = [];
        await answerExternalActionAccountForHome(homes, renewingHome, {
            actionId, machineId, sessionId, installationId: 'send-installation', tokenEpoch: 0,
            execute(_input, { requesterAccountContext, requestId }) {
                daemonOpenedRenewedCredential.push(requesterAccountContext.token === renewedToken);
                return { status: 'accepted', localId: requestId };
            },
        });
        const captured = await captureLazyActionAccountContext(renewingHome);
        try {
            expect(captured.credentials.token === expiringToken, 'Send starts with an expiring sign-in').toBe(true);
            const assertRetainedHomeEffectUsesOriginalBearer = async () => {
                const path = '/v1/teams/update';
                const team = teamSummaryFixture({ id: 'send-team', name: 'Updated team' });
                homes.answer(renewingHome, `POST ${path}`, { body: team });
                if (!captured.requestHomeAction) throw new Error('Expected the Home effect transport');
                const status = await captured.requestHomeAction(path, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ v: 1, teamId: team.id, name: team.name }),
                }, { includeAuth: true, retry: 'none' }, async response => response.status);
                expect(status).toBe(200);
                expect(homes.requestsFor(path).map(request => request.token === expiringToken),
                    'The retained Home effect uses the original bearer').toEqual([true]);
            };
            if (scenario === 'captured Home effect') {
                await assertRetainedHomeEffectUsesOriginalBearer();
                expect(homes.requestsFor(ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1)).toHaveLength(0);
                return;
            }
            const mintPath = bindExternalActionExecutionAuthorizationHttpPathV1(actionId);
            if (scenario === 'switched during mint') {
                homes.answer(renewingHome, `POST ${mintPath}`, { select: async () => {
                    await homes.switchAccount(renewingHome, 'other-sender', { currentAccount: true });
                    return { status: 401, body: {} };
                } });
            }
            const send = (localId: string) => executeOriginalAccountMachineAction({
                account: captured, actionId, requestId: localId, machineId, sessionTarget: { kind: 'session', sessionId },
                input: { sessionId, message: 'Send after renewal', localId, reply: 'none' }, authority: 'present_user',
                invocation: { caller: { kind: 'host' }, authority: 'present_user', surface: 'ui' },
            });
            const firstSendId = 'send-message';
            if (scenario !== 'renewed') {
                await expect(send(firstSendId)).rejects.toMatchObject({ code: 'action_account_scope_changed' });
                expect(retiredDuringRenewal).toBe(scenario === 'retired during renewal');
                expect(homes.requestsFor(mintPath).map(request => request.token === expiringToken))
                    .toEqual(scenario === 'switched during mint' ? [true] : []);
                expect(homes.requestsFor('/v1/actions/session.message.send')).toHaveLength(0);
                expect(captured.credentials.token === expiringToken).toBe(true);
                return;
            }
            await expect(send(firstSendId)).resolves.toEqual({ ok: true, result: { status: 'accepted', localId: firstSendId } });
            expect(homes.requestsFor(mintPath).map(request => request.token === renewedToken),
                'Home admits the Send under the renewed sign-in').toEqual([true]);
            expect(daemonOpenedRenewedCredential, 'The daemon opens the same renewed sign-in for that Send').toEqual([true]);
            expect(homes.requestsFor(ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1)).toHaveLength(1);

            await assertRetainedHomeEffectUsesOriginalBearer();

            const nextSendId = 'next-send-message';
            await expect(send(nextSendId)).resolves.toEqual({ ok: true, result: { status: 'accepted', localId: nextSendId } });
            expect(homes.requestsFor(mintPath).map(request => request.token === renewedToken),
                'The next Send still mints with the renewed bearer').toEqual([true, true]);
            expect(daemonOpenedRenewedCredential, 'Both Sends reach the daemon with the renewed bearer').toEqual([true, true]);
            expect(homes.requestsFor(ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1)).toHaveLength(1);
        } finally { captured.dispose(); }
    },
);

async function answerRequesterOperationWithAsk(machineId: string, operationId: string) {
    const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
    const { ActionsSettingsV1Schema } = await import('@happier-dev/protocol/actions/actionSettings');
    const { TEAM_SETUP_RUN_CHILD_ACTION_IDS_V1: child } = await import('@happier-dev/protocol/teams/actionIdsV1');
    const homeId = binding.serverIdentityId;
    const policy = ActionsSettingsV1Schema.parse({ v: 1, actions: { [child.operation]: { approvalRequiredSurfaces: ['ui'] } } });
    const receive = createActionExecutor({ actionOperationAction: async ({ input }) => {
        expect(input).toMatchObject({ machineId, operationId, waitForTerminal: true });
        return { kind: 'found', operation: { version: 1, revision: 1, operationId, actionId: child.machine,
            scope: { accountId: binding.accountId, machineId }, state: 'succeeded', title: 'Machine setup',
            createdAt: 1, startedAt: 2, settledAt: 3, cancellation: 'unsupported' } };
    } });
    await answerExternalActionAccountForHome(homes, serverId, { machineId, actionId: child.operation, tokenEpoch: 0,
        requesterInvocation: 'optional',
        execute: async (input, received) => {
            const settled = await receive.execute(child.operation, input, {
                surface: received.invocation?.surface ?? 'ui', authority: 'present_user',
                actionCaller: received.invocation?.caller ?? { kind: 'host' }, actionsSettings: policy,
                serverId: homeId, serverIdentityId: homeId, runtimeAccountId: binding.accountId,
                actionRequestId: received.requestId, externalActionTarget: received.target,
                externalActionExecutionAuthorization: received.authorization,
                presentUserConfirmation: received.invocation?.presentUserConfirmation,
            });
            return settled.ok ? settled.result : settled;
        },
        failure: result => ActionExecuteFailureSchema.safeParse(result).data ?? null });
}

it.each(['authorization', 'delivery'] as const)('resumes the accepted requester operation after a Home connection drop during %s', async (phase) => {
    const captured = account!;
    const actionId = ACTION_OPERATION_GET_ACTION_ID_V1;
    const machineId = 'machine-1';
    const operationId = 'accepted-start';
    const terminal = { kind: 'found', operation: { operationId, state: 'succeeded' } };
    const mintPath = bindExternalActionExecutionAuthorizationHttpPathV1(actionId);
    const interruptedPath = phase === 'authorization' ? mintPath : `/v1/actions/${actionId}`;
    const execute = vi.fn((input: unknown) => {
        expect(input).toMatchObject({ serverId: binding.serverIdentityId, machineId, operationId, waitForTerminal: true });
        return terminal;
    });
    await answerExternalActionAccountForHome(homes, serverId, { actionId, machineId, tokenEpoch: 0,
        requesterInvocation: 'none', execute });
    let interrupted = false;
    setRuntimeFetch((input, init) => {
        if (!interrupted && String(input) === `${captured.endpointUrl}${interruptedPath}`) {
            interrupted = true;
            return Promise.reject(new TypeError('Failed to fetch'));
        }
        return homes.request(input, init);
    });

    await expect(executeOriginalAccountRequesterOperation({ account: captured, actionId, requestId: 'await-start',
        input: { serverId, machineId, operationId, waitForTerminal: true } })).resolves.toEqual({ ok: true, result: terminal });
    expect(interrupted).toBe(true);
    expect(homes.requestsFor(mintPath)).toHaveLength(phase === 'authorization' ? 1 : 2);
    expect(execute).toHaveBeenCalledTimes(1);
});

it('settles an accepted operation wait when its Account retires before Home reconnects', async () => {
    const captured = account!;
    const actionId = ACTION_OPERATION_GET_ACTION_ID_V1;
    const machineId = 'machine-1';
    const operationId = 'accepted-start';
    const mintPath = bindExternalActionExecutionAuthorizationHttpPathV1(actionId);
    const execute = vi.fn();
    await answerExternalActionAccountForHome(homes, serverId, { actionId, machineId, tokenEpoch: 0,
        requesterInvocation: 'none', execute });
    const probeStarted = createDeferred<'probing'>();
    const probeResponse = createDeferred<Response>();
    let deliveryInterrupted = false;
    const requestCountBeforeWait = homes.requestsFor(mintPath).length;
    setRuntimeFetch((input, init) => {
        if (String(input) === `${captured.endpointUrl}/v1/actions/${actionId}`) {
            deliveryInterrupted = true;
            return Promise.reject(new TypeError('Failed to fetch'));
        }
        if (deliveryInterrupted && String(input) === `${captured.endpointUrl}/v1/auth/ping`) {
            probeStarted.resolve('probing');
            return probeResponse.promise;
        }
        return homes.request(input, init);
    });
    const result = executeOriginalAccountRequesterOperation({ account: captured, actionId, requestId: 'await-start',
        input: { serverId, machineId, operationId, waitForTerminal: true } });
    try {
        await expect(Promise.race([probeStarted.promise, result])).resolves.toBe('probing');
        await TokenStorage.removeCredentialsForServerUrl(captured.endpointUrl, { serverId });
        await expect(result).rejects.toMatchObject({ code: 'action_account_scope_changed' });
        expect(homes.requestsFor(mintPath)).toHaveLength(requestCountBeforeWait + 1);
        expect(execute).not.toHaveBeenCalled();
    } finally {
        probeResponse.resolve(Response.json({ ok: true }));
    }
});

it('goes on waiting for a computer another machine makes after a Home connection drop', async () => {
    const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
    const { ManagedMachineFullV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
    const captured = account!;
    const actionId = ACTION_OPERATION_GET_ACTION_ID_V1;
    const homeId = binding.serverIdentityId;
    const controller = { machineId: 'team-controller', installationId: 'team-installation' };
    const operationId = 'accepted-creation';
    const provider = { pluginId: 'custom.compute', localId: 'vm' };
    const machine = ManagedMachineFullV1Schema.parse({ id: 'being-made', homeId, custodianAccountId: captured.accountId, controller,
        launch: { provider, schemaVersion: 1, name: 'E2B', choices: {} },
        allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
        resource: { contributionRef: provider, schemaVersion: 1, value: { resourceId: 'native-guest' } },
        retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
    homes.answer(serverId, 'POST /v1/machines/managed/actions/get', { body: machine });
    const settled = { kind: 'found', operation: { version: 1, revision: 1, operationId, actionId: 'machines.managed.acquire',
        scope: { accountId: captured.accountId, machineId: controller.machineId }, state: 'succeeded', title: 'E2B',
        createdAt: 1, startedAt: 2, settledAt: 3, cancellation: 'unsupported' } };
    const execute = vi.fn(() => settled);
    await answerExternalActionAccountForHome(homes, serverId, { ...controller, actionId, tokenEpoch: 0,
        requesterInvocation: 'optional', execute });
    let interrupted = false;
    setRuntimeFetch((input, init) => {
        if (!interrupted && String(input) === `${captured.endpointUrl}/v1/actions/${actionId}`) {
            interrupted = true;
            return Promise.reject(new TypeError('Failed to fetch'));
        }
        return homes.request(input, init);
    });

    const result = await createDefaultActionExecutor().execute(actionId,
        { serverId: homeId, machineId: controller.machineId, operationId, managed: { homeId, managedId: machine.id }, waitForTerminal: true },
        { serverId, expectedAccountId: captured.accountId, surface: 'ui', authority: 'present_user' });

    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { kind: 'found', operation: { operationId, state: 'succeeded' } } });
    expect(interrupted).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
});

it('settles the Team Setup wait with the parent review under installed Ask policy', async () => {
    const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
    const { TEAM_SETUP_RUN_ACTION_ID_V1, TEAM_SETUP_RUN_CHILD_ACTION_IDS_V1: child } =
        await import('@happier-dev/protocol/teams/actionIdsV1');
    const machineId = 'machine-1';
    const homeId = binding.serverIdentityId;
    const operationId = 'accepted-setup';
    const machine = { homeId, machineId, targets: [{ homeId, machineId, desiredRevision: 0,
        sources: [{ kind: 'direct', setup: {} }], recipePlans: [] }] };
    await answerExternalActionAccountForHome(homes, serverId, { machineId, actionId: child.machine, tokenEpoch: 0,
        requesterInvocation: 'optional', execute: () => ({ operationId }) });
    await answerRequesterOperationWithAsk(machineId, operationId);
    const executor = createDefaultActionExecutor();
    const context = { serverId, expectedAccountId: binding.accountId, surface: 'ui' as const, authority: 'present_user' as const };
    const result = await executor.executeConfirmed(TEAM_SETUP_RUN_ACTION_ID_V1,
        { serverId: homeId, homeId, machineId, machine, repositories: [] }, context);
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { completed: true, machineSettlement: null } });
    const direct = await executor.execute(child.operation, { serverId: homeId, machineId, operationId, waitForTerminal: true },
        { ...context, interactivePresentation: 'unavailable' });
    expect(direct).toMatchObject({ ok: false, errorCode: 'action_interactive_review_required' });
});

it('carries the confirmation for a standalone operation wait under installed Ask policy', async () => {
    const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
    const { ACTION_OPERATION_GET_ACTION_ID_V1 } = await import('@happier-dev/protocol/actions/operations/actionIdsV1');
    const machineId = 'machine-1';
    const operationId = 'accepted-setup';
    await answerRequesterOperationWithAsk(machineId, operationId);

    const result = await createDefaultActionExecutor().executeConfirmed(ACTION_OPERATION_GET_ACTION_ID_V1,
        { serverId: binding.serverIdentityId, machineId, operationId, waitForTerminal: true },
        { serverId, expectedAccountId: binding.accountId, surface: 'ui', authority: 'present_user' });

    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { kind: 'found', operation: { operationId } } });
});

it.each(['project', 'child refusal', 'connection lost'] as const)(
    'settles a read-only Railway options Action through the Account bridge: %s', async outcome => {
        if (!account) throw new Error('Expected captured Account');
        const { ACTION_OPTIONS_RESOLVE_ACTION_ID_V1: actionId } = await import('@happier-dev/protocol/actions/actionIds');
        const { formatQualifiedPluginActionId } = await import('@happier-dev/protocol/plugins/actions/qualifiedActionId');
        const { createDeploymentTargetOptionsResource } = await import('@happier-dev/plugin-sdk/resources');
        const { isPluginError } = await import('@happier-dev/plugin-sdk/errors');
        const { createTestResourceInvocationContext } = await import('@happier-dev/plugin-sdk/testing');
        const child = { pluginId: 'happier.deploy.railway', localId: 'target-options-read' };
        const option = { value: 'railway-project', label: 'Selected Railway project' };
        const childFailure = { ok: false as const, errorCode: 'missing_option_dependency', error: 'missing_option_dependency',
            details: { requiredDraftPath: 'providerAccountId' } };
        const credentialRef = { service: { pluginId: 'happier.machine.railway', localId: 'railway-account' }, accountId: 'selected' };
        const optionInput = { actionId: formatQualifiedPluginActionId({ ...child, localId: 'targets-inspect-v1' }),
            fieldPath: outcome === 'child refusal' ? 'railwayEnvironmentId' : 'providerAccountId',
            draftInput: { credentialRef,
                credentialPrincipal: { kind: 'account', accountId: 'owner', target: { kind: 'account', account: credentialRef } } } };
        const optionsBinding = { ...binding, actionId, requestId: 'railway-options' };
        const optionsPath = '/v1/actions/' + actionId;
        const resource = createDeploymentTargetOptionsResource(child, 'deployment.railway.options', () => ({}));
        homes.answer(serverId, optionsPath, { select: async body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
            const query = getActionSpec(actionId).inputSchema.parse(envelope.input);
            let execution;
            try {
                const bytes = await resource.read(createTestResourceInvocationContext({ query,
                    async readAction(ref, input) {
                        expect(ref).toEqual(child);
                        expect(input).toMatchObject({ credentialRef, fieldPath: optionInput.fieldPath });
                        return outcome === 'child refusal' ? childFailure : { ok: true, result: { options: [option] } };
                    },
                }));
                const page = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes));
                execution = { ok: true, result: getActionSpec(actionId).outputSchema!.parse({
                    actionId: query.actionId, fieldPath: query.fieldPath, optionsSourceId: null, ...page,
                }) };
            } catch (error) {
                if (!isPluginError(error)) throw error;
                execution = { ok: false, errorCode: error.code, error: error.code, details: error.details };
            }
            return outcome === 'connection lost' ? { dispatchThenFail: true }
                : { body: { v: 1, actionId, requestId: envelope.requestId, execution } };
        } });
        const result = await executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding: optionsBinding, input: optionInput });
        if (outcome === 'project') {
            expect(result).toEqual({ ok: true, result: { actionId: optionInput.actionId, fieldPath: optionInput.fieldPath,
                optionsSourceId: null, options: [option] } });
        } else if (outcome === 'child refusal') {
            expect(result).toEqual({ ...childFailure, requestId: optionsBinding.requestId });
        } else {
            expect(result).toMatchObject({ ok: false, errorCode: 'server_unreachable',
                failureCause: { phase: 'external_action.http.execute' } });
        }
    },
);

it('routes a Team Environment capture read to Home admission without a Machine grant', async () => {
    if (!account) throw new Error('Expected captured Account');
    const admissionPath = '/v1/actions/action.invoke/execution-authorization';
    const refusal = projectExternalActionHttpError('credential_scope_denied');
    homes.answer(serverId, admissionPath, { status: refusal.statusCode, body: refusal.payload });

    const result = await executeOriginalAccountMachineAction({ account, actionId: 'action.invoke',
        input: { action: parseQualifiedPluginActionId(DATABASE_CAPTURE_QUERIES_LIST_ACTION_ID_V1)!,
            input: { source: { kind: 'environment', serverId: binding.serverIdentityId, environmentId: 'environment' } } },
        machineId: 'collector', requestId: 'team-capture-read', authority: 'present_user' });

    expect(result).toMatchObject({ ok: false, errorCode: 'credential_scope_denied', effectAttempted: false });
    expect(homes.requestsFor(admissionPath)).toHaveLength(1);
    expect(homes.requestsFor('/v1/machines/read-batch')).toHaveLength(0);
    expect(homes.requestsFor('/v1/machines/collector')).toHaveLength(0);
});

it("lets an automation read another person's deployment on a shared Full computer with the person's sign-in", async () => {
    if (!account) throw new Error('Expected captured Account');
    const actionId = 'deployments.health.current';
    const machineId = 'machine-1';
    const input = { serverId: binding.serverIdentityId, environmentId: 'environment', targetLinkId: 'link', machineId };
    await answerExternalActionAccountForHome(homes, serverId, {
        actionId, machineId, installationId: 'shared-installation', tokenEpoch: 0, accessClass: 'full',
        custodian: { accountId: 'custodian', displayName: 'Custodian' }, requesterInvocation: 'credentials',
        execute: (received, context) => {
            expect(received).toMatchObject(input);
            expect(context.requesterAccountContext).toBeTruthy();
            return { freshness: 'current' };
        },
    });
    expect(await executeOriginalAccountMachineAction({ account, requestId: 'automation-health', actionId, machineId, input,
        authority: 'account_automation' })).toEqual({ ok: true, result: { freshness: 'current' } });
});

it('admits each native stage-log read with the installation key from its Home authorization', async () => {
    if (!account) throw new Error('Expected captured Account');
    const captured = account;
    const actionId = 'deployments.logs.read';
    const machineId = 'machine-1';
    const installationId = 'stage-log-installation';
    const place = { environmentId: 'environment', deploymentId: 'deployment', targetLinkId: 'link',
        machineId, installationId, kind: 'build' as const };
    const logPage = { ok: true, ...place, logs: { kind: 'page', page: {
        sourceRevision: 'stage-log', text: 'stage output', nextCursor: null, truncated: false,
    } } };
    const boundary = await answerExternalActionAccountForHome(homes, serverId, {
        actionId, machineId, installationId, tokenEpoch: 0, requesterInvocation: 'optional',
        execute: (input, received) => {
            expect(input).toMatchObject(place);
            expect(Boolean(received.invocation)).toBe(received.requestId !== 'stage-log-unreviewed');
            if (received.invocation) {
                expect(received.authorization?.binding).toMatchObject({ machineId, installationId, custodianAccountId: 'owner' });
            }
            return logPage;
        },
    });
    const mintPath = '/v1/actions/deployments.logs.read/execution-authorization';
    let returnInstallationKey = true;
    let substituteInstallation = false;
    homes.answer(serverId, `POST ${mintPath}`, { select: async (_body, request) => {
        const response = await boundary.handle(new URL(request.url), request.init);
        if (!response) throw new Error('Expected stage-log mint response');
        const { installationRecipient, ...minted } = ExternalActionExecutionAuthorizationV1Schema.parse(await response.json());
        return { status: response.status, body: { ...minted, ...(substituteInstallation
            ? { binding: { ...minted.binding, installationId: 'another-installation' } } : {}),
            ...(returnInstallationKey ? { installationRecipient } : {}) } };
    } });
    const read = (requestId: string, reviewed = true) => executeOriginalAccountMachineAction({
        account: captured, requestId, actionId, machineId, input: { serverId: binding.serverIdentityId, ...place, tail: true },
        authority: 'present_user',
        ...(reviewed ? { invocation: { caller: { kind: 'host' }, authority: 'present_user', surface: 'ui' } } : {}),
    });
    expect(await read('stage-log-first')).toMatchObject({ ok: true, result: logPage });
    expect(await read('stage-log-next')).toMatchObject({ ok: true, result: logPage });
    expect(homes.requestsFor(mintPath)).toHaveLength(2);
    expect(homes.requestsFor('/v1/machines/read-batch')).toHaveLength(0);

    returnInstallationKey = false;
    expect(await read('stage-log-missing-key')).toMatchObject({ ok: false, errorCode: 'admission_unavailable' });
    expect(homes.requestsFor('/v1/actions/deployments.logs.read')).toHaveLength(2);

    returnInstallationKey = true;
    expect(await read('stage-log-unreviewed', false)).toMatchObject({ ok: true, result: logPage });
    expect(homes.requestsFor('/v1/machines/read-batch')).toHaveLength(0);

    substituteInstallation = true;
    expect(await read('stage-log-substituted-installation')).toMatchObject({ ok: false, errorCode: 'admission_unavailable' });
    expect(homes.requestsFor('/v1/actions/deployments.logs.read')).toHaveLength(3);
});

it.each(['plain', 'e2ee'] as const)('seals the mounted selection and operands while Home admits only the database read (%s Account)', async accountMode => {
    if (!account) throw new Error('Expected captured Account');
    const { deriveAccountMachineKeyFromRecoverySecret } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
    const secret = new Uint8Array(32).fill(23);
    const captured = accountMode === 'e2ee' ? await captureEncryptedActionHome(secret) : account;
    const action = parseQualifiedPluginActionId(DATABASE_INSIGHTS_BRIEF_BUILD_ACTION_ID_V1)!;
    const target = { kind: 'managed_deployment' as const, environment: { serverId: binding.serverIdentityId,
        projectSourceId: 'source', environmentId: 'environment' }, targetLinkId: 'link',
        contribution: { pluginId: 'happier.neon', contributionId: 'database' },
        platformProjectId: 'project', branchId: 'branch', database: 'selected' };
    const sourceCustody = { kind: 'development' as const, registeredRootId: 'workbench-root' };
    const source = { pluginId: 'acme.insight-source', contributionId: 'source',
        sourceCustody: { kind: 'development' as const, registeredRootId: 'source-root' } };
    const point = { pointId: 'insight-sources', protocol: { id: 'insights-source', version: 1 } };
    const detail = { pluginId: source.pluginId, localId: 'detail' };
    const sourceSelection = { target: { pluginId: action.pluginId, sourceCustody }, point, contributor: source };
    const carrier = PluginUiSelectedActionInputCarrierV1Schema.parse({
        operation: { point, contributor: { ...source, occurrenceId: 'private-source-occurrence' },
            role: 'detail', action: detail },
        result: { kind: 'submitted', action: detail, input: { target, recordKey: 'private-record' },
            selection: sourceSelection, connectedAccount: { kind: 'none' },
            presentation: { connectedAccountLabel: null, machineDisplayName: null } },
    });
    const input = { action, input: { target, recordKey: 'private-record', sourceSelection } };
    const route = { ...binding, actionId: 'action.invoke' as const, requestId: 'protected-read' };
    const actionPath = '/v1/actions/action.invoke';
    const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(19));
    const mountedBinding = { pluginId: action.pluginId, contributionLocalId: 'database-workbench',
        occurrenceId: 'mounted-occurrence', sourceCustody };
    const selection = { carrier, input };
    homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
        const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
        return { body: { v: 1, token: 'signed-home-read', installationRecipient: installationRecipientAnswerFixture(installation, 'installation-1'), binding: { ...route, machineId: 'machine-1',
            contributedActionId: formatQualifiedPluginActionId(action),
            installationId: 'installation-1', custodianAccountId: route.accountId, accountEncryptionMode: accountMode,
            deploymentReadAdmission: projectDeploymentReadAdmissionV1(route.actionId, { action, input: { target } }),
            requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
        } } };
    } });
    let forwarded: unknown;
    const material = { type: 'dataKey' as const, machineKey: deriveAccountMachineKeyFromRecoverySecret(secret) };
    homes.answer(serverId, actionPath, { select: body => {
        forwarded = body;
        const execution = { ok: true, result: 'accepted' };
        const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
        return { body: envelope.v === 2
            ? prepareExternalActionResponseV2({ binding: route, request: envelope, executedMachineId: 'machine-1', execution,
                material, randomBytes: nacl.randomBytes }).response
            : { v: 1, actionId: route.actionId, requestId: route.requestId, execution } };
    } });
    expect(await executeOriginalAccountActionTransport({ account: captured, accountMode, binding: route, input, authority: 'account_automation',
        pluginInvocation: { kind: 'mountedPluginSurface', mountedBinding },
        invocation: { caller: { kind: 'plugin', ...mountedBinding }, surface: 'ui',
            authority: 'account_automation', selectedActionInput: selection },
        machineCustody: { accountMode, installationId: 'installation-1',
            installationPublicKey: installation.publicKey, custodian: { accountId: route.accountId } } }))
        .toEqual({ ok: true, result: 'accepted' });
    const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(forwarded);
    expect(JSON.stringify(request.envelope)).not.toMatch(/private-record|private-source-occurrence/u);
    const content = accountMode === 'e2ee' ? openExternalActionRequestV2({ envelope: request.envelope, binding: route, material,
        projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1 }) : null;
    expect(content ?? request.envelope).toMatchObject({ input: { action, input: { target } } });
    const box = openExternalActionRequesterAccountContextV1({ authorization: request.executionAuthorization,
        purpose: { kind: 'external_action' }, machineId: 'machine-1', installationId: 'installation-1',
        serverIdentityId: binding.serverIdentityId, installationXWing: installationXWingFixture(installation.secretKey), includeInvocation: true });
    // The computer's published key gets the facts of an own encrypted call; its content stays under the Account key.
    if (accountMode === 'plain') expect(box).toMatchObject({ invocation: { selectedActionInput: selection } });
    else {
        expect(box?.invocation).toMatchObject({ caller: { kind: 'plugin' } });
        expect(JSON.stringify(box)).not.toMatch(/private-record|private-source-occurrence/u);
        expect(content?.invocationContent).toEqual({ selectedActionInput: selection });
    }
});

async function execute() {
    if (!account) throw new Error('Expected captured Account');
    const result = await executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding,
        input: { machineId: 'machine-1', pluginId: 'example.plugin' }, authority: 'present_user' });
    expect(homes.requestsFor(path)).toHaveLength(1);
    expect(ActionExecuteFailureSchema.safeParse(result).success).toBe(true);
    return result;
}

const changedReviewer = { roleId: 'reviewer', instructionsOverride: [{ kind: 'inline' as const, id: 'inline', scope: 'session' as const, text: 'My review rules' }] };
/** This person's Home holds their Role changes, sealed to their Account; readable without a secret. */
async function answerChangedReviewer(secret?: Uint8Array) {
    const { admitAccountWritePolicy } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
    const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
    const { emptyPromptLibraryRecordV1 } = await import('@happier-dev/protocol/prompts/library/promptLibraryCatalogV1');
    const { PROMPT_LIBRARY_ROWS_ROUTE_V1, PromptLibraryCatalogKeyV1Schema, sealPromptLibraryContentV1 } = await import('@happier-dev/protocol/prompts/library/promptLibraryRowsV1');
    homes.answer(serverId, PROMPT_LIBRARY_ROWS_ROUTE_V1, { body: { status: 'listed', rows: PromptLibraryCatalogKeyV1Schema.options.map(key => ({ key, revision: 1,
        content: sealPromptLibraryContentV1({ mode: secret ? 'e2ee' : 'plain', material: secret ? { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) } : null,
            writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }), record: key === 'role-overrides'
                ? { key, value: { v: 1, overrides: { reviewer: changedReviewer } } } : emptyPromptLibraryRecordV1(key) }) })) } });
}
const projectSecretId = '7ca9503c-838a-4a46-9228-000000000001';
/** This person's Project in one folder of a computer: its secrets by variable, each their own, with its value. */
async function answerOwnProject(machineId: string, rootPath: string, secrets: Readonly<Record<string, string>>, encryptedWith?: Uint8Array,
    relationship: 'owner' | 'recipient' = 'owner') {
    const { createProjectAccountRowCipherV1 } = await import('@happier-dev/protocol/projects/projectAccountRowCipherV1');
    const { admitAccountWritePolicy } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
    const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
    const cipher = createProjectAccountRowCipherV1(encryptedWith ? { mode: 'e2ee', randomBytes: getRandomBytes,
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
        material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(encryptedWith) } } : { mode: 'plain' });
    const home = binding.serverIdentityId;
    const own = Object.entries(secrets).map(([name, value], index) => ({ name, value, resourceId: projectSecretId.slice(0, -1) + String(index + 1) }));
    const folder = { id: 'own-folder', serverId: home, machineId, rootPath, projectKey: 'own-project', createdAtMs: 1 };
    const project = { kind: 'project-organization' as const, serverId: home, projectKey: 'own-project' };
    const rows = [
        { key: { kind: 'workspace-ref' as const, serverId: home, id: folder.id }, value: folder },
        { key: project, value: { environmentBindings: { v: 1 as const, bindings: Object.fromEntries(own.map(({ name, resourceId }) =>
            [name, { ref: formatSharedSavedSecretRefV1(resourceId), revision: 1 }])) } } }];
    homes.answer(serverId, `POST ${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', coverage: 'complete',
        rows: rows.map(row => ({ key: row.key, revision: 0, content: cipher.seal(row) })) } });
    homes.answer(serverId, 'GET /v1/account/saved-secrets/resources/materials', { body: SavedSecretResourceMaterialsResponseV1Schema.parse({
        resources: own.map(({ resourceId, name, value }) => ({ resourceId, encryptionMode: 'plain', recipientEnvelope: null,
            entry: { ref: formatSharedSavedSecretRefV1(resourceId), source: 'shared_resource', relationship, ownerAccountId: relationship === 'owner' ? binding.accountId : 'colleague', name,
                kind: 'token', revision: 1, materialStatus: 'ready',
                capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } },
            storedContent: { t: 'plain', v: { v: 1, name, kind: 'token', value } } })) }) });
    return { rows: { workspaceRefs: [folder], setups: [{ key: project, value: {} }] }, secrets };
}

/** This person's own Agents on the Home, one of them with somebody else's secret. Returns how `mine` goes to another person's computer. */
async function answerOwnAgents(sealing: Omit<Parameters<typeof sealAcpCatalogContentV1>[0], 'record' | 'mode'>, lender = 'other-owner') {
    const borrowed = formatSharedSavedSecretRefV1('somebody-elses');
    const record = AcpCatalogRecordV1Schema.parse({ v: 1, definitions: [['mine', { t: 'literal', v: 'mine-key' }], ['borrowed', { t: 'savedSecret', secretId: borrowed }]].map(([id, key]) => ({
        id, name: id, title: id, launch: { kind: 'command', command: `/guest/${String(id)}` }, env: { MODE: { t: 'literal', v: 'quiet' }, API_KEY: key }, createdAt: 1, updatedAt: 1 })) });
    homes.answer(serverId, `GET ${ACP_CATALOG_ROWS_ROUTE_V1}`, { body: { status: 'present', revision: 1, content: sealAcpCatalogContentV1({ mode: 'e2ee', ...sealing, record }) } });
    homes.answer(serverId, 'GET /v1/account/saved-secrets/resources/materials', { body: { resources: [{ resourceId: 'somebody-elses', encryptionMode: 'plain', recipientEnvelope: null,
        storedContent: { t: 'plain', v: { v: 1, name: 'Lent', kind: 'token', value: 'somebody-elses-key' } },
        entry: { ref: borrowed, source: 'shared_resource', relationship: 'recipient', ownerAccountId: lender, name: 'Lent', kind: 'token', revision: 1, materialStatus: 'ready',
            capabilities: { use: true, rename: false, rotate: false, manageAccess: false, delete: false } } }] } });
    return ['mine-key', 'somebody-elses-key'].map((key, index) => ({ definition: { ...record.definitions[index]!, env: { MODE: { t: 'literal', v: 'quiet' } } },
        secretEnvironment: { API_KEY: key } }));
}

describe('captured Account Action response decoding', () => {
    it('records requester disclosure on the first Full spawn after scoped plain starts on the same Machine', async () => {
        if (!account) throw new Error('Expected captured Account');
        const machineId = 'machine-1';
        const installationId = 'installation-1';
        const custodian = { accountId: 'custodian', displayName: 'Custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
        const xWing = installationXWingFixture(installation.secretKey).recipient;
        const installationPublicKey = encodeBase64(installation.publicKey, 'base64url');
        const actionId = 'session.spawn_new';
        const actionPath = `/v1/actions/${actionId}`;
        let accessClass: 'restricted' | 'full' = 'restricted';
        const noticeWrites: unknown[] = [];
        retirePresentationNotice();
        onTestFinished(() => retirePresentationNotice());
        homes.answer(serverId, 'POST /v1/kv', { select: body => {
            noticeWrites.push(body);
            return { body: { success: true, results: [{ key: requesterMachineNoticeKey(machineId), version: 0 }] } };
        } });
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, id => id === machineId ? {
                ...createPlainMachineRowFixture({ id, accountId: custodian.accountId }),
                accessClass, installationId, installationPublicKey: encodeBase64(installation.publicKey),
                access: { custodian, role: 'use', resourceMode: 'plain', accessState: 'ready', ...(accessClass === 'restricted' ? { sessionStart: 'scoped' as const } : {}) },
            } : null).json(),
        }) });
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const { envelope, movesSessionId, startsWithoutSignIn } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            if (movesSessionId) expect(startsWithoutSignIn).toBe(true);
            return { body: { v: 1, token: 'home-spawn-proof', binding: { ...binding, actionId,
                requestId: envelope.requestId, target: envelope.target, machineId, installationId,
                custodianAccountId: custodian.accountId, accountEncryptionMode: 'plain', machineRuntimeDemand: 'required',
                ...(accessClass === 'restricted' || startsWithoutSignIn ? { restrictedTarget: true } : {}),
                ...(movesSessionId ? { movesSession: { sessionId: movesSessionId, fromMachineId: 'old', fromInstallationId: 'old-installation', atSeq: 1 } } : {}),
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) },
                installationRecipient: { installationId, installationPublicKey,
                    installationXWingPublicKey: encodeBase64(xWing.publicKey, 'base64url') } } };
        } });
        homes.answer(serverId, actionPath, { select: body => {
            const { envelope, executionAuthorization } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            const opened = openExternalActionRequesterAccountContextV1({ authorization: executionAuthorization,
                purpose: { kind: 'external_action' }, machineId, installationId, serverIdentityId: binding.serverIdentityId,
                installationXWing: installationXWingFixture(installation.secretKey) });
            const moved = executionAuthorization?.binding.movesSession;
            if (moved) expect(envelope).not.toHaveProperty('startValues.recap');
            if (executionAuthorization?.binding.restrictedTarget) expect(opened).toBeNull();
            else expect(opened).toMatchObject({ token: createOtherComputerSignInTokenForTests(account!.accountId, machineId) });
            return { body: { v: 1, actionId, requestId: envelope.requestId, execution: { ok: true, result: executionAuthorization?.binding.restrictedTarget
                ? { type: 'pending', outcome: 'accepted', retryWithSameCreationKey: true, sessionId: moved?.sessionId ?? 'restricted-session' }
                : { type: 'success', sessionId: 'full-session' } } } };
        } });
        homes.answer(serverId, `POST /v1/access-keys/restricted-session/${machineId}`, { body: { success: true } });
        homes.answer(serverId, 'POST /v1/sessions/restricted-session/machine-secret-grants', { body: { ok: true, grants: [] } });
        const recapId = 'moved-session';
        homes.answer(serverId, `POST /v1/access-keys/${recapId}/${machineId}`, { body: { success: true } });
        homes.answer(serverId, `POST /v1/sessions/${recapId}/machine-secret-grants`, { body: { ok: true, grants: [] } });
        const leave = vi.fn(async () => null);
        const run = (requestId: string, movesSessionId?: string) => executeOriginalAccountMachineAction({
            account: account!, actionId, requestId, authority: 'present_user', machineId,
            ...(movesSessionId ? { movesSession: { sessionId: movesSessionId, dataKey: null, recap: { maxSeedChars: 9000 }, leave } } : {}),
            input: projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({
                creationKey: requestId, executionTarget: { serverId, machineId },
                directory: { kind: 'path', path: '/tmp' }, permissionMode: 'default',
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            })),
        });

        await expect(run('restricted-spawn')).resolves.toMatchObject({ ok: true, result: { sessionId: 'restricted-session' } });
        expect(noticeWrites).toEqual([]);
        expect(readPresentationNotice()).toBeNull();

        accessClass = 'full';
        await expect(run('recap-move', recapId)).resolves.toMatchObject({ ok: true, result: { sessionId: recapId } });
        expect(leave).toHaveBeenCalledOnce();
        expect(noticeWrites).toEqual([]);
        expect(readPresentationNotice()).toBeNull();
        const full = await run('full-spawn');
        expect(full, JSON.stringify(full)).toMatchObject({ ok: true, result: { sessionId: 'full-session' } });
        await vi.waitFor(() => expect(readPresentationNotice()?.key)
            .toBe(`machine-requester-use:${binding.serverIdentityId}:${machineId}`));
        expect(noticeWrites).toEqual([{ mutations: [{ key: requesterMachineNoticeKey(machineId), version: -1, value: expect.any(String) }] }]);
    });

    it('asks the Home for no sign-in when a Restricted Machine takes none, as when its page lists terminals', async () => {
        const machineId = 'machine-1';
        const custodian = { accountId: 'custodian', displayName: 'Custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, id => id === machineId ? {
                ...createPlainMachineRowFixture({ id, accountId: custodian.accountId }),
                accessClass: 'restricted', installationId: 'installation-1', installationPublicKey: encodeBase64(installation.publicKey),
                access: { custodian, role: 'use', resourceMode: 'plain', accessState: 'ready', sessionStart: 'scoped' as const },
            } : null).json(),
        }) });
        const path = '/v1/actions/machines.terminal.list';
        homes.answer(serverId, `${path}/execution-authorization`, { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'home-read-proof',
                installationRecipient: installationRecipientAnswerFixture(installation, 'installation-1'), binding: { ...binding, actionId: 'machines.terminal.list',
                requestId: envelope.requestId, target: envelope.target, machineId, installationId: 'installation-1',
                custodianAccountId: custodian.accountId, accountEncryptionMode: 'plain', restrictedTarget: true,
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } } };
        } });
        const result = await executeOriginalAccountMachineAction({ account: account!, actionId: 'machines.terminal.list',
            requestId: 'terminals-of-a-restricted-machine', authority: 'present_user', machineId, input: { machineId } });
        expect(homes.requestsFor(`${path}/execution-authorization`)).toHaveLength(1);
        expect(result).toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable', effectAttempted: false });
        expect(homes.requestsFor(path)).toEqual([]);
        expect(homes.requestsFor('/v1/account/sign-ins/other-computer')).toEqual([]);
    });

    it.each([[2, 1], [400, 3]])('pins %i restricted Start Profile defaults in %i selected Home reads and names a withdrawn default', async (count, readsPerStart) => {
        if (!account) throw new Error('Expected captured Account');
        const machineId = 'machine-1';
        let custodian = { accountId: 'distinct-custodian', displayName: 'Custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, id => id === machineId ? {
                ...createPlainMachineRowFixture({ id, accountId: custodian.accountId }),
                accessClass: 'restricted', installationId: 'installation-1',
                installationPublicKey: encodeBase64(installation.publicKey),
                access: { custodian, role: 'use', resourceMode: 'plain', accessState: 'ready', sessionStart: 'scoped' },
            } : null).json(),
        }) });
        const profileId = 'restricted-defaults';
        const defaults = Array.from({ length: count }, (_, index) => {
            const resourceId = `7ca9503c-838a-4a46-9228-${String(index).padStart(12, '0')}`;
            return { name: `PROFILE_TOKEN_${index}`, resourceId, revision: index + 3,
                ref: formatSharedSavedSecretRefV1(resourceId) };
        });
        const profile = ProfileRecordV1Schema.parse({ v: 1, id: profileId, enabled: true, promptStack: [],
            secretBindings: Object.fromEntries(defaults.map(({ name, ref }) => [name, ref])),
            definition: { kind: 'inline', profile: { v: SESSION_PRESET_BODY_VERSION, id: profileId,
                name: 'Restricted fixture', createdAt: 1, updatedAt: 2,
                envVarRequirements: defaults.map(({ name }) => ({ name, required: true })),
                extraEnvironmentVariables: [{ name: 'TYPED_TOKEN', value: 'typed-into-the-preset', isSecret: true }] } },
        });
        const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
        homes.answer(serverId, 'GET /v4/connect/qualified/group', { body: { group: { v: 1, ref: { service, groupId: 'pool-1' },
            incarnation: 'pool-incarnation', displayName: 'Pool', policy: { v: 2 }, activeConnectedAccountId: 'account-now',
            generation: 1, runtimeStateRevision: 1, state: { v: 1 }, createdAt: 1, updatedAt: 1, members: [] } } });
        homes.answer(serverId, `POST ${PROFILE_RECORD_READ_ROUTE_V1}`, { body: {
            row: { status: 'present', revision: 4, content: { t: 'plain', v: profile } },
            transferControl: { status: 'present', revision: 1, content: { t: 'plain', v: {
                v: 1, phase: 'active', sourceSettingsVersion: 4, migratedLogicalRevision: 4, inventory: [],
            } } },
        } });
        const materials = SavedSecretResourceMaterialsResponseV1Schema.parse({ resources: defaults.map(({ resourceId, ref, revision }) => ({
            resourceId, encryptionMode: 'plain', recipientEnvelope: null,
            entry: { ref, source: 'shared_resource', relationship: 'recipient', ownerAccountId: 'other-owner', name: resourceId,
                kind: 'token', revision, materialStatus: 'ready',
                capabilities: { use: true, rename: false, rotate: false, manageAccess: false, delete: false } },
            storedContent: { t: 'plain', v: { v: 1, name: resourceId, kind: 'token', value: `synthetic-value:${resourceId}` } },
        })) });
        let withdrawn: string | null = null;
        let failResource: string | null = null;
        const reads: string[][] = [];
        homes.answer(serverId, 'GET /v1/account/saved-secrets/resources/materials', { select: (_body, { url }) => {
            const target = new URL(url);
            const selected = [...target.searchParams.getAll('resourceId'), ...target.searchParams.getAll('resourceIds')];
            expect(selected.length).toBeGreaterThan(0);
            reads.push(selected);
            if (`GET ${target.pathname}${target.search} HTTP/1.1`.length > 8190) return { status: 431 };
            if (failResource && selected.includes(failResource)) return { status: 503 };
            return { body: { resources: materials.resources.filter(row => 'resourceId' in row
                && selected.includes(row.resourceId) && row.resourceId !== withdrawn) } };
        } });
        const actionId = 'session.spawn_new';
        const authorizationPath = `/v1/actions/${actionId}/execution-authorization`;
        homes.answer(serverId, authorizationPath, { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            expect(envelope).toMatchObject({ input: { secretReferenceOverlay: { v: 1,
                bindings: Object.fromEntries(defaults.map(({ name, ref, revision }) => [name, { ref, revision }])),
            }, connectedServices: { v: 2, bindingsByServiceId: { 'happier.agent.codex/openai-codex': {
                source: 'connected', selection: 'profile', profileId: 'account-now' } } } } });
            expect(JSON.stringify(envelope)).not.toMatch(/synthetic-value:|typed-into-the-preset/u);
            return { status: 403, body: { error: 'credential_scope_denied' } };
        } });
        const start = (requestId: string) => executeOriginalAccountMachineAction({
            account: account!, actionId, requestId, authority: 'present_user', machineId,
            input: projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({
                creationKey: requestId, executionTarget: { serverId, machineId }, profileId,
                connectedServices: { v: 2, bindingsByServiceId: { 'happier.agent.codex/openai-codex': {
                    source: 'connected', selection: 'group', groupId: 'pool-1' } } },
                directory: { kind: 'path', path: '/tmp' }, permissionMode: 'default',
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            })),
        });

        await expect(start('profile-start')).resolves.toMatchObject({ ok: false,
            errorCode: 'credential_scope_denied', effectAttempted: false });
        const last = defaults.at(-1)!;
        withdrawn = last.resourceId;
        await expect(start('profile-withdrawn')).resolves.toMatchObject({ ok: false, errorCode: 'saved_secret_unavailable',
            effectAttempted: false, details: { name: last.name, reason: 'unavailable' } });
        const selected = defaults.map(({ resourceId }) => resourceId);
        expect(reads).toHaveLength(2 * readsPerStart);
        expect(reads.slice(0, readsPerStart).flat()).toEqual(selected);
        expect(reads.slice(readsPerStart).flat()).toEqual(selected);

        if (count > 2) {
            withdrawn = null;
            failResource = last.resourceId;
            await expect(start('profile-late-read-failed')).resolves.toMatchObject({ ok: false,
                errorCode: 'saved_secret_unavailable', effectAttempted: false });
            expect(reads.slice(2 * readsPerStart).flat()).toEqual(selected);
        }
        expect(homes.requestsFor(authorizationPath)).toHaveLength(1);

        // An Agent that writes a secret into a longer value sends the value itself, so only this person's own goes along.
        withdrawn = failResource = null;
        homes.answer(serverId, `GET ${ACP_CATALOG_ROWS_ROUTE_V1}`, { body: { status: 'present', revision: 1, content: { t: 'plain', v: { v: 1, definitions: [{
            id: 'review', name: 'review', title: 'Review', launch: { kind: 'command', command: 'review-agent', args: [] }, createdAt: 1, updatedAt: 1,
            env: { AGENT_HEADER: { t: 'template', template: 'Bearer {token}', vars: { token: { t: 'savedSecret', secretId: defaults[0]!.ref } } } },
            capabilities: { supportsLoadSession: true, supportsModes: 'unknown', supportsModels: 'unknown', supportsConfigOptions: 'unknown', promptImageSupport: 'no' } }] } } } });
        const startAgent = (requestId: string) => executeOriginalAccountMachineAction({ account: account!, actionId, requestId, authority: 'present_user', machineId,
            input: projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({ creationKey: requestId, executionTarget: { serverId, machineId },
                directory: { kind: 'path', path: '/tmp' }, permissionMode: 'default',
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.custom-acp', localId: 'custom-acp' }, definitionId: 'review' } })) });
        await expect(startAgent('shared-with-me')).resolves.toMatchObject({ ok: false, errorCode: 'saved_secret_unavailable', effectAttempted: false,
            details: { name: 'AGENT_HEADER', reason: 'not_shareable' } });
        expect(homes.requestsFor(authorizationPath)).toHaveLength(1);
        // Their own Restricted computer shows it to nobody else, so there the start goes on to the Home.
        custodian = { accountId: binding.accountId, displayName: 'Me' };
        homes.answer(serverId, authorizationPath, { status: 403, body: { error: 'credential_scope_denied' } });
        await expect(startAgent('on-my-own-computer')).resolves.toMatchObject({ ok: false, errorCode: 'credential_scope_denied', effectAttempted: false });
        expect(homes.requestsFor(authorizationPath)).toHaveLength(2);
    });

    // The same journey against a real Home and daemon: machines.restrictedAppStart.
    it('asks the Home for nothing that would carry the sign-in to a Machine that runs the person\'s Sessions without it', async () => {
        if (!account) throw new Error('Expected captured Account');
        const machineId = 'machine-1';
        let runsWithoutSignIn = true;
        // Like the Home, name the access class and the start only to a request that asks for them.
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async (body, { init }) => {
            const asks = new Headers(init?.headers).get(MACHINE_ACCESS_CLASS_HTTP_HEADER_V1) === '1';
            return { body: await createMachineReadBatchResponseFixture(body, id => id === machineId ? {
                ...createPlainMachineRowFixture({ id, accountId: 'custodian' }), ...(asks ? { accessClass: 'full' as const } : {}),
                installationId: 'installation-1', installationPublicKey: encodeBase64(nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17)).publicKey),
                access: { custodian: { accountId: 'custodian', displayName: 'Custodian' }, role: 'use', resourceMode: 'plain', accessState: 'ready',
                    ...(asks && runsWithoutSignIn ? { sessionStart: 'scoped' as const } : {}) },
            } : null).json() };
        } });
        const { deleteServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const answerFeatures = (accessClassRead: boolean) => {
            const features = createRootLayoutFeaturesResponse({
                features: { machines: { enabled: true, accessClassRead: { enabled: accessClassRead } } },
                capabilities: { serverIdentity: { serverIdentityId: binding.serverIdentityId } },
            });
            homes.answer(serverId, '/v1/features', { body: features });
            homes.answer(serverId, '/v1/features/authenticated', { body: features });
            deleteServerFeaturesSnapshot({ serverId });
        };
        const sessionId = 'session-1';
        const reviewInput = {
            cwd: '/repo', scope: 'repository', instructions: 'Review the repository.',
            reviewers: [{ kind: 'engine', engineId: 'claude' }],
        } as const;
        const detachedReview = [REVIEW_START_ACTION_ID_V1, { ...reviewInput, target: { kind: 'detached' } }] as const;
        const detachedRun = [EXECUTION_RUN_START_ACTION_ID_V1, {
            intent: 'delegate', sessionId: null, instructions: 'Summarize.',
            backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' },
            permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
        }] as const;
        const aboutSession = [
            ['session.message.send', { sessionId, message: 'hello', reply: 'wait', timeoutSeconds: 30 }],
            ['session.history.get', { sessionId }], ['execution.run.list', { sessionId }],
            ['session.goal.set', { sessionId, objective: 'Ship it' }], ['session.permission_mode.set', { sessionId, permissionMode: 'read-only' }],
            ['session.fork', { sessionId }], ['session.open', { sessionId, intent: 'resume' }], ['session.stop', { sessionId }],
            ['session.delete', { sessionId }],
            [REVIEW_START_ACTION_ID_V1, { ...reviewInput, sessionId }],
            [EXECUTION_RUN_START_ACTION_ID_V1, { ...detachedRun[1], sessionId }],
        ] as const;
        const onMachine = ['agents.models.list', { agentId: 'codex', machineId }] as const;
        // An Ask is decided on the Machine that asked: Home decides whether the sign-in may travel there.
        const decide = [APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, { artifactId: 'approval-1', decision: 'approve' }] as const;
        for (const [actionId] of [...aboutSession, onMachine, decide]) {
            homes.answer(serverId, `/v1/actions/${actionId}/execution-authorization`, { status: 403, body: { error: 'credential_scope_denied' } });
        }
        const run = ([actionId, input]: (typeof aboutSession)[number] | typeof onMachine | typeof decide | typeof detachedReview | typeof detachedRun,
            sessionTarget?: { kind: 'session'; sessionId: string }) => executeOriginalAccountMachineAction({
            account: account!, actionId, requestId: `request-${actionId}`, authority: 'present_user', machineId, input, sessionTarget });
        const asked = () => homes.requests.filter(request => request.path.startsWith('/v1/actions/')).map(request => request.path);

        for (const action of aboutSession) {
            // Each is the first Action after a cold start: the app has not loaded what this Home offers yet.
            answerFeatures(true);
            expect(await run(action), action[0]).toMatchObject({ ok: false, effectAttempted: false,
                failureCause: { nativeErrorReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } });
        }
        // A Home that cannot say how the Machine starts Sessions gets no sign-in either.
        answerFeatures(false);
        expect(await run(aboutSession[3])).toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable', effectAttempted: false });
        expect(await run(detachedReview, { kind: 'session', sessionId })).toMatchObject({
            ok: false, errorCode: 'requester_account_material_unavailable', effectAttempted: false,
        });
        expect(await run(detachedRun, { kind: 'session', sessionId })).toMatchObject({
            ok: false, errorCode: 'requester_account_material_unavailable', effectAttempted: false,
        });
        expect(asked()).toEqual([]);
        // A detached Review and detached Run still go through to Home for the Machine.
        expect(await run(detachedReview)).toMatchObject({ ok: false, errorCode: 'credential_scope_denied', effectAttempted: false });
        expect(await run(detachedRun)).toMatchObject({ ok: false, errorCode: 'credential_scope_denied', effectAttempted: false });
        answerFeatures(true);
        // Work on the Machine itself, and the same Session Action on any other Machine, still ask the Home.
        await run(onMachine);
        await run(decide);
        runsWithoutSignIn = false;
        await run(aboutSession[3]);
        expect(asked()).toEqual([
            bindExternalActionExecutionAuthorizationHttpPathV1(REVIEW_START_ACTION_ID_V1),
            bindExternalActionExecutionAuthorizationHttpPathV1(EXECUTION_RUN_START_ACTION_ID_V1),
            `/v1/actions/${onMachine[0]}/execution-authorization`,
            `/v1/actions/${decide[0]}/execution-authorization`,
            '/v1/actions/session.goal.set/execution-authorization',
        ]);
    });

    /** The person's own Codex sign-in right after a page load: the app has listed the plugin and not opened it yet. */
    const ownCodex = { service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, revision: 'csr_0123456789ABCDEFGHJKMNPQRS',
        expiry: String(Date.now() + 3_600_000), selection: { v: 2 as const, bindingsByServiceId: { 'happier.agent.codex/openai-codex': {
            source: 'connected' as const, selection: 'profile' as const, profileId: 'own-account' } } } };
    const ownCodexPool = (groupId: string) => ({ v: 2 as const, bindingsByServiceId: { 'happier.agent.codex/openai-codex': {
        source: 'connected' as const, selection: 'group' as const, groupId } } });
    /** The Home knows one Pool, "pool", which uses the person's own account now. */
    const ownCodexPoolAnswer = (_body: unknown, request: Readonly<{ url: string }>) => {
        const ref = JSON.parse(new URL(request.url).searchParams.get('group')!) as { groupId: string };
        return ref.groupId === 'pool' ? { body: { group: { v: 1, ref, incarnation: 'pool-incarnation', displayName: 'Pool', policy: { v: 2 },
            activeConnectedAccountId: 'own-account', generation: 1, runtimeStateRevision: 1, state: { v: 1 }, createdAt: 1, updatedAt: 1, members: [] } } }
            : { status: 404, body: { error: 'not_found' } };
    };
    async function installOwnCodexAccount(captured: Awaited<ReturnType<typeof captureEncryptedActionHome>>, mode: 'plain' | 'e2ee' = 'e2ee', settings?: unknown) {
        if (!captured) throw new Error('Expected captured Account');
        const { service, revision: ownCredentialRevision, expiry: ownExpiry } = ownCodex;
        const { PLUGIN_MANIFEST } = await import('../../../../../packages/plugins/codex/src/manifest');
        const { PluginPortableReleaseManifestV1Schema } = await import('@happier-dev/protocol/plugins/availability');
        const { projectPluginPortableUiDeclarationsV1 } = await import('@happier-dev/protocol/plugins/contributions/ui');
        const { projectBundledPluginUiFirstPaintDeclaration } = await import('../../../../cli/scripts/build-owned/bundledPlugins/uiDeclarations.mjs');
        const { replacePluginAccountAvailabilityProjection, ensureBundledPluginUiDeclarationsLoaded } =
            await import('@/sync/domains/plugins/availability/projection');
        const { createUiConnectedAccountContent } = await import('@/sync/ops/connectedAccounts/connectedAccountContent');
        const manifest = PluginPortableReleaseManifestV1Schema.parse(PLUGIN_MANIFEST);
        const declaration = { pluginId: manifest.id, pluginVersion: manifest.version, displayName: 'Codex',
            packageName: '@happier-dev/plugins-codex', normalizedManifest: manifest, entriesById: projectPluginPortableUiDeclarationsV1(manifest),
            artifactGraphs: [], collectionContracts: [], declaredExecution: { daemonActions: false, contributionPoints: false } };
        packagedPlugins.cold = { ...await projectBundledPluginUiFirstPaintDeclaration(declaration), loadDeclaration: async () => declaration };
        onTestFinished(() => { packagedPlugins.cold = undefined; });
        await ensureBundledPluginUiDeclarationsLoaded();
        const { scope } = captured.accountLifetime;
        replacePluginAccountAvailabilityProjection({ scope,
            snapshot: { availabilityCursor: 1, intentReads: [], materializations: [], snapshots: [] } });
        homes.answer(serverId, 'GET /v4/connect/qualified/credential', { body: {
            ref: { service, accountId: 'own-account' }, authenticationModeId: 'oauth', revisionSemantics: 'revisioned',
            credentialRevision: ownCredentialRevision, configurationRevision: settings ? 'own-settings' : null, metadata: { kind: 'oauth', scopes: [] },
            content: await createUiConnectedAccountContent(captured).seal('credential', mode, { v: 1, values: {
                accessToken: 'own-access', refreshToken: 'own-refresh', expiresAtMs: ownExpiry } }),
        } });
        if (settings) homes.answer(serverId, 'GET /v4/connect/qualified/configuration', { body: {
            target: { kind: 'account', ref: { service, accountId: 'own-account' } }, authenticationModeId: 'oauth', revisionSemantics: 'revisioned',
            credentialRevision: ownCredentialRevision, configurationRevision: 'own-settings',
            configurationContent: await createUiConnectedAccountContent(captured).seal('configuration', mode, settings),
        } });
    }

    it.each(['caller', 'composer', 'composer, Full access', 'caller, Full access without a custodian signature', 'unfinished Account upgrade', 'Account retirement', 'caller cancellation', 'Team pick', 'refused Team pick', 'lost Team pick reply', 'Team model', 'Team model, unfinished Account upgrade', 'Team model whose key can\'t be opened', 'brokered Team model', 'own connected account', 'own connected account, Restricted access', 'changed Role, Restricted access', 'unchanged Role, Restricted access', 'own connected account that needs a new sign-in', 'refused sign-in for the Machine', 'moved Session', 'another Session than the moved one'] as const)('publishes the accepted Restricted E2EE birth with only invocation and Session material at the installed host (%s)', async caller => {
        const unfinishedUpgrade = caller === 'unfinished Account upgrade' || caller === 'Team model, unfinished Account upgrade';
        const unopenedModel = caller === 'Team model whose key can\'t be opened';
        const withoutCustodianSignature = caller === 'caller, Full access without a custodian signature';
        const fullAccess = caller === 'composer, Full access' || withoutCustodianSignature;
        const composer = caller === 'composer' || caller === 'composer, Full access';
        const teamModel = caller === 'Team model' || caller === 'Team model, unfinished Account upgrade' || unopenedModel ? 'direct' as const : caller === 'brokered Team model' ? 'brokered' as const : null;
        const teamPick = caller === 'Team pick' || caller === 'refused Team pick' || caller === 'lost Team pick reply' || teamModel !== null;
        const refusedSignIn = caller === 'refused sign-in for the Machine';
        const otherMoved = caller === 'another Session than the moved one';
        const moves = caller === 'moved Session' || otherMoved;
        const ownRefused = caller === 'own connected account that needs a new sign-in';
        // A Crew the person's own app opened; its members are shown from the Session's private facts.
        const { snapshotSessionRolesAtSpawnV1 } = await import('@happier-dev/protocol/prompts/roles/sessionRolesSnapshot');
        const crewStart = fullAccess && composer ? snapshotSessionRolesAtSpawnV1({ roles: {}, crew: { source: { kind: 'account' },
            rows: [{ rowId: 'builder', label: 'Builder', as: 'session', job: 'Fix blockers' }] } }) : undefined;
        const startRole = caller === 'changed Role, Restricted access' ? 'reviewer' : caller === 'unchanged Role, Restricted access' ? 'planner' : undefined;
        const ownAccount = caller === 'own connected account' || caller === 'own connected account, Restricted access' || startRole !== undefined || ownRefused;
        const { composeConnectedServiceTeamCredentialBindingIntents } = await import('@/components/sessions/new/modules/connectedServicesNewSessionBindings');
        const { deriveAccountXWingSeedV1 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const { computeTeamCredentialSourceMemberKeyV1, createTeamCredentialDirectMaterialOtherV1 } = await import('@happier-dev/protocol/teams/credentials/directMaterialV1');
        const { deriveAccountContentRootV2, deriveAccountSigningSeedV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const { deriveAccountMlDsa65PublicKey, signAccountMlDsa65 } = await import('@happier-dev/protocol/crypto/accountMlDsa65');
        const { createAccountPqEnrollmentSigningInput, createAccountPqPossessionSigningInput } = await import('@happier-dev/protocol/crypto/accountPqEnrollment');
        const { signMachineInstallationBindingV1 } = await import('@happier-dev/protocol/machines/identity/machineInstallationBindingV1');
        const { computeMachineInstallationKeyFingerprintV1 } = await import('@happier-dev/protocol/machines/identity/installationKeySchemas');
        const { openMachineInstallationDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/machines/identity/machineInstallationDataKeyV1');
        const { openEncryptedDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
        const { openSessionOwnerMetadataEnvelopeV1 } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1');
        const requesterSecret = new Uint8Array(32).fill(71);
        const captured = await captureEncryptedActionHome(requesterSecret, unfinishedUpgrade ? null : 1);
        const custodianSecret = new Uint8Array(32).fill(72);
        const custodianEd = nacl.sign.keyPair.fromSeed(custodianSecret);
        const installedEd = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(73));
        const installedXWing = await createXWingDraft11Recipient(new Uint8Array(32).fill(74));
        const custodianXWing = await createXWingDraft11Recipient(new Uint8Array(32).fill(75));
        const installedKem = await loadXWingDraft11();
        const signingSeed = deriveAccountSigningSeedV2(custodianSecret);
        const accountMlDsa65Pk = encodeBase64(await deriveAccountMlDsa65PublicKey(signingSeed), 'base64url');
        const machineId = 'machine-1';
        const installationId = 'restricted-installation';
        const homeId = binding.serverIdentityId;
        const sentSecrets = { machineId, installationId, resourceIds: ['own-tool-key'] };
        const recipient = { homeId, accountId: 'custodian', machineId, installationId };
        const installationPublicKey = encodeBase64(installedEd.publicKey, 'base64url');
        const installationXWingPublicKey = encodeBase64(installedXWing.publicKey, 'base64url');
        const installationBinding = await signMachineInstallationBindingV1({ recoverySecret: custodianSecret,
            accountMlDsa65Pk, randomBytes: getRandomBytes, payload: { v: 1, ...recipient,
                installationEd25519Pk: installationPublicKey, installationXWingPk: installationXWingPublicKey } });
        if (!installationBinding) throw new Error('Expected the direct installation binding');
        const current = { v: 1 as const, homeId, accountId: recipient.accountId,
            ed25519Pk: encodeBase64(custodianEd.publicKey, 'base64url'), mlDsa65Pk: accountMlDsa65Pk,
            xWingDraft11Pk: encodeBase64(custodianXWing.publicKey, 'base64url'), predecessorInstallations: [] };
        const custodianRecipient = { recipientEd25519Pk: current.ed25519Pk, signedXWingRecipient: { binding: current,
            incumbentSignature: encodeBase64(nacl.sign.detached(createAccountPqEnrollmentSigningInput(current), custodianEd.secretKey), 'base64url'),
            possessionSignature: encodeBase64(await signAccountMlDsa65(createAccountPqPossessionSigningInput(current), signingSeed, getRandomBytes), 'base64url'),
        } };
        const row = { ...createPlainMachineRowFixture({ id: machineId, accountId: recipient.accountId }), accessClass: fullAccess ? 'full' as const : 'restricted' as const,
            installationId, installationPublicKey, access: { custodian: { accountId: recipient.accountId, displayName: 'Custodian' },
                role: 'use', resourceMode: 'plain', accessState: 'ready', sessionStart: 'scoped' as const } };
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, id => id === machineId ? row : null).json(),
        }) });
        // The composer's start would use one of this person's tool servers; that Machine can't read their list.
        const toolServer = { id: 'tools', name: 'team-tools' };
        const toolServerEntry = { ...toolServer, transport: 'stdio' as const, stdio: { command: 'private-command', args: [] }, env: {}, createdAt: 1, updatedAt: 1 };
        if (composer) homes.answer(serverId, `GET ${MCP_SERVER_CATALOG_ROWS_ROUTE_V1}`, { body: { status: 'present', revision: 1,
            content: sealMcpServerCatalogContentV1({ writePolicy: PREDECESSOR_ACCOUNT_WRITE_POLICY_FIXTURE, mode: 'e2ee',
                material: { type: 'legacy', secret: requesterSecret, contentRoot: deriveAccountContentRootV2(requesterSecret) },
                catalog: { v: 1, servers: [toolServerEntry],
                    bindings: [{ id: 'everywhere', serverId: toolServer.id, enabled: true, target: { t: 'allMachines' }, createdAt: 1, updatedAt: 1 }] } }) } });
        const root = { ...binding, actionId: 'session.spawn_new' as const, requestId: 'restricted-encrypted-birth' };
        const beforeRules = RestrictedSpawnBeforeActionSelectionV1Schema.parse(moves ? [] : [
            { automationId: 'automation-1', triggerId: 'trigger-1', triggerRevision: 3 },
        ]);
        const actionPath = `/v1/actions/${root.actionId}`;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const { envelope, restrictedSpawnBeforeActionSelection, movesSessionId } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            expect(movesSessionId).toBe(moves ? sessionId : undefined);
            expect(envelope.v).toBe(2);
            // The Home refuses this start when the requester's evaluated Before rules are absent.
            if (!restrictedSpawnBeforeActionSelection) return { status: 403, body: { error: 'credential_scope_denied' } };
            return { body: { v: 1, token: 'home-restricted-birth', binding: { ...root, machineId, installationId,
                custodianAccountId: recipient.accountId, accountEncryptionMode: 'e2ee', restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection,
                ...(teamPick || refusedSignIn || fullAccess || caller === 'own connected account' ? { sealsRequesterSignIn: true as const } : {}),
                ...(moves ? { movesSession: { sessionId: otherMoved ? 'another-session' : sessionId, fromMachineId: 'machine-own', fromInstallationId: 'installation-own', atSeq: 7 } } : {}),
                machineRuntimeDemand: 'required', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) },
                installationRecipient: { installationId, installationPublicKey, installationXWingPublicKey,
                    ...(withoutCustodianSignature ? { accessClass: 'full' } : { installationBinding, custodianRecipient }) } } };
        } });
        const sessionId = 'accepted-encrypted-birth';
        let rolesInBox: unknown;
        homes.answer(serverId, `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', rows: [], coverage: 'complete' } });
        const ownGitName = { name: 'Guest Person', email: 'guest@example.test' };
        const movedKey = new Uint8Array(32).fill(77);
        let sessionDataKey: Uint8Array | undefined;
        let recordedInstallation: unknown;
        // What the started Session's own key opens; the installation's key alone is not enough.
        const sessionCipher = () => {
            const key = sessionDataKey;
            if (!key) throw new Error('Expected the started Session key');
            return { seal: async (value: unknown) => encodeBase64(await sealSessionDataKeyBundleV0(value, key)),
                open: async (sealed: string) => await openSessionDataKeyBundleV0(decodeBase64(sealed), key) };
        };
        homes.answer(serverId, actionPath, { select: body => {
            const { envelope, executionAuthorization: authorization } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            if (!authorization || envelope.v !== 2) throw new Error('Expected the exact encrypted invocation');
            expect(authorization.binding).toMatchObject({ restrictedSpawnBeforeActionSelection: beforeRules });
            const forInstallation = { authorization, machineId, installationId, serverIdentityId: homeId,
                installationXWing: { recipient: installedXWing, kem: installedKem } };
            expect(openExternalActionRequesterAccountContextV1({ ...forInstallation, purpose: { kind: 'external_action' } })).toBeNull();
            const opened = openManagedControllerActionCodecV1({ ...forInstallation, includeInvocation: true });
            if (!opened?.restrictedSessionBirth) throw new Error('Expected the requester-prepared birth');
            sessionDataKey = decodeBase64(opened.restrictedSessionBirth.sessionDataKey);
            if (moves) {
                // The Session keeps its id and its key, and the computer learns how to write the Agent's recap.
                expect(opened.restrictedSessionBirth.sessionId).toBe(sessionId);
                expect(sessionDataKey).toEqual(movedKey);
                expect(opened.startValues?.recap).toEqual({ maxSeedChars: 9000 });
            }
            expect(opened.startValues?.gitIdentity).toEqual(ownAccount ? ownGitName : undefined);
            // Their Agent there follows their own Off and Ask choices from its first turn. Unread ones don't stop the start.
            if (ownAccount) expect(opened.invocation).toMatchObject({ requesterPolicy: { actionChoices: { settingsVersion: 7, settings: { actions: {
                'session.archive': { disabledSurfaces: ['agent'] }, 'session.message.send': { approvalRequiredSurfaces: ['agent'] } } } } } });
            // With Full access the server starts there. Otherwise names only: the Session says that they weren't started there.
            // A list this device couldn't read is named as unread.
            expect(opened.startValues?.mcp).toEqual(composer ? { servers: [fullAccess ? { ...toolServer, entry: toolServerEntry } : toolServer] } : { servers: [], unreadable: true });
            // Full access on both sides brings the sign-in made for that Machine in the same box; any other start says nothing of it.
            expect(opened.restrictedSessionBirth.credentials).toEqual(teamPick || fullAccess || caller === 'own connected account'
                ? { token: createOtherComputerSignInTokenForTests(binding.accountId, machineId), accountXWingPublicKey: expect.any(String) } : undefined);
            expect(JSON.stringify(opened)).not.toContain(captured!.credentials.token);
            rolesInBox = opened.startValues?.roles;
            expect(openEncryptedDataKeyEnvelopeV1({ envelope: decodeBase64(opened.restrictedSessionBirth.dataEncryptionKey),
                contentRoot: deriveAccountContentRootV2(requesterSecret), purpose: 'session' })).toEqual(sessionDataKey);
            // The other person's Machine can't add to these later, and the person's app finds the Session by them.
            const owner = openSessionOwnerMetadataEnvelopeV1({ accountMode: 'e2ee', envelope: opened.restrictedSessionBirth.ownerMetadata,
                material: { type: 'legacy', secret: requesterSecret,
                    ...(unfinishedUpgrade ? {} : { contentRoot: deriveAccountContentRootV2(requesterSecret) }) } });
            recordedInstallation = owner.ok ? owner.ownerMetadata.scopedInstallation : undefined;
            expect(owner).toMatchObject({ ok: true, ownerMetadata: { workspace: { machineId, path: '/tmp' },
                    runtime: { sessionConfigOptionOverridesV1: { overrides: { not_an_option_of_this_agent: { value: true } } } },
                    ...(composer ? { work: { memoryEnabled: fullAccess, ...(crewStart ? { sessionRolesV1: crewStart } : {}) } } : {}),
                    // The accounts this start lends, as single accounts, so the person's own devices can lend them again.
                    ...(ownAccount ? { connectedServices: { connectedServices: ownCodex.selection } } : {}),
                    // So does each Saved Secret it sends, and the computer it sent them to.
                    ...(moves ? { sentSecrets } : {}) } });
            expect(openExternalActionRequestV2({ envelope, binding: root, material: opened.material,
                projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1 }))
                // The person publishes on the Machine's accepted receipt, so every scoped start asks for it.
                .toMatchObject({ input: { creationKey: root.requestId, observeSessionCommit: true } });
            return { body: prepareExternalActionResponseV2({ request: envelope, binding: root, executedMachineId: machineId,
                material: opened.material, randomBytes: getRandomBytes, execution: { ok: true,
                    result: { type: 'pending', outcome: 'accepted', retryWithSameCreationKey: true, sessionId } } }).response };
        } });
        const accessPath = `/v1/access-keys/${sessionId}/${machineId}`;
        homes.answer(serverId, `POST ${accessPath}`, { select: async body => {
            const { machineEnvelope } = body as { machineEnvelope: string };
            await expect(openMachineInstallationDataKeyEnvelopeV1({ envelope: decodeBase64(machineEnvelope), recipient,
                installationXWing: installedXWing, scope: { purpose: 'session', sessionId } })).resolves.toEqual(sessionDataKey);
            return { body: { success: true } };
        } });
        const grantPath = `/v1/sessions/${sessionId}/machine-secret-grants`;
        // A Team account shared with this person directly, picked in New Session through the app's own pick owner.
        const agent = { pluginId: 'happier.agent.codex', localId: 'codex' };
        const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
        const disclosedMember = { service, accountId: 'team-account' };
        const selection = { source: 'team_resource' as const, resourceId: 'team-resource', deliveryMode: 'direct' as const, disclosedMember };
        const connectedServices = { v: 2 as const, bindingsByServiceId: { 'happier.agent.codex/openai-codex': selection } };
        const teamCredentialBindings = composeConnectedServiceTeamCredentialBindingIntents({ consumer: agent,
            declarations: [{ purpose: 'model-inference', service }], bindings: connectedServices, resources: [{
                id: 'team-resource', teamId: 'team', displayName: { content: { t: 'plain', v: 'Team' }, recipientEnvelope: null, legacyPlaintext: true },
                sourceOwnerDisplayName: null, resourceRevision: 5, readiness: { kind: 'available' }, accessLevel: 'use_direct',
                connectedServiceSelections: [selection] } as never] });
        const modelRef = { teamId: 'team', resourceId: 'team-resource', expectedResourceRevision: 5, deliveryMode: teamModel ?? 'direct',
            agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'team-model' };
        const recordedPicks = teamModel === null ? teamCredentialBindings : [{ v: 1, slot: { kind: 'provider_model' }, teamId: 'team',
            resourceId: 'team-resource', expectedResourceRevision: 5, deliveryMode: teamModel,
            providerModelSelection: { agentTargetKey: modelRef.agentTargetKey, modelId: modelRef.modelId } }];
        const payload = { v: 1 as const, domain: 'happier.team-credential-direct-material' as const, homeServerIdentityId: homeId, teamId: 'team',
            resourceId: 'team-resource', resourceRevision: 5, recipientAccountId: binding.accountId,
            sourceMember: { kind: 'connected_account' as const, service, connectedAccountId: 'team-account' }, sourceVersion: 'source-version',
            material: { kind: 'qualified_connected_account' as const, credential: { v: 1 as const, values: { accessToken: 'team-value' } },
                configuration: null, authenticationModeId: 'chatgpt' } };
        const requester = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(deriveAccountContentRootV2(requesterSecret)));
        const published: string[] = [];
        const materialPath = '/v2/teams/team/credential-resources/team-resource/direct-material';
        homes.answer(serverId, `POST ${materialPath}`, { select: body => {
            published.push('open');
            expect(body).toEqual({ consumer: { kind: 'session', sessionId }, resourceId: 'team-resource',
                ...(teamModel ? { slot: { kind: 'provider_model' } } : { slot: teamCredentialBindings[0]?.slot, disclosedMember }) });
            if (unopenedModel) return { body: { status: 'unavailable', reason: 'preparing' } };
            return { body: { status: 'ready', recipientMode: 'e2ee',
                stored: createTeamCredentialDirectMaterialOtherV1({ payload, recipientPublicKey: requester.publicKey, kem: installedKem, randomBytes: getRandomBytes }),
                expected: { homeServerIdentityId: homeId, teamId: 'team', resourceId: 'team-resource', resourceRevision: 5,
                    recipientAccountId: binding.accountId, sourceMemberKey: computeTeamCredentialSourceMemberKeyV1(payload.sourceMember),
                    sourceVersion: 'source-version' } } };
        } });
        homes.answer(serverId, `POST ${grantPath}`, { select: async body => {
            expect(homes.requestsFor(accessPath)).toHaveLength(1);
            const grantRequest = SessionSecretGrantRequestV1Schema.parse(body);
            published.push(grantRequest.operation);
            if (grantRequest.operation === 'pick') {
                expect(grantRequest).toEqual({ operation: 'pick', machineId, installationId, sessionId, teamCredentialBindings: recordedPicks });
                if (caller === 'refused Team pick') return { status: 400, body: { ok: false, error: 'grant_invalid', reason: 'access_removed' } };
                if (caller === 'lost Team pick reply') return { status: 502, body: { error: 'bad_gateway' } };
                return { body: { ok: true, grants: [] } };
            }
            if (ownAccount) {
                if (grantRequest.operation !== 'set') throw new Error('Expected the sealed connected account');
                expect(grantRequest.grants.map(grant => grant.credential)).toEqual([{ kind: 'connectedService', service, accountId: 'own-account' }]);
                // The Machine gets the access token and never the refresh token.
                await expect(openMachineSessionSecretGrantV1({ sessionCipher: sessionCipher(), issuer: { homeId, accountId: binding.accountId }, grant: grantRequest.grants[0]!,
                    machineId, installationId, sessionId, installationXWingSeed: new Uint8Array(32).fill(74) })).resolves.toEqual({
                    kind: 'connectedService', authenticationModeId: 'oauth', credentialRevision: ownCredentialRevision,
                    payload: { v: 1, values: { accessToken: 'own-access', expiresAtMs: ownExpiry } } });
                if (ownRefused) return { status: 400, body: { ok: false, error: 'grant_invalid', reason: 'connected_service_credential_reconnect_required' } };
                return { body: { ok: true, grants: [] } };
            }
            if (!teamPick || teamModel === 'brokered') {
                expect(body).toMatchObject({ operation: 'set', machineId, installationId, sessionId, grants: moves
                    ? [{ credential: { kind: 'savedSecret', resourceId: 'own-tool-key', resourceRevision: 2 } }] : [] });
                return { body: { ok: true, grants: [] } };
            }
            if (grantRequest.operation !== 'set') throw new Error('Expected the sealed Team grant');
            expect(grantRequest.grants.map(grant => grant.credential)).toEqual([
                { kind: 'teamCredential', teamId: 'team', resourceId: 'team-resource', resourceRevision: 5 }]);
            // Only the installed Machine opens it, and it gets exactly the Team's payload.
            await expect(openMachineSessionSecretGrantV1({ sessionCipher: sessionCipher(), issuer: { homeId, accountId: binding.accountId }, grant: grantRequest.grants[0]!,
                machineId, installationId, sessionId, installationXWingSeed: new Uint8Array(32).fill(74) }))
                .resolves.toEqual({ kind: 'teamCredential', payload });
            return { body: { ok: true, grants: [] } };
        } });
        // The person's own Codex sign-in, picked right after a page load: the app has listed the plugin and not opened it yet.
        const { revision: ownCredentialRevision, expiry: ownExpiry } = ownCodex;
        if (ownAccount || composer) {
            if (ownAccount) await installOwnCodexAccount(captured);
            const { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
            homes.answer(serverId, '/v2/account/settings', { body: { version: 7, content: { t: 'encrypted',
                c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', randomBytes: getRandomBytes,
                    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
                    material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(requesterSecret) },
                    payload: { memoryUseInNewBots: false, ...(ownAccount ? { scmGitIdentity: ownGitName } : {}), actionsSettingsV1: { v: 1, actions: { 'session.archive': { disabledSurfaces: ['agent'] },
                        'session.message.send': { approvalRequiredSurfaces: ['agent'] } } } } }) } } });
            // This person changed their reviewer. The Home of the other rows doesn't answer for Roles, which the start says.
            if (ownAccount) await answerChangedReviewer(requesterSecret);
            const { readPluginAccountAvailability } = await import('@/sync/domains/plugins/availability/projection');
            if (caller === 'own connected account') expect(readPluginAccountAvailability(captured!.accountLifetime.scope).readCurrentAccountExecution(ownCodex.service.pluginId))
                .toMatchObject({ kind: 'unavailable', code: 'plugin_ui_declaration_pending' });
        }
        homes.answer(serverId, '/v1/account/saved-secrets/resources/materials?resourceId=own-tool-key&expectedRevision=2', {
            body: { resources: [{ resourceId: 'own-tool-key', encryptionMode: 'plain', recipientEnvelope: null,
                storedContent: { t: 'plain', v: { v: 1, name: 'Tool key', kind: 'apiKey', value: 'own-tool-value' } },
                entry: { ref: 'happier:shared-secret:v1:own-tool-key', source: 'shared_resource', relationship: 'owner', name: 'Tool key', kind: 'apiKey',
                    revision: 2, materialStatus: 'ready', capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } } }] } });
        const onSecretsSent = vi.fn();
        const cancellation = new AbortController();
        const retiresAccount = caller === 'Account retirement';
        const cancelsCaller = caller === 'caller cancellation';
        if (refusedSignIn) setRuntimeFetch(async (input, init) => String(input).endsWith(ACCOUNT_SIGN_INS_OTHER_COMPUTER_HTTP_PATH_V1)
            ? Response.json({ error: 'present_user_required' }, { status: 403 }) : await homes.request(input, init));
        if (retiresAccount || cancelsCaller) setRuntimeFetch(async (input, init) => {
            const response = await homes.request(input, init);
            if (String(input) === `${captured.endpointUrl}${accessPath}` && init?.method === 'POST') {
                const decode = response.json.bind(response);
                vi.spyOn(response, 'json').mockImplementation(async () => {
                    const body: unknown = await decode();
                    if (retiresAccount) await TokenStorage.removeCredentialsForServerUrl(captured.endpointUrl, { serverId });
                    else cancellation.abort();
                    return body;
                });
            }
            return response;
        });
        try {
            const result = executeOriginalAccountMachineAction({ account: captured, actionId: root.actionId, requestId: root.requestId,
                authority: 'present_user', machineId, restrictedSpawnBeforeActionSelection: beforeRules, signal: cancellation.signal,
                ...(moves ? { movesSession: { sessionId, dataKey: movedKey, recap: { maxSeedChars: 9000 }, leave: async () => null, onSecretsSent } } : {}),
                ...(crewStart ? { invocation: { caller: { kind: 'host' as const }, surface: 'ui' as const, authority: 'present_user' as const,
                    admittedSessionRolesV1: crewStart } } : {}),
                input: { ...projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({
                    creationKey: root.requestId, executionTarget: { serverId, machineId }, directory: { kind: 'path', path: '/tmp' }, permissionMode: 'default',
                    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
                    ...(composer ? { identity: { bot: { kind: 'bot' } } } : {}),
                    ...(fullAccess ? { memoryEnabled: true } : {}),
                    // Only the Agent there knows its options, so one it doesn't have and no Agent mode refuse nothing here.
                    configuration: { mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
                        permissionIntent: { value: null, updatedAtMs: 0 }, options: { not_an_option_of_this_agent: { value: true, updatedAtMs: 1 } } },
                    ...(startRole ? { roleId: startRole } : {}),
                    ...(moves ? { secretReferenceOverlay: { v: 1, bindings: { TOOL_KEY: { ref: 'happier:shared-secret:v1:own-tool-key', revision: 2 } } } } : {}),
                    ...(teamModel ? { modelSelection: { v: 2, updatedAt: 1, ref: { source: 'team_resource', ...modelRef } } }
                        : teamPick ? { connectedServices, teamCredentialBindings } : {}),
                    ...(ownAccount ? { connectedServices: { v: 2, bindingsByServiceId: { 'happier.agent.codex/openai-codex': {
                        source: 'connected', selection: 'profile', profileId: 'own-account' } } } } : {}),
                })), ...(composer ? { observeSessionCommit: true } : {}) } });
            if (caller === 'refused Team pick') {
                const refusal = await result;
                expect(refusal).toMatchObject({ ok: false, errorCode: 'team_credential_access_removed',
                    error: 'team_credential_access_removed', effectAttempted: true, details: { sessionId },
                    failureCause: { phase: 'external_action.session_birth.publish', errorCode: 'team_credential_access_removed' } });
                const { resolveSessionSpawnNewActionFailureMessage } = await import('@/sync/ops/actions/sessionSpawnFailurePresentation');
                if (!refusal || refusal.ok) throw new Error('Expected the refused pick');
                // Home had already accepted the start, so the message says the Session exists.
                expect(resolveSessionSpawnNewActionFailureMessage(refusal)).toBe([t('session.startFailure.teamCredentialSessionCreated'),
                    t('session.startFailure.teamCredentialBinding.access_removed')].join(' '));
            } else if (ownRefused) {
                const refusal = await result;
                expect(refusal).toMatchObject({ ok: false, errorCode: 'connected_service_credential_reconnect_required', effectAttempted: true, details: { sessionId } });
                const { resolveSessionSpawnNewActionFailureMessage } = await import('@/sync/ops/actions/sessionSpawnFailurePresentation');
                if (!refusal || refusal.ok) throw new Error('Expected the refused account');
                expect(resolveSessionSpawnNewActionFailureMessage(refusal))
                    .toContain(t('connectedServices.diagnostics.body.connected_service_credential_reconnect_required'));
            } else if (unopenedModel) {
                const refusal = await result;
                expect(refusal).toMatchObject({ ok: false, errorCode: 'team_credential_preparing', effectAttempted: true, details: { sessionId } });
                const { resolveSessionSpawnNewActionFailureMessage } = await import('@/sync/ops/actions/sessionSpawnFailurePresentation');
                if (!refusal || refusal.ok) throw new Error('Expected the unopened Team model');
                expect(resolveSessionSpawnNewActionFailureMessage(refusal)).toBe([t('session.startFailure.teamCredentialSessionCreated'),
                    t('session.startFailure.teamCredentialTryAgain')].join(' '));
            } else if (caller === 'lost Team pick reply') {
                await expect(result).resolves.toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
            } else if (otherMoved) {
                await expect(result).resolves.toMatchObject({ ok: false, errorCode: 'admission_unavailable' });
                expect(sessionDataKey).toBeUndefined();
            } else if (refusedSignIn) {
                await expect(result).resolves.toMatchObject({ ok: false, errorCode: 'present_user_required', effectAttempted: false });
                expect(sessionDataKey).toBeUndefined();
            } else if (cancelsCaller) {
                await expect(result).rejects.toMatchObject({ name: 'AbortError' });
            } else {
                await expect(result).resolves.toMatchObject(retiresAccount
                    ? { ok: false, errorCode: 'action_account_scope_changed' }
                    : { ok: true, result: { type: 'pending', outcome: 'accepted', sessionId } });
            }
            // The Home keeps a moved Session's own record, so the App writes there what this start sent.
            expect(onSecretsSent.mock.calls).toEqual(caller === 'moved Session' ? [[sentSecrets]] : []);
            expect(recordedInstallation).toEqual(sessionDataKey && !moves
                ? { machineId, installationKeyFingerprint: computeMachineInstallationKeyFingerprintV1(installedEd.publicKey) }
                : undefined);
            // All Roles come with that sign-in; without it only the chosen one. What couldn't be read is named, and doesn't stop the start.
            expect(rolesInBox).toEqual(teamPick || fullAccess || caller === 'own connected account' || startRole ? { own: { status: 'ready', entries: [] }, leftOut: [],
                changes: ownAccount ? { status: 'ready', overrides: startRole === 'planner' ? {} : { reviewer: changedReviewer } } : { status: 'unavailable' } } : undefined);
            // A brokered model is reached with the person's sign-in: no Team key is opened or sent for it.
            expect(published).toEqual(retiresAccount || cancelsCaller || refusedSignIn || otherMoved ? [] : unopenedModel ? ['pick', 'open']
                : caller === 'Team pick' || teamModel === 'direct' ? ['pick', 'open', 'set']
                : caller === 'brokered Team model' ? ['pick', 'set']
                : teamPick ? ['pick'] : ['set']);
        } finally { installHomeGovernanceBoundaries(homes); }
    }, 25_000);

    it.each(['another person\'s', 'their own'] as const)('lends a plain Account\'s picked sign-in, and no other, to its Session on %s Restricted Machine', async whose => {
        if (!account) throw new Error('Expected captured Account');
        const guest = account;
        const gitIdentity = { name: 'Guest Commit Author', email: 'guest-author@example.test' };
        homes.answer(serverId, '/v2/account/settings', { body: { version: 7,
            content: { t: 'plain', v: { memoryUseInNewBots: false, scmGitIdentity: gitIdentity } } } });
        await installOwnCodexAccount(guest, 'plain');
        const target = { machineId: 'machine-1', installationId: 'installation-1' };
        const sessionId = 'plain-restricted-session';
        const custodian = { accountId: whose === 'their own' ? guest.accountId : 'custodian', displayName: 'Custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
        const xWing = await createXWingDraft11Recipient(new Uint8Array(32).fill(74));
        const installationRecipient = { installationId: target.installationId, accessClass: 'restricted' as const,
            installationPublicKey: encodeBase64(installation.publicKey, 'base64url'), installationXWingPublicKey: encodeBase64(xWing.publicKey, 'base64url') };
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, id => id === target.machineId ? {
                ...createPlainMachineRowFixture({ id, accountId: custodian.accountId }), accessClass: 'restricted',
                installationId: target.installationId, installationPublicKey: encodeBase64(installation.publicKey),
                access: { custodian, role: 'use', resourceMode: 'plain', accessState: 'ready', sessionStart: 'scoped' },
            } : null).json(),
        }) });
        const actionPath = '/v1/actions/session.spawn_new';
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'home-spawn-proof', installationRecipient, binding: { ...binding, ...target, actionId: 'session.spawn_new',
                requestId: envelope.requestId, target: envelope.target, custodianAccountId: custodian.accountId, accountEncryptionMode: 'plain',
                machineRuntimeDemand: 'required', restrictedTarget: true, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } } };
        } });
        homes.answer(serverId, actionPath, { select: body => {
            // The computer reads which account was picked, never the sign-in itself.
            expect(JSON.stringify(body)).not.toMatch(/own-access|own-refresh/u);
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, actionId: 'session.spawn_new', requestId: envelope.requestId, execution: { ok: true,
                result: { type: 'pending', outcome: 'accepted', retryWithSameCreationKey: true, sessionId } } } };
        } });
        homes.answer(serverId, `POST /v1/access-keys/${sessionId}/${target.machineId}`, { body: { success: true } });
        const grantPath = `/v1/sessions/${sessionId}/machine-secret-grants`;
        homes.answer(serverId, `POST ${grantPath}`, { body: { ok: true, grants: [] } });
        const run = (requestId: string, connectedServices?: typeof ownCodex.selection, roleId?: string) => executeOriginalAccountMachineAction({
            account: guest, actionId: 'session.spawn_new', requestId, authority: 'present_user', machineId: target.machineId,
            input: projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({
                creationKey: requestId, executionTarget: { serverId, machineId: target.machineId },
                directory: { kind: 'path', path: '/tmp' }, permissionMode: 'default', identity: { bot: { kind: 'bot' } },
                ...(requestId === 'own-account-picked' ? { memoryEnabled: true } : {}),
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
                ...(connectedServices ? { connectedServices } : {}), ...(roleId ? { roleId } : {}),
            })),
        });
        const subject = { v: 1 as const, kind: 'session' as const, sessionId, ...target,
            credential: { kind: 'connectedService' as const, service: ownCodex.service, accountId: 'own-account' } };
        const lastGrants = async () => {
            const sent = SessionSecretGrantRequestV1Schema.parse(homes.requestsFor(grantPath).filter(({ method }) => method === 'POST').at(-1)?.input);
            if (sent.operation !== 'set') throw new Error('Expected sealed grants');
            return Promise.all(sent.grants.map(async grant => [grant.credential, await openMachineSessionSecretGrantV1({ sessionCipher: null,
                issuer: { homeId: binding.serverIdentityId, accountId: binding.accountId }, grant, ...target, sessionId,
                installationXWingSeed: new Uint8Array(32).fill(74) })]));
        };
        // Nothing is chosen for this Agent yet.
        await expect(run('nothing-picked')).resolves.toMatchObject({ ok: true, result: { sessionId } });
        expect(await lastGrants()).toEqual([]);

        const lent = [[subject.credential, { kind: 'connectedService', authenticationModeId: 'oauth', credentialRevision: ownCodex.revision,
            payload: { v: 1, values: { accessToken: 'own-access', expiresAtMs: ownCodex.expiry } } }]];
        await expect(run('own-account-picked', ownCodex.selection)).resolves.toMatchObject({ ok: true, result: { sessionId } });
        expect(await lastGrants()).toEqual(lent);
        expect(homes.requestsFor(actionPath).slice(0, 2).map(({ input }) =>
            ExternalActionExecutionAuthorizationRequestV1Schema.parse(input).envelope)).toMatchObject([
            { input: { memoryEnabled: false } }, { input: { memoryEnabled: true } },
        ]);

        // Before the stopped Session continues, the sign-in the Home says it has is read and lent again.
        const { renewLentConnectedAccountsInContext } = await import('@/sync/ops/connectedAccounts/renewLentConnectedAccounts');
        homes.answer(serverId, `GET ${grantPath}/lent`, { body: { lent: { homeId: binding.serverIdentityId, custodianAccountId: custodian.accountId,
            subjects: [subject], installation: installationRecipient } } });
        await renewLentConnectedAccountsInContext(guest, { sessionId, encryptionMode: 'plain', start: null });
        expect(homes.requestsFor(grantPath).filter(({ method }) => method === 'POST')).toHaveLength(3);
        expect(await lastGrants()).toEqual(lent);

        // That computer can't open this Account, so the start brings the Role it names and no other.
        await answerChangedReviewer();
        await expect(run('own-role-picked', ownCodex.selection, 'reviewer')).resolves.toMatchObject({ ok: true, result: { sessionId } });
        const roles = homes.requestsFor(actionPath).map(({ input }) => ExternalActionExecutionAuthorizationRequestV1Schema.parse(input).envelope)
            .map(envelope => envelope.v === 1 ? envelope.startValues?.roles : 'sealed');
        expect(roles).toEqual([undefined, undefined, { changes: { status: 'ready', overrides: { reviewer: changedReviewer } }, own: { status: 'ready', entries: [] }, leftOut: [] }]);

        // Their own Project in that folder comes along with the secrets it names, and only in the sealed grant.
        const projectSubject = { ...subject, credential: { kind: 'startProject' as const } };
        const project = await answerOwnProject(target.machineId, '/tmp', { PROJECT_TOKEN: 'own-project-value', OLD_TOKEN: 'old-project-value' });
        // The app holds the rows it has read until the Home says that one changed.
        const { createUiProjectAccountRowsClient } = await import('@/sync/api/projects/projectAccountRowsClient');
        const hearsOfChange = () => createUiProjectAccountRowsClient(guest).readProjectReference({ serverId: binding.serverIdentityId, projectKey: 'own-project' });
        await hearsOfChange();
        await expect(run('own-project')).resolves.toMatchObject({ ok: true, result: { sessionId } });
        const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(homes.requestsFor(actionPath).at(-1)?.input);
        expect(envelope).toMatchObject({ v: 1, startValues: { gitIdentity, project: true } });
        expect(await lastGrants()).toEqual([[projectSubject.credential, { kind: 'startProject', project }]]);
        expect(JSON.stringify(homes.requests)).not.toMatch(/own-project-value|old-project-value/u);
        // When the stopped Session continues, what they removed since is gone.
        const { SessionOwnerMetadataV1Schema } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
        const ownerMetadata = SessionOwnerMetadataV1Schema.parse({ v: 1, sessionId, workspace: { machineId: target.machineId, path: '/tmp' } });
        homes.answer(serverId, `GET ${grantPath}/lent`, { body: { lent: { homeId: binding.serverIdentityId, custodianAccountId: custodian.accountId,
            subjects: [projectSubject], installation: installationRecipient } } });
        const renewed = await answerOwnProject(target.machineId, '/tmp', { PROJECT_TOKEN: 'changed-project-value' });
        await hearsOfChange();
        const stopped = { sessionId, encryptionMode: 'plain' as const, start: { kind: 'owner' as const, ownerMetadata, ownerMetadataEnvelope: { t: 'plain' as const, v: ownerMetadata } } };
        await renewLentConnectedAccountsInContext(guest, stopped);
        expect(await lastGrants()).toEqual([[projectSubject.credential, { kind: 'startProject', project: renewed }]]);
        // A secret that can't be read just now leaves what is there. One that isn't theirs any more goes, unless the computer is.
        const sentGrants = () => homes.requestsFor(grantPath).filter(({ method }) => method === 'POST').length;
        const sentBefore = sentGrants();
        await answerOwnProject(target.machineId, '/tmp', { PROJECT_TOKEN: 'newer-project-value' });
        homes.answer(serverId, 'GET /v1/account/saved-secrets/resources/materials', { status: 503, body: { error: 'unavailable' } });
        await hearsOfChange();
        await renewLentConnectedAccountsInContext(guest, stopped);
        expect(sentGrants()).toBe(sentBefore);
        const sharedSecret = await answerOwnProject(target.machineId, '/tmp', { PROJECT_TOKEN: 'somebody-elses-value' }, undefined, 'recipient');
        await hearsOfChange();
        await renewLentConnectedAccountsInContext(guest, stopped);
        expect(await lastGrants()).toEqual([[projectSubject.credential, { kind: 'startProject', project: whose === 'their own' ? sharedSecret : { rows: sharedSecret.rows } }]]);
        homes.answer(serverId, `POST ${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', rows: [], coverage: 'complete' } });
        await hearsOfChange();
        await renewLentConnectedAccountsInContext(guest, { sessionId, encryptionMode: 'plain', start: { kind: 'owner', ownerMetadata, ownerMetadataEnvelope: { t: 'plain', v: ownerMetadata } } });
        expect(await lastGrants()).toEqual([[projectSubject.credential, { kind: 'startProject', project: { rows: { workspaceRefs: [] } } }]]);

        // The account chosen on the Agent's page counts for a start that names none: that computer can't read the choice.
        const { sealConnectedAccountCatalogContentV1 } = await import('@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1');
        const { getBundledAgentDeclaration } = await import('@/agents/catalog/catalog');
        const codex = getBundledAgentDeclaration('codex')!;
        homes.answer(serverId, 'GET /v1/account/entity-rows/connected-accounts/purposes', { body: { status: 'present', revision: 1,
            content: sealConnectedAccountCatalogContentV1({ mode: 'plain', material: null, writePolicy: admitAccountWritePolicy({ mode: 'plain' }), record: { key: 'purposes', value: { v: 1, bindings: [{
                target: { kind: 'account', account: { service: ownCodex.service, accountId: 'own-account' } },
                purpose: { consumer: codex.identity, purpose: codex.connectedAccounts![0]!.purpose } }] } } }) } });
        await expect(run('saved-default')).resolves.toMatchObject({ ok: true, result: { sessionId } });
        expect(await lastGrants()).toEqual(lent);
        expect(homes.requestsFor(actionPath).at(-1)?.input).toMatchObject({ envelope: { input: { connectedServices: ownCodex.selection } } });
    });

    it.each([
        { accountScopedWriteV2At: null, saved: 'allowed' },
        { accountScopedWriteV2At: 1, saved: 'allowed' },
        { accountScopedWriteV2At: 1, saved: 'ask' },
        { accountScopedWriteV2At: 1, saved: 'off' },
    ] as const)('admits encrypted foreign Resume under the policy saved at the Home (switch $accountScopedWriteV2At, $saved)', async ({
        accountScopedWriteV2At, saved,
    }) => {
        if (!account) throw new Error('Expected captured Account');
        const { deriveRecoveryContentKey } = await import('@/auth/storage/tokenStorage');
        const secret = new Uint8Array(32).fill(71);
        const accountMaterial = { type: 'dataKey' as const, machineKey: decodeBase64(deriveRecoveryContentKey(secret).machineKey) };
        const captured = await captureEncryptedActionHome(secret, accountScopedWriteV2At);
        const machineId = 'machine-1';
        const installationId = 'guest-resume-installation';
        const custodian = { accountId: 'custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
        const root = { ...binding, actionId: 'session.open' as const, requestId: 'guest-encrypted-resume' };
        const path = `/v1/actions/${root.actionId}`;
        // This device still holds the older Direct choice; the Home has the newer saved one.
        await homes.setActionPolicy(serverId, 'session.open', 'ui', 'allowed');
        const { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const savedSettingsVersion = 7;
        homes.answer(serverId, '/v2/account/settings', { body: { version: savedSettingsVersion, content: { t: 'encrypted',
            c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', randomBytes: getRandomBytes,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
                material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) },
                payload: { actionsSettingsV1: { v: 1, actions: { 'session.open': {
                    ...(saved === 'ask' ? { approvalRequiredSurfaces: ['ui'] } : {}),
                    ...(saved === 'off' ? { disabledSurfaces: ['ui'] } : {}),
                } } } } }) } } });
        homes.answer(serverId, `${path}/execution-authorization`, { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'resume-proof', installationRecipient: installationRecipientAnswerFixture(installation, installationId), binding: { ...root, machineId, installationId,
                custodianAccountId: custodian.accountId, accountEncryptionMode: 'e2ee', admittedMachineRole: 'use',
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}),
            } } };
        } });
        const result = { status: 'opened', sessionId: 'guest-session' };
        const guest: { credentials?: ReturnType<typeof openExternalActionRequesterAccountContextV1> } = {};
        homes.answer(serverId, path, { select: body => {
            const { envelope, executionAuthorization } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            const received = openExternalActionRequesterAccountContextV1({ authorization: executionAuthorization,
                includeInvocation: true, purpose: { kind: 'external_action' }, machineId, installationId, serverIdentityId: binding.serverIdentityId,
                installationXWing: installationXWingFixture(installation.secretKey) });
            guest.credentials = received?.credentials;
            if (!received || !executionAuthorization) throw new Error('Expected the signed execution authorization');
            const request = ExternalActionRequestEnvelopeV2Schema.parse(envelope);
            const invocationMaterial = openExternalActionInvocationTransportKeyV1({ authorization: executionAuthorization,
                machineId, installationId, serverIdentityId: binding.serverIdentityId, installationXWing: installationXWingFixture(installation.secretKey) });
            // Upgraded or not, the Account's own key neither travels nor opens the request.
            expect(received.invocation?.requesterPolicy).toEqual({ actionId: root.actionId, requestId: root.requestId,
                approvalRequired: saved === 'ask',
                actionChoices: expect.objectContaining({ settingsVersion: savedSettingsVersion }) });
            expect(openExternalActionRequestV2({ envelope: request, binding: root, material: accountMaterial,
                projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1 })).toBeNull();
            if (!invocationMaterial) throw new Error('Expected the one-request key');
            const material = invocationMaterial;
            const opened = openExternalActionRequestV2({ envelope: request, binding: root, material,
                projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1 });
            if (!opened) return { status: 400, body: { error: 'invalid_encrypted_envelope', requestId: request.requestId } };
            expect(opened.input).toEqual({ sessionId: result.sessionId, intent: 'resume' });
            return { body: prepareExternalActionResponseV2({ request,
                binding: root, executedMachineId: machineId, material,
                randomBytes: getRandomBytes, execution: { ok: true, result } }).response };
        } });
        const dispatched = await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee',
            binding: root, input: { sessionId: result.sessionId, intent: 'resume' }, authority: 'present_user',
            machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian },
        });
        if (saved === 'off') {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'action_disabled' });
            expect(homes.requestsFor(path)).toHaveLength(0);
            expect(homes.requestsFor(`${path}/execution-authorization`)).toHaveLength(0);
            return;
        }
        // The guest Machine can seal this person's Ask only to their own Account key, which it can't derive.
        const { deriveAccountXWingDraft11PublicKey } = await import('@happier-dev/protocol/crypto/xWingDraft11');
        const accountXWingPublicKey = encodeBase64(await deriveAccountXWingDraft11PublicKey(deriveAccountContentRootV2(secret)));
        expect(Object.keys(guest.credentials ?? {}).sort()).toEqual(['accountXWingPublicKey', 'token']);
        expect(guest.credentials?.accountXWingPublicKey).toBe(accountXWingPublicKey);
        expect(dispatched, JSON.stringify(dispatched)).toEqual({ ok: true, result });
    });

    it.each(['full', 'full after a new recovery key', 'full with a Project', 'full with a Project that can’t be read', 'only a Project', 'only their sign-in', 'nothing lent', 'unverified computer', 'an account the start doesn’t name',
        'a computer the start doesn’t name', 'another Session’s start', 'a start without accounts', 'no readable start', 'an unsealed start',
        'a Session key from elsewhere', 'a Home that calls the Session plain', 'a changed secret', 'a changed secret beside one that was deleted', 'a changed secret the start didn’t send', 'a changed secret of a start on another computer',
        'a changed secret of a start before Happier was installed again there', 'a changed secret of a start without a list', 'a changed secret, with a Session key from elsewhere', 'a changed secret that belongs to somebody else'] as const)('seals again the sign-ins a stopped Session on another person’s Machine already has (%s)', async kind => {
        const { renewLentConnectedAccountsInContext } = await import('@/sync/ops/connectedAccounts/renewLentConnectedAccounts');
        const requesterSecret = new Uint8Array(32).fill(71);
        const asksSecret = kind.startsWith('a changed secret');
        const batch = kind === 'a changed secret beside one that was deleted';
        const renewsSecret = kind === 'a changed secret' || batch;
        const renewsAccount = kind.startsWith('full');
        const renewsProject = kind === 'full with a Project' || kind === 'only a Project';
        const renewsSignIn = kind === 'only their sign-in';
        const renews = renewsAccount || renewsProject || renewsSignIn || renewsSecret;
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const { createRotatedRecoveryAccountFixture } = await import('@/dev/testkit/fixtures/rotatedRecoveryAccount');
        const { ACCOUNT_RECOVERY_HISTORY_PATH_V1 } = await import('@happier-dev/protocol/auth/accountRecoveryRotation');
        const replaced = kind === 'full after a new recovery key' ? await createRotatedRecoveryAccountFixture({ homeId: binding.serverIdentityId,
            accountId: binding.accountId, previousSecret: requesterSecret, currentSecret: new Uint8Array(32).fill(77) }) : undefined;
        const captured = await captureEncryptedActionHome(requesterSecret, replaced ? 1 : null, replaced ? {
            contentRoot: deriveAccountContentRootV2(new Uint8Array(32).fill(77)), recoveryLocator: replaced.locator,
            signingKeyFingerprint: replaced.currentness.signingKeyFingerprint, fingerprint: replaced.currentness.rotatedContentKeyFingerprint } : undefined);
        if (replaced) homes.answer(serverId, `POST ${ACCOUNT_RECOVERY_HISTORY_PATH_V1}`, { body: replaced.historyResponse });
        await installOwnCodexAccount(captured);
        const homeId = binding.serverIdentityId;
        const installationXWing = await createXWingDraft11Recipient(new Uint8Array(32).fill(74));
        const sessionId = 'session-with-lent-account';
        const target = { machineId: 'machine-1', installationId: 'full-installation' };
        const subject = { v: 1 as const, kind: 'session' as const, sessionId, ...target,
            credential: { kind: 'connectedService' as const, service: ownCodex.service,
                accountId: kind === 'an account the start doesn’t name' ? 'other-account' : 'own-account' } };
        const projectSubject = { ...subject, credential: { kind: 'startProject' as const } };
        const signInSubject = { ...subject, credential: { kind: 'requesterSignIn' as const } };
        const signInPath = '/v1/account/sign-ins/other-computer';
        const computerToken = createAccountTokenForTests(binding.accountId, { currentAccount: true, signInId: 'sign-in-for-this-computer' });
        homes.answer(serverId, `POST ${signInPath}`, { body: { token: computerToken } });
        const offersSignIn = renewsSignIn || kind === 'no readable start' || kind === 'an unsealed start' || kind === 'a Home that calls the Session plain';
        // The Home names the revision the start sent; the one saved now is newer.
        const secretSubject = { ...subject, credential: { kind: 'savedSecret' as const, resourceId: 'own-tool-key', resourceRevision: 1 } };
        const deletedSecretSubject = { ...secretSubject, credential: { ...secretSubject.credential, resourceId: 'deleted-tool-key' } };
        const materialPath = batch
            ? '/v1/account/saved-secrets/resources/materials?resourceIds=own-tool-key&resourceIds=deleted-tool-key'
            : '/v1/account/saved-secrets/resources/materials?resourceId=own-tool-key';
        if (asksSecret) homes.answer(serverId, materialPath, {
            body: { resources: [{ resourceId: 'own-tool-key', encryptionMode: 'plain', recipientEnvelope: null,
                storedContent: { t: 'plain', v: { v: 1, name: 'Tool key', kind: 'apiKey', value: 'own-tool-value' } },
                entry: { ref: 'happier:shared-secret:v1:own-tool-key', source: 'shared_resource', name: 'Tool key', kind: 'apiKey', revision: 2, materialStatus: 'ready',
                    ...(kind === 'a changed secret that belongs to somebody else' ? { relationship: 'recipient', ownerAccountId: 'other-owner' } : { relationship: 'owner' }),
                    capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } } }] } });
        const project = renewsProject ? await answerOwnProject(target.machineId, '/work', { PROJECT_TOKEN: 'own-project-value' }, requesterSecret) : undefined;
        const path = `/v1/sessions/${sessionId}/machine-secret-grants`;
        homes.answer(serverId, `GET ${path}/lent`, { body: { lent: kind === 'nothing lent' ? null : { homeId, custodianAccountId: 'custodian',
            subjects: [...(kind === 'only a Project' || renewsSignIn || asksSecret ? [] : [subject]), ...(asksSecret ? [secretSubject] : []), ...(batch ? [deletedSecretSubject] : []), ...(kind.includes('Project') ? [projectSubject] : []),
                ...(offersSignIn ? [signInSubject] : [])],
            installation: { installationId: target.installationId, accessClass: kind === 'unverified computer' ? 'restricted' : 'full',
                installationPublicKey: encodeBase64(nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(73)).publicKey, 'base64url'),
                installationXWingPublicKey: encodeBase64(installationXWing.publicKey, 'base64url') } } } });
        homes.answer(serverId, `POST ${path}`, { body: { ok: true, grants: [] } });
        const { sealEncryptedDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
        const { sealSessionOwnerMetadataEnvelopeV1 } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1');
        const { admitAccountWritePolicy, deriveAccountMachineKeyFromRecoverySecret } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const sessionDataKey = new Uint8Array(32).fill(76);
        const { SessionOwnerMetadataV1Schema } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
        const ownerMetadata = SessionOwnerMetadataV1Schema.parse({ v: 1, sessionId: kind === 'another Session’s start' ? 'another-session' : sessionId,
            workspace: { machineId: kind === 'a computer the start doesn’t name' ? 'machine-2' : target.machineId, path: '/work' },
            ...(asksSecret && kind !== 'a changed secret of a start without a list' ? { sentSecrets: {
                machineId: kind === 'a changed secret of a start on another computer' ? 'machine-2' : target.machineId,
                installationId: kind === 'a changed secret of a start before Happier was installed again there' ? 'earlier-installation' : target.installationId,
                resourceIds: [kind === 'a changed secret the start didn’t send' ? 'other-key' : 'own-tool-key', ...(batch ? ['deleted-tool-key'] : [])] } } : {}),
            ...(kind === 'a start without accounts' || kind === 'only a Project' ? {} : { connectedServices: { connectedServices: ownCodex.selection } }) });
        const sealedStart = sealSessionOwnerMetadataEnvelopeV1({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
            material: { type: 'dataKey', machineKey: sessionDataKey }, ownerMetadata, randomBytes: getRandomBytes });
        const dataEncryptionKey = encodeBase64(kind.endsWith('a Session key from elsewhere')
            ? sealEncryptedDataKeyEnvelopeV1({ suite: 'legacy', recipientPublicKey: nacl.box.keyPair.fromSecretKey(deriveAccountMachineKeyFromRecoverySecret(requesterSecret)).publicKey,
                purpose: 'session', dataKey: sessionDataKey, randomBytes: getRandomBytes })
            : sealEncryptedDataKeyEnvelopeV1({ suite: 'self', contentRoot: deriveAccountContentRootV2(requesterSecret), purpose: 'session',
                dataKey: sessionDataKey, randomBytes: getRandomBytes }));
        homes.answer(serverId, `/v2/sessions/${sessionId}`, { body: { session: { ...createPlainSessionCurrentProjectionRecordFixture({ id: sessionId, active: false }),
            encryptionMode: 'e2ee', metadata: 'sealed', agentState: null,
            ownerMetadata: sealedStart, dataEncryptionKey } } });
        const calledPlain = kind === 'a Home that calls the Session plain';
        await renewLentConnectedAccountsInContext(captured, { sessionId, encryptionMode: calledPlain ? 'plain' : 'e2ee', start: calledPlain || kind === 'no readable start' ? null
            : { kind: 'owner', ownerMetadata, ownerMetadataEnvelope: kind === 'an unsealed start' ? { t: 'plain', v: ownerMetadata } : sealedStart } });
        const renewals = homes.requestsFor(path).filter(({ method }) => method === 'POST');
        if (!renews) {
            expect(renewals).toEqual([]);
            expect(homes.requestsFor(signInPath)).toEqual([]);
            // What the person's own record doesn't name isn't even read.
            expect(homes.requests.filter(({ path: read }) => read.startsWith('/v4/connect/')
                || read.startsWith('/v1/account/saved-secrets/') && kind !== 'a changed secret that belongs to somebody else' && kind !== 'a changed secret, with a Session key from elsewhere').map(({ path: read }) => read)).toEqual([]);
            return;
        }
        const renewal = SessionSecretGrantRequestV1Schema.parse(renewals[0]?.input);
        if (renewal.operation !== 'set') throw new Error('Expected a renewal');
        expect(renewal).toMatchObject({ sessionId, ...target, grants: [...(renewsAccount ? [subject] : []),
            ...(renewsSecret ? [{ ...secretSubject, credential: { ...secretSubject.credential, resourceRevision: 2 } }] : []), ...(renewsProject ? [projectSubject] : []), ...(renewsSignIn ? [signInSubject] : [])] });
        expect(renewal.requesterSignInId).toBe(renewsSignIn ? 'sign-in-for-this-computer' : undefined);
        expect(JSON.stringify(renewal)).not.toMatch(/own-access|own-project-value|own-tool-value/u);
        expect(JSON.stringify(renewal)).not.toContain(computerToken);
        const open = (sessionCipher: ReturnType<typeof createSessionDataKeyCipher> | null, grant = renewal.grants[0]!) => openMachineSessionSecretGrantV1({ issuer: { homeId, accountId: binding.accountId }, grant, sessionCipher,
            ...target, sessionId, installationXWingSeed: new Uint8Array(32).fill(74) });
        // The Session's own key is the second lock: the computer that runs the Session has it.
        await expect(open(null)).resolves.toBeNull();
        expect(homes.requestsFor(signInPath).map(({ input }) => input)).toEqual(renewsSignIn ? [{ machineId: target.machineId }] : []);
        if (renewsSignIn) await expect(open(createSessionDataKeyCipher(sessionDataKey))).resolves.toEqual({ kind: 'requesterSignIn',
            credentials: { token: computerToken, accountXWingPublicKey: expect.any(String) } });
        if (renewsProject) await expect(open(createSessionDataKeyCipher(sessionDataKey), renewal.grants.at(-1))).resolves.toEqual({ kind: 'startProject', project });
        if (renewsSecret) await expect(open(createSessionDataKeyCipher(sessionDataKey))).resolves.toEqual({ kind: 'savedSecret', value: 'own-tool-value' });
        if (batch) expect(homes.requests.filter(({ path }) => path.startsWith('/v1/account/saved-secrets/resources/materials')).map(({ path }) => path)).toEqual([materialPath]);
        if (renewsAccount) await expect(open(createSessionDataKeyCipher(sessionDataKey))).resolves.toMatchObject({ kind: 'connectedService',
            credentialRevision: ownCodex.revision, payload: { values: { accessToken: 'own-access' } } });
    });

    it.each(['Full', 'Restricted', 'Full with supplied policy', 'Full with rotated-only custody',
        'Full with mismatched rotated signer at Settings', 'Full with mismatched rotated signer at catalog',
        'Full with predecessor-only custody', 'Restricted with predecessor-only custody',
        'Full after an App Ask confirmation', 'Full with rotated-only custody beside a collection read',
        'Full with matching Machine metadata', 'Full with different Machine metadata',
    ] as const)('handles the saved Describe Provider row after %s Home admission', async admission => {
        const mountedAsk = admission === 'Full after an App Ask confirmation';
        const concurrentCollection = admission === 'Full with rotated-only custody beside a collection read';
        const mismatchAtSettings = admission === 'Full with mismatched rotated signer at Settings';
        const mismatchAtCatalog = admission === 'Full with mismatched rotated signer at catalog';
        const mismatchedSigner = mismatchAtSettings || mismatchAtCatalog;
        const rotatedCustody = admission === 'Full with rotated-only custody' || concurrentCollection || mismatchedSigner;
        const { admitAccountWritePolicy, deriveAccountMachineKeyFromRecoverySecret, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const secret = new Uint8Array(32).fill(71);
        const contentRoot = deriveAccountContentRootV2(rotatedCustody ? new Uint8Array(32).fill(72) : secret);
        const rotated = rotatedCustody ? await (async () => {
            const { computeAccountEncryptionMigrateKeyFingerprintV1 } = await import('@happier-dev/protocol/account/encryptionKeyFingerprintV1');
            const { deriveAccountXWingDraft11PublicKey } = await import('@happier-dev/protocol/crypto/xWingDraft11');
            const recoveryLocator = nacl.sign.keyPair.fromSeed(secret).publicKey;
            const publishedSigningKey = mismatchedSigner ? nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(73)).publicKey : recoveryLocator;
            return { contentRoot, recoveryLocator,
                signingKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(publishedSigningKey),
                fingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(await deriveAccountXWingDraft11PublicKey(contentRoot)) };
        })() : undefined;
        const predecessorOnly = admission === 'Full with predecessor-only custody' || admission === 'Restricted with predecessor-only custody';
        const restricted = admission === 'Restricted' || admission === 'Restricted with predecessor-only custody';
        const accountScopedWriteV2At = predecessorOnly ? null : 1;
        const predecessorKey = deriveAccountMachineKeyFromRecoverySecret(secret);
        const accountMaterial = { type: 'dataKey' as const, machineKey: predecessorKey };
        const captured = await captureEncryptedActionHome(secret, accountScopedWriteV2At, rotated, predecessorOnly ? predecessorKey : undefined);
        const machineId = 'machine-1';
        const installationId = 'foreign-provider-installation';
        const custodian = { accountId: 'custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
        const differentKey = admission === 'Full with different Machine metadata';
        if (differentKey || admission === 'Full with matching Machine metadata') {
            const priorStorage = storage.getState();
            onTestFinished(() => storage.setState(priorStorage, true));
            const key = differentKey ? nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(24)).publicKey : installation.publicKey;
            storage.setState({ profileScope: captured.accountLifetime.scope });
            storage.getState().applyMachines([createMachineFixture({
                id: machineId, installationId, storageMode: 'e2ee',
                metadata: createMachineMetadataFixture({ installationPublicKey: encodeBase64(key, 'base64url') }),
            })]);
        }
        const root = { ...binding, actionId: PROVIDER_CONNECTION_DESCRIBE_ACTION_ID_V1, requestId: 'foreign-describe' };
        const path = `/v1/actions/${root.actionId}`;
        const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
            connections: [
                { v: 1, id: 'pc_saved', source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' },
                    role: 'named', displayName: 'Requester connection', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 },
                { v: 1, id: 'pc_other', source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' },
                    role: 'named', displayName: 'Unrelated connection', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 },
            ],
        });
        const input = { machineId, connectionId: catalog.connections[0]!.id };
        const supplied = admission === 'Full with supplied policy' ? ExternalActionRequesterInvocationV1Schema.parse({
            caller: { kind: 'host' }, surface: 'ui', authority: 'present_user', requesterPolicy: {
                actionId: root.actionId, requestId: root.requestId, approvalRequired: false,
                providerDescribe: projectProviderDescribeV1(catalog, input),
            },
        }) : undefined;
        if (rotated && !mismatchAtCatalog) {
            homes.answer(serverId, '/v2/account/settings', { body: { version: 17, content: { t: 'encrypted',
                c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', randomBytes: getRandomBytes,
                    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At }),
                    material: { type: 'contentRoot', contentRoot },
                    payload: { actionsSettingsV1: { v: 1, actions: { [root.actionId]: { approvalRequiredSurfaces: [] } } } },
                }),
            } } });
        }
        if (mountedAsk) {
            await homes.requireUiApproval(serverId, root.actionId);
            homes.answer(serverId, '/v2/account/settings', { body: { version: 7, content: { t: 'encrypted',
                c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', randomBytes: getRandomBytes,
                    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At }),
                    material: { type: 'contentRoot', contentRoot },
                    payload: { actionsSettingsV1: { v: 1, actions: { [root.actionId]: { approvalRequiredSurfaces: ['ui'] } } } },
                }),
            } } });
        }
        if (mountedAsk || concurrentCollection) {
            // Home's Machine rows publish installation keys in standard base64.
            const row = { ...createPlainMachineRowFixture({ id: machineId, accountId: custodian.accountId }),
                accessClass: 'full', installationId, installationPublicKey: encodeBase64(installation.publicKey, 'base64'),
                access: { custodian: { ...custodian, displayName: 'Machine owner' }, role: 'use', resourceMode: 'plain', accessState: 'ready' },
            };
            homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
                body: await createMachineReadBatchResponseFixture(body, id => id === machineId ? row : null).json(),
            }) });
        }
        const readsCatalog = !restricted && !supplied;
        homes.answer(serverId, PROVIDER_CONNECTIONS_ROWS_ROUTE_V1, { body: readsCatalog ? {
            status: 'present', revision: 1, content: sealProviderConnectionsContentV1({ mode: 'e2ee', catalog,
                material: predecessorOnly ? accountMaterial : { type: 'contentRoot', contentRoot },
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At }),
            }),
        } : { status: 'absent' } });
        const releaseCollectionMint = concurrentCollection ? createDeferred<void>() : undefined;
        let mints = 0;
        homes.answer(serverId, `${path}/execution-authorization`, { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            mints++;
            return {
                ...(mints === 1 && releaseCollectionMint ? { respondAfter: releaseCollectionMint.promise } : {}),
                body: { v: 1, token: 'describe-proof', installationRecipient: installationRecipientAnswerFixture(installation, installationId), binding: { ...root, requestId: envelope.requestId, machineId, installationId,
                    ...(restricted ? { restrictedTarget: true } : {}),
                    custodianAccountId: custodian.accountId, accountEncryptionMode: 'e2ee', admittedMachineRole: 'use',
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                    ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}),
                } },
            };
        } });
        const result = DaemonProviderConnectionsDescribeResponseV1Schema.parse({
            status: 'success', connections: [], available: [], discoveryCandidates: [], diagnostics: [],
            diagnosticsTruncated: false, availableTruncated: false,
        });
        let receivedAuthorization: unknown;
        let openedInput: unknown;
        let requesterPolicy: unknown;
        const openedRequests: Array<Readonly<{ input: unknown; requesterPolicy: unknown }>> = [];
        let effects = 0;
        const receiver = mountedAsk ? createActionExecutor(createActionExecutorBoundaryFixture({
            providerActionExecute: createProviderActionExecuteV1({ assertCurrent() {},
                rpc: async () => { effects++; return result; },
                setDefault: async () => ({ status: 'unchanged' }),
            }),
        })) : undefined;
        homes.answer(serverId, path, { select: async body => {
            const { envelope, executionAuthorization } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            if (!executionAuthorization) throw new Error('Expected the Home-admitted Describe');
            const requestBinding = executionAuthorization.binding;
            const encryptionBinding = projectExternalActionEncryptionBindingV2(requestBinding);
            const recipient = { authorization: executionAuthorization, machineId, installationId, serverIdentityId: root.serverIdentityId,
                installationXWing: installationXWingFixture(installation.secretKey) };
            const opened = openManagedControllerActionCodecV1({ ...recipient, includeInvocation: true });
            const material = opened?.material ?? openExternalActionInvocationTransportKeyV1(recipient);
            receivedAuthorization = executionAuthorization;
            requesterPolicy = opened?.invocation?.requesterPolicy;
            const request = ExternalActionRequestEnvelopeV2Schema.parse(envelope);
            expect(isExternalActionInvocationTransportFrameV2(request.payload.c)).toBe(true);
            expect(openExternalActionRequestV2({ envelope: request, binding: encryptionBinding, material: accountMaterial,
                projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1 })).toBeNull();
            const otherInstallation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(98));
            expect(openManagedControllerActionCodecV1({ ...recipient, installationXWing: installationXWingFixture(otherInstallation.secretKey) })).toBeNull();
            if (!material) throw new Error('Expected installed recipient transport');
            openedInput = openExternalActionRequestV2({ envelope: request, binding: encryptionBinding, material,
                projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1 })?.input;
            openedRequests.push({ input: openedInput, requesterPolicy });
            const invocation = opened?.invocation;
            if (receiver && !invocation?.requesterPolicy) throw new Error('Expected the requester\'s sealed Describe policy');
            const execution = receiver && invocation ? await receiver.execute(root.actionId, openedInput, {
                surface: invocation.surface, authority: invocation.authority, actionCaller: invocation.caller,
                runtimeAccountId: requestBinding.accountId, actionRequestId: requestBinding.requestId,
                serverId, serverIdentityId: requestBinding.serverIdentityId, externalActionTarget: requestBinding.target,
                externalActionExecutionAuthorization: executionAuthorization,
                externalRequesterPolicy: invocation.requesterPolicy, presentUserConfirmation: invocation.presentUserConfirmation,
            }) : { ok: true as const, result };
            return { body: prepareExternalActionResponseV2({ request, binding: encryptionBinding, executedMachineId: machineId,
                material, randomBytes: getRandomBytes, execution }).response };
        } });

        if (releaseCollectionMint) {
            const { describeProviderConnections } = await import('@/providers/actions/client');
            const scope = { serverId, accountId: captured.accountId };
            const rail = describeProviderConnections({ machineId, ...scope });
            void rail.catch(() => {});
            try {
                await waitForHomeGovernance(() => expect(mints).toBe(1));
                const firstDetail = describeProviderConnections({ ...input, ...scope });
                const secondDetail = describeProviderConnections({ ...input, ...scope });
                releaseCollectionMint.resolve();
                const [collection, first, second] = await Promise.allSettled([rail, firstDetail, secondDetail]);
                expect(first).toEqual({ status: 'fulfilled', value: result });
                expect(second).toEqual(first);
                // D1: the rotated Account's ordinary read goes through the one-request transport, never a re-link.
                expect(collection).toMatchObject({ status: 'fulfilled' });
                expect(mints).toBe(2);
                // One collection read and one shared detail Describe; the collection carries every saved row, the detail only its own.
                expect(homes.requestsFor(path)).toHaveLength(2);
                const details = openedRequests.filter(request => JSON.stringify(request.input) === JSON.stringify(input));
                expect(details).toHaveLength(1);
                expect(details[0]?.requesterPolicy).toMatchObject({ providerDescribe: {
                    connectionId: input.connectionId, rows: [{ connection: { displayName: 'Requester connection' } }],
                } });
                expect(JSON.stringify(details[0]?.requesterPolicy)).not.toContain('pc_other');
                const collectionRead = openedRequests.find(request => request !== details[0]);
                expect(collectionRead?.requesterPolicy).toMatchObject({ providerDescribe: {
                    rows: [{ connectionId: input.connectionId }, { connectionId: 'pc_other' }],
                } });
            } finally {
                releaseCollectionMint.resolve();
            }
            return;
        }

        if (mountedAsk) {
            const { Modal } = await import('@/modal');
            let prompts = 0;
            vi.mocked(Modal.show).mockImplementationOnce(config => {
                prompts++;
                expect(homes.requestsFor(path)).toHaveLength(0);
                const props = config.props as { onAnswer(confirmed: boolean): void };
                queueMicrotask(() => props.onAnswer(true));
                return 'saved-describe-confirmation';
            });
            const { describeProviderConnections } = await import('@/providers/actions/client');
            await expect(describeProviderConnections({ ...input, serverId, accountId: captured.accountId })).resolves.toEqual(result);
            expect(prompts).toBe(1);
            expect(homes.requestsFor(path)).toHaveLength(1);
            expect(effects).toBe(1);
            expect(requesterPolicy).toMatchObject({ approvalRequired: true, actionChoices: { settingsVersion: 7 } });
            expect(homes.artifacts(serverId).list()).toHaveLength(0);
            return;
        }

        const dispatched = await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee', binding: root, input,
            authority: 'present_user', invocation: supplied,
            machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian,
                ...(restricted ? { sessionStart: 'scoped' } : {}) },
        });
        const mintPath = `${path}/execution-authorization`;
        const sent = homes.requests.filter(request => request.path === mintPath
            || request.path === PROVIDER_CONNECTIONS_ROWS_ROUTE_V1 || request.path === path);
        if (restricted) {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable', effectAttempted: false,
                failureCause: { phase: 'execution_authorization', nativeErrorReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } });
            expect(sent.map(request => request.path)).toEqual([mintPath]);
            return;
        }
        if (rotated) expect(homes.requestsFor('/v2/account/settings')).toHaveLength(1);
        if (mismatchAtSettings) {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable' });
            expect(sent).toHaveLength(0);
            return;
        }
        if (differentKey) {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'installation_key_mismatch', effectAttempted: false });
            expect(homes.requestsFor(path)).toHaveLength(0);
            return;
        }
        if (mismatchAtCatalog) {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'account_storage_currentness_unavailable' });
            expect(sent.map(request => request.path)).toEqual([mintPath]);
            return;
        }
        expect(dispatched).toEqual({ ok: true, result });
        expect(sent.map(request => request.path)).toEqual(readsCatalog
            ? [mintPath, PROVIDER_CONNECTIONS_ROWS_ROUTE_V1, path] : [mintPath, path]);
        const reads = homes.requestsFor(PROVIDER_CONNECTIONS_ROWS_ROUTE_V1);
        if (readsCatalog) {
            expect(reads.map(({ method, serverId }) => ({ method, serverId }))).toEqual([{ method: 'GET', serverId }]);
            expect(reads[0]?.token === captured.credentials.token).toBe(true);
        }
        const received = ExternalActionExecutionAuthorizationV1Schema.parse(receivedAuthorization);
        expect(received.providerDescribeCodec).toBe(true);
        expect(received.invocationTransportKey).toBeUndefined();
        expect(openExternalActionRequesterAccountContextV1({ authorization: received, machineId, installationId,
            serverIdentityId: root.serverIdentityId, installationXWing: installationXWingFixture(installation.secretKey),
            purpose: { kind: 'external_action' },
        })).toBeNull();
        expect(openedInput).toEqual(input);
        expect(requesterPolicy).toMatchObject({ actionId: root.actionId, requestId: root.requestId, providerDescribe: {
            connectionId: 'pc_saved', rows: [{ connection: { id: 'pc_saved', displayName: 'Requester connection' } }],
        } });
        if (supplied) expect(requesterPolicy).toEqual(supplied.requesterPolicy);
        if (rotated) expect(requesterPolicy).toMatchObject({ approvalRequired: false, actionChoices: { settingsVersion: 17 } });
        expect(JSON.stringify(requesterPolicy)).not.toContain('pc_other');
    });

    it.each(['allowed', 'off'] as const)('uses the saved setting for an encrypted Review on another Account’s Machine (%s)', async saved => {
        const { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const secret = new Uint8Array(32).fill(71);
        const captured = await captureEncryptedActionHome(secret, 1);
        if (!captured) throw new Error('Expected captured encrypted Account');
        const machineId = 'machine-1';
        const installationId = 'guest-review-installation';
        const custodian = { accountId: 'custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
        const priorStorage = storage.getState();
        onTestFinished(() => storage.setState(priorStorage, true));
        storage.setState({ profileScope: captured.accountLifetime.scope });
        storage.getState().applyMachines([createMachineFixture({
            id: machineId, installationId, storageMode: 'e2ee',
            metadata: createMachineMetadataFixture({ installationPublicKey: encodeBase64(installation.publicKey, 'base64url') }),
        })]);
        const actionId = REVIEW_START_ACTION_ID_V1;
        const root = { ...binding, actionId, requestId: 'guest-encrypted-review' };
        const actionPath = `/v1/actions/${actionId}`;
        const authorizationPath = bindExternalActionExecutionAuthorizationHttpPathV1(actionId);
        const input = {
            target: { kind: 'detached' }, instructions: 'Review the repository.',
            reviewers: [{ kind: 'engine', engineId: 'codex' }],
        };
        const settingsVersion = 7;
        await homes.setActionPolicy(serverId, actionId, 'ui', 'allowed');
        homes.answer(serverId, '/v2/account/settings', { body: { version: settingsVersion, content: { t: 'encrypted',
            c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', randomBytes: getRandomBytes,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
                material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) },
                payload: { actionsSettingsV1: { v: 1, actions: { [actionId]: saved === 'off'
                    ? { disabledSurfaces: ['ui'] } : { approvalRequiredSurfaces: [] } } } },
            }) } } });
        homes.answer(serverId, authorizationPath, { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'home-review-proof',
                binding: { ...root, machineId, installationId, admittedMachineRole: 'manage',
                    accountEncryptionMode: 'e2ee', custodianAccountId: custodian.accountId,
                    restrictedReviewStartCodec: true, restrictedTarget: true,
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                    ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}) },
                installationRecipient: { ...installationRecipientAnswerFixture(installation, installationId), accessClass: 'full' },
            } };
        } });
        const result = { reviewId: 'accepted-review', status: 'started' };
        const received = vi.fn();
        homes.answer(serverId, actionPath, { select: body => {
            const { envelope, executionAuthorization } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            if (!executionAuthorization || envelope.v !== 2) throw new Error('Expected the Home-admitted encrypted Review');
            const encryptionBinding = projectExternalActionEncryptionBindingV2(executionAuthorization.binding);
            const opened = openManagedControllerActionCodecV1({
                authorization: executionAuthorization, machineId, installationId, serverIdentityId: root.serverIdentityId,
                installationXWing: installationXWingFixture(installation.secretKey), includeInvocation: true,
            });
            if (!opened?.restrictedReviewBirth) throw new Error('Expected the Review-specific key');
            received(opened.invocation?.requesterPolicy);
            expect(openExternalActionRequestV2({ envelope, binding: encryptionBinding, material: opened.material,
                projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1 })?.input).toEqual(input);
            return { body: prepareExternalActionResponseV2({ request: envelope, binding: encryptionBinding, executedMachineId: machineId,
                material: opened.material, randomBytes: getRandomBytes, execution: { ok: true, result } }).response };
        } });

        const dispatched = await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee',
            binding: root, input, authority: 'present_user',
            machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian },
        });

        if (saved === 'off') {
            expect.soft(dispatched).toMatchObject({ ok: false, errorCode: 'action_disabled', effectAttempted: false });
            expect(homes.requestsFor(authorizationPath)).toHaveLength(0);
            expect(homes.requestsFor(actionPath)).toHaveLength(0);
        } else {
            expect(dispatched).toEqual({ ok: true, result });
            expect(received).toHaveBeenCalledExactlyOnceWith({
                actionId, requestId: root.requestId, approvalRequired: false,
            });
        }
        expect(homes.requestsFor('/v2/account/settings')).toHaveLength(1);
    });

    it.each([
        { name: 'a Review start', request: 'start', owner: 'custodian', asks: true },
        { name: 'a new round', request: 'round', owner: 'custodian', asks: true },
        { name: 'a Review start on the person’s own Machine', request: 'start', owner: 'owner', asks: false },
        { name: 'other Run work', request: 'delegate', owner: 'custodian', asks: false },
        { name: 'a Run on their default account', request: 'default', owner: 'custodian', asks: true },
        { name: 'a Run on an account they chose', request: 'chosen', owner: 'custodian', asks: true },
        { name: 'a Run of their own Agent', request: 'own Agent', owner: 'custodian', asks: true },
        { name: 'a Run of their own Agent on a Machine that is Restricted for them', request: 'own Agent', owner: 'custodian', accessClass: 'restricted', asks: false },
        { name: 'a Run of their own Agent by a background program', request: 'own Agent', owner: 'custodian', authority: 'account_automation', asks: false },
        { name: 'a Run on their default account on the person’s own Machine', request: 'default', owner: 'owner', asks: false },
        { name: 'a Run on their default account on a Machine that is Restricted for them', request: 'default', owner: 'custodian', accessClass: 'restricted', asks: false },
        { name: 'a Run on their default account by a background program', request: 'default', owner: 'custodian', authority: 'account_automation', asks: false },
        { name: 'a Review start on a Machine that is Restricted for them', request: 'start', owner: 'custodian', accessClass: 'restricted', asks: false },
        { name: 'a new round while the Home doesn’t say what the Machine may do', request: 'round', owner: 'custodian', accessClass: undefined, asks: false },
        { name: 'a Review start by a background program', request: 'start', owner: 'custodian', authority: 'account_automation', asks: false },
    ] as const)('takes a Session’s Run of an encrypted guest over the road that can carry its key or account ($name)', async scenario => {
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const { sealOwnResourceDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
        const { createUiExecutionRunActionDeps } = await import('@/sync/ops/actions/executionRunActionDeps');
        const secret = new Uint8Array(32).fill(72);
        const captured = await captureEncryptedActionHome(secret, 1);
        if (!captured) throw new Error('Expected captured encrypted Account');
        const machineId = 'machine-1';
        // Another person's Machine runs their Sessions without their sign-in, as for everybody with the new encryption.
        const access = { custodian: { accountId: scenario.owner, displayName: 'Machine owner' }, role: 'use' as const,
            resourceMode: 'plain' as const, accessState: 'ready' as const, ...(scenario.owner === 'custodian' ? { sessionStart: 'scoped' as const } : {}) };
        const accessClass = 'accessClass' in scenario ? scenario.accessClass : 'full';
        const priorStorage = storage.getState();
        onTestFinished(() => storage.setState(priorStorage, true));
        storage.setState({ profileScope: captured.accountLifetime.scope });
        storage.getState().applyMachines([{ ...createMachineFixture({ id: machineId, installationId: 'installation-1' }), access, accessClass }]);
        const row = { ...createPlainMachineRowFixture({ id: machineId, accountId: scenario.owner }), ...(accessClass ? { accessClass } : {}),
            installationId: 'installation-1', installationPublicKey: encodeBase64(nacl.sign.keyPair().publicKey, 'base64'), access };
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, id => id === machineId ? row : null).json(),
        }) });
        homes.answer(serverId, `/v1/machines/${machineId}`, { body: { machine: row } });
        // This person has no Project on that computer.
        homes.answer(serverId, `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', coverage: 'complete', rows: [] } });
        homes.answer(serverId, `${PROJECT_TRUST_ROUTE_V1}/list`, { body: { rows: [] } });
        const dataKey = new Uint8Array(32).fill(75);
        const openDiscussion = vi.spyOn(captured, 'openArtifactForCarriedAsk').mockResolvedValue({ dataKey,
            dataEncryptionKey: encodeBase64(sealOwnResourceDataKeyEnvelopeV1({ purpose: 'artifact', dataKey,
                contentRoot: deriveAccountContentRootV2(secret), randomBytes: getRandomBytes })) } as never);
        const actionId = scenario.request === 'round' ? 'review.new_round' : 'execution.run.start';
        const asked = vi.fn();
        homes.answer(serverId, bindExternalActionExecutionAuthorizationHttpPathV1(actionId), { select: body => {
            const mint = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            asked({ names: JSON.stringify(mint).includes('the-guests-discussion') });
            return { status: 409, body: { error: 'target_unavailable' } };
        } });
        const deps = createUiExecutionRunActionDeps(captured.accountLifetime.scope, captured);
        const options = { serverId, surface: 'ui' as const, authority: 'authority' in scenario ? scenario.authority : 'present_user' as const, exactMachineId: machineId,
            actionCaller: { kind: 'host' as const } };
        const result = scenario.request === 'round'
            ? await deps.executionRunAction('session-1', { runId: 'run-1', actionId: 'review.new_round',
                input: { continuedReviewId: 'the-guests-discussion' } }, options)
            : await deps.executionRunStart('session-1', { intent: scenario.request === 'start' ? 'review' : 'delegate', instructions: 'Check this',
                backendTarget: scenario.request === 'own Agent' ? { kind: 'configuredAcpBackend', backendId: 'mine' } : { kind: 'builtInAgent', agentId: 'codex' },
                permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
                ...(scenario.request === 'default' ? { childSelection: 'agentDefault' } : scenario.request === 'chosen' ? { connectedServices: { v: 2, bindingsByServiceId: {
                    'happier.agent.codex/openai-codex': { source: 'connected', selection: 'profile', profileId: 'work' } } } } : scenario.request === 'delegate' || scenario.request === 'own Agent' ? {}
                    : { intentInput: { reviewRound: { reviewId: 'the-guests-discussion', roundOrdinal: 1 } } }),
            } as Parameters<typeof deps.executionRunStart>[1], options);

        expect(result).toMatchObject({ ok: false });
        // The sealed request never shows the Home which Discussion it is.
        expect(asked.mock.calls, JSON.stringify(result)).toEqual(scenario.asks ? [[{ names: false }]] : []);
        expect(openDiscussion).not.toHaveBeenCalled();
    });

    it.each([
        { name: 'a Review start', request: 'start' },
        { name: 'a detached Review with a secret Preset', request: 'detached' },
        { name: 'a new round', request: 'round' },
        { name: 'a Review start whose key copy was not made for Reviews', request: 'start', keyPurpose: 'artifact', refused: 'review_record_unavailable' },
        { name: 'a Review start the Home signed without an installation', request: 'start', sealed: false, refused: 'admission_unavailable' },
        { name: 'a Review start sealed to another installation', request: 'start', installation: 'another-installation', refused: 'admission_unavailable' },
        { name: 'a Review start whose Discussion this device cannot open', request: 'start', discussion: null, refused: 'review_record_unavailable' },
        { name: 'a Review start for which the Home serves a Document', request: 'start', header: { kind: 'document.v1', title: 'Private notes' }, refused: 'review_record_unavailable' },
        { name: 'a Review start whose key copy isn’t this Account’s own', request: 'start', sealedByOther: true, refused: 'review_record_unavailable' },
        { name: 'a new round for which the Home serves another Review', request: 'round', header: { kind: 'review.v1', v: 1, reviewId: 'another-discussion', title: 'Review' }, refused: 'review_record_unavailable' },
    ] as const)('sends another person’s Machine one Discussion key, only sealed to it ($name)', async scenario => {
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const { deriveAccountXWingSeedV1 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const { sealEncryptedDataKeyEnvelopeV1, sealOwnResourceDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
        const secret = new Uint8Array(32).fill(72);
        const captured = await captureEncryptedActionHome(secret, 1);
        if (!captured) throw new Error('Expected captured encrypted Account');
        const machineId = 'machine-1';
        const installationId = 'guest-review-installation';
        const custodian = { accountId: 'custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(24));
        const discussionId = 'the-guests-discussion';
        const discussionKey = new Uint8Array(32).fill(75);
        const contentRoot = deriveAccountContentRootV2(secret);
        const dataEncryptionKey = encodeBase64('sealedByOther' in scenario
            ? sealEncryptedDataKeyEnvelopeV1({ suite: 'other', purpose: 'review', dataKey: discussionKey, kem: installationXWingFixture(installation.secretKey).kem, randomBytes: getRandomBytes,
                recipientPublicKey: (await createXWingDraft11Recipient(deriveAccountXWingSeedV1(contentRoot))).publicKey })
            : sealOwnResourceDataKeyEnvelopeV1({ purpose: scenario.keyPurpose ?? 'review', contentRoot, dataKey: discussionKey, randomBytes: getRandomBytes }));
        const opened = 'discussion' in scenario ? scenario.discussion : { dataKey: discussionKey, dataEncryptionKey,
            artifact: { rawHeader: 'header' in scenario ? scenario.header : { kind: 'review.v1', v: 1, reviewId: discussionId, title: 'Review' } } };
        const openDiscussion = vi.spyOn(captured, 'openArtifactForCarriedAsk').mockResolvedValue(opened as never);
        const actionId = scenario.request === 'round' ? 'review.new_round' : 'execution.run.start';
        const detached = scenario.request === 'detached';
        const detachedProfile = 'detached-preset';
        const detachedValue = 'fixture-detached-token';
        if (detached) {
            const { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
            const { sealProfileTransferContentV1 } = await import('@happier-dev/protocol/profiles/profileTransferV1');
            const sealing = { mode: 'e2ee' as const, randomBytes: getRandomBytes,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
                material: { type: 'contentRoot' as const, contentRoot } };
            const profile = ProfileRecordV1Schema.parse({ v: 1, id: detachedProfile, enabled: true, promptStack: [], secretBindings: {},
                definition: { kind: 'inline', profile: { v: SESSION_PRESET_BODY_VERSION, id: detachedProfile, name: 'Detached',
                    createdAt: 1, updatedAt: 2, preferredAgentTargetKey: 'agent:happier.agent.codex/codex',
                    extraEnvironmentVariables: [{ name: 'DETACHED_TOKEN', value: detachedValue, isSecret: true }],
                } } });
            homes.answer(serverId, `POST ${PROFILE_RECORD_READ_ROUTE_V1}`, { body: {
                row: { status: 'present', revision: 1, content: { t: 'encrypted', c: sealAccountScopedBlobCiphertext({
                    ...sealing, kind: 'account_profile_record', payload: profile,
                }) } },
                transferControl: { status: 'present', revision: 1, content: sealProfileTransferContentV1({ ...sealing,
                    record: { v: 1, phase: 'active', sourceSettingsVersion: 4, migratedLogicalRevision: 4, inventory: [] } }) },
            } });
        }
        const input = scenario.request === 'round' ? { sessionId: 'session-1', runId: 'run-1' }
            : { ...(detached ? { launchProfileId: detachedProfile } : { sessionId: 'session-1' }), intent: 'review', instructions: 'Check this',
                connectedServices: { v: 2, bindingsByServiceId: {} },
                backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
                intentInput: { reviewRound: { reviewId: discussionId, roundOrdinal: 1 } } };
        // This person has no Project on that computer.
        homes.answer(serverId, `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', coverage: 'complete', rows: [] } });
        homes.answer(serverId, `${PROJECT_TRUST_ROUTE_V1}/list`, { body: { rows: [] } });
        const root = { ...binding, actionId, requestId: 'guest-encrypted-review' };
        const sealed = 'sealed' in scenario ? scenario.sealed : true;
        homes.answer(serverId, bindExternalActionExecutionAuthorizationHttpPathV1(actionId), { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'home-review-proof',
                installationRecipient: installationRecipientAnswerFixture(installation, installationId), binding: { ...root, machineId, installationId, admittedMachineRole: 'use', accountEncryptionMode: 'e2ee',
                    custodianAccountId: custodian.accountId, ...(sealed ? { fullRequesterStart: true } : {}),
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                    ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}) },
                ...(sealed ? { installationRecipient: { ...installationRecipientAnswerFixture(installation, installationId), accessClass: 'full',
                    ...('installation' in scenario ? { installationId: scenario.installation } : {}) } } : {}),
            } };
        } });
        const received = vi.fn();
        homes.answer(serverId, `/v1/actions/${actionId}`, { select: body => {
            received(ExternalActionExecutionAuthorizationRequestV1Schema.parse(body).executionAuthorization);
            return { body: {} };
        } });

        const dispatched = await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee',
            binding: root, input, authority: 'present_user', ...(scenario.request === 'round' ? { reviewDiscussionId: discussionId } : {}),
            machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian },
        });

        if ('refused' in scenario) {
            expect(dispatched).toMatchObject({ ok: false, errorCode: scenario.refused });
            expect(received).not.toHaveBeenCalled();
            return;
        }
        expect(received, JSON.stringify(dispatched)).toHaveBeenCalledOnce();
        expect(openDiscussion).toHaveBeenCalledWith(discussionId, undefined);
        const address = { authorization: received.mock.calls[0]![0], machineId, installationId, serverIdentityId: root.serverIdentityId,
            installationXWing: installationXWingFixture(installation.secretKey), purpose: { kind: 'external_action' as const }, includeInvocation: true as const };
        const box = openExternalActionRequesterAccountContextV1(address);
        expect(box?.reviewRunKey).toEqual({ discussionId, reviewDataKey: encodeBase64(discussionKey), dataEncryptionKey });
        if (detached) {
            const environments = box?.runSignIns?.startEnvironments;
            const carriedStart = Array.isArray(environments) ? environments[0] : undefined;
            expect(carriedStart?.selection.profileId).toBe(detachedProfile);
            expect(carriedStart?.values.DETACHED_TOKEN === detachedValue).toBe(true);
            expect(JSON.stringify(carriedStart?.launchProfile).includes(detachedValue)).toBe(false);
            expect(JSON.stringify(received.mock.calls[0]![0]).includes(detachedValue)).toBe(false);
        }
        const carried = JSON.stringify(box);
        expect([secret, contentRoot].some(key => carried.includes(encodeBase64(key)) || carried.includes(encodeBase64(key, 'base64url')))).toBe(false);
    });

    it.each(['signed encrypted', 'predecessor Account with a saved Session step and named model',
        'predecessor Account with a saved Session step and named model after a content key change',
        'predecessor Account with a background step', 'encrypted replay', 'encrypted replay with new input', 'encrypted replay with a participant Preset', 'encrypted Review replay', 'encrypted replay with a replacement engine', 'unreadable encrypted replay',
        'replay away from the computer that ran it', 'signed plain', 'other installation key',
        'Workflow with a chosen Preset', 'Workflow with a typed secret Preset', 'Workflow with an own saved secret Preset',
        'Workflow with an own saved secret only', 'Workflow with a deleted secret Preset',
        'Workflow with a borrowed secret Preset', 'Review child with a chosen Preset', 'Workflow with a forbidden Preset',
        'Review child offered a different record'] as const)(
        'gives an encrypted Workflow on another person’s Machine the keys for its start (%s)', async variant => {
        const { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const { openEncryptedDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
        const secret = new Uint8Array(32).fill(71);
        const predecessor = variant.startsWith('predecessor Account');
        const namedModel = variant.startsWith('predecessor Account with a saved Session step');
        const contentKeyChanged = variant === 'predecessor Account with a saved Session step and named model after a content key change';
        const captured = await captureEncryptedActionHome(secret, predecessor ? null : 1);
        if (!captured) throw new Error('Expected captured encrypted Account');
        if (predecessor) {
            homes.answer(serverId, '/v1/account/encryption/currentness', { body: {
                ...createAccountEncryptionCurrentnessFixtureForCredentials(captured.credentials),
                accountScopedWriteV2At: null, pqEnrollmentAvailable: true,
            } });
        }
        // Reading the person's defaults looks at the Home in use. The connection owner, not run here, would let go of it.
        onTestFinished(async () => {
            const { publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
            publishAppliedActiveServerSnapshot({ serverId: '', serverUrl: '', generation: 0 }, false);
        });
        const machineId = 'machine-1';
        const installationId = 'guest-workflow-installation';
        const custodian = { accountId: 'custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
        const actionId = WORKFLOW_RUN_START_ACTION_ID_V1;
        const root = { ...binding, actionId, requestId: 'guest-encrypted-workflow' };
        const savedWorkflowId = '5b0c0f7e-8f43-4a53-9f5f-0b2a7a4b8c11';
        const providerConnectionId = 'pc_guest';
        const savedStep = namedModel ? { kind: 'step', id: 'guest-work', document: { text: 'Go' }, execution: {
            agentTarget: { kind: 'agent', identity: { pluginId: ownCodex.service.pluginId, localId: 'codex' } },
            modelSelection: { v: 2, updatedAt: 1, ref: { source: 'account_provider_connection',
                agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId, modelId: 'guest-model' } },
        } } : { kind: 'action', id: 'list', actionId: 'session.list', input: {} };
        const savedWorkflow = { artifactId: savedWorkflowId, revision: { headerVersion: 2, bodyVersion: 3 }, header: { kind: 'workflow-definition.v1' },
            body: JSON.stringify({ kind: 'workflow-definition.v1', definition: { version: 1, defaults: {}, inputs: [], blocks: [savedStep] } }),
            access: 'owner' as const };
        const savedArtifact = { ...savedWorkflow, storageMode: 'e2ee' as const };
        vi.spyOn(captured.workflowArtifacts, 'read').mockImplementation(async id => id === savedWorkflowId ? savedArtifact : null);
        if (namedModel) {
            const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
                connections: [{ v: 1, id: providerConnectionId, source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' },
                    role: 'named', displayName: 'Guest connection', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 }],
                machineGrants: [{ v: 1, connectionId: providerConnectionId, machineId,
                    connectionSecurityFingerprint: 'connection', endpointSetFingerprint: 'endpoints', confirmedAt: 1 }],
            });
            homes.answer(serverId, PROVIDER_CONNECTIONS_ROWS_ROUTE_V1, { body: { status: 'present', revision: 1,
                content: sealProviderConnectionsContentV1({ mode: 'e2ee', catalog, material: { type: 'legacy', secret },
                    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }) }),
            } });
        }
        const sourceRunId = 'ada793c2-d4ee-4ee9-8938-d4619c526ee0';
        const sourceKey = getRandomBytes(32);
        const otherComputer = variant === 'replay away from the computer that ran it';
        const sourceMachineId = otherComputer ? 'machine-source' : machineId;
        const replayWithNewInput = variant === 'encrypted replay with new input';
        const replayWithParticipant = variant === 'encrypted replay with a participant Preset';
        const replayWithReplacement = variant === 'encrypted replay with a replacement engine';
        const reviewReplay = variant === 'encrypted Review replay' || replayWithReplacement;
        const replay = variant === 'encrypted replay' || replayWithParticipant || replayWithNewInput
            || reviewReplay || variant === 'unreadable encrypted replay' || otherComputer;
        const presetId = 'guest-review-preset';
        const typedSecret = variant === 'Workflow with a typed secret Preset' ? 'typed-start-fixture' : undefined;
        const standalone = variant === 'Workflow with an own saved secret only';
        const deleted = variant === 'Workflow with a deleted secret Preset';
        const borrowed = variant === 'Workflow with a borrowed secret Preset';
        const reviewWithReceipt = variant === 'Review child with a chosen Preset';
        const usesSaved = standalone || deleted || borrowed || reviewWithReceipt || variant === 'Workflow with an own saved secret Preset';
        const savedRef = formatSharedSavedSecretRefV1('preset-launch-secret');
        const savedValue = 'fixture-saved-start-token';
        const reviewId = 'guest-review-discussion';
        const reviewChild = variant.startsWith('Review child');
        const reviewDataKey = new Uint8Array(32).fill(76);
        const { sealOwnResourceDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
        const reviewDataEncryptionKey = encodeBase64(sealOwnResourceDataKeyEnvelopeV1({
            purpose: 'review', contentRoot: deriveAccountContentRootV2(secret), dataKey: reviewDataKey, randomBytes: getRandomBytes,
        }));
        const readReview = vi.spyOn(captured, 'openArtifactForCarriedAsk');
        if (reviewChild || reviewReplay) readReview.mockImplementation(async id => ({
            dataKey: reviewDataKey, dataEncryptionKey: reviewDataEncryptionKey,
            artifact: { rawHeader: { kind: 'review.v1', v: 1, title: 'Review',
                reviewId: variant === 'Review child offered a different record' ? 'different-review' : id } },
        }) as never);
        const chosenAgent = { pluginId: ownCodex.service.pluginId, localId: 'codex' };
        const purpose = { consumer: chosenAgent, purpose: 'model_upstream_api_key' };
        let authored: { definition: unknown; inputs?: Record<string, JsonValue> } | undefined;
        if (variant.endsWith('Preset') || reviewChild || replay) {
            const { sealProfileRecordContentV1 } = await import('@happier-dev/protocol/profiles/profileRecordV1');
            const { sealProfileTransferContentV1 } = await import('@happier-dev/protocol/profiles/profileTransferV1');
            const { buildReviewStepsWorkflowV1 } = await import('@happier-dev/protocol/workflows/builtins/reviewAndConverge');
            const { ReviewStartInputSchema } = await import('@happier-dev/protocol/reviews/reviewStart');
            const profile = ProfileRecordV1Schema.parse({ v: 1, id: presetId, enabled: true, promptStack: [],
                secretBindings: usesSaved ? { START_TOKEN: savedRef } : {},
                definition: { kind: 'inline', profile: { v: SESSION_PRESET_BODY_VERSION, id: presetId, name: 'Guest reviewer',
                    ...(usesSaved ? { envVarRequirements: [{ name: 'START_TOKEN', kind: 'secret', required: true }] } : {}),
                    createdAt: 1, updatedAt: 2, preferredAgentTargetKey: 'agent:happier.agent.codex/codex',
                    ...(typedSecret ? { extraEnvironmentVariables: [{ name: 'START_TOKEN', value: typedSecret, isSecret: true }] } : {}),
                    ...(replayWithReplacement ? {} : { connectedAccounts: [{ purpose, choice: { account: 'personal', target: { kind: 'account',
                        account: { service: ownCodex.service, accountId: replay ? 'newly-selected-account' : 'own-account' } } } }] }),
                } } });
            const sealing = { mode: 'e2ee' as const, randomBytes: getRandomBytes,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
                material: { type: 'contentRoot' as const, contentRoot: deriveAccountContentRootV2(secret) } };
            homes.answer(serverId, `POST ${PROFILE_RECORD_READ_ROUTE_V1}`, variant === 'Workflow with a forbidden Preset'
                ? { status: 403, body: { error: 'forbidden' } }
                : { body: {
                row: { status: 'present', revision: 4, content: typedSecret ? { t: 'encrypted', c: sealAccountScopedBlobCiphertext({
                    ...sealing, kind: 'account_profile_record', payload: profile,
                }) } : sealProfileRecordContentV1({ ...sealing, record: profile }) },
                transferControl: { status: 'present', revision: 1, content: sealProfileTransferContentV1({ ...sealing,
                    record: { v: 1, phase: 'active', sourceSettingsVersion: 4, migratedLogicalRevision: 4, inventory: [] } }) },
            } });
            if (!replay) authored = reviewChild
                ? buildReviewStepsWorkflowV1(ReviewStartInputSchema.parse({ scope: 'repository', instructions: 'Review it.',
                    reviewers: [{ kind: 'agent', choice: { kind: 'preset', presetId, presetName: 'Guest reviewer' },
                        placement: { executionTarget: { serverId: root.serverIdentityId, machineId }, directory: { kind: 'path', path: '/repo' } } }],
                }), { reviewId, roundOrdinal: 1 })
                : { definition: { version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'step', id: 'guest-work',
                    document: { text: 'Go' }, execution: { profileId: presetId } }] } };
        }
        if (standalone) authored = { definition: { version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'step', id: 'guest-work',
            document: { text: 'Go' }, execution: { agentTarget: { kind: 'agent', identity: chosenAgent },
                secretReferenceOverlay: { v: 1, bindings: { START_TOKEN: { ref: savedRef, revision: 2 } } } } }] } };
        if (variant === 'predecessor Account with a background step') {
            authored = { definition: { version: 1, inputs: [], defaults: {},
                roles: [{ roleId: 'helper', name: 'Helper', instructions: [], runsAs: { kind: 'background_run', intent: 'task' } }],
                blocks: [{ kind: 'step', id: 'guest-work', document: { text: 'Go' }, execution: { roleId: 'helper' } }],
            } };
        }
        const originalInput = { runId: '3dd1f1f0-6d5a-4f0c-9d62-0f3f7a1c2b3d',
            ...(replayWithNewInput ? { inputs: { params: { sessionId: 'own-here' } } } : {}), source: { kind: 'inline',
            ...(replay ? { replay: { runId: sourceRunId, ...(reviewReplay ? { intent: 'another_round' } : {}),
                ...(replayWithReplacement ? { reviewers: { 'step-1-reviewer-2': { kind: 'engine', engineId: 'claude',
                    connectedServices: ownCodex.selection } } } : {}),
            } } : {}), definition: {
            version: 1, defaults: {}, inputs: [], blocks: [{ kind: 'workflow', id: 'child', workflowRef: savedWorkflowId },
                { kind: 'step', id: 'ask', document: { text: 'Go' }, input: [], execution: { agentTarget: { kind: 'agent', identity: { pluginId: ownCodex.service.pluginId, localId: 'codex' } }, connectedServices: ownCodex.selection } },
                { kind: 'step', id: 'review', document: { text: 'Review it' }, input: [], execution: { roleId: 'reviewer' } },
                ...['mine', 'borrowed', 'gone'].map(definitionId => ({ kind: 'step', id: `own-${definitionId}`, document: { text: 'Go' }, input: [],
                    execution: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.custom-acp', localId: 'custom-acp' }, definitionId } } })),
                ...['pool', 'deleted'].map(groupId => ({ kind: 'step', id: groupId, document: { text: 'Go' }, input: [], execution: { connectedServices: ownCodexPool(groupId) } })),
                ...['own-here', 'own-elsewhere', 'shared-by-carol'].map(sessionId => ({ kind: 'action', id: sessionId, actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1,
                    input: { sessionId: { kind: 'literal', value: sessionId }, message: { kind: 'literal', value: 'Go' } } }))],
        } } };
        const input = namedModel ? { runId: originalInput.runId, source: { kind: 'saved', definitionId: savedWorkflowId, revision: savedWorkflow.revision } }
            : authored ? { runId: originalInput.runId, source: { kind: 'inline', definition: authored.definition },
            ...(authored.inputs ? { inputs: authored.inputs } : {}) } : originalInput;
        // Four Sessions on the Home. This person owns three of them; Carol owns the fourth and shared it.
        const sessionKeys = new Map(['own-here', 'own-elsewhere', 'shared-by-carol', 'own-not-named'].map(id => [id, getRandomBytes(32)] as const));
        const { sealEncryptedDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
        const { createSessionOwnerMetadataV1, sealSessionOwnerMetadataEnvelopeV1 } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1');
        const { projectSessionAccessCapabilitiesV1 } = await import('@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1');
        const servedSession = async (id: string) => {
            const dataKey = sessionKeys.get(id)!;
            const owner = createSessionOwnerMetadataV1({ metadata: { path: '/repo', host: 'fixture', machineId: id === 'own-elsewhere' ? 'own-laptop' : machineId } });
            if (!owner.ok) throw new Error('Expected owner metadata');
            const { ownerMetadata: _plain, ...row } = createPlainSessionCurrentProjectionRecordFixture({ id });
            return { ...row, encryptionMode: 'e2ee', metadataLayoutVersion: 1, agentState: null,
                metadata: await createSessionDataKeyCipher(dataKey).seal({ v: 1, summary: { text: id, updatedAt: 1 } }),
                dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'session',
                    contentRoot: deriveAccountContentRootV2(secret), dataKey, randomBytes: getRandomBytes })),
                ...(id === 'shared-by-carol' ? { share: { accessLevel: 'edit', canApprovePermissions: false },
                    effectiveAccess: { v: 1, level: 'edit', sources: [{ kind: 'direct', shareId: 'carols-share' }],
                        capabilities: projectSessionAccessCapabilitiesV1({ owner: false, grants: [{ accessLevel: 'edit', canApprovePermissions: false }] }) } } : { ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({
                    material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) },
                    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
                    ownerMetadata: { ...owner.ownerMetadata, sessionId: id }, randomBytes: getRandomBytes }) }) };
        };
        const workflowStoragePath = 'POST /v3/automations/runs/workflow-storage';
        let sourceSnapshot: unknown;
        if (replay) {
            const { LaunchProfileV2Schema } = await import('@happier-dev/protocol/profiles/v2/schema');
            const preset = LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: presetId, name: 'Guest reviewer', createdAt: 1, updatedAt: 2 });
            const { materializeWorkflowAcceptedSnapshotV1 } = await import('@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1');
            const { sealWorkflowAcceptedSnapshotStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1 } =
                await import('@happier-dev/protocol/workflows/workflowStoredContentV1');
            const { buildReviewStepsWorkflowV1 } = await import('@happier-dev/protocol/workflows/builtins/reviewAndConverge');
            const { ReviewStartInputSchema } = await import('@happier-dev/protocol/reviews/reviewStart');
            const { ActionIdSchema } = await import('@happier-dev/protocol/actions/actionIds');
            const { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } = await import('@happier-dev/protocol/actions/actionCatalog');
            const reviewSource = reviewReplay ? buildReviewStepsWorkflowV1(ReviewStartInputSchema.parse({
                scope: 'repository', instructions: 'Review it.',
                reviewers: [
                    { kind: 'agent', choice: { kind: 'preset', presetId, presetName: 'Guest reviewer' },
                        placement: { executionTarget: { serverId: root.serverIdentityId, machineId }, directory: { kind: 'path', path: '/repo' } } },
                    { kind: 'engine', engineId: 'codex', connectedServices: ownCodex.selection },
                ],
            }), { reviewId: 'previous-review-discussion', roundOrdinal: 1 }) : undefined;
            const accepted = await materializeWorkflowAcceptedSnapshotV1({
                definition: reviewSource?.definition ?? { version: 1, defaults: {}, inputs: [{ name: 'params', valueType: 'json', required: true },
                    ...(replayWithParticipant ? [{ name: 'reviewer', valueType: 'json', required: true,
                        inputType: { hostType: 'agentParticipant' } }] : [])],
                    blocks: [{ kind: 'step', id: 'accepted-reviewer', document: { text: 'Review the comparison' },
                        execution: replayWithParticipant ? { participant: { kind: 'input', name: 'reviewer' } } : {
                            agentTarget: { kind: 'agent', identity: chosenAgent }, connectedServices: ownCodex.selection, profileId: presetId,
                        } }] },
                context: { source: { kind: 'inline' }, inputs: reviewSource?.inputs ?? { params: { sessionId: 'own-not-named' },
                    ...(replayWithParticipant ? { reviewer: { kind: 'model', launch: {
                        executionTarget: { serverId: root.serverIdentityId, machineId: sourceMachineId },
                        directory: { kind: 'path', path: '/repo' }, agentTarget: { kind: 'agent', identity: chosenAgent },
                        connectedServices: ownCodex.selection, profileId: presetId,
                    } } } : {}) },
                    machineId: sourceMachineId, executionTarget: { kind: 'session' },
                    workspaceTarget: { project: { machineId: sourceMachineId, directory: '/repo', checkoutRootPath: '/repo' } },
                    origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } },
                effects: { resolveTargetAvailability: async () => true, readLaunchProfile: async id => id === presetId ? preset : null,
                    readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
                    readDefaultSessionAgentTarget: async () => ({ kind: 'agent', identity: chosenAgent }),
                },
                admission: { kind: 'user' },
            });
            if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
            const contentRoot = deriveAccountContentRootV2(secret);
            const dataEncryptionKey = encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'workflow-run',
                contentRoot, dataKey: sourceKey, randomBytes: getRandomBytes }));
            const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
                mode: 'e2ee', runDataKey: sourceKey, randomBytes: getRandomBytes, acceptedSnapshot: accepted.snapshot,
                binding: { v: 1, purpose: 'accepted_snapshot', accountId: captured.accountId,
                    runId: variant === 'unreadable encrypted replay' ? input.runId : sourceRunId },
            }));
            const { createWorkflowRunSummaryFixture } = await import('@/dev/testkit/fixtures/workflowRunFixtures');
            const run = createWorkflowRunSummaryFixture({ id: sourceRunId, ownerAccountId: captured.accountId, machineId: sourceMachineId });
            sourceSnapshot = { run, acceptedEnvelope, checkpointEnvelope: null, resultEnvelope: null, keyCensus: {
                runId: sourceRunId, ownerAccountId: captured.accountId, visibleTeamId: null, encryptionMode: 'e2ee', access: 'owner',
                ownerAccountCurrentness: { mode: 'e2ee', version: 1,
                    contentKeyFingerprint: createAccountEncryptionCurrentnessFixtureForCredentials(captured.credentials).contentKeyFingerprint },
                dataEncryptionKey, callerDataEncryptionKey: dataEncryptionKey, recipients: [],
            } };
            homes.answer(serverId, workflowStoragePath, { body: sourceSnapshot });
        }
        const askedSessions = vi.fn();
        const servedSessions = new Map(await Promise.all([...sessionKeys.keys()].map(async id => [id, await servedSession(id)] as const)));
        homes.answer(serverId, 'POST /v2/sessions/read-batch', { select: body => {
            const { sessionIds } = body as { sessionIds: string[] };
            askedSessions([...sessionIds].sort());
            return { body: { results: sessionIds.map(sessionId => ({ sessionId, detail: { status: 200, body: { session: servedSessions.get(sessionId) } } })) } };
        } });
        await installOwnCodexAccount(captured);
        await answerChangedReviewer(secret);
        homes.answer(serverId, `POST ${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', rows: [], coverage: 'complete' } });
        homes.answer(serverId, 'GET /v4/connect/qualified/group', { select: ownCodexPoolAnswer });
        const ownAgents = await answerOwnAgents({ material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) },
            randomBytes: getRandomBytes, writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }) }, custodian.accountId);
        let savedSecretVersion = { value: savedValue, revision: 2 };
        if (usesSaved) homes.answer(serverId, 'GET /v1/account/saved-secrets/resources/materials', { select: () => ({ body: { resources: deleted ? [] : [{
            resourceId: 'preset-launch-secret', encryptionMode: 'plain', recipientEnvelope: null,
            storedContent: { t: 'plain', v: { v: 1, name: 'Start', kind: 'token', value: savedSecretVersion.value } },
            entry: { ref: savedRef, source: 'shared_resource', relationship: borrowed ? 'recipient' : 'owner',
                ownerAccountId: borrowed ? 'other-account' : captured.accountId, name: 'Start', kind: 'token',
                revision: savedSecretVersion.revision, materialStatus: 'ready',
                capabilities: { use: true, rename: !borrowed, rotate: !borrowed, manageAccess: !borrowed, delete: !borrowed } },
        }] } }) });
        // This person has not saved a default account for any Agent yet.
        homes.answer(serverId, 'GET /v1/account/entity-rows/connected-accounts/purposes', { body: { status: 'absent' } });
        homes.answer(serverId, 'POST /v1/account/entity-rows/connected-accounts/purposes', { body: { status: 'updated', revision: 1, cursor: 1 } });
        // Two of this person's rules: one about starting Sessions, one about something else.
        const { sealAutomationTriggerDefinitionStoredEnvelopeV1 } = await import('@happier-dev/protocol/automations/automationTriggerDefinitionStoredContent');
        const { AUTOMATION_ACTION_INDEX_HTTP_PATH_V1 } = await import('@happier-dev/protocol/automations/automationActionTriggerV1');
        const { AutomationTriggerIdSchema } = await import('@happier-dev/protocol/automations/automationTriggerIdentity');
        const rule = (triggerId: string, ruleActionId: string) => ({ kind: 'action' as const, phase: 'before' as const, mode: 'notify' as const,
            actionIds: [ruleActionId], filter: { v: 1 as const, all: [{ op: 'eq' as const, field: '/machineId', value: `private ${triggerId}` }] } });
        const ruleRow = (triggerId: string, ruleActionId: string) => ({ automationId: 'own-rules', triggerId, triggerRevision: 4,
            workflowId: 'rule-workflow', workflowRevision: 1, ownerAccountId: captured.accountId, actionIds: [ruleActionId], phase: 'before', mode: 'notify',
            ownDefinitionEnvelope: sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'e2ee', randomBytes: getRandomBytes,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
                material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) },
                binding: { v: 1, automationId: 'own-rules', triggerId: AutomationTriggerIdSchema.parse(triggerId), triggerRevision: 4, triggerKind: 'action' }, definition: rule(triggerId, ruleActionId) }) });
        homes.answer(serverId, AUTOMATION_ACTION_INDEX_HTTP_PATH_V1, { body: { v: 1, rows: [
            ruleRow('before-session', 'session.spawn_new'), ruleRow('before-archive', 'session.archive')] } });
        const requesterDisclosure = { custodianAccountId: custodian.accountId, effectiveAccessClass: 'full' as const };
        const actionPath = `/v1/actions/${actionId}`;
        const authorizationPath = bindExternalActionExecutionAuthorizationHttpPathV1(actionId);
        await homes.setActionPolicy(serverId, actionId, 'ui', 'allowed');
        homes.answer(serverId, '/v2/account/settings', { body: { version: 7, content: { t: 'encrypted',
            c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', randomBytes: getRandomBytes,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: predecessor ? null : 1 }),
                material: predecessor ? { type: 'legacy', secret } : { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) },
                payload: { workDepthLimit: 3, actionsSettingsV1: { v: 1, actions: { [actionId]: { approvalRequiredSurfaces: [] } } } },
            }) } } });
        homes.answer(serverId, authorizationPath, { select: body => {
            const { envelope, workflowRequesterConfirmation } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            if (contentKeyChanged) {
                const newCredentials = { token: captured.credentials.token, secret: encodeBase64(new Uint8Array(32).fill(73), 'base64url') };
                homes.answer(serverId, '/v1/account/encryption/currentness', { body: {
                    ...createAccountEncryptionCurrentnessFixtureForCredentials(newCredentials), version: 2, accountScopedWriteV2At: null,
                } });
            }
            return { body: { v: 1, token: 'home-workflow-proof',
                installationRecipient: installationRecipientAnswerFixture(installation, installationId), binding: { ...root, machineId, installationId, admittedMachineRole: 'use',
                    accountEncryptionMode: variant === 'signed plain' ? 'plain' : 'e2ee', custodianAccountId: custodian.accountId,
                    fullRequesterStart: true, workflowRequesterConfirmation,
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                    ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}) },
                ...(variant === 'signed plain' ? {} : { installationRecipient: { ...installationRecipientAnswerFixture(installation, installationId), accessClass: 'full',
                    ...(variant === 'other installation key' ? { installationId: 'another-installation' } : {}) } }),
            } };
        } });
        const received = vi.fn();
        homes.answer(serverId, actionPath, { select: body => {
            received(ExternalActionExecutionAuthorizationRequestV1Schema.parse(body).executionAuthorization);
            return { body: {} };
        } });

        const dispatched = await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee',
            binding: root, input, authority: 'present_user', workflowRequesterDisclosure: requesterDisclosure,
            ...(reviewChild || reviewReplay ? { reviewDiscussionId: reviewId } : {}),
            machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian },
        });

        if (contentKeyChanged) {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 're_link_required' });
            expect(received).not.toHaveBeenCalled();
            return;
        }
        if (variant === 'unreadable encrypted replay') {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'content_unavailable' });
            expect(received).not.toHaveBeenCalled();
            return;
        }
        if (variant === 'Review child offered a different record') {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'review_record_unavailable', effectAttempted: false });
            expect(received).not.toHaveBeenCalled();
            return;
        }
        if (variant === 'Workflow with a forbidden Preset') {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'profile_launch_unavailable', effectAttempted: false,
                details: { profileId: presetId, reason: 'forbidden' } });
            expect(received).not.toHaveBeenCalled();
            return;
        }
        if (deleted || borrowed) {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'saved_secret_unavailable', effectAttempted: false,
                details: { name: 'START_TOKEN', reason: deleted ? 'unavailable' : 'not_shareable' } });
            expect(received).not.toHaveBeenCalled();
            expect(JSON.stringify(dispatched).includes(savedValue)).toBe(false);
            return;
        }
        if (variant !== 'signed encrypted' && !replay && !authored && !namedModel) {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'admission_unavailable' });
            expect(received).not.toHaveBeenCalled();
            return;
        }
        expect(received, JSON.stringify(dispatched)).toHaveBeenCalledOnce();
        const authorization = received.mock.calls[0]![0];
        const address = { authorization, machineId, installationId, serverIdentityId: root.serverIdentityId,
            installationXWing: installationXWingFixture(installation.secretKey), purpose: { kind: 'external_action' as const }, includeInvocation: true as const };
        const opened = openExternalActionRequesterAccountContextV1(address);
        if (!opened?.workflowRunBirth) throw new Error('Expected the Run key');
        if (predecessor) {
            const root = deriveAccountContentRootV2(secret);
            const carried = JSON.stringify(opened);
            expect([secret, root].some(key =>
                carried.includes(encodeBase64(key)) || carried.includes(encodeBase64(key, 'base64url')))).toBe(false);
            expect(opened.workflowRunBirth.launchFacts).toMatchObject({ workDepthLimit: 3 });
            if (namedModel) {
                expect(opened.workflowRunSources).toEqual([savedWorkflow]);
                expect(opened.workflowRunBirth.signIns?.providers).toMatchObject([
                    { connectionId: providerConnectionId, content: { catalog: { connections: [{ id: providerConnectionId }] } } },
                ]);
            }
            return;
        }
        if (reviewReplay) {
            expect(opened.workflowRunBirth.reviewKey).toMatchObject({ discussionId: reviewId, reviewDataKey: encodeBase64(reviewDataKey) });
            expect(readReview.mock.calls.map(([id]) => id)).toEqual([reviewId]);
            expect(opened.workflowRunBirth.launchProfiles).toBeUndefined();
            expect(opened.workflowRunBirth.signIns?.accounts).toEqual(replayWithReplacement
                ? [expect.objectContaining({ account: { service: ownCodex.service, accountId: 'own-account' } })] : undefined);
            expect(opened.workflowReplaySourceKey).toEqual({ runId: sourceRunId, runDataKey: encodeBase64(sourceKey) });
            return;
        }
        if (authored) {
            const { materializeWorkflowAcceptedSnapshotV1 } = await import('@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1');
            const { ActionIdSchema } = await import('@happier-dev/protocol/actions/actionIds');
            const { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } = await import('@happier-dev/protocol/actions/actionCatalog');
            const { readWorkflowRunLaunchProfileV1 } = await import('@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1');
            const { openWorkflowStartEnvironmentsV1, selectWorkflowStepSignInGrantsV1 } = await import('@happier-dev/protocol/workflows/workflowRunSignInsV1');
            const birth = opened.workflowRunBirth;
            const startSecret = typedSecret ?? (usesSaved ? savedValue : undefined);
            const sealedContent = birth.signIns?.startEnvironments;
            const scope = { homeId: root.serverIdentityId, accountId: root.accountId, runId: input.runId, installationId };
            const recipientXWingSeed = installationXWingSeedFixture(installation.publicKey);
            const environments = typeof sealedContent === 'string'
                ? await openWorkflowStartEnvironmentsV1({ sealedContent, scope, recipientXWingSeed }) : undefined;
            if (startSecret) {
                expect(environments?.[0]?.values.START_TOKEN === startSecret).toBe(true);
                expect(JSON.stringify(birth).includes(startSecret)).toBe(false);
                expect(JSON.stringify(birth.launchProfiles ?? []).includes(startSecret)).toBe(false);
                expect(JSON.stringify(authorization).includes(startSecret)).toBe(false);
            }
            if (standalone) {
                expect(birth.launchProfiles).toBeUndefined();
                expect(environments?.[0]?.selection.secretReferenceOverlay?.bindings.START_TOKEN).toEqual({ ref: savedRef, revision: 2 });
                return;
            }
            expect(birth).toMatchObject(reviewChild ? { reviewKey: { discussionId: reviewId,
                reviewDataKey: encodeBase64(reviewDataKey), dataEncryptionKey: reviewDataEncryptionKey } } : {});
            if (reviewChild) {
                const { openRunStartChoicesReceiptV1 } = await import('@happier-dev/protocol/execution/runs/runStartChoicesReceiptV1');
                const receipt = birth.startChoicesReceipt;
                if (!receipt) throw new Error('Review start did not carry its start choices receipt');
                const receiptScope = { serverIdentityId: root.serverIdentityId, accountId: captured.accountId, installationId, runId: input.runId };
                const contentRoot = deriveAccountContentRootV2(secret);
                expect(openRunStartChoicesReceiptV1(contentRoot, receiptScope, receipt)).toEqual(expect.arrayContaining([
                    expect.objectContaining({ selector: { profileId: presetId } }),
                    expect.objectContaining({ reviewId }),
                ]));
                expect(openRunStartChoicesReceiptV1(contentRoot, { ...receiptScope, accountId: custodian.accountId }, receipt)).toBeNull();
                expect(openRunStartChoicesReceiptV1(contentRoot, { ...receiptScope, runId: sourceRunId }, receipt)).toBeNull();
                expect(openRunStartChoicesReceiptV1(contentRoot, { ...receiptScope, installationId: 'other-installation' }, receipt)).toBeNull();
                expect(openRunStartChoicesReceiptV1(contentRoot, { ...receiptScope, serverIdentityId: 'other-home' }, receipt)).toBeNull();
            } else expect(birth).not.toHaveProperty('reviewKey');
            expect(birth.launchProfiles?.map(({ id }) => id)).toEqual([presetId]);
            const carried = JSON.stringify(opened);
            expect([secret, deriveAccountContentRootV2(secret)].some(key =>
                carried.includes(encodeBase64(key)) || carried.includes(encodeBase64(key, 'base64url')))).toBe(false);
            const accepted = await materializeWorkflowAcceptedSnapshotV1({
                definition: authored.definition, admission: { kind: 'user' },
                context: { source: { kind: 'inline' }, inputs: authored.inputs ?? {},
                    machineId, executionTarget: { kind: 'session' }, origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } },
                    workspaceTarget: { project: { machineId, directory: '/repo', checkoutRootPath: '/repo' } } },
                effects: { resolveTargetAvailability: async () => true,
                    readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
                    readLaunchProfile: async id => readWorkflowRunLaunchProfileV1(birth, id),
                    readSetupConnectedServiceFacts: async () => ({ purposes: [{ purpose, service: ownCodex.service, target: null, teamResource: null }] }) },
            });
            expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true, snapshot: { materializedLeaves: expect.arrayContaining([
                expect.objectContaining({ blockId: variant === 'Review child with a chosen Preset' ? 'step-1-reviewer-1' : 'guest-work',
                    selection: expect.objectContaining({ agentTarget: { kind: 'agent', identity: chosenAgent },
                        connectedServices: ownCodex.selection }) }),
            ]) } });
            expect(selectWorkflowStepSignInGrantsV1(birth.signIns, ownCodex.selection)).toMatchObject({
                ok: true, selected: [{ credential: { service: ownCodex.service, accountId: 'own-account' } }],
            });
            if (reviewWithReceipt) {
                const { createWorkflowRunSummaryFixture } = await import('@/dev/testkit/fixtures/workflowRunFixtures');
                const { sealWorkflowAcceptedSnapshotStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1 } =
                    await import('@happier-dev/protocol/workflows/workflowStoredContentV1');
                if (!accepted.ok || !('origin' in accepted.snapshot) || !birth.startChoicesReceipt) throw new Error('Review start was not accepted');
                const runId = input.runId;
                const currentness = createAccountEncryptionCurrentnessFixtureForCredentials(captured.credentials);
                const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
                    mode: 'e2ee', runDataKey: decodeBase64(birth.runDataKey, 'base64'), randomBytes: getRandomBytes,
                    acceptedSnapshot: { ...accepted.snapshot, startChoicesReceipt: birth.startChoicesReceipt },
                    binding: { v: 1, purpose: 'accepted_snapshot', accountId: captured.accountId, runId },
                }));
                homes.answer(serverId, workflowStoragePath, { body: {
                    run: createWorkflowRunSummaryFixture({ id: runId, ownerAccountId: captured.accountId, machineId }),
                    acceptedEnvelope, checkpointEnvelope: null, resultEnvelope: null, keyCensus: {
                        runId, ownerAccountId: captured.accountId, visibleTeamId: null, encryptionMode: 'e2ee', access: 'owner',
                        ownerAccountCurrentness: { mode: 'e2ee', version: 1, contentKeyFingerprint: currentness.contentKeyFingerprint },
                        dataEncryptionKey: birth.dataEncryptionKey, callerDataEncryptionKey: birth.dataEncryptionKey, recipients: [],
                    },
                } });
                savedSecretVersion = { value: 'fixture-rotated-token', revision: 3 };
                const nextRunId = 'ada793c2-d4ee-4ee9-8938-d4619c526ee0';
                await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee', binding: root,
                    input: { runId: nextRunId, source: { kind: 'inline', definition: { blocks: ['replay'] },
                        replay: { runId, intent: 'another_round' } } },
                    authority: 'present_user', reviewDiscussionId: reviewId, workflowRequesterDisclosure: requesterDisclosure,
                    machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian },
                });
                expect(received).toHaveBeenCalledTimes(2);
                const nextBirth = openExternalActionRequesterAccountContextV1({ ...address,
                    authorization: received.mock.calls[1]![0] })?.workflowRunBirth;
                const nextEnvironment = nextBirth?.signIns?.startEnvironments;
                const nextEnvironments = typeof nextEnvironment === 'string' ? await openWorkflowStartEnvironmentsV1({
                    sealedContent: nextEnvironment, scope: { ...scope, runId: nextRunId }, recipientXWingSeed,
                }) : undefined;
                expect(nextEnvironments?.length).toBe(1);
                expect(nextEnvironments?.[0]?.values.START_TOKEN === savedSecretVersion.value).toBe(true);
            }
            return;
        }
        expect(opened.credentials.token === createOtherComputerSignInTokenForTests(captured.accountId, machineId)).toBe(true);
        expect(opened.credentials.accountXWingPublicKey).toBeDefined();
        const contentRoot = deriveAccountContentRootV2(secret);
        const { runDataKey, dataEncryptionKey } = opened.workflowRunBirth;
        if (otherComputer) {
            const { createWorkflowAccountRunActionOwner } = await import('@happier-dev/protocol/actions/executor/workflowRunActions');
            const { WorkflowRunStartRequestV1Schema } = await import('@happier-dev/protocol/workflows/actionsV1');
            const { admitHeldWorkflowRunEncryptionV1 } = await import('@happier-dev/protocol/workflows/workflowRunDataKeyV1');
            const encryption = admitHeldWorkflowRunEncryptionV1({ kind: 'retry', witness: { mode: 'e2ee', version: 1,
                contentKeyFingerprint: createAccountEncryptionCurrentnessFixtureForCredentials(captured.credentials).contentKeyFingerprint } },
            { runId: input.runId, birth: opened.workflowRunBirth,
                ...(opened.workflowReplaySourceKey ? { replaySourceKey: opened.workflowReplaySourceKey } : {}) });
            if (encryption.kind !== 'available') throw new Error('Expected the held Run');
            const owner = createWorkflowAccountRunActionOwner({
                resolveAccountId: async () => captured.accountId,
                resolveEncryption: async () => encryption,
                storage: { execute: async operation => {
                    if (operation.operation === 'get' && operation.runId === sourceRunId) return sourceSnapshot;
                    throw new Error('Unexpected Run storage operation');
                } },
                definitions: { get: async () => { throw new Error('Unexpected definition read'); } },
                normalizeAbsolutePath: path => path,
                randomBytes: getRandomBytes,
            });
            await expect(owner.execute({ actionId, input: WorkflowRunStartRequestV1Schema.parse(input),
                context: { surface: 'cli', authority: 'present_user', callerPermissionMode: 'default',
                    externalActionTarget: { kind: 'machine', machineId } } })).rejects.toMatchObject({ code: 'waiting_for_keys' });
            expect(opened.workflowReplaySourceKey === undefined).toBe(true);
        } else if (replay) {
            expect(opened.workflowRunBirth.launchProfiles).toBeUndefined();
            expect(opened).toMatchObject({ workflowReplaySourceKey: { runId: sourceRunId, runDataKey: encodeBase64(sourceKey) } });
            expect(JSON.stringify(authorization).includes(encodeBase64(sourceKey))).toBe(false);
        } else {
            expect(opened).not.toHaveProperty('workflowReplaySourceKey');
        }
        expect(homes.requestsFor('/v3/automations/runs/workflow-storage')).toHaveLength(replay ? 1 : 0);
        expect(encodeBase64(openEncryptedDataKeyEnvelopeV1({ purpose: 'workflow-run', contentRoot,
            envelope: decodeBase64(dataEncryptionKey, 'base64') })!) === runDataKey).toBe(true);
        // That computer opens neither the person's Settings nor their saved Workflow, so the start brings both.
        expect(opened.workflowRunBirth.launchFacts).toMatchObject({ workDepthLimit: 3 });
        if (variant === 'signed encrypted') {
            expect(opened.workflowRunBirth.launchFacts).not.toHaveProperty('skillsIncomplete');
            expect(opened.workflowRunBirth.launchFacts).not.toHaveProperty('promptsIncomplete');
        }
        expect(opened.workflowRunSources ?? []).toEqual(replay ? [] : [savedWorkflow]);
        expect(opened.workflowRunBirth.roles).toEqual({ changes: { status: 'ready', overrides: { reviewer: changedReviewer } },
            own: { status: 'ready', entries: [] }, leftOut: [] });
        const accounts = [{ account: { service: ownCodex.service, accountId: 'own-account' },
            content: { kind: 'connectedService', authenticationModeId: 'oauth', credentialRevision: ownCodex.revision,
                payload: { v: 1, values: { accessToken: 'own-access', expiresAtMs: ownCodex.expiry } } } }];
        expect(opened.workflowRunBirth.signIns).toEqual(replay ? undefined : {
            defaultsByAgentTargetKey: {}, accounts, ownAgents, pools: [{ service: ownCodex.service, groupId: 'pool', accountId: 'own-account' }],
        });
        // That computer checks the person's rule before each step's Session, so only that rule's condition goes along.
        expect(opened.workflowRunBirth.sessionStartRules).toEqual([{ automationId: 'own-rules', triggerId: 'before-session', triggerRevision: 4,
            trigger: rule('before-session', 'session.spawn_new') }]);
        expect(JSON.stringify(opened)).not.toContain('private before-archive');
        // Only the Session this person owns on that same computer brings its key, and the Home never sees that key.
        const namedSessionId = replay && !replayWithNewInput ? 'own-not-named' : 'own-here';
        if (otherComputer) {
            expect(askedSessions).not.toHaveBeenCalled();
            expect(opened.workflowRunBirth.namedSessions).toBeUndefined();
        } else {
            // A replay uses the accepted Workflow with the new input if the person supplied one.
            expect(askedSessions).toHaveBeenCalledExactlyOnceWith(replay
                ? [namedSessionId] : ['own-elsewhere', 'own-here', 'shared-by-carol']);
            expect(opened.workflowRunBirth).toMatchObject({ namedSessions: [{ sessionId: namedSessionId,
                dataKey: encodeBase64(sessionKeys.get(namedSessionId)!) }] });
        }
        for (const [id, key] of sessionKeys) {
            expect(JSON.stringify(opened).includes(encodeBase64(key)), id).toBe(!otherComputer && id === namedSessionId);
            expect(JSON.stringify(authorization).includes(encodeBase64(key)), id).toBe(false);
        }
        // It can ask this person under a key only their own devices derive again: the value of this Run alone.
        const { questionKey } = opened.workflowRunBirth;
        const { deriveWorkflowRunQuestionKeyV1 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        expect(questionKey === encodeBase64(deriveWorkflowRunQuestionKeyV1(contentRoot, { homeId: root.serverIdentityId, runId: input.runId }))).toBe(true);
        // One read for the start itself; creating the missing list of defaults needs no Settings.
        expect(homes.requestsFor('/v2/account/settings')).toHaveLength(1);
        const carried = JSON.stringify(opened);
        // Whoever may read the Run finds the value in nothing the Home was given.
        expect(JSON.stringify(received.mock.calls).includes(questionKey!)).toBe(false);
        expect([secret, contentRoot].some(key => carried.includes(encodeBase64(key)) || carried.includes(encodeBase64(key, 'base64url')))).toBe(false);
    });

    it('starts a Run with an older Account key and a secret Preset', async () => {
        const { admitAccountWritePolicy, deriveAccountMachineKeyFromRecoverySecret, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const { sealProfileTransferContentV1 } = await import('@happier-dev/protocol/profiles/profileTransferV1');
        const secret = new Uint8Array(32).fill(70);
        const machineKey = deriveAccountMachineKeyFromRecoverySecret(secret);
        const captured = await captureEncryptedActionHome(secret, null, undefined, machineKey);
        homes.answer(serverId, '/v1/account/encryption/currentness', { body: {
            ...createAccountEncryptionCurrentnessFixtureForCredentials(captured.credentials),
            accountScopedWriteV2At: null, pqEnrollmentAvailable: true,
        } });
        const sealing = { mode: 'e2ee' as const, randomBytes: getRandomBytes,
            writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
            material: { type: 'dataKey' as const, machineKey } };
        const profileId = 'guest-preset';
        const value = 'fixture-start-token';
        const profile = ProfileRecordV1Schema.parse({ v: 1, id: profileId, enabled: true, promptStack: [], secretBindings: {},
            definition: { kind: 'inline', profile: { v: SESSION_PRESET_BODY_VERSION, id: profileId, name: 'Guest Preset',
                createdAt: 1, updatedAt: 2, preferredAgentTargetKey: 'agent:happier.agent.codex/codex',
                extraEnvironmentVariables: [{ name: 'API_KEY', value, isSecret: true }],
            } },
        });
        homes.answer(serverId, 'GET /v2/account/settings', { body: { version: 7, content: {
            t: 'encrypted', c: sealAccountScopedBlobCiphertext({ ...sealing, kind: 'account_settings', payload: {} }),
        } } });
        homes.answer(serverId, `POST ${PROFILE_RECORD_READ_ROUTE_V1}`, { body: {
            row: { status: 'present', revision: 1, content: { t: 'encrypted', c: sealAccountScopedBlobCiphertext({
                ...sealing, kind: 'account_profile_record', payload: profile,
            }) } },
            transferControl: { status: 'present', revision: 1, content: sealProfileTransferContentV1({ ...sealing,
                record: { v: 1, phase: 'active', sourceSettingsVersion: 4, migratedLogicalRevision: 4, inventory: [] } }) },
        } });
        homes.answer(serverId, `POST ${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', rows: [], coverage: 'complete' } });
        homes.answer(serverId, `${PROJECT_TRUST_ROUTE_V1}/list`, { body: { rows: [] } });
        const machineId = 'machine-1';
        const installationId = 'guest-run-installation';
        const custodian = { accountId: 'custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(22));
        const actionId = EXECUTION_RUN_START_ACTION_ID_V1;
        const root = { ...binding, actionId, requestId: 'guest-older-key-run' };
        homes.answer(serverId, bindExternalActionExecutionAuthorizationHttpPathV1(actionId), { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'home-run-proof', binding: { ...root, machineId, installationId, admittedMachineRole: 'use',
                accountEncryptionMode: 'e2ee', custodianAccountId: custodian.accountId, fullRequesterStart: true,
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}) },
            installationRecipient: { ...installationRecipientAnswerFixture(installation, installationId), accessClass: 'full' } } };
        } });
        const received = vi.fn();
        homes.answer(serverId, `/v1/actions/${actionId}`, { select: body => {
            received(ExternalActionExecutionAuthorizationRequestV1Schema.parse(body).executionAuthorization);
            return { body: {} };
        } });
        const dispatched = await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee',
            binding: root, authority: 'present_user',
            input: { machineId, launchProfileId: profileId, intent: 'agent', instructions: 'Check this',
                connectedServices: { v: 2, bindingsByServiceId: {} },
                backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, permissionMode: 'read_only',
                retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response' },
            machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian },
        });

        expect(received, JSON.stringify(dispatched)).toHaveBeenCalledOnce();
        const opened = openExternalActionRequesterAccountContextV1({ authorization: received.mock.calls[0]![0], machineId, installationId,
            serverIdentityId: root.serverIdentityId, installationXWing: installationXWingFixture(installation.secretKey),
            purpose: { kind: 'external_action' }, includeInvocation: true });
        const environments = opened?.runSignIns?.startEnvironments;
        const start = Array.isArray(environments) ? environments[0] : undefined;
        expect(start).toMatchObject({ selection: { profileId }, values: { API_KEY: value } });
        expect(start).not.toHaveProperty('receipt');
    });

    it.each(['readable selection', 'another installation', 'another Run', 'this Run'] as const)(
        'opens a Resume choice for this Run (%s)', async variant => {
        const { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const secret = new Uint8Array(32).fill(71);
        const captured = await captureEncryptedActionHome(secret, 1);
        await homes.setActionPolicy(serverId, EXECUTION_RUN_SEND_ACTION_ID_V1, 'ui', 'allowed');
        homes.answer(serverId, '/v2/account/settings', { body: { version: 7, content: { t: 'encrypted',
            c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', randomBytes: getRandomBytes,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
                material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) }, payload: {} }) } } });
        if (!captured) throw new Error('Expected captured encrypted Account');
        const machineId = 'machine-1';
        const installationId = 'guest-run-installation';
        const custodian = { accountId: 'custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
        const actionId = EXECUTION_RUN_SEND_ACTION_ID_V1;
        const root = { ...binding, actionId, requestId: 'guest-encrypted-resume' };
        const runId = 'guest-run';
        const ref = formatSharedSavedSecretRefV1('another-saved-secret');
        homes.answer(serverId, 'GET /v1/account/saved-secrets/resources/materials', { body: { resources: [{
            resourceId: 'another-saved-secret', encryptionMode: 'plain', recipientEnvelope: null,
            storedContent: { t: 'plain', v: { v: 1, name: 'Another Saved Secret', kind: 'token', value: 'another-value' } },
            entry: { ref, source: 'shared_resource', relationship: 'owner', ownerAccountId: captured.accountId,
                name: 'Another Saved Secret', kind: 'token', revision: 2, materialStatus: 'ready',
                capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } },
        }] } });
        homes.answer(serverId, `POST ${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', rows: [], coverage: 'complete' } });
        homes.answer(serverId, bindExternalActionExecutionAuthorizationHttpPathV1(actionId), { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'home-run-proof', binding: { ...root, machineId, installationId, admittedMachineRole: 'use',
                accountEncryptionMode: 'e2ee', custodianAccountId: custodian.accountId, fullRequesterStart: true,
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}) },
            installationRecipient: { ...installationRecipientAnswerFixture(installation, installationId), accessClass: 'full' } } };
        } });
        const received = vi.fn();
        homes.answer(serverId, `/v1/actions/${actionId}`, { select: body => {
            received(ExternalActionExecutionAuthorizationRequestV1Schema.parse(body).executionAuthorization);
            return { body: {} };
        } });

        const selector = { secretReferenceOverlay: { v: 1 as const, bindings: { API_KEY: { ref, revision: 1 } } } };
        const { sealRunStartChoicesReceiptV1 } = await import('@happier-dev/protocol/execution/runs/runStartChoicesReceiptV1');
        const receipt = sealRunStartChoicesReceiptV1(deriveAccountContentRootV2(secret), {
            ...root, installationId: variant === 'another installation' ? 'other-installation' : installationId,
            runId: variant === 'another Run' ? 'other-run' : runId,
        }, [{ selector, sources: { API_KEY: ref } }], getRandomBytes);
        const machineAnswer = variant === 'readable selection' ? { runResumeSelection: selector } : { runResumeReceipt: receipt };
        const dispatched = await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee',
            binding: root, input: { machineId, runId, message: 'Continue', delivery: 'prompt', resume: true }, authority: 'present_user',
            machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian },
            ...machineAnswer,
        });

        expect(received, JSON.stringify(dispatched)).toHaveBeenCalledOnce();
        const opened = openExternalActionRequesterAccountContextV1({ authorization: received.mock.calls[0]![0], machineId, installationId,
            serverIdentityId: root.serverIdentityId, installationXWing: installationXWingFixture(installation.secretKey),
            purpose: { kind: 'external_action' }, includeInvocation: true });
        expect(opened).not.toBeNull();
        if (variant === 'this Run') {
            expect(opened?.runSignIns?.startEnvironments).toEqual([{ selection: selector, receipt, values: { API_KEY: 'another-value' } }]);
        } else {
            expect(opened?.runSignIns?.startEnvironments).toBeUndefined();
            expect(homes.requestsFor('/v1/account/saved-secrets/resources/materials')).toHaveLength(0);
        }
    });

    it.each(['named account', 'saved default', 'named Pool', 'deleted Pool', 'own Agent', "own Agent with somebody else's secret", "own Agent with that computer owner's secret"] as const)(
        'lends an encrypted background Run on another person’s Machine only the account it uses (%s)', async variant => {
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const { sealConnectedAccountCatalogContentV1 } = await import('@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1');
        const { getBundledAgentDeclaration } = await import('@/agents/catalog/catalog');
        const secret = new Uint8Array(32).fill(71);
        const contentRoot = deriveAccountContentRootV2(secret);
        const sealing = { material: { type: 'contentRoot' as const, contentRoot }, randomBytes: getRandomBytes,
            writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }) };
        const captured = await captureEncryptedActionHome(secret, 1);
        if (!captured) throw new Error('Expected captured encrypted Account');
        onTestFinished(async () => {
            const { publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
            publishAppliedActiveServerSnapshot({ serverId: '', serverUrl: '', generation: 0 }, false);
        });
        // The account's own settings go with it; a secret one stays home like the refresh token.
        const settings = variant === 'named account' ? { values: { region: 'global' } } : undefined;
        await installOwnCodexAccount(captured, 'e2ee', settings && { ...settings, secretValues: { clientSecret: 'own-client-secret' }, secretRefs: {} });
        const machineId = 'machine-1';
        const installationId = 'guest-run-installation';
        const custodian = { accountId: 'custodian' };
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
        const actionId = EXECUTION_RUN_START_ACTION_ID_V1;
        const root = { ...binding, actionId, requestId: 'guest-encrypted-run' };
        const account = { service: ownCodex.service, accountId: 'own-account' };
        const codex = getBundledAgentDeclaration('codex')!;
        homes.answer(serverId, 'GET /v1/account/entity-rows/connected-accounts/purposes', { body: { status: 'present', revision: 1,
            content: sealConnectedAccountCatalogContentV1({ mode: 'e2ee', ...sealing,
                record: { key: 'purposes', value: { v: 1, bindings: [{ target: { kind: 'account', account },
                    purpose: { consumer: codex.identity, purpose: codex.connectedAccounts![0]!.purpose } }] } } }) } });
        homes.answer(serverId, 'GET /v4/connect/qualified/group', { select: ownCodexPoolAnswer });
        const projectCipher = createProjectAccountRowCipherV1({ mode: 'e2ee', ...sealing });
        const [here, elsewhere] = [machineId, 'machine-own'].map(id => ({ id: `project-on-${id}`, serverId: binding.serverIdentityId, machineId: id, rootPath: '/project', createdAtMs: 1 }));
        homes.answer(serverId, `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', coverage: 'complete', rows: [here!, elsewhere!].map(value => {
            const key = { kind: 'workspace-ref' as const, serverId: binding.serverIdentityId, id: value.id };
            return { key, revision: 0, content: projectCipher.seal({ key, value }) };
        }) } });
        const consent = { project: { serverId: binding.serverIdentityId, projectId: here!.id }, reviewedEffectDigest: 'steps-they-agreed-to', approvedAtMs: 1 };
        homes.answer(serverId, `${PROJECT_TRUST_ROUTE_V1}/list`, { body: { rows: [{ project: consent.project, revision: 1, content: { t: 'encrypted',
            c: sealAccountScopedBlobCiphertext({ kind: PROJECT_TRUST_ACCOUNT_SCOPED_BLOB_KIND_V1, ...sealing, payload: consent }) } }] } });
        // Two Agents of this person; the Run names one. The other one's key belongs to somebody else.
        const ownAgent = variant.startsWith('own Agent');
        const ownersKey = variant === "own Agent with that computer owner's secret";
        const [mine, borrowed] = await answerOwnAgents(sealing, ownersKey ? custodian.accountId : undefined);
        const input = { machineId, intent: 'delegate', instructions: 'Go', permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded',
            ioMode: 'request_response', backendTarget: ownAgent ? { kind: 'configuredAcpBackend', backendId: variant === 'own Agent' ? 'mine' : 'borrowed' } : { kind: 'backend', backendId: 'codex' },
            ...(variant === 'saved default' || ownAgent ? {} : { connectedServices: variant === 'named account' ? ownCodex.selection : ownCodexPool(variant === 'named Pool' ? 'pool' : 'deleted') }) };
        await homes.setActionPolicy(serverId, actionId, 'ui', 'allowed');
        homes.answer(serverId, '/v2/account/settings', { body: { version: 7, content: { t: 'encrypted',
            c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', ...sealing, payload: {} }) } } });
        homes.answer(serverId, bindExternalActionExecutionAuthorizationHttpPathV1(actionId), { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'home-run-proof', binding: { ...root, machineId, installationId, admittedMachineRole: 'use',
                accountEncryptionMode: 'e2ee', custodianAccountId: custodian.accountId, fullRequesterStart: true,
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}) },
            installationRecipient: { ...installationRecipientAnswerFixture(installation, installationId), accessClass: 'full' } } };
        } });
        const received = vi.fn();
        homes.answer(serverId, `/v1/actions/${actionId}`, { select: body => {
            received(ExternalActionExecutionAuthorizationRequestV1Schema.parse(body).executionAuthorization);
            return { body: {} };
        } });

        const dispatched = await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee',
            binding: root, input, authority: 'present_user',
            machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian },
        });

        if (variant === "own Agent with somebody else's secret") {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'saved_secret_unavailable', details: { name: 'API_KEY', reason: 'not_shareable' } });
            expect(received).not.toHaveBeenCalled();
            return;
        }
        if (variant === 'deleted Pool') {
            expect(dispatched).toMatchObject({ ok: false, errorCode: 'connected_account_not_lendable' });
            expect(received).not.toHaveBeenCalled();
            return;
        }
        expect(received, JSON.stringify(dispatched)).toHaveBeenCalledOnce();
        const address = { authorization: received.mock.calls[0]![0], machineId, installationId, serverIdentityId: root.serverIdentityId,
            installationXWing: installationXWingFixture(installation.secretKey), purpose: { kind: 'external_action' as const }, includeInvocation: true as const };
        const opened = openExternalActionRequesterAccountContextV1(address);
        if (!opened) throw new Error('Expected the sign-in for that computer');
        expect(opened.credentials.token === createOtherComputerSignInTokenForTests(captured.accountId, machineId)).toBe(true);
        // The Agent this Run names goes with its key beside it, and nothing of the other one.
        expect(JSON.stringify(received.mock.calls)).not.toMatch(/mine-key|somebody-elses-key/u);
        expect(JSON.stringify(opened)).not.toMatch(ownersKey ? /mine-key|guest\/mine/u : /somebody-elses-key|guest\/borrowed/u);
        if (ownAgent) expect(opened.runSignIns).toEqual({ defaultsByAgentTargetKey: {}, accounts: [], ownAgents: [ownersKey ? borrowed : mine] });
        else expect(opened.runSignIns).toEqual({
            defaultsByAgentTargetKey: variant === 'saved default' ? { 'agent:happier.agent.codex/codex': ownCodex.selection } : {},
            ...(variant === 'named Pool' ? { pools: [{ service: account.service, groupId: 'pool', accountId: account.accountId }] } : {}),
            accounts: [{ account, content: { kind: 'connectedService', authenticationModeId: 'oauth', credentialRevision: ownCodex.revision,
                payload: { v: 1, values: { accessToken: 'own-access', expiresAtMs: ownCodex.expiry } }, ...(settings ? { configuration: { ...settings, secretValues: {} } } : {}) } }] });
        // The computer finds this person's Project of the folder with the setup steps they agreed to, and hears of no other computer's.
        expect(opened.invocation?.requesterPolicy?.projectRows).toEqual({ workspaceRefs: [here], setups: [{
            key: { kind: 'project-organization', serverId: binding.serverIdentityId, projectKey: here!.id }, value: { trustedSetup: 'steps-they-agreed-to' } }] });
        if (variant === 'saved default') {
            // A Service they start there also learns where they saved that it runs. Unread, the request says nothing about it.
            const { buildWorkspaceExecutionConfigRowIdV1, WORKSPACE_EXECUTION_CONFIG_ROUTE_V1 } = await import('@happier-dev/protocol/workspaces/workspaceExecutionConfigRowV1');
            const { sealWorkspaceExecutionConfigContentV1 } = await import('@happier-dev/protocol/workspaces/workspaceExecutionConfigClientV1');
            const { createDefaultWorkspaceExecutionSettingsV1 } = await import('@happier-dev/protocol/workspaces/projectWorkerPreferencesV1');
            const { readProjectRequestRowsOnDevice } = await import('@/sync/api/projects/projectRequestDevice');
            const saved = { ...createDefaultWorkspaceExecutionSettingsV1(), services: { web: { runsOn: { kind: 'primary' as const }, unavailable: 'fail' as const } } };
            const rowId = buildWorkspaceExecutionConfigRowIdV1({ serverId: here!.serverId, refId: here!.id });
            const start = () => readProjectRequestRowsOnDevice(captured, machineId, { actionId: 'localServices.launcher.start', input: {}, workspaceRefId: here!.id });
            homes.answer(serverId, `${WORKSPACE_EXECUTION_CONFIG_ROUTE_V1}/read`, { body: { status: 'present', revision: 1,
                content: sealWorkspaceExecutionConfigContentV1({ mode: 'e2ee', ...sealing, rowId, value: saved }) } });
            expect((await start()).setups?.map(({ value }) => value)).toEqual([{ trustedSetup: 'steps-they-agreed-to', executionSettings: { [here!.id]: saved } }]);
            homes.answer(serverId, `${WORKSPACE_EXECUTION_CONFIG_ROUTE_V1}/read`, { status: 503, body: { error: 'internal' } });
            expect((await start()).setups?.map(({ value }) => value)).toEqual([{ trustedSetup: 'steps-they-agreed-to' }]);
        }
        const carried = JSON.stringify(opened);
        expect(['own-refresh', 'own-client-secret', ...[secret, contentRoot].flatMap(key => [encodeBase64(key), encodeBase64(key, 'base64url')])]
            .some(value => carried.includes(value))).toBe(false);
    });

    it('authenticates the reply to a request sealed under the switched Home policy', async () => {
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const secret = new Uint8Array(32).fill(71);
        const captured = await captureEncryptedActionHome(secret, 1);
        const material = { type: 'contentRoot' as const, contentRoot: deriveAccountContentRootV2(secret) };
        const input = { machineId: 'machine-1', pluginId: 'example.plugin' };
        homes.answer(serverId, path, { select: body => {
            const request = ExternalActionRequestEnvelopeV2Schema.parse(body);
            expect(openExternalActionRequestV2({ projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1,
                envelope: request, binding, material })).toMatchObject({ input });
            return { body: prepareExternalActionResponseV2({ binding, request, material, randomBytes: getRandomBytes,
                executedMachineId: 'machine-1', execution: { ok: true, result: 'accepted' } }).response };
        } });
        await expect(executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee', binding, input }))
            .resolves.toEqual({ ok: true, result: 'accepted' });
        expect(homes.requestsFor(path)).toHaveLength(1);
    });
    it.each(['caller retirement', 'Account retirement', 'lost acknowledgement'] as const)(
        'settles a non-custodian Resume through Home HTTP after %s', async phase => {
            const caller = new AbortController();
            const signal = caller.signal;
            const captured = await captureLazyActionAccountContext(serverId, signal);
            const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
            const row = { ...createPlainMachineRowFixture({ id: 'machine-1', accountId: 'custodian' }),
                installationId: 'installation-1', installationPublicKey: encodeBase64(installation.publicKey), accessClass: 'full' as const,
                access: { custodian: { accountId: 'custodian', displayName: 'Owner' }, role: 'use', resourceMode: 'plain', accessState: 'ready' } };
            homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
                body: await createMachineReadBatchResponseFixture(body, id => id === row.id ? row : null).json(),
            }) });
            const actionId = 'session.open';
            const requestId = 'guest-resume';
            const actionPath = `/v1/actions/${actionId}`;
            homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
                const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                return { body: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'resume-proof', installationRecipient: installationRecipientAnswerFixture(installation, row.installationId), binding: {
                    ...binding, actionId, requestId, target: envelope.target, machineId: row.id,
                    installationId: row.installationId, custodianAccountId: 'custodian', accountEncryptionMode: 'plain',
                    admittedMachineRole: 'use', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                } }) };
            } });
            let release!: () => void;
            const held = new Promise<void>(resolve => { release = resolve; });
            let reached!: () => void;
            const entered = new Promise<void>(resolve => { reached = resolve; });
            const resumed = { status: 'opened', sessionId: 'retained-session' };
            homes.answer(serverId, actionPath, { select: body => {
                const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                expect(request.envelope).toMatchObject({ input: { sessionId: 'retained-session', intent: 'resume' } });
                expect(request.executionAuthorization?.requesterAccountContext).toBeDefined();
                reached();
                return { respondAfter: held, ...(phase === 'lost acknowledgement' ? { status: 502 }
                    : { body: { v: 1, actionId, requestId, execution: { ok: true, result: resumed } } }) };
            } });
            const pending = executeOriginalAccountMachineAction({ account: captured, actionId, requestId,
                machineId: row.id, foreignTargetOnly: true,
                input: { sessionId: 'retained-session', intent: 'resume' }, signal });
            try {
                await entered;
                caller.abort();
                if (phase === 'Account retirement') await TokenStorage.removeCredentialsForServerUrl(captured.endpointUrl, { serverId });
                release();
                expect(await pending).toMatchObject(phase === 'caller retirement'
                    ? { ok: true, result: resumed } : { ok: false, errorCode: 'outcome_unknown' });
                expect(homes.requestsFor(actionPath)).toHaveLength(1);
            } finally { release(); await pending; captured.dispose(); }
        },
    );

    it.each(['effect-issued', 'effect-before-issuance', 'read-issued'] as const)(
        'keeps the catalog lifetime at the HTTP issuance boundary (%s)', async phase => {
            const caller = new AbortController();
            const actionId = phase === 'read-issued' ? 'plugins.list' : 'plugins.enable';
            const effectBinding = { ...binding, actionId, requestId: 'catalog-lifetime' };
            const effectPath = `/v1/actions/${actionId}`;
            let release!: () => void;
            const held = new Promise<void>(resolve => { release = resolve; });
            let reached!: () => void;
            const entered = new Promise<void>(resolve => { reached = resolve; });
            const captured = await captureLazyActionAccountContext(serverId, caller.signal,
                phase === 'effect-before-issuance' ? async () => { reached(); await held; return undefined; } : undefined);
            homes.answer(serverId, effectPath, { select: () => {
                reached();
                return { respondAfter: held, body: { v: 1, actionId, requestId: effectBinding.requestId,
                    execution: { ok: true, result: { completed: true } } } };
            } });
            const pending = executeOriginalAccountActionTransport({ account: captured, accountMode: 'plain', binding: effectBinding,
                input: { machineId: 'machine-1', pluginId: 'example.plugin' } });
            const settled = pending.then(result => ({ result }), error => ({ error }));
            try {
                await entered;
                caller.abort();
                release();
                // An issued effect is never reported as cancelled: its receipt settles. A read has no effect to
                // reconcile (a0c320ac33f reports a lost read reply as a network failure, not an unknown outcome),
                // so the caller's own cancellation of an issued read stays its cancellation.
                expect(await settled).toMatchObject(phase === 'effect-before-issuance' || phase === 'read-issued'
                    ? { error: { name: 'AbortError' } }
                    : { result: { ok: true, result: { completed: true } } });
                expect(homes.requestsFor(effectPath)).toHaveLength(phase === 'effect-before-issuance' ? 0 : 1);
            } finally { release(); await settled; captured.dispose(); }
        },
    );

    it.each(['before issuance', 'late refusal', 'Account retirement'] as const)(
        'uses issuance as the Send cancellation boundary (%s)', async phase => {
            const cancellation = new AbortController();
            const sendBinding = { ...binding, actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1, requestId: 'send-1' };
            const sendPath = `/v1/actions/${sendBinding.actionId}`;
            let release!: () => void;
            const held = new Promise<void>(resolve => { release = resolve; });
            let reached!: () => void;
            const boundaryReached = new Promise<void>(resolve => { reached = resolve; });
            const captured = await captureLazyActionAccountContext(serverId, cancellation.signal,
                phase === 'before issuance' ? async () => { reached(); await held; return undefined; } : undefined);
            let requestSignal: AbortSignal | null | undefined;
            homes.answer(serverId, sendPath, { select: (_body, request) => {
                requestSignal = request.signal;
                reached();
                return { ...(phase === 'late refusal' ? { respondAfter: held } : { bodyAfter: held }),
                    body: { v: 1, actionId: sendBinding.actionId, requestId: sendBinding.requestId,
                        execution: { ok: false, errorCode: 'permission_denied', error: 'Unavailable' } } };
            } });
            const pending = executeOriginalAccountActionTransport({ account: captured, accountMode: 'plain', binding: sendBinding,
                input: { sessionId: 'session-1', message: 'Hello', localId: sendBinding.requestId } });
            const settled = pending.then(result => ({ result }), error => ({ error }));
            try {
                await boundaryReached;
                cancellation.abort();
                if (phase !== 'before issuance') expect(requestSignal?.aborted).toBe(false);
                if (phase === 'Account retirement') {
                    await TokenStorage.removeCredentialsForServerUrl(captured.endpointUrl, { serverId });
                    expect(requestSignal?.aborted).toBe(true);
                }
                release();
                if (phase === 'before issuance') {
                    expect(await settled).toMatchObject({ error: { name: 'AbortError' } });
                    expect(homes.requestsFor(sendPath)).toHaveLength(0);
                } else {
                    expect(await settled).toMatchObject({ result: { ok: false,
                        errorCode: phase === 'late refusal' ? 'permission_denied' : 'outcome_unknown' } });
                    expect(homes.requestsFor(sendPath)).toHaveLength(1);
                }
            } finally {
                release();
                await settled;
                captured.dispose();
            }
        },
    );

    it.each([
        { captureDefaults: true, observeCommit: false },
        { captureDefaults: true, observeCommit: true },
        { captureDefaults: false, observeCommit: true },
    ])('transports the signed UI Session caller without a review marker (defaults=$captureDefaults, observation=$observeCommit)', async ({ captureDefaults, observeCommit }) => {
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const input = projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({
            creationKey: 'ordinary-ui-capture', executionTarget: { serverId: binding.serverIdentityId, machineId: 'machine-1' },
            directory: { kind: 'path', path: '/project' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            ...(observeCommit ? { observeSessionCommit: true } : {}),
        }));
        const sessionCreationDefaults = { context: buildManagedSessionDefaultsContext({
            personalDefaultsRow: { defaultAgentTarget: input.agentTarget },
        }), authoredChoices: { executionTarget: input.executionTarget, agentTarget: input.agentTarget } };
        let receivedCapture: unknown;
        let receivedInput: unknown;
        homes.answer(serverId, 'POST /v1/home/governance/get', { body: HomeSessionDefaultsProjectionV1Schema.parse({ homeDefaults: null }) });
        homes.answer(serverId, 'GET /v1/machines/machine-1/access', { body: {
            machineId: 'machine-1', custodian: { accountId: 'owner', displayName: 'Owner' },
            access: { custodian: { accountId: 'owner', displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' },
            canManage: true, grants: [], ownDirectGrant: false, ownAccessSources: [],
        } });
        await answerExternalActionAccountForHome(homes, serverId, { machineId: 'machine-1',
            tokenEpoch: 0, actionId: 'session.spawn_new', execute: (received, context) => {
                receivedInput = received;
                receivedCapture = context.invocation.sessionCreationDefaults;
                return projectSessionSpawnNewActionResultV1({ type: 'success', disposition: 'created', sessionId: 'created-session',
                    executionTarget: input.executionTarget, organizationPlacement: { folderId: null, tagIds: [] },
                    initialInput: { status: 'notRequested' } });
            }, failure: value => {
                const parsed = ActionExecuteFailureSchema.safeParse(value);
                return parsed.success ? parsed.data : null;
            },
        });
        const result = await createDefaultActionExecutor().execute('session.spawn_new', input, {
            surface: 'ui', authority: 'present_user', ...(captureDefaults ? { sessionCreationDefaults } : {}),
        });
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { sessionId: 'created-session' } });
        // The admitted capture also carries the Session's multi-provider pool decision (c6e036f6292): none here.
        if (captureDefaults) expect(receivedCapture).toEqual({ ...sessionCreationDefaults, multiProviderPool: null });
        else expect(receivedCapture).toMatchObject({ authoredChoices: {
            executionTarget: input.executionTarget, agentTarget: input.agentTarget,
        } });
        expect(receivedInput).toMatchObject(input);
    });
    it.each(['voice', 'api'] as const)('keeps the sealed %s Session caller terminal despite an observation preference', async surface => {
        account?.dispose();
        // R135's payload after the existing catalog binder selected Codex.
        const input = {
            executionTarget: { serverId: 'srv_niq7wbpMyJviL4EtO5YlTEd0Us0Ou0nN', machineId: 'ea391815-b2f8-4485-903c-145019cbe76d' },
            directory: { kind: 'path', path: '.' },
            initialInput: { text: 'Create a file named teal containing the text blue.' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            observeSessionCommit: true,
        };
        const serverUrl = 'https://r135-spawn.test';
        serverId = await homes.addHome({ name: 'R135 spawn', serverUrl, serverIdentityId: input.executionTarget.serverId,
            accountId: 'owner', currentAccount: true, active: false });
        account = await captureLazyActionAccountContext(serverId);
        await answerExternalActionAccountForHome(homes, serverId, { machineId: input.executionTarget.machineId,
            tokenEpoch: 0, actionId: 'session.spawn_new',
            execute: async (received, context) => {
                const bound = await bindCallerInput(getActionSpec('session.spawn_new'), received, {
                    surface: context.invocation.surface, actionCaller: context.invocation.caller,
                    serverId: input.executionTarget.serverId, externalActionTarget: context.target,
                });
                return bound.ok ? bound.input : bound;
            },
            failure: value => {
                const parsed = ActionExecuteFailureSchema.safeParse(value);
                return parsed.success ? parsed.data : null;
            },
        });
        if (!account) throw new Error('Expected captured R135 Account');
        const result = await executeOriginalAccountMachineAction({ account, input, actionId: 'session.spawn_new',
            requestId: `r135-spawn-${surface}`, machineId: input.executionTarget.machineId,
            authority: 'account_automation', invocation: { caller: { kind: 'host' }, surface, authority: 'account_automation' } });
        const { observeSessionCommit: _observer, ...terminalInput } = input;
        expect(result, JSON.stringify(result)).toEqual({ ok: true, result: terminalInput });
    });
    it.each([
        { creator: true, intent: 'delete', accountMode: 'plain' },
        { creator: true, intent: 'delete', accountMode: 'e2ee' },
        { creator: false, intent: 'delete', accountMode: 'e2ee' },
        { creator: false, intent: 'stop', accountMode: 'e2ee' },
    ] as const)('runs admitted $intent without sharing Account material ($accountMode, creator=$creator)', async ({ creator, intent, accountMode }) => {
        if (!account) throw new Error('Expected captured Account');
        if (accountMode === 'e2ee') {
            const credentials = { ...account.credentials, secret: encodeBase64(new Uint8Array(32).fill(29), 'base64url') };
            account.dispose();
            serverId = await homes.addHome({ name: 'Encrypted plugin transport', serverUrl: 'https://encrypted-plugin-transport.test',
                serverIdentityId: binding.serverIdentityId, accountId: 'owner', currentAccount: true,
                accountEncryptionMode: 'e2ee', credentials });
            homes.answer(serverId, '/v1/account/encryption/currentness', { body: createAccountEncryptionCurrentnessFixtureForCredentials(credentials) });
            account = await captureLazyActionAccountContext(serverId);
        }
        const { encryption } = await account.resolveAccountEncryption();
        const material = encryption ? { type: 'dataKey' as const, machineKey: encryption.getContentPrivateKey() } : undefined;
        const keys = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(37));
        const actionId = intent === 'delete' ? 'machines.managed.delete' : 'machines.managed.power.set';
        const requestId = 'managed-control';
        const input = { homeId: binding.serverIdentityId, managedId: 'created-guest', when: 'now',
            expectedRevision: 0, intent, ...(intent === 'delete' ? { reviewedDependencies: true } : {}) };
        const actionPath = `/v1/actions/${actionId}`;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const parsed = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(body);
            if (!parsed.success) throw parsed.error;
            const request = parsed.data;
            return { body: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-delete-proof', installationRecipient: installationRecipientAnswerFixture(keys, 'installation-1'), binding: {
                ...binding, actionId, requestId, machineId: 'machine-1', installationId: 'installation-1',
                custodianAccountId: 'custodian', accountEncryptionMode: accountMode,
                managedAdmission: { ...projectExternalActionManagedAdmissionV1(actionId, input),
                    ...(creator ? { authority: 'creator_recovery' } : {}) },
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope),
            } }) };
        } });
        let boundaryFailure: unknown;
        homes.answer(serverId, actionPath, { select: body => {
            try {
            const parsed = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(body);
            if (!parsed.success) throw parsed.error;
            const request = parsed.data;
            const authorization = request.executionAuthorization;
            if (!authorization) throw new Error('Missing admitted managed control');
            const recipient = { authorization, serverIdentityId: binding.serverIdentityId, machineId: 'machine-1',
                installationId: 'installation-1', installationXWing: installationXWingFixture(keys.secretKey) };
            const codec = openManagedControllerActionCodecV1(recipient);
            expect(codec).not.toBeNull();
            if (codec && material) expect(codec.machineKey).not.toEqual(material.machineKey);
            if (request.envelope.v === 2) expect(openExternalActionRequestV2({ projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1,
                envelope: request.envelope, binding: { ...binding, actionId, requestId }, material: codec ?? material! })).toEqual({ input });
            const requester = openExternalActionRequesterAccountContextV1({ ...recipient, purpose: { kind: 'external_action' } });
            expect(requester).toBeNull();
            const execution = { ok: true as const, result: { kind: 'accepted', managedId: input.managedId, intentRevision: 1 } };
            return { body: request.envelope.v === 2 ? prepareExternalActionResponseV2({ binding: { ...binding, actionId, requestId },
                request: request.envelope, material: codec ?? material!, randomBytes: getRandomBytes, executedMachineId: 'machine-1', execution }).response
                : { v: 1, actionId, requestId, execution } };
            } catch (error) { boundaryFailure = error; throw error; }
        } });
        const requestParse = vi.spyOn(ExternalActionExecutionAuthorizationRequestV1Schema, 'parse');
        const result = await executeOriginalAccountActionTransport({ account, accountMode, binding: { ...binding, actionId, requestId }, input,
            authority: 'present_user', invocation: { caller: { kind: 'host' }, surface: 'ui', authority: 'present_user' },
            machineCustody: { accountMode, installationId: 'installation-1', installationPublicKey: keys.publicKey,
                custodian: { accountId: 'custodian' } },
        }).finally(() => {
            const parsedRequestCount = requestParse.mock.calls.length;
            requestParse.mockRestore();
            expect(parsedRequestCount).toBe(1);
        });
        expect(boundaryFailure).toBeUndefined();
        expect(result).toMatchObject({ ok: true, result: { kind: 'accepted', managedId: input.managedId } });
        expect(homes.requestsFor(actionPath)).toHaveLength(1);
    });
    it.each([undefined, 'mounted-session'])('sends an unbound host Action to Home with Session %s in its requester context', async sessionId => {
        const { ActionInvokeInputSchema } = await import('@happier-dev/protocol/actions/actionInvokeInput');
        const boundary = await answerExternalActionAccountForHome(homes, serverId, {
            actionId: 'action.invoke', machineId: 'machine-1', tokenEpoch: 0,
            execute: (input, { invocation }) => {
                expect(ActionInvokeInputSchema.parse(input)).toEqual({ action: { pluginId: 'happier.machine.crabbox', localId: 'install' },
                    expectedContributorOccurrenceId: 'crabbox-current', input: {} });
                expect(invocation).toMatchObject({ surface: 'ui', authority: 'present_user',
                    presentUserConfirmation: { actionId: 'action.invoke' } });
                expect(invocation?.defaultSessionId).toBe(sessionId);
                return { installed: true };
            },
        });
        expect(await machinePluginStructuredMessageActionExecute(boundary.machine.id, { serverId,
            qualifiedActionId: 'happier.machine.crabbox/install', expectedContributorOccurrenceId: 'crabbox-current',
            executionSurface: 'ui', input: {}, presentUserIntent: 'confirmed', sessionId,
        })).toEqual({ supported: true, result: { ok: true, result: { installed: true } } });
        expect(homes.requestsFor('/v1/actions/action.invoke')).toHaveLength(1);
    });
    it('refuses a prepared placement on another Machine before requesting execution authority', async () => {
        if (!account) throw new Error('Expected captured Account');
        answerOwnedMachine();
        const selectedTarget = { serverId, machineId: 'another-machine' };
        await expect(executeOriginalAccountMachineAction({ account, actionId: 'session.spawn_new',
            requestId: 'placement-mismatch', authority: 'present_user', machineId: 'machine-1',
            input: { executionTarget: selectedTarget, sessionPlacement: { kind: 'machine', target: selectedTarget },
                directory: { kind: 'path', path: '/tmp' },
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } },
        })).rejects.toMatchObject({ issues: [expect.objectContaining({ path: ['sessionPlacement'] })] });
        expect(homes.requestsFor('/v1/actions/session.spawn_new/execution-authorization')).toEqual([]);
        expect(homes.requestsFor('/v1/actions/session.spawn_new')).toEqual([]);
    });
    it.each(['preset', 'shared', 'shared-unclassified', 'full-guest', 'owned-spawn', 'delegated-accepted', 'delegated-automation'] as const)('dispatches Home-admitted finite custody without controller inventory or a consent step (%s)', async recipient => {
        if (!account) throw new Error('Expected captured Account');
        const guestKeys = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
        const controllerKeys = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(29));
        const guestSeed = installationXWingSeedFixture(guestKeys.publicKey);
        const guest = recipient === 'shared' || recipient === 'shared-unclassified' || recipient === 'full-guest';
        const row = { ...createPlainMachineRowFixture({ id: 'machine-1', accountId: guest ? 'custodian' : 'owner' }),
            accessClass: recipient === 'shared' ? 'restricted' as const : recipient === 'shared-unclassified' ? undefined : 'full' as const,
            installationId: 'installation-1', installationPublicKey: encodeBase64(guestKeys.publicKey),
            ...(recipient === 'owned-spawn' ? { managedMachineRef: { homeId: binding.serverIdentityId, managedId: 'managed-guest' } } : {}),
            access: { custodian: { accountId: guest ? 'custodian' : 'owner', displayName: 'Custodian' }, role: 'use', resourceMode: 'plain', accessState: 'ready',
                ...(recipient === 'shared' ? { sessionStart: 'scoped' as const } : {}) } };
        const noticeRows = new Map<string, string>();
        homes.answer(serverId, 'POST /v1/kv', { select: body => {
            const mutation = (body as { mutations: Array<{ key: string; value: string; version: number }> }).mutations[0];
            if (!mutation) throw new Error('Expected one notice mutation');
            const exists = noticeRows.get(mutation.key);
            if (exists) return { status: 409,
                body: { success: false, errors: [{ key: mutation.key, error: 'version-mismatch', version: 0, value: exists }] } };
            expect(mutation.version).toBe(-1);
            noticeRows.set(mutation.key, mutation.value);
            return { body: { success: true, results: [{ key: mutation.key, version: 0 }] } };
        } });
        retirePresentationNotice();
        const notices: string[] = [];
        const stopNotices = subscribePresentationNotices(() => { const notice = readPresentationNotice(); if (notice) notices.push(notice.key); });
        if (recipient === 'shared-unclassified') {
            const { deleteServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
            deleteServerFeaturesSnapshot({ serverId });
            const features = createRootLayoutFeaturesResponse({
                features: { machines: { enabled: true, accessClassRead: { enabled: true } } },
                capabilities: { serverIdentity: { serverIdentityId: binding.serverIdentityId } },
            });
            homes.answer(serverId, '/v1/features', { body: features });
            homes.answer(serverId, '/v1/features/authenticated', { body: features });
        }
        let controllerReads = 0;
        const machineAccessClassHeaders: Array<string | null> = [];
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async (body, { init }) => {
            machineAccessClassHeaders.push(new Headers(init?.headers).get(MACHINE_ACCESS_CLASS_HTTP_HEADER_V1));
            return { body: await createMachineReadBatchResponseFixture(body, id => {
                if (id === row.id && recipient !== 'preset') return row;
                controllerReads++;
                return null; // Can use on the guest grants no access to its controller.
            }).json() };
        } });
        const spawn = guest || recipient === 'owned-spawn' || recipient === 'preset';
        const actionId = spawn ? 'session.spawn_new' : 'projects.script.run';
        const actionPath = `/v1/actions/${actionId}`;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            const sync = request.envelope.v === 1 ? projectWorkspaceSyncAdmissionInputV1(actionId, request.envelope.input)
                : request.envelope.workspaceSyncAdmission;
            const minted = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-spawn-proof', installationRecipient: installationRecipientAnswerFixture(guestKeys, row.installationId), binding: { ...binding, actionId,
                target: request.envelope.target,
                machineId: row.id, installationId: row.installationId,
                custodianAccountId: row.access.custodian.accountId, accountEncryptionMode: 'plain',
                ...(request.envelope.sessionSpawnAdmission?.managedPresetAcquisition
                    ? { sessionPresetAcquisition: request.envelope.sessionSpawnAdmission.managedPresetAcquisition } : {}),
                machineRuntimeDemand: 'required',
                ...(sync ? { workspaceSyncAdmission: { relationshipId: sync.relationshipId ?? deriveWorkspaceSyncRelationshipId(binding.requestId),
                    sourceWorkspaceRefId: sync.sourceWorkspaceRefId,
                    source: { actorAccountId: 'owner', custodianAccountId: row.access.custodian.accountId,
                        machineId: sync.sourceMachineId, installationId: row.installationId, role: 'use', encryptionMode: 'plain' } } } : {}),
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope) },
                ...(recipient !== 'shared' ? { managedFiniteWake: { target: { homeId: binding.serverIdentityId, managedId: 'managed-guest',
                    enrolledMachineId: row.id, expectedIntentRevision: 0,
                    controller: { machineId: 'private-controller', installationId: 'controller-installation' },
                    reason: 'admitted-work', origin: { kind: 'finite-command', actionRequestId: binding.requestId } },
                    ...installationKeysAnswerFixture(controllerKeys, 'controller-installation'),
                    ...(!guest ? { requesterCredentialDisclosure: { accountId: 'custodian', displayName: 'Custodian' } } : {}) } } : {}),
            });
            expect(isExternalActionAuthorizationBoundToEnvelope(minted.binding, { actionId, machineId: row.id, envelope: request.envelope }),
                JSON.stringify({ binding: minted.binding, envelope: request.envelope })).toBe(true);
            return { body: minted };
        } });
        homes.answer(serverId, actionPath, { select: body => {
            return { body: { v: 1, actionId, requestId: binding.requestId,
                execution: { ok: true, result: recipient === 'shared'
                    ? { type: 'pending', outcome: 'accepted', retryWithSameCreationKey: true, sessionId: 'created-session' }
                    : { type: 'success', sessionId: 'created-session' } } } };
        } });
        const accessKeyPath = `/v1/access-keys/created-session/${row.id}`;
        homes.answer(serverId, `POST ${accessKeyPath}`, { select: body => {
            expect(body).toEqual({ data: expect.any(String) });
            return { body: { success: true } };
        } });
        const presetId = 'typed-secret-preset';
        if (recipient === 'shared') homes.answer(serverId, `POST ${PROFILE_RECORD_READ_ROUTE_V1}`, { body: {
            row: { status: 'present', revision: 4, content: { t: 'plain', v: ProfileRecordV1Schema.parse({ v: 1, id: presetId, enabled: true,
                promptStack: [], secretBindings: {}, definition: { kind: 'inline', profile: { v: SESSION_PRESET_BODY_VERSION, id: presetId,
                    name: 'Typed secret', createdAt: 1, updatedAt: 2, envVarRequirements: [],
                    extraEnvironmentVariables: [{ name: 'TYPED_TOKEN', value: 'typed-into-the-preset', isSecret: true }] } } }) } },
            transferControl: { status: 'present', revision: 1, content: { t: 'plain', v: {
                v: 1, phase: 'active', sourceSettingsVersion: 4, migratedLogicalRevision: 4, inventory: [] } } } } });
        const selectedReference = 'happier:shared-secret:v1:selected-for-session';
        const skillFiles = [{ path: 'SKILL.md', contentKind: 'utf8',
            contentBase64: encodeBase64(new TextEncoder().encode('---\nname: release-notes\ndescription: Writes them\n---\nSteps of the own Skill')) }];
        const skillRules = { v: 1, rules: [
              // A rule that names a Project needs the folder's Project, which is none here.
              ...[{ skillId: 'rule-skill', target: { t: 'allMachines' as const } }, { skillId: 'project-skill', target: { t: 'project' as const, projectKey: 'other-project' } }]
                .map(rule => ({ ...rule, id: `on:${rule.skillId}`, enabled: true, createdAt: 1, updatedAt: 1 }))] };
        homes.answer(serverId, '/v2/account/settings', { body: { version: 0, content: { t: 'plain', v: {} } } });
        homes.answer(serverId, PROMPT_LIBRARY_ROWS_ROUTE_V1, { body: { status: 'listed', rows: [{ key: 'skill-rules', revision: 1,
            content: { t: 'plain', v: { key: 'skill-rules', value: skillRules } } }] } });
        homes.answer(serverId, `POST ${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: { status: 'listed', rows: [], coverage: 'complete' } });
        if (recipient === 'shared') for (const id of ['own-skill', 'rule-skill']) {
            const { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } = await import('@happier-dev/protocol/storage/artifactStoredContent');
            const seeded = await homes.artifacts(serverId).handle('/v1/artifacts', { method: 'POST', body: JSON.stringify({ id,
                header: encodePlainArtifactStoredContent({ v: 1, kind: 'prompt_bundle.v2', title: 'Release notes', bundleSchemaId: 'skills.skill_md_v1' }),
                body: encodePlainArtifactStoredContent({ body: JSON.stringify({ v: 1, createdAtMs: 1, updatedAtMs: 1, entries: skillFiles }) }),
                dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER }) });
            expect(seeded?.status).toBe(200);
        }
        const grantPath = '/v1/sessions/created-session/machine-secret-grants';
        homes.answer(serverId, '/v1/account/saved-secrets/resources/materials?resourceId=selected-for-session&expectedRevision=2', {
            body: { resources: [{ resourceId: 'selected-for-session', encryptionMode: 'plain', recipientEnvelope: null,
                storedContent: { t: 'plain', v: { v: 1, name: 'Selected', kind: 'password', value: 'launch-only-value' } },
                entry: { ref: selectedReference, source: 'shared_resource', relationship: 'owner', name: 'Selected', kind: 'password',
                    revision: 2, materialStatus: 'ready',
                    capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } } }] },
        });
        homes.answer(serverId, `POST ${grantPath}`, { select: async body => {
            const grantRequest = SessionSecretGrantRequestV1Schema.parse(body);
            expect(grantRequest).toMatchObject({ operation: 'set', machineId: row.id, installationId: row.installationId, sessionId: 'created-session' });
            if (grantRequest.operation !== 'set') throw new Error('Expected requester grant publication');
            expect(grantRequest.grants.map(({ credential }) => credential)).toEqual([
                { kind: 'savedSecret', resourceId: 'selected-for-session', resourceRevision: 2 }, { kind: 'startEnvironment' }, { kind: 'startSkills' }]);
            await expect(Promise.all(grantRequest.grants.map(grant => openMachineSessionSecretGrantV1({ sessionCipher: null,
                issuer: { homeId: binding.serverIdentityId, accountId: binding.accountId },
                grant, machineId: row.id, installationId: row.installationId, sessionId: 'created-session', installationXWingSeed: guestSeed,
            })))).resolves.toEqual([{ kind: 'savedSecret', value: 'launch-only-value' },
                { kind: 'startEnvironment', values: { TYPED_TOKEN: 'typed-into-the-preset' } },
                // The Skill this person turned on everywhere comes like the one chosen for this start.
                { kind: 'startSkills', skills: ['rule-skill', 'own-skill'].map(skillId => ({ skillId, files: skillFiles })) }]);
            return { body: { ok: true, grants: [] } };
        } });
        const run = () => executeOriginalAccountMachineAction({ account: account!, actionId, requestId: binding.requestId,
            ...(recipient === 'preset' ? { invocation: { caller: { kind: 'host' as const }, surface: 'ui' as const, authority: 'present_user' as const,
                sessionCreationDefaults: { context: buildManagedSessionDefaultsContext({}), authoredChoices: {},
                    managedPresetAcquisition: { selection: { kind: 'preset' as const, homeId: binding.serverIdentityId, id: 'selected-preset', revision: 1 },
                        controller: { machineId: row.id, installationId: row.installationId } },
                    managedPresetControllerAccess: { installationPublicKey: encodeBase64(guestKeys.publicKey, 'base64url'), custodian: { accountId: row.access.custodian.accountId } },
                } } } : {}),
            authority: recipient === 'delegated-automation' ? 'account_automation' : 'present_user',
            machineId: row.id, input: !spawn ? { workspace: { serverId, workspaceId: 'workspace', machineId: row.id, rootPath: '/tmp' },
                selection: { kind: 'named', name: 'test' } } : projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({
                creationKey: 'shared-guest-spawn', executionTarget: { serverId, machineId: row.id },
                ...(recipient === 'shared' ? { sessionPlacement: { kind: 'machine', target: { serverId, machineId: row.id } },
                    profileId: presetId,
                    capabilitySelection: { skills: { v: 1, forceIncludeSkillIds: ['own-skill'], forceExcludeSkillIds: [], excludeNativeSkillNames: [] } },
                    secretReferenceOverlay: { v: 1, bindings: { LAUNCH_SECRET: { ref: selectedReference, revision: 2 } } } } : {}),
                ...(recipient === 'preset' ? { sessionPlacement: { kind: 'preset', homeId: binding.serverIdentityId, presetId: 'selected-preset' } } : {}),
                directory: { kind: 'path', path: '/tmp' }, permissionMode: 'default',
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            })) });
        try {
            const result = await run();
            if (recipient === 'shared-unclassified') {
                expect(machineAccessClassHeaders).toEqual([null, '1']);
                expect(result).toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable', effectAttempted: false });
                const { resolveActionExecutionFailureMessage } = await import('@/sync/ops/actions/resolveActionExecutionFailureMessage');
                const { resolveSessionSpawnNewActionFailureMessage } = await import('@/sync/ops/actions/sessionSpawnFailurePresentation');
                expect(resolveActionExecutionFailureMessage(result, 'fallback')).toBe(t('machines.sharing.upgradeRequired', {
                    machine: t('machines.sharing.accessClass.thisMachine'),
                }));
                if (!result || result.ok) throw new Error('Expected the foreign spawn to refuse');
                expect(resolveSessionSpawnNewActionFailureMessage(result, 'details', { displayName: 'Devbox' }))
                    .toBe(t('machines.sharing.upgradeRequired', { machine: 'Devbox' }));
                expect(homes.requestsFor(`${actionPath}/execution-authorization`)).toEqual([]);
                expect(homes.requestsFor(actionPath)).toEqual([]);
                expect(notices).toEqual([]);
                return;
            }
            expect(homes.requestsFor(`${actionPath}/execution-authorization`), JSON.stringify(result)).toHaveLength(1);
            expect(controllerReads).toBe(0);
            // Owner ruling 2026-11-23 "tell once, never block": no consent step on any path.
            expect(disclosureConsent).not.toHaveBeenCalled();
            if (recipient === 'delegated-automation') {
                expect(homes.requestsFor(actionPath)).toHaveLength(0);
                expect(result).toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable' });
                expect(notices).toEqual([]);
                return;
            }
            const effect = homes.requestsFor(actionPath)[0];
            const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(effect?.input);
            const authorization = request.executionAuthorization;
            if (!authorization) throw new Error('Expected admitted spawn or wake custody');
            if (recipient === 'shared') {
                expect(authorization).not.toHaveProperty('requesterAccountContext');
                expect(authorization).not.toHaveProperty('managedFiniteWake');
                expect(JSON.stringify(effect?.input)).not.toContain('typed-into-the-preset');
                expect(JSON.stringify(effect?.input)).not.toContain(skillFiles[0]!.contentBase64);
                expect(result).toMatchObject({ ok: true, result: { sessionId: 'created-session' } });
                expect(homes.requestsFor(accessKeyPath)).toHaveLength(1);
                expect(homes.requestsFor(grantPath)).toHaveLength(1);
                expect(homes.requestsFor('/v1/kv')).toHaveLength(0);
                expect(notices).toEqual([]);
                return;
            }
            if (!authorization.managedFiniteWake) throw new Error('Expected admitted wake custody');
            for (const destination of [
                { machineId: row.id, installationId: row.installationId, installationXWing: installationXWingFixture(guestKeys.secretKey),
                    purpose: { kind: 'external_action' } as const },
                { machineId: 'private-controller', installationId: 'controller-installation', installationXWing: installationXWingFixture(controllerKeys.secretKey),
                    purpose: { kind: 'managed_finite_wake', target: authorization.managedFiniteWake.target } as const },
            ].filter(target => target.machineId !== row.id || row.access.custodian.accountId !== 'owner')) {
                const opened = openExternalActionRequesterAccountContextV1({ authorization, serverIdentityId: binding.serverIdentityId, ...destination });
                expect(opened).toMatchObject({ token: createOtherComputerSignInTokenForTests(account!.accountId, destination.machineId) });
            }
            expect(JSON.stringify(effect?.input)).not.toContain(account?.credentials.token);
            expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { sessionId: 'created-session' } });
            expect(homes.requestsFor(accessKeyPath)).toHaveLength(0);
            expect(homes.requestsFor(grantPath)).toHaveLength(0);
            // The machine is absent from the app inventory, so the notice uses the unnamed copy.
            const told = guest ? row.id : 'private-controller';
            await vi.waitFor(() => expect(notices).toEqual([`machine-requester-use:${binding.serverIdentityId}:${told}`]));
            expect(noticeRows.size).toBe(1);
            expect(readPresentationNotice()).toMatchObject({ severity: 'info', sticky: true,
                message: expect.stringContaining(t('machineRequester.runsOnSomeoneElses', { machine: keepHyphenatedNameTogether(told) })) });
            retirePresentationNotice();
            // A second use of the same Machine proceeds and says nothing.
            expect(await run()).toMatchObject({ ok: true, result: { sessionId: 'created-session' } });
            expect(homes.requestsFor(actionPath)).toHaveLength(2);
            await vi.waitFor(() => expect(homes.requestsFor('/v1/kv')).toHaveLength(2));
            expect(notices).toHaveLength(1);
            expect(readPresentationNotice()).toBeNull();
        } finally { stopNotices(); }
    });
    it("sends a Team Preset's start with the member's own Action settings and no sign-in", async () => {
        if (!account) throw new Error('Expected captured Account');
        const controllerKeys = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(29));
        const actionId = 'session.spawn_new';
        const actionPath = `/v1/actions/${actionId}`;
        const homeId = binding.serverIdentityId;
        const controller = { machineId: 'team-controller', installationId: 'controller-installation' };
        const acquisition = { selection: { kind: 'preset' as const, homeId, id: 'team-preset', revision: 1 }, controller };
        const launch = { provider: { pluginId: 'acme.cloud', localId: 'computer' }, schemaVersion: 1, name: 'Team computer', choices: {} };
        const { sealManagedMachinePresetContentV1 } = await import('@happier-dev/protocol/machines/managed/managedMachinePresetContentV1');
        const presetContent = sealManagedMachinePresetContentV1({ presetId: 'team-preset', mode: 'plain', content: { v: 1, name: launch.name, launch } });
        homes.answer(serverId, '/v2/account/settings', { body: { version: 5, content: { t: 'plain', v: {
            actionsSettingsV1: { v: 1, actions: { [actionId]: { approvalRequiredSurfaces: ['ui'] } } } } } } });
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-preset-proof', installationRecipient: installationRecipientAnswerFixture(controllerKeys, controller.installationId), binding: { ...binding, actionId,
                target: request.envelope.target, ...controller, custodianAccountId: 'custodian', accountEncryptionMode: 'plain', restrictedTarget: true,
                sessionPresetAcquisition: { ...acquisition, admission: { delegated: true, presetContent, preset: { id: 'team-preset', homeId, revision: 1,
                    owner: { kind: 'team', teamId: 'team' }, controller, teamAcquireDelegated: true, contentEncryptionMode: 'plain',
                    retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false } } },
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope) } }) };
        } });
        homes.answer(serverId, actionPath, { body: { v: 1, actionId, requestId: binding.requestId,
            execution: { ok: true, result: { type: 'success', sessionId: 'member-session' } } } });
        const result = await executeOriginalAccountMachineAction({ account, actionId, requestId: binding.requestId, authority: 'present_user',
            machineId: controller.machineId, invocation: { caller: { kind: 'host' }, surface: 'ui', authority: 'present_user',
                sessionCreationDefaults: { context: buildManagedSessionDefaultsContext({}), authoredChoices: {}, managedPresetAcquisition: acquisition,
                    managedPresetControllerAccess: { installationPublicKey: encodeBase64(controllerKeys.publicKey, 'base64url'),
                        custodian: { accountId: 'custodian' } } } },
            input: projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({ creationKey: 'member-start',
                executionTarget: { serverId, machineId: controller.machineId }, directory: { kind: 'managed' }, permissionMode: 'default',
                sessionPlacement: { kind: 'preset', homeId, presetId: 'team-preset' },
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } })) });
        const effect = homes.requestsFor(actionPath)[0];
        const { executionAuthorization: authorization } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(effect?.input);
        if (!authorization) throw new Error(`Expected the admitted start: ${JSON.stringify(result)}`);
        const opened = openManagedControllerActionCodecV1({ authorization, serverIdentityId: homeId, ...controller,
            installationXWing: installationXWingFixture(controllerKeys.secretKey), includeInvocation: true });
        expect(opened?.invocation?.requesterPolicy).toMatchObject({ actionId, requestId: binding.requestId, approvalRequired: true,
            // The computer that takes the start decides its later steps by these, too.
            actionChoices: { settings: { actions: { [actionId]: { approvalRequiredSurfaces: ['ui'] } } }, settingsVersion: 5 } });
        expect(JSON.stringify([effect?.input, opened?.invocation])).not.toContain(account.credentials.token);
        expect(result).toMatchObject({ ok: true, result: { sessionId: 'member-session' } });
    });
    it.each(['legacy named Machine', 'legacy missing Machine', 'new pending row'] as const)('shows an Agent-originated first use on app startup and records it for other clients (%s)', async scenario => {
        if (!account) throw new Error('Expected captured Account');
        const machineId = scenario === 'legacy missing Machine' ? 'missing-destination' : 'agent-destination';
        const key = requesterMachineNoticeKey(machineId);
        const encoded = (value: unknown) => encodeBase64(new TextEncoder().encode(JSON.stringify({ t: 'plain', v: value })));
        const owner = scenario === 'legacy missing Machine' ? null : 'Home Custodian';
        if (owner) {
            storage.getState().applyMachines([createHydratedPlainMachineFixture({
                id: machineId, accountId: 'custodian',
                machine: { metadata: null, access: { custodian: { accountId: 'custodian', displayName: owner },
                    role: 'use', resourceMode: 'plain', accessState: 'ready' } },
            })], false, { sourceServerId: serverId, sourceAccountId: 'owner' });
        }
        const machine = keepHyphenatedNameTogether(machineId);
        let row = { key, version: 0, value: encoded(scenario === 'new pending row' ? {} : { owner: 'Forged Custodian' }) };
        homes.answer(serverId, 'GET /v1/kv', { select: (_body, { url }) => ({
            body: { items: new URL(url).searchParams.has('afterKey') ? [] : [row] },
        }) });
        homes.answer(serverId, 'POST /v1/kv', { select: body => {
            expect(body).toEqual({ mutations: [{ ...row, value: encoded(true) }] });
            row = { ...row, version: 1, value: encoded(true) };
            return { body: { success: true, results: [{ key, version: row.version }] } };
        } });
        retirePresentationNotice();
        const dispose = observeRequesterMachineNotices(account);
        try {
            await vi.waitFor(() => expect(readPresentationNotice()).toMatchObject({
                key: `machine-requester-use:${binding.serverIdentityId}:${machineId}`,
                emphasis: owner ? t('machineRequester.runsOn', { owner, machine }) : t('machineRequester.runsOnSomeoneElses', { machine }),
                message: expect.stringContaining(t('machineRequester.toldOnce')),
            }));
            expect(row).toEqual({ key, version: 1, value: encoded(true) });
        } finally { dispose(); retirePresentationNotice(); }
    });
    it.each(['matching', 'mismatched'] as const)('preserves the Machine availability cause and remedy with %s request correlation', async correlation => {
        const diagnostic = { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' };
        const refusal = { error: 'invalid_request', code: 'target_unavailable',
            requestId: correlation === 'matching' ? binding.requestId : 'other-request', diagnostic };
        homes.answer(serverId, path, { status: 409, body: refusal });
        expect(await execute()).toMatchObject(correlation === 'matching'
            ? { ok: false, errorCode: 'target_unavailable', effectAttempted: false, details: diagnostic }
            : { ok: false, errorCode: 'invalid_action_output' });
    });
    it('marks an authenticated pre-open refusal as having attempted no effect', async () => {
        const refusal = projectExternalActionHttpError('credential_scope_denied');
        homes.answer(serverId, path, { status: refusal.statusCode, body: refusal.payload });
        expect(await execute()).toMatchObject({ ok: false, errorCode: 'credential_scope_denied', effectAttempted: false });
    });
    it.each(['mint', 'effect'] as const)('preserves the Machine Manage cause at %s before credential disclosure', async stage => {
        if (!account) throw new Error('Expected captured Account');
        const failureCause = { phase: 'execution_authorization', errorClass: 'Error',
            errorCode: 'machine_manage_required', httpStatus: null } as const;
        const refusal = projectExternalActionHttpError('credential_scope_denied', undefined, undefined,
            undefined, undefined, undefined, failureCause);
        homes.answer(serverId, stage === 'mint' ? `${path}/execution-authorization` : path,
            { status: refusal.statusCode, body: refusal.payload });
        const result = await executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding, input: {}, authority: 'present_user',
            ...(stage === 'mint' ? { machineCustody: { accountMode: 'plain' as const,
                installationId: 'installation-1', custodian: { accountId: 'foreign-owner' },
                installationPublicKey: nacl.box.keyPair().publicKey } } : {}) });
        expect(result).toMatchObject({ ok: false, errorCode: 'credential_scope_denied', effectAttempted: false, failureCause });
        expect(disclosureConsent).not.toHaveBeenCalled();
        if (stage === 'mint') expect(homes.requestsFor(path)).toHaveLength(0);
    });
    it('mints retained managed follow-up authorization even for the requester own ordinary Machine', async () => {
        if (!account) throw new Error('Expected captured Account');
        answerOwnedMachine();
        const actionId = 'machines.setup.plan';
        const requestId = 'retained-setup-1';
        const actionPath = `/v1/actions/${actionId}`;
        const managedContinuation = { managedId: 'managed-1', creationRequestId: 'create-1', expectedIntentRevision: 0 };
        let admittedContinuation: unknown;
        let forwardedEnvelope: unknown;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            admittedContinuation = request.managedContinuation;
            return { body: { v: 1, token: 'home-managed-follow-up-proof', binding: {
                ...binding, actionId, requestId, machineId: 'machine-1', installationId: 'installation-1',
                custodianAccountId: 'owner', accountEncryptionMode: 'plain',
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope),
                managedContinuation: { ...managedContinuation,
                    acquireRequestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope) },
            } } };
        } });
        homes.answer(serverId, actionPath, { select: body => {
            forwardedEnvelope = body;
            return { body: { v: 1, actionId, requestId, execution: { ok: true, result: { accepted: true } } } };
        } });
        const request = { account, machineId: 'machine-1', actionId, requestId,
            input: { homeId: binding.serverIdentityId, machineId: 'machine-1' }, managedContinuation };
        expect(await executeOriginalAccountMachineAction(request)).toEqual({ ok: true, result: { accepted: true } });
        expect(admittedContinuation).toEqual(managedContinuation);
        expect(forwardedEnvelope).toMatchObject({ executionAuthorization: { token: 'home-managed-follow-up-proof' } });
    });
    it('does not dispatch retained managed follow-up when Home refuses authorization', async () => {
        if (!account) throw new Error('Expected captured Account');
        answerOwnedMachine();
        const actionId = 'machines.setup.plan';
        const requestId = 'refused-managed-setup';
        const actionPath = `/v1/actions/${actionId}`;
        const refusal = projectExternalActionHttpError('action_not_admitted', requestId);
        homes.answer(serverId, `${actionPath}/execution-authorization`, { status: refusal.statusCode, body: refusal.payload });
        expect(await executeOriginalAccountMachineAction({ account, actionId, requestId, machineId: 'machine-1',
            input: { homeId: binding.serverIdentityId, machineId: 'machine-1' },
            managedContinuation: { managedId: 'managed-1', creationRequestId: 'create-1', expectedIntentRevision: 0 } }))
            .toMatchObject({ ok: false, errorCode: 'action_not_admitted' });
        expect(homes.requestsFor(actionPath)).toHaveLength(0);
    });
    it.each(['target-active', 'another-active'] as const)('keeps the mounted Services list loading until an admitted empty or unavailable answer settles (%s)', async focus => {
        const { storage } = await import('@/sync/domains/state/storage');
        const runtime = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
        const priorStorage = storage.getState();
        const priorSnapshot = runtime.getAppliedActiveServerSnapshot();
        const priorAvailable = runtime.isAppliedActiveServerRuntimeAvailable();
        await initializeRealAppRuntimeForTests();
        installHomeGovernanceBoundaries(homes);
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const { setActiveServerId } = await import('@/sync/domains/server/serverProfiles');
        const { restoreConnectionToActiveServer, disconnectActiveServerConnection } = await import('@/sync/runtime/orchestration/connectionManager');
        const focusedHome = focus === 'target-active' ? serverId : await homes.addHome({
            name: 'Other focused Home', serverUrl: 'https://other-services-home.test',
            serverIdentityId: 'srv_other_services', accountId: 'other-owner', currentAccount: true, active: false,
        });
        await setActiveServerId(focusedHome, { scope: 'device' });
        const credentials = await TokenStorage.getCredentialsForServerUrl('https://plugin-transport.test', { serverId });
        if (!credentials) throw new Error('Services list Home credentials unavailable');
        const focusedCredentials = focusedHome === serverId ? credentials : await TokenStorage.getCredentialsForServerUrl(
            'https://other-services-home.test', { serverId: focusedHome });
        if (!focusedCredentials) throw new Error('Focused Home credentials unavailable');
        await restoreConnectionToActiveServer(focusedCredentials);
        const actionId = 'machines.services.list';
        const actionPath = `/v1/actions/${actionId}`;
        const input = { serverId, machineId: 'machine-1' };
        // The front door carries a requester invocation for machine services (82d48c39aab), which seals to the installation key.
        const row = { ...createPlainMachineRowFixture({ id: input.machineId, accountId: 'owner' }), installationId: 'installation-1',
            installationPublicKey: await servedMachineActionRelayInstallationPublicKey() };
        answerOwnedMachine();
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, () => row).json(),
        }) });
        let finishRead!: () => void;
        const readGate = new Promise<void>(resolve => { finishRead = resolve; });
        let heldReads = 0;
        let resourceReads = 0;
        let checkingAddressedFrontDoor = true;
        // The mounted list's answer is admitted by this mint (the follow stream opens after it), so holding it keeps the list loading.
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: async body => {
            if (!checkingAddressedFrontDoor) { heldReads++; await readGate; }
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse((body as { envelope: unknown }).envelope);
            return { body: { v: 1, token: 'home-list-loading-proof', installationRecipient: servedMachineActionRelayInstallationRecipient(row.installationId), binding: { ...binding, actionId, requestId: envelope.requestId,
                machineId: input.machineId, installationId: row.installationId, custodianAccountId: 'owner', accountEncryptionMode: 'plain',
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } } };
        } });
        let current: { kind: 'snapshot'; services: [] } | { kind: 'unavailable'; reason: 'admission_unavailable' } = { kind: 'snapshot', services: [] };
        const content = () => { const bytes = Buffer.from(JSON.stringify(current)); return { contentType: 'application/json',
            digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, bytesBase64: bytes.toString('base64') }; };
        if (!account) throw new Error('Captured Services list Account unavailable');
        // The mounted list follows its Resource over the daemon's host Resource follow stream (5db64ab785b); Home HTTP
        // keeps the finite Action and Resource reads.
        const follow = createHostResourceFollowSocketBoundary({ readBaseline: content });
        const socketBoundary = installDisconnectedServerSocketBoundary(follow.configure,
            { serverUrl: 'https://plugin-transport.test', token: credentials.token });
        homes.answer(serverId, actionPath, { select: async (body, request) => {
            const authorized = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(body);
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(authorized.success ? authorized.data.envelope : body);
            const reply = (result: unknown) => ({ body: { v: 1, actionId, requestId: envelope.requestId, execution: { ok: true, result } } });
            const continuation = envelope.resourceContinuation;
            if (!continuation) {
                if (checkingAddressedFrontDoor) return reply(current);
                heldReads++;
                await readGate;
                return reply(current);
            }
            if (continuation.method === RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ) {
                heldReads++; resourceReads++; await readGate; return reply({ ok: true, resource: continuation.params.resource, ...content() });
            }
            return reply({ ok: true, closed: true });
        } });
        const { useMachineServicesList } = await import('@/components/machines/services/useMachineServices');
        const observations: Array<ReturnType<typeof useMachineServicesList>> = [];
        let unmount = async () => {};
        try {
            // An explicitly addressed Home remains reachable while another Home
            // owns focused Sync. The Resource cannot narrow that existing contract.
            const { createFrontDoorActionExecute } = await import('@/sync/ops/actions/frontDoorRuntimeActionExecutor');
            expect(await createFrontDoorActionExecute()(actionId, input,
                { surface: 'ui', authority: 'present_user', serverId })).toMatchObject({ ok: true, result: current });
            checkingAddressedFrontDoor = false;
            const hook = await renderHook(() => { const value = useMachineServicesList({ ...input, active: true });
                observations.push(value); return value; });
            unmount = () => hook.unmount();
            await vi.waitFor(() => expect(heldReads, JSON.stringify({
                states: observations.map(value => ({ pending: value.pending, errorCode: value.error?.code, unavailable: value.unavailable })),
                requests: homes.requests.map(request => ({ method: request.method, path: request.path })),
            })).toBeGreaterThan(0));
            expect(observations.length).toBeGreaterThan(0);
            expect(observations.every(value => value.pending && value.rows === null && value.unavailable === null)).toBe(true);
            await act(async () => { finishRead(); });
            await vi.waitFor(() => expect(hook.getCurrent()).toMatchObject({ rows: [], unavailable: null, pending: false }));
            await vi.waitFor(() => expect(follow.opened).toBeGreaterThan(0));
            const beforeInvalidation = resourceReads;
            current = { kind: 'unavailable', reason: 'admission_unavailable' };
            await act(async () => { follow.invalidate(content().digest); });
            await vi.waitFor(() => expect(hook.getCurrent()).toMatchObject({ rows: null, unavailable: 'admission_unavailable', pending: false }));
            // This is the client READ half of the existing digest-then-READ transport.
            expect(resourceReads).toBe(beforeInvalidation + 1);
        } finally {
            finishRead();
            await unmount();
            socketBoundary.dispose();
            await disconnectActiveServerConnection();
            storage.setState(priorStorage, true);
            runtime.publishAppliedActiveServerSnapshot(priorSnapshot, priorAvailable);
        }
    });
    it('does no hidden first-read work and never exposes a prior generation in a mounted logs hook', async () => {
        const { storage } = await import('@/sync/domains/state/storage');
        const runtime = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
        const priorStorage = storage.getState();
        const priorSnapshot = runtime.getAppliedActiveServerSnapshot();
        const priorAvailable = runtime.isAppliedActiveServerRuntimeAvailable();
        await initializeRealAppRuntimeForTests();
        installHomeGovernanceBoundaries(homes);
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const { setActiveServerId } = await import('@/sync/domains/server/serverProfiles');
        const { restoreConnectionToActiveServer, disconnectActiveServerConnection } = await import('@/sync/runtime/orchestration/connectionManager');
        await setActiveServerId(serverId, { scope: 'device' });
        const credentials = await TokenStorage.getCredentialsForServerUrl('https://plugin-transport.test', { serverId });
        if (!credentials) throw new Error('Log generation Home credentials unavailable');
        await restoreConnectionToActiveServer(credentials);
        const actionId = 'machines.services.logs.read';
        const input = { serverId, machineId: 'machine-1', serviceId: 'worker' };
        const row = { ...createPlainMachineRowFixture({ id: input.machineId, accountId: 'owner' }), installationId: 'installation-1',
            installationPublicKey: await servedMachineActionRelayInstallationPublicKey() };
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, () => row).json(),
        }) });
        const actionPath = `/v1/actions/${actionId}`;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse((body as { envelope: unknown }).envelope);
            return { body: { v: 1, token: 'home-hook-log-generation', installationRecipient: servedMachineActionRelayInstallationRecipient(row.installationId), binding: {
                ...binding, actionId, requestId: envelope.requestId, machineId: input.machineId,
                installationId: row.installationId, custodianAccountId: 'owner', accountEncryptionMode: 'plain',
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
            } } };
        } });
        let logText = 'old generation output';
        homes.answer(serverId, actionPath, { select: body => {
            const authorized = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(body);
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(authorized.success ? authorized.data.envelope : body);
            return { body: { v: 1, actionId, requestId: envelope.requestId, execution: { ok: true, result: {
                kind: 'page', page: { sourceRevision: 'source', text: logText, nextCursor: null, truncated: false },
            } } } };
        } });
        const { useMachineServiceFirstLogRead } = await import('@/components/machines/services/useMachineServices');
        const observations: Array<{ generation: string | null; state: ReturnType<typeof useMachineServiceFirstLogRead>['state'] }> = [];
        const hook = await renderHook<ReturnType<typeof useMachineServiceFirstLogRead>, Parameters<typeof useMachineServiceFirstLogRead>[0]>(props => {
            const value = useMachineServiceFirstLogRead(props);
            observations.push({ generation: props.expectedGeneration, state: value.state });
            return value;
        }, { initialProps: { ...input, expectedGeneration: 'generation-1', active: false } });
        try {
            await act(async () => { await hook.getCurrent().read(); });
            expect(homes.requestsFor(actionPath)).toHaveLength(0);
            await hook.rerender({ ...input, expectedGeneration: 'generation-1', active: true });
            await act(async () => { await hook.getCurrent().read(); });
            expect(hook.getCurrent().state).toMatchObject({ kind: 'read', value: { page: { text: 'old generation output' } } });
            await hook.rerender({ ...input, expectedGeneration: 'generation-2', active: true });
            expect(observations.filter(value => value.generation === 'generation-2').every(value => value.state.kind !== 'read')).toBe(true);
            expect(homes.requestsFor(actionPath)).toHaveLength(1);
            await act(async () => { await hook.getCurrent().read(); });
            expect(hook.getCurrent().state).toMatchObject({ kind: 'read' });
            await hook.rerender({ ...input, expectedGeneration: null, active: true });
            expect(observations.filter(value => value.generation === null).every(value => value.state.kind !== 'read')).toBe(true);
            await act(async () => { await hook.getCurrent().read(); });
            expect(hook.getCurrent().state).toEqual({ kind: 'idle' });
            expect(homes.requestsFor(actionPath)).toHaveLength(2);
            await hook.rerender({ ...input, expectedGeneration: 'generation-2', active: true });
            expect(hook.getCurrent().state).toMatchObject({ kind: 'read' });
            const retiredLifetime = hook.getCurrent().accountLifetime;
            if (!retiredLifetime) throw new Error('Expected the requested Home credential lifetime');
            // Retire the requested Home through its real credential owner, not
            // ambient focused-runtime publications that this binding ignores.
            await act(async () => {
                expect(await TokenStorage.removeCredentialsForServerUrl('https://plugin-transport.test', { serverId })).toBe(true);
            });
            expect(retiredLifetime.isCurrent()).toBe(false);
            await vi.waitFor(() => expect(hook.getCurrent().accountLifetime).toBeNull());
            expect(hook.getCurrent().state).toEqual({ kind: 'idle' });
            expect(JSON.stringify(hook.getCurrent().state)).not.toContain('old generation output');
            await hook.rerender({ ...input, expectedGeneration: 'generation-2', active: false });
            await act(async () => { await hook.getCurrent().read(); });
            expect(hook.getCurrent().state).toEqual({ kind: 'idle' });
            expect(homes.requestsFor(actionPath)).toHaveLength(2);
            logText = 'fresh credential output';
            await act(async () => { await homes.switchAccount(serverId, 'owner', { currentAccount: true }); });
            await vi.waitFor(() => expect(hook.getCurrent().accountLifetime?.isCurrent()).toBe(true));
            expect(hook.getCurrent().accountLifetime).not.toBe(retiredLifetime);
            expect(hook.getCurrent().state).toEqual({ kind: 'idle' });
            expect(homes.requestsFor(actionPath)).toHaveLength(2);
            await hook.rerender({ ...input, expectedGeneration: 'generation-2', active: true });
            await act(async () => { await hook.getCurrent().read(); });
            expect(hook.getCurrent().state).toMatchObject({ kind: 'read', value: { page: { text: 'fresh credential output' } } });
            expect(homes.requestsFor(actionPath)).toHaveLength(3);
        } finally {
            await hook.unmount();
            await disconnectActiveServerConnection();
            storage.setState(priorStorage, true);
            runtime.publishAppliedActiveServerSnapshot(priorSnapshot, priorAvailable);
        }
    });

    it.each(['matching', 'receipt', 'mismatched', 'malformed'] as const)('preserves the Machine availability mint refusal through the UI logs Action (%s)', async reply => {
        if (!account) throw new Error('Expected captured Account');
        const actionId = 'machines.services.logs.read';
        const input = { serverId, machineId: 'machine-1', serviceId: 'worker' };
        const diagnostic = { reason: 'machine_installation_missing', requiredFact: 'machine_installation', remedy: 'register_machine' };
        const row = { ...createPlainMachineRowFixture({ id: input.machineId, accountId: 'owner' }), installationId: 'installation-1' };
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, () => row).json(),
        }) });
        const actionPath = `/v1/actions/${actionId}`;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { status: 409, body: { error: 'invalid_request', code: 'target_unavailable',
                requestId: reply === 'mismatched' ? 'another-request' : request.envelope.requestId,
                ...(reply === 'receipt' ? { managedAdmission: { managedId: 'managed-machine' } } : {}),
                diagnostic: reply === 'malformed' ? { ...diagnostic, machineId: 'private-identifier' } : diagnostic } };
        } });
        const result = await executeOriginalAccountMachineAction({ account, actionId, input,
            requestId: 'ui-machine-availability-mint', machineId: input.machineId,
            machineServiceLogsGeneration: { expectedGeneration: 'selected-native-generation' } });
        expect(result).toMatchObject(reply === 'matching' || reply === 'receipt'
            ? { ok: false, errorCode: 'target_unavailable', effectAttempted: false, details: reply === 'receipt'
                ? { error: 'invalid_request', code: 'target_unavailable', requestId: 'ui-machine-availability-mint',
                    managedAdmission: { managedId: 'managed-machine' }, diagnostic } : diagnostic }
            : { ok: false, errorCode: 'admission_unavailable' });
        if (reply === 'mismatched' || reply === 'malformed') expect(result).not.toHaveProperty('details');
        expect(homes.requestsFor(`${actionPath}/execution-authorization`)).toHaveLength(1);
        expect(homes.requestsFor(actionPath)).toHaveLength(0);
    });

    it('keeps the selected native generation through the real UI logs front door', async () => {
        const actionId = 'machines.services.logs.read';
        const input = { serverId, machineId: 'machine-1', serviceId: 'worker' };
        const machineServiceLogsGeneration = { expectedGeneration: 'selected-native-generation' };
        const row = { ...createPlainMachineRowFixture({ id: input.machineId, accountId: 'owner' }),
            installationId: 'installation-1', installationPublicKey: await servedMachineActionRelayInstallationPublicKey() };
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, () => row).json(),
        }) });
        const actionPath = `/v1/actions/${actionId}`;
        let receivedEnvelope: unknown;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse((body as { envelope: unknown }).envelope);
            return { body: { v: 1, token: 'home-selected-log-generation', installationRecipient: servedMachineActionRelayInstallationRecipient(row.installationId), binding: {
                ...binding, actionId, requestId: envelope.requestId, machineId: input.machineId,
                installationId: row.installationId, custodianAccountId: 'owner', accountEncryptionMode: 'plain',
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
            } } };
        } });
        const page = { kind: 'page', page: { sourceRevision: 'source', text: 'current output', nextCursor: null, truncated: false } };
        homes.answer(serverId, actionPath, { select: body => {
            const authorized = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(body);
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(authorized.success ? authorized.data.envelope : body);
            receivedEnvelope = envelope;
            return { body: { v: 1, actionId, requestId: envelope.requestId, execution: { ok: true, result: page } } };
        } });
        const { createFrontDoorActionExecute } = await import('@/sync/ops/actions/frontDoorRuntimeActionExecutor');
        expect(await createFrontDoorActionExecute()(actionId, input, { surface: 'ui', serverId,
            expectedAccountId: 'owner', machineServiceLogsResource: machineServiceLogsGeneration }))
            .toEqual({ ok: true, result: page });
        expect(receivedEnvelope).toMatchObject({ input: { ...input, serverId: binding.serverIdentityId }, machineServiceLogsGeneration });
        expect(receivedEnvelope).not.toHaveProperty('resourceContinuation');
    });

    it('routes a native host Resource read through its original Account logs Action', async () => {
        const actionId = 'machines.services.logs.read';
        const resource = { hostRead: 'machines.services.logs' as const,
            input: { serverId, machineId: 'machine-1', serviceId: 'worker' },
            expectedGeneration: 'generation', sourceRevision: 'source' };
        const row = { ...createPlainMachineRowFixture({ id: 'machine-1', accountId: 'owner' }),
            installationId: 'installation-1' };
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, () => row).json(),
        }) });
        const actionPath = `/v1/actions/${actionId}`;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse((body as { envelope: unknown }).envelope);
            return { body: { v: 1, token: 'home-resource-proof', binding: {
                ...binding, actionId, requestId: envelope.requestId, machineId: 'machine-1', installationId: 'installation-1',
                custodianAccountId: 'owner', accountEncryptionMode: 'plain',
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
            } } };
        } });
        const result = { ok: true, resource, contentType: 'application/json', digest: `sha256:${'a'.repeat(64)}`,
            bytesBase64: 'e30=' };
        homes.answer(serverId, actionPath, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse((body as { envelope: unknown }).envelope);
            return { body: { v: 1, actionId, requestId: envelope.requestId, execution: { ok: true, result } } };
        } });
        expect(await machinePluginUiResourceRead('machine-1', { serverId, accountId: 'owner', resource }))
            .toEqual({ supported: true, result });
        expect(homes.requestsFor(actionPath)).toHaveLength(1);
    });

    it('answers a Machine Home no longer shows this Account as access loss, not a retryable admission', async () => {
        // Home's exact read cannot tell a withdrawn grant from a Machine that does not exist; neither can the answer.
        const resource = { hostRead: 'machines.services.list' as const, input: { serverId, machineId: 'machine-withdrawn' } };
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, () => null).json(),
        }) });
        const before = homes.requests.length;
        expect(await machinePluginUiResourceRead('machine-withdrawn', { serverId, accountId: 'owner', resource }))
            .toMatchObject({ supported: true, result: { ok: false, code: 'access_denied' } });
        expect(homes.requests.slice(before).map(request => new URL(request.path, 'https://plugin-transport.test').pathname))
            .toEqual(['/v1/machines/read-batch']);
    });

    it('binds native logs continuation and generation into the exact Home-minted original invocation', async () => {
        if (!account) throw new Error('Expected captured Account');
        const logsBinding = { ...binding, actionId: 'machines.services.logs.read', requestId: 'logs-resource-read' };
        const input = { serverId, machineId: 'machine-1', serviceId: 'worker',
            cursor: { sourceRevision: 'native-source-1', token: 'selected-cursor' } };
        const resource = { hostRead: 'machines.services.logs' as const, input,
            expectedGeneration: 'generation-1', sourceRevision: 'native-source-1' };
        const resourceContinuation = { method: RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ,
            params: { machineId: input.machineId, resource } };
        const machineServiceLogsGeneration = { expectedGeneration: resource.expectedGeneration };
        const actionPath = `/v1/actions/${logsBinding.actionId}`;
        const installation = nacl.sign.keyPair();
        let mintedEnvelope: unknown;
        let receivedEnvelope: unknown;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse((body as { envelope: unknown }).envelope);
            mintedEnvelope = envelope;
            return { body: { v: 1, token: 'home-native-logs-proof', installationRecipient: installationRecipientAnswerFixture(installation, 'installation-1'), binding: {
                ...logsBinding, machineId: 'machine-1', installationId: 'installation-1', custodianAccountId: 'owner',
                accountEncryptionMode: 'plain', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
            } } };
        } });
        homes.answer(serverId, actionPath, { select: body => {
            receivedEnvelope = typeof body === 'object' && body !== null && 'envelope' in body ? body.envelope : body;
            return { body: { v: 1, actionId: logsBinding.actionId, requestId: logsBinding.requestId,
                execution: { ok: true, result: { accepted: true } } } };
        } });
        const request = { account, accountMode: 'plain' as const, binding: logsBinding, input, resourceContinuation, machineServiceLogsGeneration,
            machineCustody: { accountMode: 'plain' as const, installationId: 'installation-1',
                installationPublicKey: installation.publicKey, custodian: { accountId: 'owner' } } };
        expect(await executeOriginalAccountActionTransport(request)).toEqual({ ok: true, result: { accepted: true } });
        expect(mintedEnvelope).toMatchObject({ input, resourceContinuation, machineServiceLogsGeneration });
        expect(receivedEnvelope).toEqual(mintedEnvelope);
    });

    it('checks the app demand in Home proof before forwarding requester custody', async () => {
        if (!account) throw new Error('Expected captured Account');
        const appBinding = { ...binding, actionId: 'registries.updates.check', requestId: 'app-update' };
        const input = { kind: 'app', environments: [{ environmentId: 'selected', expectedRevision: 3 }] };
        const actionPath = '/v1/actions/registries.updates.check';
        const keys = nacl.sign.keyPair();
        let variant: 'missing' | 'substituted' | 'current' = 'missing';
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse((body as { envelope: unknown }).envelope);
            const demand = projectExternalActionRegistryAppUpdateEnvelopeAdmissionV1({ actionId: appBinding.actionId, envelope });
            return { body: { v: 1, token: 'home-app-proof', installationRecipient: installationRecipientAnswerFixture(keys, 'installation-1'), binding: {
                ...appBinding, machineId: 'machine-1', installationId: 'installation-1', custodianAccountId: 'custodian',
                accountEncryptionMode: 'plain', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                ...(variant === 'missing' ? {} : { registryAppUpdateAdmission: variant === 'current' ? demand
                    : { environments: [{ environmentId: 'another', expectedRevision: 3 }] } }),
            } } };
        } });
        homes.answer(serverId, actionPath, { body: { v: 1, actionId: appBinding.actionId,
            requestId: appBinding.requestId, execution: { ok: true, result: { checkedAt: 1, results: [] } } } });
        const captured = account;
        const call = () => executeOriginalAccountActionTransport({ account: captured, accountMode: 'plain', binding: appBinding, input,
            machineCustody: { accountMode: 'plain', installationId: 'installation-1', installationPublicKey: keys.publicKey,
                custodian: { accountId: 'custodian' } } });
        for (const invalid of ['missing', 'substituted'] as const) {
            variant = invalid;
            expect(await call()).toMatchObject({ ok: false, errorCode: 'admission_unavailable' });
        }
        expect(homes.requestsFor(actionPath)).toHaveLength(0);
        variant = 'current';
        expect(await call()).toMatchObject({ ok: true, result: { checkedAt: 1, results: [] } });
        expect(homes.requestsFor(actionPath)).toHaveLength(1);
    });

    it('reads the encrypted Send Machine once and observes its removal before the next admission', async () => {
        const captured = await captureEncryptedActionHome(new Uint8Array(32).fill(81));
        const machineId = 'send-machine';
        const sessionId = 'send-session';
        const actionId = SESSION_MESSAGE_SEND_ACTION_ID_V1;
        await answerExternalActionAccountForHome(homes, serverId, {
            actionId, machineId, sessionId, installationId: 'send-installation', tokenEpoch: 0,
            execute(_input, { requestId }) {
                return { status: 'accepted', localId: requestId };
            },
        });
        const send = (localId: string) => executeOriginalAccountMachineAction({
            account: captured, actionId, requestId: localId, machineId, sessionTarget: { kind: 'session', sessionId },
            input: { sessionId, message: 'Hello', localId, reply: 'none' }, authority: 'present_user',
            invocation: { caller: { kind: 'host' }, authority: 'present_user', surface: 'ui' },
        });

        await expect(send('first-send')).resolves.toEqual({ ok: true, result: { status: 'accepted', localId: 'first-send' } });
        expect(homes.requestsFor('/v1/machines/read-batch')).toHaveLength(1);

        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
            body: await createMachineReadBatchResponseFixture(body, () => null).json(),
        }) });
        await expect(send('second-send')).resolves.toMatchObject({ ok: false, errorCode: 'access_denied' });
        expect(homes.requestsFor('/v1/machines/read-batch')).toHaveLength(2);
        expect(homes.requestsFor(bindExternalActionExecutionAuthorizationHttpPathV1(actionId))).toHaveLength(1);
    });

    it('batches exact Action admission without requesting Machine bodies', async () => {
        const machines = Array.from({ length: 100 }, (_, index) => createPlainMachineRowFixture({ id: `machine-${index}`, accountId: 'owner' }));
        const actionProjection = 'application/json;happier-machine-projection=action-bootstrap';
        const representations: Array<string | null> = [];
        let installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(34));
        homes.answer(serverId, '/v1/machines', { body: machines });
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async (body, { init }) => {
            const projection = new Headers(init?.headers).get('accept');
            representations.push(projection);
            return { body: await createMachineReadBatchResponseFixture(body, id => {
                const machine = machines.find(candidate => candidate.id === id);
                if (!machine) return null;
                return projection === actionProjection ? { ...machine, metadata: null, daemonState: null,
                    installationId: 'same-installation', installationPublicKey: encodeBase64(installation.publicKey) } : machine;
            }).json() };
        } });
        if (!account?.readTransport) throw new Error('Expected captured Account');
        const { readMachineRows } = await import('./machines/machineRowsApi');
        const siblingAccount = await captureLazyActionAccountContext(serverId);
        onTestFinished(() => siblingAccount.dispose());
        const [first, duplicate, second, full] = await Promise.all([
            readOriginalAccountActionMachine(account, 'machine-42'),
            readOriginalAccountActionMachine(siblingAccount, 'machine-42'),
            readOriginalAccountActionMachine(account, 'machine-43'),
            readMachineRows({ readTransport: account.readTransport, machineIds: ['machine-42'] }),
        ]);
        expect(first).toMatchObject({ id: 'machine-42', installationId: 'same-installation', installationPublicKey: installation.publicKey });
        expect(duplicate).toEqual(first);
        expect(second).toMatchObject({ id: 'machine-43' });
        expect(full.get('machine-42')).toMatchObject({ metadata: expect.any(String) });
        expect(homes.requests.filter(request => new URL(request.path, 'https://plugin-transport.test').pathname === '/v1/machines')).toHaveLength(0);
        const requests = homes.requestsFor('/v1/machines/read-batch').map(({ input }, index) => [representations[index], input]);
        expect(requests).toHaveLength(2);
        expect(requests).toContainEqual([actionProjection, { machineIds: ['machine-42', 'machine-43'] }]);
        expect(requests).toContainEqual(['application/json;happier-machine-projection=presence-events-v1', { machineIds: ['machine-42'] }]);

        installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(35));
        expect(await readOriginalAccountActionMachine(account, 'machine-42')).toMatchObject({
            installationId: 'same-installation', installationPublicKey: installation.publicKey,
        });
        expect(homes.requestsFor('/v1/machines/read-batch')).toHaveLength(3);
    });

    it('refuses private Machine discovery without a captured Account read transport', async () => {
        if (!account) throw new Error('Expected captured Account');
        const before = homes.requests.length;
        expect(await readOriginalAccountActionMachine({ ...account, readTransport: undefined }, 'machine-1')).toBeNull();
        expect(homes.requests.slice(before)).toHaveLength(0);
    });

    it('preserves Account page source and version through the real Machine Action envelope', async () => {
        answerOwnedMachine();
        const mountedBinding = { pluginId: 'com.acme.portable', contributionLocalId: 'page', occurrenceId: 'account-custody',
            pluginVersion: '1.0.0', sourceCustody: { kind: 'bundled_first_party' as const,
                packagedRuntime: { kind: 'source_declaration' as const, packageName: '@acme/portable' } } };
        homes.answer(serverId, path, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
            expect(envelope.pluginInvocation).toEqual({ kind: 'mountedPluginSurface', mountedBinding });
            return { body: { v: 1, actionId: binding.actionId, requestId: envelope.requestId,
                execution: { ok: true, result: { completed: true } } } };
        } });
        if (!account) throw new Error('Expected captured Account');
        expect(await executeOriginalAccountMachineAction({ account, machineId: 'machine-1', actionId: binding.actionId,
            requestId: binding.requestId, input: {}, actionCaller: { kind: 'plugin', ...mountedBinding } })).toMatchObject({ ok: true, result: { completed: true } });
    });
    it('carries an Account surface declaration through Action dispatch and the canonical executor into the Machine envelope', async () => {
        const { createActionExecutor } = await import('@happier-dev/protocol/actions');
        const { createActionExecutorBoundaryFixture } = await import('@/dev/testkit/fixtures/actionExecutorBoundary');
        const { dispatchAppPageAction: dispatchPluginSurfaceAction } = await import('@/dev/testkit/harness/appPluginPage');
        const capturedAccount = account;
        if (!capturedAccount) throw new Error('Expected captured Account');
        answerOwnedMachine();
        const mountedBinding = { pluginId: 'com.acme.portable', contributionLocalId: 'page', occurrenceId: 'account-custody',
            pluginVersion: '1.0.0', sourceCustody: { kind: 'bundled_first_party' as const,
                packagedRuntime: { kind: 'source_declaration' as const, packageName: '@acme/portable' } } };
        let receivedInvocation: unknown;
        homes.answer(serverId, '/v1/actions/plugins.list', { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
            receivedInvocation = envelope.pluginInvocation;
            return { body: { v: 1, actionId: 'plugins.list', requestId: envelope.requestId,
                execution: { ok: true, result: { ok: true, kind: 'plugins_list', plugins: [] } } } };
        } });
        const executor = createActionExecutor(createActionExecutorBoundaryFixture({
            // The native plugin-management effect leaves through its real HTTP adapter.
            pluginsDevLoopAction: async ({ actionId, input, context }) => {
                const result = await executeOriginalAccountMachineAction({ account: capturedAccount, machineId: 'machine-1',
                    requestId: 'page-dispatch', actionId, input, actionCaller: context.actionCaller });
                return result.ok ? result.result : result;
            },
        }));
        expect(await dispatchPluginSurfaceAction({ callerPluginId: mountedBinding.pluginId, callerContributionLocalId: 'page',
            callerBinding: mountedBinding, action: 'plugins.list', input: {}, hostAction: { execute: executor.execute } }))
            .toEqual({ ok: true, result: { ok: true, kind: 'plugins_list', plugins: [] } });
        expect(receivedInvocation).toEqual({ kind: 'mountedPluginSurface', mountedBinding });
    });
    it.each(['action_not_admitted', 'action_outcome_unknown'] as const)('preserves request correlation for %s and refuses a mismatched reply', async code => {
        const refusal = projectExternalActionHttpError(code, binding.requestId);
        homes.answer(serverId, path, { status: refusal.statusCode, body: refusal.payload });
        expect(await execute()).toMatchObject({ ok: false, errorCode: code, details: { requestId: binding.requestId } });
        homes.answer(serverId, path, { status: refusal.statusCode,
            body: projectExternalActionHttpError(code, 'another-request').payload });
        if (!account) throw new Error('Expected captured Account');
        expect(await executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding, input: {} }))
            .toMatchObject({ ok: false, errorCode: 'invalid_action_output' });
    });

    it('projects native optional members before the strict envelope for other app Action families', async () => {
        homes.answer(serverId, path, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
            expect(envelope.input).toEqual({ machineId: 'machine-1', pluginId: 'example.plugin',
                options: { enabled: false, selection: null } });
            return { body: { v: 1, actionId: binding.actionId, requestId: binding.requestId,
                execution: { ok: true, result: { completed: true } } } };
        } });
        if (!account) throw new Error('Expected captured Account');
        expect(await executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding, input: {
            machineId: 'machine-1', pluginId: 'example.plugin', optional: undefined,
            options: { optional: undefined, enabled: false, selection: null },
        } })).toEqual({ ok: true, result: { completed: true } });
        expect(homes.requestsFor(path)).toHaveLength(1);
    });

    it.each([new Map(), [undefined], { callback: () => true }])('refuses genuinely non-JSON input before HTTP issuance (%j)', async invalid => {
        if (!account) throw new Error('Expected captured Account');
        const onTransportIssued = vi.fn();
        expect(await executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding,
            input: { invalid }, onTransportIssued })).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
        expect(homes.requestsFor(path)).toEqual([]);
        expect(onTransportIssued).not.toHaveBeenCalled();
    });

    it('keeps non-spawn Action lifetime independent from the Session startup budget', async () => {
        let release!: () => void;
        homes.answer(serverId, path, { respondAfter: new Promise<void>(resolve => { release = resolve; }),
            body: { v: 1, actionId: binding.actionId, requestId: binding.requestId,
                execution: { ok: true, result: { completed: true } } } });
        if (!account) throw new Error('Expected captured Account');
        vi.useFakeTimers();
        let settled = false;
        const pending = executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding,
            input: { machineId: 'machine-1', pluginId: 'example.plugin' }, authority: 'present_user' })
            .finally(() => { settled = true; });
        await waitForHomeGovernance(() => expect(homes.requestsFor(path)).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(readSpawnSessionRpcTimeoutMsFromEnv() + 1);
        expect(settled).toBe(false);
        release();
        await expect(pending).resolves.toEqual({ ok: true, result: { completed: true } });
    });

    it('preserves the typed daemon refusal while keeping the effect outcome uncertain', async () => {
        const diagnostic = { reason: 'daemon_rpc_refused', errorCode: 'RPC_FORBIDDEN' };
        homes.answer(serverId, path, { status: 502, body: { error: 'invalid_request', code: 'action_outcome_unknown',
            requestId: binding.requestId, diagnostic } });
        expect(await execute()).toMatchObject({ ok: false, errorCode: 'action_outcome_unknown', details: { diagnostic } });
    });

    describe('protected approval decision HTTP responses', () => {
        const decisionBinding = { ...binding, actionId: APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, requestId: 'decision-1' };
        const decisionPath = `/v1/actions/${decisionBinding.actionId}`;
        let material: { type: 'dataKey'; machineKey: Uint8Array };
        beforeEach(async () => {
            const captured = await captureEncryptedActionHome(new Uint8Array(32).fill(19));
            const { encryption } = await captured.resolveAccountEncryption();
            if (!encryption) throw new Error('Expected protected decision material');
            material = { type: 'dataKey', machineKey: encryption.getContentPrivateKey() };
        });

        function decide() {
            if (!account) throw new Error('Expected captured Account');
            return executeOriginalAccountActionTransport({ account, accountMode: 'e2ee', binding: decisionBinding,
                input: { artifactId: 'approval-1', decision: 'approve' }, authority: 'present_user' });
        }

        const plainText = 'upstream connection failed';
        const html = '<html><body>internal gateway error</body></html>';
        const gatewayReplies = [502, 503, 504].flatMap(status => [
            { status, contentType: 'text/plain', body: plainText },
            { status, contentType: 'text/html', body: html },
        ]);

        it.each([...gatewayReplies, { status: 200, contentType: 'text/plain', body: plainText }])(
            'classifies HTTP $status with a $contentType body after a protected decision', async ({ status, contentType, body }) => {
                setRuntimeFetch((input, init) => String(input) === `${encryptedHomeUrl}${decisionPath}`
                    ? Promise.resolve(new Response(body, { status, headers: { 'content-type': contentType } }))
                    : homes.request(input, init));
                try {
                    const result = await decide();
                    expect(result).toMatchObject({ ok: false, errorCode: status === 200 ? 'invalid_action_output' : 'outcome_unknown' });
                    if (status !== 200) {
                        expect(result).toMatchObject({ failureCause: { httpStatus: status } });
                        expect(result).not.toHaveProperty('effectAttempted');
                        expect(JSON.stringify(result)).not.toContain(body);
                        expect(readActionOutputDiagnostic(result)?.exception).toBeUndefined();
                    }
                } finally {
                    installHomeGovernanceBoundaries(homes);
                }
            },
        );

        it('still opens the protected decision response', async () => {
            const execution = { ok: true as const, result: { status: 'executed' } };
            homes.answer(serverId, decisionPath, { select: body => {
                const envelope = ExternalActionRequestEnvelopeV2Schema.parse(body);
                return { body: prepareExternalActionResponseV2({ binding: decisionBinding, request: envelope,
                    material, randomBytes: getRandomBytes, executedMachineId: 'machine-1', execution }).response };
            } });
            expect(await decide()).toEqual(execution);
        });
    });

    it('keeps the server’s empty post-dispatch 502 acknowledgement loss uncertain', async () => {
        // An older loaded Home sends this exact empty response after its daemon
        // dispatcher reports submitted_unknown, without a retry.
        homes.answer(serverId, path, { status: 502 });
        expect(await execute()).toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
    });

    it('returns a typed refusal when an effect cannot reach Home before issuance', async () => {
        if (!account) throw new Error('Expected captured Account');
        const disconnected = { ...account, requestEffectReceipt: async () => { throw new TypeError('Failed to fetch'); } };
        const result = await executeOriginalAccountActionTransport({ account: disconnected, accountMode: 'plain', binding,
            input: { machineId: 'machine-1', pluginId: 'example.plugin' }, authority: 'present_user' });
        expect(result).toMatchObject({ ok: false, errorCode: 'server_unreachable', effectAttempted: false,
            failureCause: { phase: 'external_action.http.execute', errorClass: 'TypeError' } });
        expect(homes.requestsFor(path)).toHaveLength(0);
    });

    it('keeps an issued Action uncertain when its HTTP observer loses the response', async () => {
        homes.answer(serverId, path, { dispatchThenFail: true });
        const result = await execute();
        expect(result).toMatchObject({ ok: false, errorCode: 'outcome_unknown',
            failureCause: { phase: 'external_action.http.execute', errorClass: 'TypeError', errorCode: null, httpStatus: null } });
        expect(readActionOutputDiagnostic(result)).toMatchObject({
            exception: { errorClass: 'TypeError', message: expect.any(String) },
        });
        expect(JSON.stringify(result)).not.toContain('Failed to fetch');
    });

    it('rejoins the same signed rollback request after losing the first response', async () => {
        if (!account) throw new Error('Expected captured Account');
        const rollback = { ...binding, actionId: 'deployments.rollback', requestId: 'rollback-press' } as const;
        const route = '/v1/actions/deployments.rollback';
        const recovery: import('./externalActionAccountTransport').UiActionResponseRecovery = {};
        let issued: unknown;
        const refusal = { ok: false, errorCode: 'action_interactive_review_required', error: 'action_interactive_review_required' };
        homes.answer(serverId, route, { select: body => {
            if (issued === undefined) {
                issued = body;
                return { dispatchThenFail: true };
            }
            expect(body).toEqual(issued);
            return { body: { v: 1, actionId: rollback.actionId, requestId: rollback.requestId, execution: refusal } };
        } });
        expect(await executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding: rollback,
            input: { serverId: rollback.serverIdentityId, environmentId: 'env', deploymentId: 'old', requestKey: 'rollback-press' },
            responseRecovery: recovery })).toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
        expect(homes.requestsFor(route)).toHaveLength(1);
        account.dispose();
        account = await captureLazyActionAccountContext(serverId);
        const readApproval = vi.fn(async () => null);
        expect(await recovery.resume?.({ account, readApproval })).toMatchObject(refusal);
        expect(readApproval).toHaveBeenCalledTimes(1);
        expect(homes.requestsFor(route)).toHaveLength(2);
    });

    it('returns an admitted rollback approval from the owner with no second Action POST', async () => {
        if (!account) throw new Error('Expected captured Account');
        const rollback = { ...binding, actionId: 'deployments.rollback', requestId: 'rollback-press' } as const;
        const route = '/v1/actions/deployments.rollback';
        const recovery: import('./externalActionAccountTransport').UiActionResponseRecovery = {};
        homes.answer(serverId, route, { dispatchThenFail: true });
        expect(await executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding: rollback,
            input: { serverId: rollback.serverIdentityId, environmentId: 'env', deploymentId: 'old' },
            responseRecovery: recovery })).toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
        const { deriveApprovalRequestSourceIdFromIdentityV1 } = await import('@happier-dev/protocol/approvals/creation');
        const { deriveAccountScopedArtifactIdV1 } = await import('@happier-dev/protocol/artifacts/idScope');
        const artifactId = deriveAccountScopedArtifactIdV1(rollback.accountId, deriveApprovalRequestSourceIdFromIdentityV1({
            homeId: rollback.serverIdentityId, accountId: rollback.accountId, requesterId: rollback.accountId,
            actionId: rollback.actionId, requestId: rollback.requestId, target: rollback.target,
        }));
        const accepted = { ok: true, result: { kind: 'approval_request_created', artifactId, actionId: rollback.actionId } } as const;
        const readApproval = vi.fn(async () => accepted);
        expect(await recovery.resume?.({ account, readApproval })).toEqual(accepted);
        expect(readApproval).toHaveBeenCalledExactlyOnceWith(artifactId, rollback.requestId);
        expect(homes.requestsFor(route)).toHaveLength(1);
    });

    it('retains the response body read failure after an Action was issued', async () => {
        let rejectBody!: (error: unknown) => void;
        const bodyAfter = new Promise<void>((_resolve, reject) => { rejectBody = reject; });
        homes.answer(serverId, path, { bodyAfter,
            body: { v: 1, actionId: binding.actionId, requestId: binding.requestId,
                execution: { ok: true, result: { completed: true } } } });
        const pending = execute();
        await waitForHomeGovernance(() => expect(homes.requestsFor(path)).toHaveLength(1));
        rejectBody(new TypeError('Failed to read Action response'));
        const result = await pending;
        expect(result).toMatchObject({ ok: false, errorCode: 'outcome_unknown',
            failureCause: { phase: 'external_action.http.execute', errorClass: 'TypeError', errorCode: null, httpStatus: null } });
        expect(readActionOutputDiagnostic(result)).toMatchObject({
            exception: { errorClass: 'TypeError', message: expect.any(String) },
        });
        expect(JSON.stringify(result)).not.toContain('Failed to read Action response');
    });

    it('retains canonical uncertainty when an issued write exhausts its caller-owned budget', async () => {
        let release!: () => void;
        homes.answer(serverId, path, { respondAfter: new Promise<void>(resolve => { release = resolve; }),
            body: { v: 1, actionId: binding.actionId, requestId: binding.requestId,
                execution: { ok: true, result: { completed: true } } } });
        if (!account) throw new Error('Expected captured Account');
        vi.useFakeTimers();
        const timeoutMs = readSpawnSessionRpcTimeoutMsFromEnv();
        const pending = executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding,
            input: { machineId: 'machine-1', pluginId: 'example.plugin' }, authority: 'present_user', timeoutMs });
        try {
            await waitForHomeGovernance(() => expect(homes.requestsFor(path)).toHaveLength(1));
            await vi.advanceTimersByTimeAsync(timeoutMs + 1);
            await expect(pending).resolves.toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
            expect(homes.requestsFor(path)).toHaveLength(1);
        } finally { release(); }
    });

    it.each([
        { status: 200 },
        { status: 502, body: { notAnActionResponse: true } },
    ])('does not reinterpret another malformed response as known acknowledgement loss (%j)', async answer => {
        homes.answer(serverId, path, answer);
        expect(await execute()).toMatchObject({ ok: false, errorCode: 'invalid_action_output' });
    });

    it.each(['invalid_envelope', 'project_requester_home_unavailable'] as const)('preserves a schema-valid pre-dispatch refusal (%s) instead of making it uncertain', async code => {
        const refusal = projectExternalActionHttpError(code, binding.requestId);
        homes.answer(serverId, path, { status: refusal.statusCode, body: refusal.payload });
        expect(await execute()).toMatchObject({ ok: false, errorCode: code });
    });
});


it.each([{ code: 'target_not_local', stage: 'effect' }, { code: 'credential_scope_denied', stage: 'effect' },
    { code: 'target_not_local', stage: 'mint' }, { code: 'credential_scope_denied', stage: 'mint' }] as const)('keeps closed cause, phase and request correlation for $code at $stage', async ({ code, stage }) => {
    const failureCause = { phase: 'execution_authorization', errorClass: 'Error', errorCode: 'RPC_FORBIDDEN', httpStatus: 403 } as const;
    const refusal = code === 'credential_scope_denied'
        ? projectExternalActionHttpError(code, binding.requestId, undefined, { admissionStage: 'daemon_rpc', errorCode: 'RPC_FORBIDDEN', failureCause })
        : projectExternalActionHttpError(code, binding.requestId, undefined, undefined, 'target_installation', undefined, failureCause);
    homes.answer(serverId, stage === 'mint' ? `${path}/execution-authorization` : path, { status: refusal.statusCode, body: refusal.payload });
    if (!account) throw new Error('Expected captured Account');
    const result = stage === 'mint' ? await executeOriginalAccountActionTransport({ account, accountMode: 'plain', binding, input: {}, authority: 'present_user',
        machineCustody: { accountMode: 'plain', installationId: 'installation-1', custodian: { accountId: 'foreign-owner' },
            installationPublicKey: nacl.box.keyPair().publicKey } }) : await execute();
    expect(result).toMatchObject({ ok: false, errorCode: code, requestId: binding.requestId, failureCause,
        ...(code === 'target_not_local' ? { details: { phase: 'target_installation' } } : {}) });
});

it('keeps an outer-only V1 execution failure correlation after matching the response', async () => {
    homes.answer(serverId, path, { body: { v: 1, actionId: binding.actionId, requestId: binding.requestId,
        execution: { ok: false, errorCode: 'target_not_local', error: 'target_not_local' } } });
    expect(await execute()).toMatchObject({ ok: false, requestId: binding.requestId, errorCode: 'target_not_local' });
});


it.each([true, false])('keeps closed cause but binds encrypted diagnostic adoption to the issued request (%s)', async correlated => {
    const captured = await captureEncryptedActionHome(new Uint8Array(32).fill(13));
    const diagnostic = { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' };
    homes.answer(serverId, path, { status: 409, body: { error: 'invalid_request', code: 'target_unavailable', diagnostic,
        ...(correlated ? { requestId: binding.requestId } : {}) } });
    const result = await executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee', binding, input: {} });
    expect(result).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    if (correlated) expect(result).toMatchObject({ details: diagnostic });
    else expect(result).not.toHaveProperty('details');
});

describe("a Sync link of an encrypted person on another person's computer", () => {
    const secret = new Uint8Array(32).fill(71);
    const contentPolicy = { v: 1 as const, selection: 'all_files' as const, extraIgnorePatterns: [], extraIncludePatterns: [] };
    const policy = { ...contentPolicy, policyDigest: computeWorkspaceSyncPolicyDigest(contentPolicy) };
    const ref = (id: string) => ({ id, serverId: binding.serverIdentityId, machineId: 'machine-1', rootPath: `/${id}`, createdAtMs: 1 });

    async function mount(actionId: 'workspace.sync.relationship.create' | 'workspace.sync.relationship.terminate', links: readonly string[]) {
        const { sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const captured = await captureEncryptedActionHome(secret);
        const cipher = createProjectAccountRowCipherV1({ mode: 'e2ee', writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
            material: { type: 'legacy', secret }, randomBytes: getRandomBytes });
        const relationships = links.map(relationshipId => WorkspaceSyncRelationshipV1Schema.parse({ v: 1, relationshipId, controllerMachineId: 'machine-1',
            alphaWorkspaceRefId: 'source', betaWorkspaceRefId: relationshipId === 'private-link' ? 'private' : 'target',
            mode: 'keep_both_in_sync', contentPolicy: policy, enabled: true, createdAtMs: 1, updatedAtMs: 1 }));
        const rows = new Map<string, ProjectAccountRowV1>();
        const put = (row: ProjectAccountRowV1) => rows.set(buildProjectAccountRowPhysicalKeyV1(row.key), row);
        for (const id of ['source', 'target', 'private']) {
            const key = { kind: 'workspace-ref' as const, serverId: binding.serverIdentityId, id };
            put({ key, revision: 0, content: cipher.seal({ key, value: ref(id) }) });
        }
        const graphKey = { kind: 'relationship-graph' as const };
        put({ key: graphKey, revision: 0, content: cipher.seal({ key: graphKey, value: { relationships } }) });
        homes.answer(serverId, '/v1/account/project-rows/list', { select: () => ({ body: { status: 'listed', coverage: 'complete', rows: [...rows.values()] } }) });
        homes.answer(serverId, '/v1/account/project-rows/mutate', { select: body => {
            const updated = ProjectAccountRowMutationRequestV1Schema.parse(body).mutations.map(item => ({ key: item.key,
                revision: (rows.get(buildProjectAccountRowPhysicalKeyV1(item.key))?.revision ?? -1) + 1, content: item.content }));
            updated.forEach(put);
            return { body: { status: 'updated', rows: updated, cursor: 1 } };
        } });
        await homes.setActionPolicy(serverId, actionId, 'ui', 'allowed');
        homes.answer(serverId, '/v2/account/settings', { body: { version: 7, content: { t: 'encrypted',
            c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', randomBytes: getRandomBytes,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: { type: 'legacy', secret },
                payload: { actionsSettingsV1: { v: 1, actions: { [actionId]: { approvalRequiredSurfaces: [] } } } },
            }) } } });
        const installation = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
        const root = { ...binding, actionId, requestId: 'sync-press' };
        const installationId = 'custodian-installation';
        homes.answer(serverId, bindExternalActionExecutionAuthorizationHttpPathV1(actionId), { select: body => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'home-sync-proof', binding: { ...root, machineId: 'machine-1', installationId, admittedMachineRole: 'use',
                accountEncryptionMode: 'e2ee', custodianAccountId: 'custodian',
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}) },
                installationRecipient: installationRecipientAnswerFixture(installation, installationId) } };
        } });
        const opening = { machineId: 'machine-1', installationId, serverIdentityId: root.serverIdentityId,
            installationXWing: installationXWingFixture(installation.secretKey), includeInvocation: true as const };
        const readLinks = () => {
            const graph = rows.get(buildProjectAccountRowPhysicalKeyV1(graphKey))!;
            const opened = cipher.open(graphKey, graph.content!);
            return 'relationships' in opened.value ? opened.value.relationships.map(value => value.relationshipId) : [];
        };
        return { opening, readLinks, root, answer: (select: Parameters<typeof homes.answer>[2]) => homes.answer(serverId, `/v1/actions/${actionId}`, select),
            execute: (input: unknown) => executeOriginalAccountActionTransport({ account: captured, accountMode: 'e2ee', binding: root, input,
                authority: 'present_user', invocation: { surface: 'ui', authority: 'present_user', caller: { kind: 'host' } },
                machineCustody: { accountMode: 'e2ee', installationId, installationPublicKey: installation.publicKey, custodian: { accountId: 'custodian' } } }) };
    }

    it('sends the two folders of a new link without a key and takes the link back when the computer refuses it', async () => {
        const app = await mount('workspace.sync.relationship.create', ['private-link']);
        const seen: unknown[] = [];
        app.answer({ select: body => {
            const { executionAuthorization } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            const box = openExternalActionRequesterAccountContextV1({ ...app.opening, authorization: executionAuthorization!, purpose: { kind: 'external_action' } });
            seen.push({ folders: box?.workspaceSyncRows?.workspaceRefs.map(value => value.id), link: box?.workspaceSyncRows?.relationship,
                hasEncryptionKey: box != null && 'encryption' in box.credentials, accountLinks: app.readLinks().length });
            const refusal = projectExternalActionHttpError('credential_scope_denied');
            return { status: refusal.statusCode, body: refusal.payload };
        } });
        expect(await app.execute({ v: 1, sourceWorkspaceRefId: 'source', targetMachineId: 'machine-1', targetPath: '/target',
            mode: 'keep_both_in_sync', contentPolicy: policy, destinationIntent: 'use_existing' })).toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
        expect(seen).toEqual([{ folders: ['source', 'target'], link: undefined, hasEncryptionKey: false, accountLinks: 2 }]);
        expect(app.readLinks()).toEqual(['private-link']);
    });

    it('sends the named link with Stop and removes only that link once the computer stopped it', async () => {
        const app = await mount('workspace.sync.relationship.terminate', ['named-link', 'private-link']);
        const seen: unknown[] = [];
        app.answer({ select: body => {
            const { envelope, executionAuthorization } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            if (!executionAuthorization || envelope.v !== 2) throw new Error('Expected the encrypted Stop');
            const box = openManagedControllerActionCodecV1({ ...app.opening, authorization: executionAuthorization });
            if (!box) throw new Error('Expected the installation packet');
            seen.push(box.workspaceSyncRows);
            return { body: prepareExternalActionResponseV2({ request: envelope, binding: projectExternalActionEncryptionBindingV2(executionAuthorization.binding),
                executedMachineId: 'machine-1', material: box.material, randomBytes: getRandomBytes,
                execution: { ok: true, result: { v: 1, relationshipId: 'named-link', terminated: true } } }).response };
        } });
        expect(await app.execute({ relationshipId: 'named-link', controllerMachineId: 'machine-1' })).toMatchObject({ ok: true });
        expect(seen).toEqual([expect.objectContaining({ workspaceRefs: [ref('source'), ref('target')],
            relationship: expect.objectContaining({ relationshipId: 'named-link' }) })]);
        expect(app.readLinks()).toEqual(['private-link']);
    });
});
