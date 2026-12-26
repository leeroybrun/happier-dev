import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import rawAxios from 'axios';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { afterAll, expect, it, onTestFinished, vi } from 'vitest';

import { AccountSettingsSchema } from '@happier-dev/protocol/account/settings/accountSettings';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { ACTION_OPERATION_RPC_METHODS_V1, ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/methodsV1';
import { computeAccountPqBindingDigestV1 } from '@happier-dev/protocol/auth/accountRecoveryRotation';
import { prepareAutomationArmingGrantV1, projectArmedWorkflowRunMaterialV1 } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import { projectRequesterRolesV1 } from '@happier-dev/protocol/prompts/roles/requesterRolesV1';
import { deriveAutomationOccurrenceKeyV1 } from '@happier-dev/protocol/automations/automationOccurrenceV1';
import { serializeAutomationStoredWorkflowDefinitionRecipeV2 } from '@happier-dev/protocol/automations/automationWorkflowRecipeV2';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { deriveAccountMlDsa65PublicKey, signAccountMlDsa65, signInitialAccountMlDsa65Proof } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { sealSavedSecretResourceRecipientEnvelopesV1, sealSavedSecretResourceStoredContentV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { createAccountProviderActionExecuteV1 } from '@happier-dev/protocol/providers/connections/accountProviderActionV1';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, type ProviderConnectionsCatalogV1 } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { parseProviderActionRequestV1 } from '@happier-dev/protocol/providers/providerActionsV1';
import { SessionModelSelectionV2Schema } from '@happier-dev/protocol/providers/selection/v2';
import { readRunProvidersV1 } from '@happier-dev/protocol/workflows/workflowRunProvidersV1';
import { createCanonicalJsonSigningInput } from '@happier-dev/protocol/crypto/canonicalJson';
import { AccountPqCurrentBindingProofSchema } from '@happier-dev/protocol/crypto/accountPqCurrentBinding';
import { deriveAccountContentRootV2, deriveAccountSigningSeedV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient, loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { signRestrictedArmingDelegationV1 } from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import { MACHINE_ACCESS_CLASS_READ_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { computeMachineInstallationKeyFingerprintV1 } from '@happier-dev/protocol/machines/identity/installationKeySchemas';
import { signMachineInstallationXWingKeyV1 } from '@happier-dev/protocol/machines/identity/installationXWingKeySignatureV1';
import { ManagedBootstrapRegistrationV1Schema } from '@happier-dev/protocol/machines/enrollmentV1';
import { MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { sealManagedMachinePresetContentV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';
import { PRIVATE_PROVISION_BROKER_ARM_HTTP_PATH_V1, derivePrivateProvisionBrokerIdsV1 } from '@happier-dev/protocol/machines/managed/privateProvisionBrokerV1';
import { bindHomeDomainActionHttpRequestV1 } from '@happier-dev/protocol/actions/homeDomainActionFamily';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { WorkflowDefinitionV1Schema } from '@happier-dev/protocol/workflows/workflowV1';
import { WorkflowInvocationListResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { WORKFLOW_ANSWER_META_KEY_V1 } from '@happier-dev/protocol/sessions/messages/sessionMessageMeta';
import { openExternalActionRequesterAccountContextV1, sealExternalActionRequesterAccountContextV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { SessionMessageReplyProgressV1Schema } from '@happier-dev/protocol/sessions/messages/sessionMessageReplyV1';
import { SessionStoredMessageContentSchema } from '@happier-dev/protocol/sessions/messages/sessionStoredMessageContent';

import { installVitestRnShim } from '../../../../ui/sources/dev/vitestRnShim';

installVitestRnShim();
vi.mock('react-native-unistyles', async () => (await import('../../../../ui/sources/dev/testkit/runtime/unistylesRuntime')).createUnistylesRuntime());
vi.mock('@shopify/react-native-skia', async () => (await import('../../../../ui/sources/dev/testkit/mocks/reactNativeSkia')).createReactNativeSkiaMock());
vi.mock('expo-updates', async () => (await import('../../../../ui/sources/dev/testkit/mocks/expoUpdates')).createExpoUpdatesMock());

import { ApiMachineClient } from '@/api/apiMachine';
import axios from '@/api/client/credentialAxios';
import { createSessionDataKeyCipher } from '@/api/encryption';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { openResourceDataKeyEnvelope } from '@/api/encryption/resourceDataKey';
import { readCurrentContributionRegistry } from '@/agent/catalog/snapshot';
import { captureSessionLaunchControlMetadata, createSessionMetadata } from '@/agent/runtime/createSessionMetadata';
import { registerAndPersistRestrictedBootstrapEnrollment, verifyRestrictedBootstrapEnrollment } from '@/auth/restrictedBootstrapEnrollment';
import { readRestrictedMachineCredentialScope } from '@/auth/restrictedMachineCredentialScope';
import { configuration } from '@/configuration';
import { createAutomationClaimClient } from '@/daemon/automation/automationClaimClient';
import { readOrCreateDeviceLocalSecretStorage } from '@/daemon/deviceLocalSecretStorage';
import { createRequesterAccountOperationContext } from '@/daemon/externalActions/executionAdmission';
import { buildInstallationProofForMachine } from '@/daemon/identity/proof';
import { readInstallationXWingPublicKey } from '@/daemon/identity/readInstallationXWingPublicKey';
import { readOrCreateInstallationIdentity, readOrCreateInstallationXWingSeed } from '@/daemon/identity/store';
import { installDaemonMachineAdmissionTransport } from '@/daemon/machineAdmissionTransport';
import { readConfirmedRestrictedMachineInstallation } from '@/daemon/machineIdentity/pairedInstallationBinding';
import { listSessionMarkers, writeSessionMarker } from '@/daemon/sessionRegistry';
import { mintSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { commitDaemonLaunchSession } from '@/daemon/spawn/commitDaemonLaunchSession';
import { persistAcceptedSpawnMarker } from '@/daemon/spawn/persistAcceptedSpawnMarker';
import { readScopedSessionRequester } from '@/daemon/spawn/scopedSessionLaunch';
import { activateSessionsRoleForMachineClient } from '@/daemon/testkit/sessionsRole.testkit';
import { createProductionDaemonWorkflowRuntime } from '@/daemon/workflows/daemonRuntime';
import { prepareHeldWorkflowSessionStart, signAsThisComputer } from '@/daemon/workflows/heldWorkflowSessionStart';
import { bindRestrictedStartToCredentials } from '@/daemon/workflows/restrictedWorkflowRunClaimPlaintext';
import { createInstalledRestrictedWorkflowFirstStartWorker } from '@/daemon/workflows/runInstalledRestrictedWorkflowFirstStart';
import type { WorkflowSessionStartup } from '@/daemon/workflows/sessionStepExecutor';
import { runObservedWorkflowSessionStartup } from '@/daemon/workflows/workflowSessionStartup';
import { createWorkflowRunStorageClient } from '@/daemon/workflows/workflowRunStorageClient';
import { createDaemonPluginRuntimeOwner } from '@/plugins/daemon/runtimeOwner';
import { resolveAutomationWorkerAccountEncryption } from '@/plugins/runtime/automations/automationAccountCurrentness';
import type { StablePluginConnectedAccountsOwner } from '@/plugins/runtime/invocation/services/connectedAccounts';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { registerDaemonContributionRegistryProjectionHandler } from '@/rpc/handlers/daemonContributionRegistryProjection';
import { createCliWorkflowTriggerActions } from '@/session/actions/workflowTriggers';
import { createWorkflowRunActionOwner } from '@/session/actions/workflowRunActions';
import type { SpawnSessionOptions, SpawnSessionResult } from '@/session/shared/spawnSessionContract';
import { createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import { enrollBrokerPermissionAlerts, openBrokerAgentPermission } from './brokerAgentPermission.testkit';
import { registerAuthPingRoute } from '../../../../server/sources/app/api/routes/auth/registerAuthPingRoute';
import { registerSessionReadBatchRoute } from '../../../../server/sources/app/api/routes/session/registerSessionReadBatchRoute';

import { accessKeysRoutes } from '../../../../server/sources/app/api/routes/accessKeys/accessKeysRoutes';
import { accountRoutes } from '../../../../server/sources/app/api/routes/account/accountRoutes';
import { registerExternalActionRoutes } from '../../../../server/sources/app/api/routes/actions/registerExternalActionRoutes';
import { registerAutomationActionIndexRoutes } from '../../../../server/sources/app/api/routes/automations/registerAutomationActionIndexRoutes';
import { registerAutomationV3Routes } from '../../../../server/sources/app/api/routes/automations/registerAutomationV3Routes';
import { registerTeamRoutes } from '../../../../server/sources/app/teams/registerTeamRoutes';
import { registerWorkflowRunStorageRoutes } from '../../../../server/sources/app/api/routes/automations/registerWorkflowRunStorageRoutes';
import { readAdmittedPrivateProvisionPress } from '../../../../server/sources/app/automations/automationRunPresetPlacement';
import { emitHostedPresetWake } from '../../../../server/sources/app/automations/automationScheduleWake';
import { featuresRoutes } from '../../../../server/sources/app/api/routes/features/featuresRoutes';
import { homeGovernanceRoutes } from '../../../../server/sources/app/api/routes/home/homeGovernanceRoutes';
import { machinesRoutes } from '../../../../server/sources/app/api/routes/machines/machinesRoutes';
import { sessionPendingRoutes } from '../../../../server/sources/app/api/routes/session/pendingRoutes';
import { registerSessionCreateOrLoadRoute } from '../../../../server/sources/app/api/routes/session/registerSessionCreateOrLoadRoute';
import { registerSessionListingRoutes } from '../../../../server/sources/app/api/routes/session/registerSessionListingRoutes';
import { registerSessionMessageRoutes } from '../../../../server/sources/app/api/routes/session/registerSessionMessageRoutes';
import { registerSessionPatchRoute } from '../../../../server/sources/app/api/routes/session/registerSessionPatchRoute';
import { registerSessionSecretGrantRoutes } from '../../../../server/sources/app/api/routes/session/registerSessionSecretGrantRoutes';
import { registerSessionTurnMutationRoute } from '../../../../server/sources/app/api/routes/session/registerSessionTurnMutationRoute';
import { encodedMachineEnvelope } from '../../../../server/sources/app/api/socket/machinePublication';
import { machineUpdateHandler, observeMachineAliveFromSocket } from '../../../../server/sources/app/api/socket/machineUpdateHandler';
import { VERIFIED_MACHINE_INSTALLATION_ID_SOCKET_DATA_KEY } from '../../../../server/sources/app/api/socket/machineSocketInstallationProof';
import { createAuthenticatedFakeSocket, createSocketRoomDiscoveryHarness, getSocketHandler } from '../../../../server/sources/app/api/testkit/socketHarness';
import { enableAuthentication } from '../../../../server/sources/app/api/utils/enableAuthentication';
import { eventRouter } from '../../../../server/sources/app/events/eventRouter';
import { auth } from '../../../../server/sources/app/auth/auth';
import { createBrokerTestDatabase } from '../../../../server/sources/app/deployments/privateBroker/privateBroker.testFixture';
import { createPrivateDeploymentBroker } from '../../../../server/sources/app/deployments/privateBroker/privateDeploymentBroker';
import { computeProviderSettings } from '../../../../server/sources/app/deployments/privateBroker/privateProvisionBroker.testFixture';
import { readSavedSecretAudienceRecipientEnvelopeCensusInTx } from '../../../../server/sources/app/encryption/savedSecretRecipientEnvelopeCensus';
import { storeOpaquePresetLaunch } from '../../../../server/sources/app/machines/managed/managedRows';
import { registerPluginAvailabilityRoutes } from '../../../../server/sources/app/plugins/availability/routes';
import { recordSandboxCreditEntryInTx } from '../../../../server/sources/app/sandboxes/sandboxLedger';
import { createPresentUserSessionAccessAuthentication } from '../../../../server/sources/app/session/access/sessionAccessAuthentication.testkit';
import { materializeNextPendingMessage, resolveAcceptedPendingDelivery, settlePendingInputAdmission } from '../../../../server/sources/app/session/pending/pendingMessageService';
import { applySessionTurnMutation } from '../../../../server/sources/app/session/sessionWriteService';
import { createBoatWeb } from '../../../../server/sources/app/workers/hostedBoatWeb.testkit';
import { homeGuestCliEnv } from '../../../../server/sources/app/workers/hostedE2bWeb.testkit';
import { createHostedPlainGuest } from '../../../../server/sources/app/workers/hostedPlainGuest.testkit';
import { startHostedPresetWorker } from '../../../../server/sources/app/workers/hostedPresetWorker';
import { db } from '../../../../server/sources/storage/db';
import { inTx } from '../../../../server/sources/storage/inTx';
import { HAPPIER_CLOUD_TERMS_VERSION } from '@happier-dev/protocol/auth/hostedTermsAcceptance';
import { sealQualifiedConnectedAccountContentEnvelope } from '@happier-dev/protocol/connect/qualifiedConnectedAccountContentEnvelope';
import { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { openMachineSessionSecretGrantV1 } from '@happier-dev/protocol/deployments/machineSessionSecretGrantV1';
import { createSavedSecretResourceInTx, readOwnedHostedCredentialPinInTx } from '../../../../server/sources/app/account/savedSecrets/savedSecretResourceService';
import { mutateQualifiedConnectedServiceCredential } from '../../../../server/sources/app/api/routes/connect/qualifiedConnectedAccounts/credentialRepository';
import { recordMachineAlive } from '../../../../server/sources/app/presence/presenceRecorder';
import { stopLocalMachinePresenceTimeout } from '../../../../server/sources/app/presence/timeout';
import { createLightSqliteHarness } from '../../../../server/sources/testkit/lightSqliteHarness';
import { createRotatedE2eeAccount } from '../../../../server/sources/testkit/rotatedAccount';

const homeId = `srv_${'h'.repeat(32)}`;
const presetId = 'preset-a';
const brokerId = 'private-broker';
const brokerOrigin = 'https://broker.example.test';
const agent = { pluginId: 'happier.agent.claude', localId: 'claude' };
const account = { service: { pluginId: 'happier.agent.claude', localId: 'anthropic' }, accountId: 'my-claude-key' };
const personsPhone = 'ExponentPushToken[the-persons-phone]';
// Only the external push service is replaced.
const sendPush = vi.hoisted(() => vi.fn(async (messages: unknown[]) => messages.map(() => ({ status: 'ok' }))));
vi.mock('expo-server-sdk', () => ({ Expo: class {
  static isExpoPushToken() { return true; }
  chunkPushNotifications(messages: unknown[]) { return [messages]; }
  async sendPushNotificationsAsync(messages: unknown[]) { return await sendPush(messages); }
  async getPushNotificationReceiptsAsync() { return {}; }
} }));
const random = (length: number) => new Uint8Array(randomBytes(length));

/** The daemon starts its plugins once, right after it signed in. A process can't start them twice. */
let plugins: Promise<unknown> | undefined;
const startPlugins = () => plugins ??= (async () => {
  const unused = async (): Promise<never> => { throw new Error('No connected account is used here'); };
  const connectedAccounts: StablePluginConnectedAccountsOwner = { getBinding: unused, requestSelection: unused, materialize: unused,
    listAccounts: unused, materializeListedAccount: unused, watch: () => { throw new Error('No connected account is used here'); } };
  await createDaemonPluginRuntimeOwner({ happyHomeDir: configuration.happyHomeDir, staleCandidateCleanup: 'disabled',
    reloadController: pluginReloadController, connectedAccounts }).initialize();
  // It could not ask yet which plugins the person uses: it holds no Run.
  expect(Object.values(pluginReloadController.getState().activeRegistry?.contributes.pluginEnablementById ?? {})
    .every(({ unavailableCode }) => unavailableCode === 'plugin_account_census_failed')).toBe(true);
})();
afterAll(() => pluginReloadController.shutdown());

/**
 * The road of an encrypted Workflow whose computers are all off, from the person's signed form to their opened result.
 * Stand-ins: the provider's web address, the computer's operating system, the socket wire (its messages reach the Home's real handlers) and the
 * Agent's installer and process.
 */
it.each(['status first', 'connect first'] as const)('runs a signed Workflow on a computer the Broker made, gives the person the result and deletes the computer (%s)', order => runOnBrokerComputer(order, 'answers'), 300_000);

it('runs a Workflow from the person\'s library there', () => runOnBrokerComputer('status first', 'from the library'), 300_000);

it('runs a library Workflow that is shared with one Team, and shows the Run to that Team', () => runOnBrokerComputer('status first', 'from a shared library'), 300_000);

it('shows the Run to the Team the person chose when several share the Workflow', () => runOnBrokerComputer('status first', 'for a chosen Team'), 300_000);

it('keeps the Sessions of a Run to the person when the trigger was saved before its Workflow was shared', () => runOnBrokerComputer('status first', 'shared after saving'), 300_000);

it('ends the Run and says a Team must be chosen when the chosen one no longer has the Workflow', () => runOnBrokerComputer('status first', 'Team without the share'), 300_000);

it('takes the Run again by itself when the connection was lost during the start', () => runOnBrokerComputer('status first', 'connection lost'), 300_000);

it('ends the Run with the reason, deletes the computer and makes one for the next due Run when the Agent can\'t be installed there', () => runOnBrokerComputer('status first', 'no Agent'), 300_000);

it('skips the Run without a failure and deletes the computer when the trigger\'s own filter leaves it out', () => runOnBrokerComputer('status first', 'filtered'), 300_000);

it('deletes the computer when the person stops a Run that is working', () => runOnBrokerComputer('status first', 'stopped'), 300_000);

it('deletes the computer when the person stops a Run whose computer no longer answers', () => runOnBrokerComputer('status first', 'stopped while off'), 300_000);

it('ends the Run with the Agent\'s own reason and deletes the computer at a usage limit', () => runOnBrokerComputer('status first', 'usage limit'), 300_000);

it('runs the steps for the end once before it ends such a Run', () => runOnBrokerComputer('status first', 'usage limit with cleanup'), 300_000);

it('deletes the computer when it dies during the cleanup of a stopped Run', () => runOnBrokerComputer('status first', 'dies in cleanup'), 300_000);

it('goes on with a Run after the computer\'s Happier started again', () => runOnBrokerComputer('status first', 'restarted'), 300_000);

it('goes on with a Run after the person accepted a step\'s result', () => runOnBrokerComputer('status first', 'accepted'), 300_000);

it('goes on with a Run whose computer\'s Happier started again before the person accepted', () => runOnBrokerComputer('status first', 'restarted, then accepted'), 300_000);

it.each(['Agent asks', 'Agent asks while pausing'] as const)('shows and answers a permission when the %s on a Broker computer',
  course => runOnBrokerComputer('status first', course), 300_000);

it('goes on with a Run that the person paused and continued', () => runOnBrokerComputer('status first', 'paused'), 300_000);

it('goes on with the same step after Continue when the person pauses while it is starting', () => runOnBrokerComputer('status first', 'paused while a step starts'), 300_000);

it('runs the steps for the end when the person stops a Run that is paused', () => runOnBrokerComputer('status first', 'stopped while paused'), 300_000);

it.each(['paused while queued', 'paused while made', 'paused while installing'] as const)('starts no step of a Run that is %s, and starts it once on the same computer after Continue', course => runOnBrokerComputer('status first', course), 300_000);

it('asks the person before an Action they set to Ask, and runs it after their answer', () => runOnBrokerComputer('status first', 'action asks'), 300_000);

it('gives a step the model and key of the person\'s own Provider', () => runOnBrokerComputer('status first', 'own Provider'), 300_000);

it('gives a step the key that the person\'s Home keeps already, without an Allow and without changing how it is saved', () => runOnBrokerComputer('status first', 'own Provider with a Home key'), 300_000);

it('stops the step and names the key when the person doesn\'t allow it any more', () => runOnBrokerComputer('status first', 'own Provider without Allow'), 300_000);

it('runs now on a Broker computer before the schedule is due and deletes it', () => runOnBrokerComputer('status first', 'pressed'), 300_000);

async function runOnBrokerComputer(order: 'status first' | 'connect first', course: 'pressed' | 'answers' | 'from the library' | 'from a shared library' | 'shared after saving' | 'for a chosen Team' | 'Team without the share' | 'connection lost' | 'no Agent' | 'filtered' | 'stopped' | 'stopped while off' | 'usage limit' | 'usage limit with cleanup'
  | 'dies in cleanup' | 'restarted' | 'accepted' | 'restarted, then accepted' | 'paused' | 'paused while a step starts' | 'stopped while paused' | 'paused while queued' | 'paused while made' | 'paused while installing' | 'action asks'
  | 'own Provider' | 'own Provider without Allow' | 'own Provider with a Home key' | 'Agent asks' | 'Agent asks while pausing'): Promise<void> {
  /** The Teams that share the Workflow. The App saves with the trigger which of them sees the Run. */
  const sharingTeams = course === 'from a shared library' || course === 'shared after saving' ? ['my-team'] : course === 'for a chosen Team' ? ['other-team', 'my-team']
    : course === 'Team without the share' ? ['other-team', 'third-team'] : [];
  const libraryId = course === 'from the library' || sharingTeams.length ? randomUUID() : null;
  const ownProvider = course === 'own Provider' || course === 'own Provider without Allow' || course === 'own Provider with a Home key';
  const pausesAtStart = course === 'paused while a step starts';
  const pressed = course === 'pressed';
  const agentAsksWhilePausing = course === 'Agent asks while pausing';
  const agentAsks = course === 'Agent asks' || agentAsksWhilePausing;
  const pauses = course === 'paused' || course === 'stopped while paused' || agentAsksWhilePausing;
  const waitsForPerson = course === 'accepted' || course === 'restarted, then accepted';
  const actionAsks = course === 'action asks';
  const agentInstalls = course !== 'no Agent';
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'broker-due-')));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const submitToken = randomBytes(32).toString('base64url');
  const home = await createLightSqliteHarness({ tempDirPrefix: 'broker-due-', initAuth: true, initEncrypt: true, env: { ...homeGuestCliEnv(),
    ...computeProviderSettings(['first'], 'boat'), HAPPIER_SERVER_IDENTITY_ID: homeId, HAPPIER_COMPUTE_ACCESS: JSON.stringify({ who: 'nobody' }),
    HAPPIER_PRIVATE_DEPLOYMENT_BROKER_ORIGIN: brokerOrigin, HAPPIER_PRIVATE_DEPLOYMENT_BROKER_SUBMIT_TOKEN: submitToken,
    ...(course === 'dies in cleanup' ? { HAPPIER_PRESENCE_MACHINE_TIMEOUT_MS: '10000' } : {}) } });
  onTestFinished(() => home.close());
  onTestFinished(() => stopLocalMachinePresenceTimeout());
  const { accountId, currentRecipient } = await createRotatedE2eeAccount({ seed: 82 });
  // The fixture rotates the recovery seed by twelve before publishing its current key.
  const recoverySecret = new Uint8Array(32).fill(94);
  await db.account.update({ where: { id: accountId }, data: { accountScopedWriteV2At: new Date() } });
  if (agentAsks) await enrollBrokerPermissionAlerts(accountId, personsPhone);
  else await db.accountPushToken.create({ data: { accountId, token: personsPhone } });
  sendPush.mockClear();
  /** The Home tells the person once: this computer may not read their devices. */
  const expectPersonTold = async (title: string | null, updateKind?: string) => {
    const told = () => sendPush.mock.calls.flatMap(([messages]) => messages as { title?: string }[]).filter(message => message.title);
    if (title) await vi.waitFor(() => expect(told()).not.toEqual([]));
    expect(told()).toEqual(title ? [expect.objectContaining({ to: personsPhone, title, data: expect.objectContaining({ runId, updateKind }) })] : []);
  };

  // HTTP is the network boundary: every client reaches the Home's real routes.
  const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  enableAuthentication(app);
  for (const register of [machinesRoutes, accountRoutes, registerTeamRoutes, registerAutomationV3Routes, registerWorkflowRunStorageRoutes, registerExternalActionRoutes,
    registerSessionCreateOrLoadRoute, registerSessionListingRoutes, registerSessionPatchRoute, accessKeysRoutes, registerSessionMessageRoutes, registerPluginAvailabilityRoutes,
    homeGovernanceRoutes, featuresRoutes, registerAutomationActionIndexRoutes, registerSessionSecretGrantRoutes, registerSessionTurnMutationRoute, sessionPendingRoutes]) (register as (target: typeof app) => void)(app);
  if (agentAsks) {
    registerAuthPingRoute(app);
    registerSessionReadBatchRoute(app);
  }
  await app.ready();
  onTestFinished(() => app.close());
  const previousAdapter = axios.defaults.adapter;
  onTestFinished(() => { axios.defaults.adapter = previousAdapter; });
  const homeDefaultsAnswers: number[] = [];
  let computerAnswers = true;
  let lostConnection = course === 'connection lost';
  /** The computer's own request for the start, sent again with another Workflow or Team before the real one. */
  let refusedStarts: Promise<unknown[]> | undefined;
  const refusedAnswers = ['run_access_denied', 'run_access_denied', 'visible_team_not_granted', ...(sharingTeams.length > 1 ? ['visible_team_not_granted'] : [])]
    .map(error => ({ error }));
  const sendAlteredStarts = async (body: Record<string, unknown>) => {
    const { publisherMachineId, ...request } = body;
    const computerStorage = createWorkflowRunStorageClient({ token: String([...web.sandboxes.values()][0]!.guest.registration()!.token), machineId: String(publisherMachineId) });
    const answers: unknown[] = [];
    // The person can open this one too. It isn't the one this Run was made for.
    const otherWorkflowId = await storeWorkflow();
    for (const change of [{ sourceArtifactId: otherWorkflowId }, { sourceArtifactId: randomUUID() }, { visibleTeamId: 'a-team' }, ...(sharingTeams.length > 1 ? [{ visibleTeamId: undefined }] : [])]) {
      answers.push(await computerStorage.execute({ ...request, ...change } as Parameters<typeof computerStorage.execute>[0])
        .then(() => 'accepted', error => error.response?.data));
    }
    expect(await readRun()).toMatchObject({ state: 'claimed', workflowAcceptedSnapshotEnvelope: null, sourceArtifactId: libraryId, visibleTeamId: null });
    return answers;
  };
  axios.defaults.adapter = async config => {
    const { pathname, search } = new URL(rawAxios.getUri(config));
    if (!computerAnswers && !String(config.headers.Authorization).endsWith(personToken)) throw new rawAxios.AxiosError('offline', 'ECONNREFUSED', config);
    if (lostConnection && String(config.data).includes('"accepted-snapshot.resolve"')) throw new rawAxios.AxiosError('connection lost', 'ECONNRESET', config);
    // As on the network, a request ends when its program does.
    const ended = new Promise<never>((_, reject) => { config.signal?.addEventListener?.('abort', () => reject(new rawAxios.CanceledError('ended', undefined, config))); });
    // A start of a Run that was paused a moment ago is refused for that reason alone.
    if (!refusedStarts && String(config.data).includes('"accepted-snapshot.resolve"') && (await readRun()).state === 'claimed') {
      refusedStarts = Promise.resolve([]);
      refusedStarts = sendAlteredStarts(JSON.parse(String(config.data)));
      await refusedStarts.catch(() => {});
    }
    const send = () => app.inject({ method: config.method === 'get' ? 'GET' : config.method === 'put' ? 'PUT' : 'POST', url: `${pathname}${search}`,
      headers: Object.fromEntries(Object.entries(config.headers.toJSON()).map(([name, value]) => [name, String(value)])),
      ...(config.data === undefined ? {} : { payload: String(config.data) }) });
    const response = await Promise.race([ended, send()]);
    if (pressed && pathname.endsWith('/run-now') && response.statusCode === 200) {
      const retried = await send();
      expect(retried.statusCode, retried.body).toBe(200);
      expect(retried.json().run.id).toBe(response.json().run.id);
    }
    if (pathname === '/v1/home/governance/get') homeDefaultsAnswers.push(response.statusCode);
    const result = { data: response.body ? response.json() : undefined, status: response.statusCode, statusText: '', headers: {}, config };
    if (!config.validateStatus?.(response.statusCode)) throw new rawAxios.AxiosError(response.body, 'ERR_BAD_REQUEST', config, undefined, result);
    return result;
  };

  // The computer is another program: its real Happier identity and enrollment, on a provider's stand-in.
  onTestFinished(() => rmSync(configuration.happyHomeDir, { recursive: true, force: true }));
  const guestIdentity = await readOrCreateInstallationIdentity();
  const facts = { installationId: guestIdentity.installationId, installationEd25519Pk: guestIdentity.publicKey,
    installationXWingPk: await readInstallationXWingPublicKey(guestIdentity) };
  let machineSocket!: ReturnType<typeof createAuthenticatedFakeSocket>;
  let online: Promise<void> | undefined;
  const atHome = async (event: string, request: unknown) => {
    let answer: unknown;
    await getSocketHandler(machineSocket, event)(request, (value: unknown) => { answer = value; });
    return answer;
  };
  /** A connected daemon sends its state at once, while the Home still handles the connection. Either can be first. */
  const goOnline = async (machineId: string) => {
    machineSocket = createAuthenticatedFakeSocket({ data: { clientType: 'machine-scoped', machineId, userId: accountId, authAuthority: 'account_automation',
      [VERIFIED_MACHINE_INSTALLATION_ID_SOCKET_DATA_KEY]: facts.installationId }, nsp: { server: createSocketRoomDiscoveryHarness(async () => []) } });
    const socket = machineSocket as unknown as Parameters<typeof machineUpdateHandler>[1];
    machineUpdateHandler(accountId, socket, { operationSocketBatchLimits: { ok: false, errorCode: 'socket_capacity_insufficient' } });
    const messages = [
      async () => {
        const { dataEncryptionKey, daemonStateVersion } = await db.machine.findUniqueOrThrow({ where: { id: machineId } });
        expect(await atHome('machine-update-state', { machineId, daemonState: 'sealed state', expectedVersion: daemonStateVersion,
          expectedDataEncryptionKey: encodedMachineEnvelope(dataEncryptionKey) })).toMatchObject({ result: 'success' });
      },
      async () => await observeMachineAliveFromSocket({ userId: accountId, socket, timestamp: Date.now(), continuingBeat: false,
        managedActivity: { kind: 'unknown', reasons: ['coverage_unknown'] } }),
    ];
    for (const send of order === 'status first' ? messages : messages.reverse()) await send();
  };
  /** What a person's device seals once it opened the computer's content, which names only its Ed25519 key. */
  const sealToItsPin = async (machineId: string) => {
    const { machine } = (await app.inject({ method: 'GET', url: `/v1/machines/${machineId}`, headers: { authorization: `Bearer ${personToken}`,
      ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), [MACHINE_ACCESS_CLASS_READ_HEADER_V1]: '1' } })).json();
    const installationPublicKey = Buffer.from(machine.installationPublicKey, 'base64');
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'work', binding: { accountId, custodianAccountId: accountId,
      authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: homeId, machineId, installationId: facts.installationId, accountEncryptionMode: 'e2ee',
      actionId: ACTION_INVOKE_ACTION_ID_V1, requestId: 'work', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId } } });
    const purpose = { kind: 'external_action' as const };
    const kem = await loadXWingDraft11();
    const sealed = sealExternalActionRequesterAccountContextV1({ authorization, credentials: { token: 'requester-token' }, purpose,
      accountProofKeys: { contentRoot }, randomBytes: random, installationPublicKey, installationXWingKeySignature: machine.installationXWingKeySignature,
      installationXWing: { publicKey: Buffer.from(machine.installationXWingPublicKey, 'base64url'), kem },
      executorKeyPin: { machineId, installationKeyFingerprint: computeMachineInstallationKeyFingerprintV1(Buffer.from(facts.installationEd25519Pk, 'base64url')) } });
    return openExternalActionRequesterAccountContextV1({ authorization: sealed, purpose, machineId, installationId: facts.installationId,
      serverIdentityId: homeId, installationXWing: { recipient: await createXWingDraft11Recipient(await readOrCreateInstallationXWingSeed(guestIdentity)), kem } });
  };
  /** The Home made this row before the computer existed, so only the computer's own signature can name its X-Wing key. */
  const expectOnlyItsOwnSignatureStored = async (registration: { token: string; installationBinding: { machineId: string } }, managedEnrollment: unknown) => {
    const { machineId } = registration.installationBinding;
    const { installationProof, installationXWingKeySignature } = buildInstallationProofForMachine({ identity: guestIdentity, machineId,
      token: registration.token, installationXWingPublicKey: facts.installationXWingPk });
    const confirm = async (signature?: string) => (await app.inject({ method: 'POST', url: '/v1/machines',
      headers: { authorization: `Bearer ${registration.token}`, ...buildCurrentAccountStoredContentCompatibilityHttpHeaders() },
      payload: { id: machineId, installationId: facts.installationId, installationBinding: registration.installationBinding, installationProof,
        managedEnrollment, ...(signature ? { installationXWingKeySignature: signature } : {}) } })).statusCode;
    const stored = async () => (await db.machine.findUniqueOrThrow({ where: { id: machineId } })).installationXWingKeySignature;
    const otherKey = signMachineInstallationXWingKeyV1({ installationId: facts.installationId,
      installationXWingPublicKey: encodeBase64(random(1216), 'base64url') }, Buffer.from(guestIdentity.privateKey, 'base64url'));
    expect(await confirm(otherKey)).toBe(403);
    expect(await stored()).toBeNull();
    expect(await confirm()).toBe(200);
    await expect(sealToItsPin(machineId)).rejects.toMatchObject({ errorCode: 'installation_key_unbound' });
    const changes = () => db.accountChange.findMany({ where: { accountId, kind: 'machine', entityId: machineId }, select: { cursor: true } });
    const before = await changes();
    expect(await confirm(installationXWingKeySignature)).toBe(200);
    const after = await changes();
    expect(after).not.toEqual(before);
    expect(await confirm(installationXWingKeySignature)).toBe(200);
    expect(await changes()).toEqual(after);
    expect(Buffer.from((await stored())!).toString('base64url')).toBe(installationXWingKeySignature);
    // The rest of this file is the computer's own enrollment, from an empty column.
    await db.machine.update({ where: { id: machineId }, data: { installationXWingKeySignature: null } });
  };
  const web = createBoatWeb(homeId, Date.now, () => {
    const guest = createHostedPlainGuest(homeId, undefined, facts);
    return { ...guest, run: async (command: string, stdin = '') => {
      const machineId = guest.registration()?.machineId;
      if (machineId && command.includes('daemon')) {
        // A new computer takes some seconds to connect. By then the Home has finished making it.
        online = worker.settled().then(() => goOnline(machineId));
        return JSON.stringify({ ok: true });
      }
      if (command.includes('enroll-remote')) {
        if (course === 'paused while made') await pauseBeforeStart();
        const { bootstrapRegistration, managedEnrollment } = JSON.parse(stdin);
        const registration = ManagedBootstrapRegistrationV1Schema.parse(bootstrapRegistration);
        if (!('kind' in registration) || registration.kind !== 'hosted') throw new Error('Expected what the Broker signed');
        const verified = await verifyRestrictedBootstrapEnrollment({ registration, enrollment: managedEnrollment });
        await expectOnlyItsOwnSignatureStored(registration, managedEnrollment);
        await registerAndPersistRestrictedBootstrapEnrollment({ verified, runtimeOrigin: 'http://localhost', serverId: configuration.activeServerId, timeoutMs: () => 10_000 });
        expect(await sealToItsPin(registration.installationBinding.machineId)).toMatchObject({ token: 'requester-token' });
      }
      return await guest.run(command, stdin);
    } };
  });

  // The operator's Broker has its own database and key. The Home reaches it by its web address.
  const wrapping = await createXWingDraft11Recipient(random(32));
  const storage = await createBrokerTestDatabase();
  onTestFinished(() => storage.close());
  const broker = await createPrivateDeploymentBroker({ databaseUrl: storage.url, brokerId, computeEnv: { ...computeProviderSettings(['first'], 'boat') },
    key: { keyId: 'wrap-key', publicKey: wrapping.publicKey, privateKey: wrapping.secretKey }, submissionTokens: [{ homeId, token: submitToken }],
    fetchProvider: async (url, init) => await web.request(url, init) });
  onTestFinished(() => broker.close());
  const askBroker = async (path: string, payload: string) => await broker.app.inject({ method: 'POST', url: path, payload,
    headers: { authorization: `Bearer ${submitToken}`, 'content-type': 'application/json' } });
  const upstream = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const { origin, pathname, search } = new URL(String(url));
    // The computer's own reads of the Home.
    if (origin === 'http://localhost') {
      const response = await app.inject({ method: 'GET', url: `${pathname}${search}`, headers: Object.fromEntries(new Headers(init?.headers)) });
      return new Response(response.body, { status: response.statusCode });
    }
    if (origin !== brokerOrigin) throw new Error(`The Home must ask only the Broker, not ${String(url)}`);
    const body = String(init?.body);
    const response = await askBroker(pathname, body);
    if (pressed && response.statusCode === 200 && JSON.parse(body).operation === 'managed.provision') {
      const replay = await askBroker(pathname, body);
      expect(replay.statusCode, replay.body).toBe(200);
      expect(replay.json()).toEqual(response.json());
      expect(web.sandboxes.size).toBe(1);
    }
    return new Response(response.body, { status: response.statusCode });
  });
  onTestFinished(() => upstream.mockRestore());

  // The person's own device: it seals the preset and the Workflow, and signs the form for the Broker.
  const personToken = await auth.createToken(accountId, undefined, { kind: 'account', authority: 'present_user', signIn: { origin: 'password', deviceLabel: 'Person' } });
  const personStorage = createWorkflowRunStorageClient({ token: personToken, machineId: 'phone' });
  const funding = { kind: 'home' as const, size: 'small' as const };
  const content = { v: 1 as const, name: 'My computer', funding };
  const audience = await inTx(tx => readSavedSecretAudienceRecipientEnvelopeCensusInTx(tx,
    { ownerAccountId: accountId, accountIds: [], teamIds: [], groupIds: [], envelopes: [] }));
  const sealedPreset = await sealManagedMachinePresetContentV1({ homeId, presetId, mode: 'e2ee', content, recipientCensus: audience.recipients, randomBytes,
    actor: { accountId, readXWingPublicKey: async () => currentRecipient.publicKey } });
  const { revision, setupRevision } = await db.managedMachinePreset.create({ data: { id: presetId, homeId, custodianAccountId: accountId, name: 'My computer', ...(agentInstalls ? {} : { simultaneousMaximum: 1 }),
    launch: storeOpaquePresetLaunch({ contentEncryptionMode: 'e2ee', content: sealedPreset.content, recipients: [...sealedPreset.recipients] }) } });
  const accountKey = 'made-up-claude-key';
  const automationId = 'auto_00000000000000000000000000', templateVersion = 4, armingGrantId = randomUUID();
  const triggerId = AutomationTriggerIdSchema.parse('once-trigger');
  // The step names no account, so the person's default for its Agent stands in. They let Happier read this one while everything of theirs is off.
  const contentRoot = deriveAccountContentRootV2(recoverySecret);
  const signedIn = await mutateQualifiedConnectedServiceCredential({ accountId, ref: account, expectedCredentialRevision: null, authenticationModeId: 'api-key',
    metadata: { kind: 'token', displayName: 'My key', scopes: [] }, content: sealQualifiedConnectedAccountContentEnvelope({ kind: 'credential', accountMode: 'e2ee',
      payload: { v: 1, values: { token: accountKey } }, material: { type: 'contentRoot', contentRoot }, randomBytes: random,
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: Date.now() }) }) });
  if (signedIn.status !== 'written') throw new Error(signedIn.status);
  const { credentialRevision } = signedIn;
  expect(await inTx(tx => createSavedSecretResourceInTx(tx, { accountId, resourceId: randomUUID(), displayName: 'My key', kind: 'token', encryptionMode: 'plain',
    homeCloudCredentialConsentByOwner: true, termsAcceptance: { version: HAPPIER_CLOUD_TERMS_VERSION }, storedContent: { t: 'plain', v: { v: 3, name: 'My key',
      kind: 'token', source: { kind: 'qualified-connected-account', ref: account }, hostedWorkerConsents: [{ service: 'always_on', purpose: 'cloud_session' }],
      cloudSessionCredential: { credentialRevision, values: { token: accountKey } } } } }))).toMatchObject({ ok: true });
  // A person who has no AI account for this Agent: the step names a model of their own Provider.
  const providerKey = 'made-up-provider-key', providerKeyId = randomUUID();
  let savedProviderKey: string | undefined;
  let connections: ProviderConnectionsCatalogV1 = DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1;
  const definitions = [...readCurrentContributionRegistry().providersByContributionKey]
    .map(([contributionKey, { definition, provenance }]) => ({ contributionKey, definition, provenance }));
  if (ownProvider) {
    const change = createAccountProviderActionExecuteV1({ assertCurrent() {}, now: Date.now, readDefinitions: async () => definitions,
      readCatalog: async () => ({ status: 'ready', revision: 1, catalog: connections }), writeCatalog: async input => { connections = input.catalog; return { status: 'updated' }; } });
    expect(await change(parseProviderActionRequestV1('providers.connections.create_contribution', { action: 'createContribution', connectionId: 'my-provider',
      contributionKey: 'happier.provider.deepseek/deepseek', displayName: 'My provider', savedSecretId: formatSharedSavedSecretRefV1(providerKeyId), enable: true }), {})).toMatchObject({ ok: true });
    // Their device encrypts the key. With the Allow it puts a copy for the Home into the same record.
    const resourceDataKey = random(32);
    const envelopes = await sealSavedSecretResourceRecipientEnvelopesV1({ recipients: audience.recipients, resourceDataKey, randomBytes: random, purpose: 'saved-secret',
      homeId, freshKey: true, actor: { accountId, readXWingPublicKey: async () => currentRecipient.publicKey }, admits: () => false });
    const content = { v: 1 as const, kind: 'apiKey' as const, name: 'Provider key', value: providerKey };
    expect(await inTx(tx => createSavedSecretResourceInTx(tx, { accountId, resourceId: providerKeyId, displayName: 'Provider key', kind: 'apiKey',
      homeCloudCredentialConsentByOwner: true, termsAcceptance: { version: HAPPIER_CLOUD_TERMS_VERSION },
      // The other key is one the Home keeps already, for this person's deployments.
      ...(course === 'own Provider with a Home key' ? { encryptionMode: 'plain', storedContent: { t: 'plain', v: { ...content, hostedWorkerConsents: [{ service: 'always_on', purpose: 'api_deploy' }] } } }
        : { encryptionMode: 'e2ee', keyEnvelopes: envelopes.map(envelope => ({ ...envelope, encryptedDataKey: decodeBase64(envelope.encryptedDataKey) })),
          storedContent: sealSavedSecretResourceStoredContentV1({ resourceId: providerKeyId, mode: 'e2ee', resourceDataKey, randomBytes: random, content,
            ...(course === 'own Provider' ? { allowHomeUse: true } : {}) }) }) }))).toMatchObject({ ok: true });
    const { storedContent } = await db.savedSecretResource.findUniqueOrThrow({ where: { id: providerKeyId } });
    savedProviderKey = storedContent;
    // The Home keeps that copy sealed too: its column shows neither the key nor that there is a copy.
    for (const word of [providerKey, Buffer.from(providerKey).toString('base64').slice(0, 20), 'homeCopy']) expect(storedContent).not.toContain(word);
  }
  const providers = ownProvider ? readRunProvidersV1(['my-provider'], { snapshot: { status: 'ready', revision: 1, catalog: connections }, definitions, computer: { kind: 'new-own' } }) : undefined;
  const census = await personStorage.execute({ operation: 'run-key.census', runId: randomUUID(), sourceArtifactId: null, visibleTeamId: null });
  const task = 'Water the balcony plants', answerText = 'The plants have water';
  const reviewInstructions = course === 'answers' && order === 'connect first' ? 'Use my saved review instructions for the plants.' : undefined;
  const savedRoles = reviewInstructions ? projectRequesterRolesV1({ roleIds: 'reviewer', overrides: { status: 'ready', overrides: {
    reviewer: { roleId: 'reviewer', runsAs: { kind: 'session' }, instructionsOverride: [{ kind: 'inline', id: 'inline', scope: 'session', text: reviewInstructions }],
      engine: { agentTargetKey: buildBackendTargetKeyV2({ kind: 'agent', identity: agent }) } },
  } } }) : undefined;
  const storeWorkflow = async (id = randomUUID()) => (await db.artifact.create({ data: { id, accountId, kind: 'workflow-definition.v1', header: random(48), body: random(48), dataEncryptionKey: random(80) } })).id;
  if (libraryId) await storeWorkflow(libraryId);
  if (sharingTeams.length) {
    for (const id of new Set(['my-team', ...sharingTeams])) {
      await db.account.create({ data: { id: `member of ${id}`, encryptionMode: 'e2ee' } });
      await db.team.create({ data: { id, name: id, memberships: { create: [{ accountId, role: 'owner' }, { accountId: `member of ${id}`, role: 'member' }] } } });
    }
    for (const teamId of sharingTeams) await db.artifactGrant.create({ data: { artifactId: libraryId!, principalKind: 'team', teamId, accessLevel: 'view' } });
  }
  const definition = WorkflowDefinitionV1Schema.parse({ version: 1, inputs: [], defaults: { agentTarget: { kind: 'agent', identity: agent } }, blocks: actionAsks ? [{
    kind: 'action', id: 'only', actionId: 'machines.command.run', input: { command: { kind: 'literal', value: ': > command-ran' } },
  }] : [{ kind: 'step', id: 'only',
    document: { text: task, references: [], attachments: [] }, input: [], execution: { conversation: { kind: 'fresh' }, ...(savedRoles ? { roleId: 'reviewer' } : {}), ...(ownProvider ? { modelSelection: SessionModelSelectionV2Schema.parse({ v: 2, updatedAt: 1,
      ref: { source: 'account_provider_connection', agentTargetKey: buildBackendTargetKeyV2({ kind: 'agent', identity: agent }), providerConnectionId: 'my-provider', modelId: 'deepseek-chat' } }) } : {}) },
    result: { kind: 'text' }, ...(waitsForPerson ? { pauseForReview: true } : {}) },
    ...(pauses ? [{ kind: 'step', id: 'next', document: { text: 'And then', references: [], attachments: [] }, input: [], execution: { conversation: { kind: 'fresh' } }, result: { kind: 'text' } }] : [])],
    ...(course === 'usage limit with cleanup' || course === 'dies in cleanup' || course === 'stopped while paused' ? { alwaysAtEnd: [{ kind: 'step', id: 'tidy', document: { text: 'Tidy up', references: [], attachments: [] }, input: [],
      execution: { conversation: { kind: 'fresh' } }, result: { kind: 'text' } }] } : {}) });
  const material = projectArmedWorkflowRunMaterialV1({ accountId, armingGrantId, contentRoot, preset: { id: presetId, homeId, revision, setupRevision },
    settings: AccountSettingsSchema.parse(actionAsks ? {
      actionsSettingsV1: { v: 1, actions: { 'machines.command.run': { approvalRequiredSurfaces: ['cli', 'agent'] } } },
    } : {}), runKeyCensus: census, roles: savedRoles,
    signIns: { ...(providers ? { providers } : {}), defaultsByAgentTargetKey: ownProvider ? {} : { [buildBackendTargetKeyV2({ kind: 'agent', identity: agent })]: { v: 2, bindingsByServiceId: {
      'happier.agent.claude/anthropic': { source: 'connected', selection: 'profile', profileId: account.accountId } } } } },
    scopedPreset: { homeId, id: presetId, revision, setupRevision, content, copyDataKey: encodeBase64(random(32)) },
    definition: { automationId, templateVersion, presetTarget: { homeId, presetId }, content: { workspace: { directory }, executionTarget: { kind: 'session' }, ...(sharingTeams.length && course !== 'shared after saving' ? { visibleTeamId: 'my-team' } : {}),
      ...(libraryId ? { workflowTarget: { workflowDefinitionId: libraryId, owner: { kind: 'account', accountId } } } : { inlineDefinition: definition }) } },
    ...(libraryId ? { workflowCopy: { target: { ref: libraryId, metadata: { title: 'My plants' }, definition, revision: { headerVersion: 0, bodyVersion: 0 },
      savedBy: { kind: 'person', accountId } }, children: {} } } : {}) });
  if (!material) throw new Error('Expected the material of this Workflow');
  const { pqRecoveryRotationProofV1 } = await db.account.findUniqueOrThrow({ where: { id: accountId } });
  const requesterBinding = AccountPqCurrentBindingProofSchema.parse(pqRecoveryRotationProofV1);
  // When the start will fail, the preset has one place only and the Workflow is due twice.
  const scheduledFor = pressed ? Date.now() + 86_400_000 : agentInstalls ? Date.now() - 1_000 : Math.floor(Date.now() / 60_000) * 60_000 - 60_000;
  const signedAt = (pressed ? Date.now() : scheduledFor) - 60_000;
  const withdrawalSeed = random(32);
  const grant = await prepareAutomationArmingGrantV1({ kind: 'hosted-workflow', material, resources: [ownProvider ? { kind: 'savedSecret', ownerAccountId: accountId, resourceId: providerKeyId }
    : { kind: 'connectedService', ownerAccountId: accountId, ref: account }], requesterBinding,
    requesterXWingPublicKey: currentRecipient.publicKey, randomBytes: random, now: () => signedAt,
    signDelegation: scope => signRestrictedArmingDelegationV1({ scope, accountMlDsa65Pk: requesterBinding.binding.mlDsa65Pk, recoverySecret, randomBytes: random }),
    signBrokerArm: async message => encodeBase64(await signInitialAccountMlDsa65Proof(message, recoverySecret, random), 'base64url'),
    privateBroker: { broker: { brokerId, keyId: 'wrap-key', publicKey: encodeBase64(wrapping.publicKey, 'base64url') }, triggerId,
      trigger: { kind: 'schedule', enabled: true, schedule: agentInstalls ? { kind: 'once', scheduledAt: scheduledFor } : { kind: 'cron', scheduleExpr: '* * * * *', everyMs: null, timezone: 'UTC' } },
      home: { v: 1, homeServerIdentityId: homeId, canonicalServerUrl: 'https://home.example.test', revision: 1, endpoints: [{ kind: 'https', url: 'https://home.example.test' }] },
      withdrawalPublicKey: encodeBase64(await deriveAccountMlDsa65PublicKey(withdrawalSeed), 'base64url') } });
  if (grant?.issuerMode !== 'private_provision_broker') throw new Error('Expected the signed form');
  const arm = grant.brokerArm;
  expect((await askBroker(PRIVATE_PROVISION_BROKER_ARM_HTTP_PATH_V1, JSON.stringify({ arm }))).json()).toEqual({ state: 'armed' });

  // What the Home keeps: a recipe it can't read, the signed form and the due Run.
  const workflow = { t: 'encrypted' as const, c: pressed ? sealAccountScopedBlobCiphertext({
    kind: 'automation_template_payload', material: { type: 'contentRoot', contentRoot },
    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: Date.now() }), randomBytes: random,
    payload: { display: { name: 'At night', description: null }, executionTarget: { kind: 'session' }, inlineDefinition: definition,
      workspace: { directory, sessionPlacement: { kind: 'preset', homeId, presetId } },
      privateProvisionArm: { v: 1, brokerId, homeId, accountId, armId: arm.armId, automationId, templateVersion, triggerId,
        delegatePublicKey: arm.armingDelegation.delegate.mlDsa65Pk, withdrawalSigningSeed: encodeBase64(withdrawalSeed, 'base64url') } },
  }) : 'admitted-definition' };
  const recipe = serializeAutomationStoredWorkflowDefinitionRecipeV2({ v: 2, templateVersion, workflow, triggerEvidence: null, presetTarget: { homeId, presetId } });
  if (recipe.kind !== 'available') throw new Error('Expected the stored recipe');
  await db.automation.create({ data: { id: automationId, accountId, name: 'At night', enabled: true, templateVersion, templateCiphertext: recipe.serialized, workflowDefinitionId: libraryId,
    ...(pressed ? { triggers: { create: { id: triggerId, kind: 'schedule', enabled: true, scheduleKind: 'once',
      scheduledAt: new Date(scheduledFor), nextRunAt: new Date(scheduledFor) } } } : {}),
    armedWorkflowGrant: { ...grant, accountId, tokenEpoch: 0, recipientBindingDigest: computeAccountPqBindingDigestV1(requesterBinding) } } });
  const addDueRun = async (id: string, scheduledFor: number) => {
    const at = new Date(scheduledFor);
    await db.automationRun.create({ data: { id, accountId, automationId, scheduledAt: at, dueAt: at, triggerId, causeTriggerKind: 'schedule',
    causeTriggerRevision: 1, causeScheduledFor: at, causeOccurredAt: at, workflowCustodyState: 'pending',
    occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId, evidence: { v: 1, kind: 'schedule', scheduledFor } }),
    executionInputEnvelope: createCanonicalJsonSigningInput(workflow), sourceArtifactId: libraryId, admittedPresetPlacement: { kind: 'hosted', homeId, presetId, templateVersion } } });
  };
  await inTx(tx => recordSandboxCreditEntryInTx(tx, { accountId, kind: 'purchased', credits: 10_000, key: 'hours' }));
  const person = { encryption: { type: 'rotatedContent' as const, contentRoot, recoveryLocator: random(32) } };
  const manual = pressed ? await createCliWorkflowTriggerActions({
    credentials: { token: personToken, ...person }, resolveWorkflow: async () => { throw new Error('Already saved'); },
  }).runNow({ automationId }, { surface: 'cli', authority: 'present_user' }) : undefined;
  const runId = manual?.run.id ?? derivePrivateProvisionBrokerIdsV1(arm, scheduledFor).runId;
  if (!manual) await addDueRun(runId, scheduledFor);
  const admitted = await db.automationRun.findUniqueOrThrow({ where: { id: runId } });
  const { managedId, runId: pinnedRunId } = derivePrivateProvisionBrokerIdsV1(arm,
    readAdmittedPrivateProvisionPress(admitted.admittedPresetPlacement)?.pressedAt ?? scheduledFor);
  if (pressed) {
    expect(admitted.dueAt.getTime()).toBeLessThan(scheduledFor);
    expect(runId).toBe(pinnedRunId);
    expect(await db.automationRun.count({ where: { automationId } })).toBe(1);
  }

  // The Home's worker asks the Broker, which makes the computer. The computer enrolls with what the Broker signed.
  const readRun = () => db.automationRun.findUniqueOrThrow({ where: { id: runId }, include: { assignments: true } });
  let pausedBeforeStart = false;
  const pauseBeforeStart = async () => {
    if (pausedBeforeStart) return;
    pausedBeforeStart = true;
    await personStorage.execute({ operation: 'pause', runId, expectedRevision: (await readRun()).revision });
  };
  const continueLater = async () => {
    // Longer than two leases of the Run: nothing begins, and it still waits for the person.
    await vi.waitFor(() => expect(pausedBeforeStart).toBe(true), { timeout: 60_000, interval: 100 });
    await new Promise(resolve => setTimeout(resolve, 12_000));
    expect(await readRun()).toMatchObject({ state: 'paused', claimedByMachineId: null, errorCode: null, workflowCustodyState: 'pending' });
    expect(await db.session.count({ where: { accountId } })).toBe(0);
    await personStorage.execute({ operation: 'resume', runId, expectedRevision: (await readRun()).revision });
  };
  if (course === 'paused while queued') await pauseBeforeStart();
  const errors: unknown[] = [];
  const worker = startHostedPresetWorker({ serverRole: 'all', onError: error => errors.push(error) });
  onTestFinished(() => worker.stop());
  const why = () => errors.map(error => error instanceof Error ? error.stack : String(error)).join('\n');
  if (course === 'paused while queued' || course === 'paused while made') await continueLater();
  await vi.waitFor(async () => {
    if (pressed) expect((await readRun()).errorCode).toBeNull();
    expect(online, why()).toBeDefined();
  }, { timeout: 60_000, interval: 50 });
  await online;
  const machineId = await vi.waitFor(async () => {
    const row = await db.managedMachine.findUnique({ where: { id: managedId }, include: { enrolledMachine: true } });
    expect(row?.enrolledMachine?.active, `${why()} ${JSON.stringify(await readRun())}`).toBe(true);
    expect((await readRun()).assignments).toMatchObject([{ machineId: row!.enrolledMachineId }]);
    return row!.enrolledMachineId!;
  }, { timeout: 20_000, interval: 100 });
  expect(web.sandboxes.size).toBe(1);
  const [sandboxId] = web.sandboxes.keys();
  const nextDue = scheduledFor + 60_000, nextRunId = derivePrivateProvisionBrokerIdsV1(arm, nextDue).runId;
  if (!agentInstalls) {
    await addDueRun(nextRunId, nextDue);
    emitHostedPresetWake({ kind: 'run', runId: nextRunId });
  }

  // From here on the computer's daemon has only what it stored when it enrolled.
  const token = [...web.sandboxes.values()][0]!.guest.registration()!.token;
  const scope = readRestrictedMachineCredentialScope(token)!;
  // Its connection says now and then that it is there.
  const alive = setInterval(() => { if (computerAnswers) void recordMachineAlive({ accountId, machineId, timestamp: Date.now() }, async () => null,
    { installationId: scope.installationId }).catch(() => {}); }, 2_000);
  onTestFinished(() => clearInterval(alive));
  const enrolled = await readConfirmedRestrictedMachineInstallation({ scope, token });
  if (!enrolled?.hostedDelegation) throw new Error('Expected what the person signed for this computer');
  onTestFinished(installDaemonMachineAdmissionTransport({ serverId: configuration.activeServerId, transport: async () => { throw new Error('The Run sends its own tasks'); } }));
  // The daemon's own start of a step, up to the Agent's process.
  const startStep: WorkflowSessionStartup = async request => {
    const { creationKey, actionAdmission, isAcceptedStep } = request;
    if (reviewInstructions) expect(request.request.initialSessionRolesV1).toMatchObject({
      sessionRoles: { reviewer: { instructions: [{ kind: 'inline', text: reviewInstructions }] } },
    });
    // After Continue the step takes over the start it had already asked for.
    if (!actionAdmission && !request.retainedOperation) throw new Error('Expected the admitted step');
    if (pausesAtStart) await pauseBeforeStart();
    const isCurrent = async () => true;
    const held = request.retainedOperation || !actionAdmission ? null : await prepareHeldWorkflowSessionStart({ credentials: request.request.credentials, runId, creationKey, workDepth: request.request.workDepth ?? 0,
      admission: actionAdmission, serverId: configuration.activeServerId, serverIdentityId: homeId, serverHttpBaseUrl: 'http://localhost', machineId,
      installation: guestIdentity, isCurrent, isAcceptedStep: isAcceptedStep ?? (() => false) });
    const rpcContext = !held ? {} : createRequesterAccountOperationContext({ machineId, custodianAccountId: accountId, installationIdentity: guestIdentity })(machineClient,
      { authorization: held.authorization, isCurrent });
    return await runObservedWorkflowSessionStartup(held ? { ...request, actionAdmission: held.admission } : request, { serverId: configuration.activeServerId, machineId,
      rpcContext, machineActionDirectTargetTransport, readMachineMetadataSnapshot: () => machineClient.getMachineMetadataSnapshot(),
      sessionCreationInstallation: guestIdentity, observeExecution: observed => machineClient.observeActionExecution(observed),
      transport: operation => ({
        spawn: async (spawnRequest, options) => await launchAgent({ ...spawnRequest,
          spawnActionContext: { ...options?.localActionContext, ...operation }, projectSetupOperation: operation }),
        resolveSpawnSessionByNonce: async () => { throw new Error('The start answers itself'); },
      }),
      observeOperation: async (operation, options) => await machineActionDirectTargetTransport.invoke(ACTION_OPERATION_RPC_METHODS_V2.get, {
        operationId: operation.operationId, ...(options.waitForTerminal ? { waitForTerminal: true } : {}),
        ...(options.includeSetupReview ? { includeSetupReview: true } : {}) }, options.signal ? { signal: options.signal } : undefined),
      cancelOperation: async operation => await machineActionDirectTargetTransport.invoke(ACTION_OPERATION_RPC_METHODS_V1.cancel, { operationId: operation.operationId }),
      cleanupOnFailure: async () => {} });
  };
  let startedWith: ReturnType<typeof readScopedSessionRequester>;
  let startEnvironment: Readonly<Record<string, string>> | undefined;
  // Stand-in for the Agent's process: the Session and what the daemon keeps of it are real.
  const launchAgent = async (options: SpawnSessionOptions): Promise<SpawnSessionResult> => {
    startedWith = readScopedSessionRequester({ token, options });
    const launched = await commitDaemonLaunchSession({ api: { getOrCreateSession: async () => { throw new Error('Only the signed start creates this Session'); } },
      credentials: { token, encryption: null }, directory, options });
    if (!launched.ok) return launched.result;
    startEnvironment = launched.session.restrictedEnvironment;
    const { sessionId, sessionCreationOutcome } = launched.session;
    await persistAcceptedSpawnMarker({ deviceLocalSecretStorage: await readOrCreateDeviceLocalSecretStorage({ path: join(directory, 'device-local-secret.json') }),
      trackedSession: { trackingKey: mintSessionTrackingKey(), pid: process.pid, startedBy: 'daemon', happySessionId: sessionId,
        spawnOptions: { directory, permissionMode: 'default' }, scopedSessionRequester: readScopedSessionRequester({ token, options }) } });
    const marker = (await listSessionMarkers()).find(({ happySessionId }) => happySessionId === sessionId)!;
    await writeSessionMarker({ ...marker, metadata: createSessionMetadata({ flavor: 'claude', machineId, directory, startedBy: 'daemon',
      permissionMode: options.permissionMode ?? 'default', launchControlMetadata: captureSessionLaunchControlMetadata({ processEnvironment: {} }) }).metadata });
    return { type: 'success', sessionId, sessionCreationOutcome };
  };
  const machineClient = new ApiMachineClient(token, { encryptionMode: 'plain', id: machineId, metadata: {}, metadataVersion: 1, daemonState: null, daemonStateVersion: 0 },
    undefined, { resolveCurrentServerIdentityId: () => homeId });
  Reflect.set(machineClient, 'socket', createApiSessionSocketStub({ connected: true, emitWithAck: atHome }));
  const roles = await activateSessionsRoleForMachineClient(machineClient, machineClient.setRPCHandlers({
    spawnSession: launchAgent, stopSession: async () => true, requestShutdown: () => {} }));
  onTestFinished(() => roles.stop());
  expect(await atHome(MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1, { machineId,
    capabilities: { sessionInputAdmission: { protocolVersions: [1] }, sessionMessageReply: { protocolVersions: [1] } } })).toMatchObject({ result: 'success' });
  await startPlugins();
  const claims = createAutomationClaimClient({ token });
  // A new computer has no Agent yet. Its own program says which Agents the person can use there.
  let installed = false;
  let reportRefusal: ((change?: Partial<Parameters<typeof claims.failRun>[0]>) => Promise<void>) | undefined;
  const refused = { response: { status: 403 } };
  const installAgent = async () => {
    // Only the computer that holds this Run ends it, with a code of the list and nothing else.
    for (const change of [{ runId: randomUUID() }, { machineId: 'another-computer' }, { errorCode: task }, { errorDetailEnvelope: task },
      { terminalState: 'skipped' as const }, { errorCode: 'filtered' }, { terminalState: 'skipped' as const, errorCode: task }, { producedSessionId: 'a-session' }]) await expect(reportRefusal!(change)).rejects.toMatchObject(refused);
    // An install takes longer than one lease lasts. The computer keeps the Run meanwhile.
    const claimedUntil = (await readRun()).leaseExpiresAt!.getTime();
    await vi.waitFor(async () => expect((await readRun()).leaseExpiresAt!.getTime()).toBeGreaterThan(claimedUntil + 6_000), { timeout: 20_000, interval: 200 });
    const { leaseExpiresAt } = await readRun();
    await db.automationRun.update({ where: { id: runId }, data: { leaseExpiresAt: new Date(0) } });
    await expect(reportRefusal!()).rejects.toMatchObject(refused);
    await db.automationRun.update({ where: { id: runId }, data: { leaseExpiresAt } });
    expect(await readRun()).toMatchObject({ state: 'claimed', errorCode: null });
    if (course === 'paused while installing') await pauseBeforeStart();
    installed = agentInstalls;
    return installed ? { ok: true, jobId: 'job', executionScope: 'machine' } : { ok: false, errorCode: 'native_effect_failed', error: 'offline',
      details: { jobId: 'job', outcome: { kind: 'failed', code: 'install_failed', stepId: 'download', message: 'offline' } } };
  };
  const machineHandlers = new Map<string, (request: unknown) => unknown>();
  registerDaemonContributionRegistryProjectionHandler({ registerHandler: (method: string, handler: (request: never) => unknown) => {
    machineHandlers.set(method, handler as (request: unknown) => unknown); } });
  machineHandlers.set(RPC_METHODS.CAPABILITIES_DETECT, () => ({ protocolVersion: 1, results: { 'cli.claude': { ok: true, data: { installed,
    version: installed ? '1' : null, latestVersion: null, update: { supported: false, command: null }, signIn: { status: 'unknown', loginSupport: 'unsupported' },
    platform: { supported: true }, install: { available: true, mode: 'vendor_recipe', sizeBytes: null, guideUrl: null }, dependencies: [] } } } }));
  machineHandlers.set(RPC_METHODS.DAEMON_AGENTS_INSTALL_START, installAgent);
  const ownAdmission = { actorAccountId: accountId, custodianAccountId: accountId, machineId, installationId: scope.installationId, role: 'manage' as const,
    encryptionMode: 'e2ee' as const };
  const machineActionDirectTargetTransport = { machineId, invoke: async (method: string, request: unknown, options?: Parameters<ApiMachineClient['invokeLocalMachineAction']>[2]) => {
    const answer = machineHandlers.get(method);
    // The daemon's own handlers, as its local calls reach them.
    return answer ? await answer(request) : await machineClient.invokeLocalMachineAction(method, request, { ...options,
      rpcContext: options?.rpcContext ?? { machineAdmission: ownAdmission, callerAuthority: 'account_automation', verifyMachineAdmissionCurrent: async () => true },
      admissionResult: options?.admissionResult ?? { ok: true, admittedHostWorkflowRequester: ownAdmission } });
  } };
  const heartbeatRun = vi.fn(claims.heartbeatRun);
  let settle!: (result: unknown) => void, computerFailed!: (error: unknown) => void;
  let working!: Promise<unknown>;
  const expectResult = () => {
    working = new Promise<unknown>((resolve, reject) => { settle = resolve; computerFailed = reject; });
    working.catch(() => {});
  };
  let started = 0;
  const startHappier = () => {
    const own = ++started;
    expectResult();
    return createInstalledRestrictedWorkflowFirstStartWorker({ canStart: () => true, reportResult: result => settle(result), reportError: error => { if (!lostConnection) computerFailed(error); lostConnection = false; }, serverId: homeId, homeId, accountId, machineId, installationId: scope.installationId,
    managedEnrollment: scope.managedEnrollment, leaseDurationMs: 6_000, loadInstallationXWingSeed: () => readOrCreateInstallationXWingSeed(guestIdentity),
    hostedDelegation: enrolled.hostedDelegation, installationPublicFacts: enrolled.installationPublicFacts, claimRun: claims.claimRun,
    // A program that ended renews nothing any more.
    heartbeatRun: async (...request) => own === started ? await heartbeatRun(...request) : await Promise.reject(new Error('This program has ended')), failRun: claims.failRun,
    coordinate: async (claim, start) => {
      reportRefusal = async change => await claims.failRun({ protocol: 'v3', runId, machineId, attempt: claim.attempt,
        accountCurrentness: claim.accountCurrentness, errorCode: 'target_unavailable', errorDetailEnvelope: null, ...change });
      // Stand-in for a push to another branch: only the computer can open the filter. The coordinator's own test has the real one.
      if (course === 'filtered') return { state: 'skipped', reason: 'filtered', admission: 'refused' };
      return await createProductionDaemonWorkflowRuntime({ accountId,
      credentials: bindRestrictedStartToCredentials({ token, encryption: null }, claim.runId, start) })
      .createCoordinatorForMachine({ machineId, serverIdentityId: homeId, homeMadeOwnComputer: true, sessionStartup: startStep, installationIdentity: guestIdentity,
        enrolledRunAdmission: { machineAdmission: ownAdmission, verifyMachineAdmissionCurrent: async () => true },
        machineAdmissionTransport: (...request) => machineClient.enqueueSessionPendingByMachine(...request),
        machineActionDirectTargetTransport })(claim);
    } });
  };
  // Load the App modules before the computer takes a short lease. The App still opens the step's real Session below.
  const appStepSession = course === 'answers' && order === 'status first' ? await Promise.all([
    import('../../../../ui/sources/sync/api/session/claimWorkflowStepSession'),
    import('../../../../ui/sources/sync/encryption/encryption'),
    import('../../../../ui/sources/sync/domains/server/serverProfiles'),
    import('../../../../ui/sources/sync/http/accountStoredContentCompatibility'),
    import('@happier-dev/protocol/account/encryptionKeyFingerprintV1'),
  ]) : null;
  let computer = startHappier();
  const restart = async () => {
    const before = (await readRun()).state;
    await computer.stop();
    // A program that ends reports nothing about its Run.
    expect(await readRun()).toMatchObject({ state: before, errorCode: null });
    computer = startHappier();
    await computer.catchUp();
  };
  // A step whose Agent never ends its turn is still waited for.
  onTestFinished(() => { void computer.stop(); });
  const updates = vi.spyOn(eventRouter, 'emitUpdate').mockImplementation(({ payload, recipientFilter }) => {
    if (recipientFilter?.type === 'machine-only' && recipientFilter.machineId === machineId) computer.handleServerUpdate(payload);
  });
  onTestFinished(() => updates.mockRestore());
  await computer.catchUp();

  if (course === 'no Agent' || course === 'filtered' || course === 'Team without the share') {
    const end = course === 'filtered' ? { state: 'skipped', errorCode: 'filtered' }
      : { state: 'failed', errorCode: agentInstalls ? 'visible_team_not_granted' : 'target_unavailable' };
    expect(await working).toMatchObject({ state: end.state, reason: end.errorCode, ...(agentInstalls ? {} : { agentInstallErrorCode: 'install_failed' }) });
    if (sharingTeams.length) expect(await refusedStarts).toEqual(refusedAnswers);
    const ended = await readRun();
    expect(ended).toMatchObject({ ...end, attempt: 1, errorMessage: null, workflowCustodyState: 'settled' });
    // It can't be ended twice or taken again, and nobody else gets it.
    await expect(reportRefusal!({ errorCode: 'content_unavailable' })).rejects.toMatchObject(refused);
    expect(await claims.claimRun({ machineId, scope: 'workflow', leaseDurationMs: 6_000 })).toMatchObject({ run: null });
    expect(await readRun()).toEqual(ended);
    expect(await db.session.count({ where: { accountId } })).toBe(0);
    await vi.waitFor(() => expect(web.sandboxes.has(sandboxId!), why()).toBe(false), { timeout: 45_000, interval: 100 });
    await (course === 'filtered' ? expectPersonTold(null) : expectPersonTold('Workflow failed', 'failed'));
    // The place is free now, so the next due Run, which waited for it, gets a computer of its own.
    await vi.waitFor(() => expect(web.state.created, why()).toBe(agentInstalls ? 1 : 2), { timeout: 45_000, interval: 100 });
    return;
  }

  const personActions = createWorkflowRunActionOwner({ resolveAccountId: async () => accountId, storage: personStorage, definitions: { get: async () => null },
    resolveEncryption: async signal => await resolveAutomationWorkerAccountEncryption({ token: personToken,
      credentials: { token: personToken, encryption: person.encryption }, signal }),
    signWorkflowActionApproval: async message => encodeBase64(await signAccountMlDsa65(message, deriveAccountSigningSeedV2(recoverySecret), random), 'base64url') });
  const asPerson = { surface: 'ui', authority: 'present_user', callerPermissionMode: 'yolo' } as const;
  const openSteps = async () => WorkflowInvocationListResultV1Schema.parse(
    await personActions.execute({ actionId: 'workflow.run.invocations.list', input: { runId, includeContent: true }, context: asPerson }));
  if (actionAsks) {
    // Nobody has answered: the Action hasn't run, and its computer stays for the person.
    expect(await working).toMatchObject({ state: 'waiting_for_review' });
    expect(await readRun()).toMatchObject({ state: 'waiting_for_review', errorCode: null });
    await expectPersonTold('A workflow needs you', 'review_required');
    sendPush.mockClear();
    expect([web.sandboxes.size, existsSync(join(directory, 'command-ran'))]).toEqual([1, false]);
    const question = await db.workflowRunInvocation.findFirstOrThrow({ where: { runId, lifecycle: 'waiting_for_review' } });
    expectResult();
    await personActions.execute({ actionId: 'workflow.run.invocations.complete_review', input: { runId, invocation: { recordId: question.id },
      expectedContentRevision: String(question.contentRevision), mode: 'use_result', value: 'allow' }, context: asPerson });
    const ended = await working;
    expect(ended, JSON.stringify(await openSteps())).toMatchObject({ state: 'succeeded' });
    expect(existsSync(join(directory, 'command-ran'))).toBe(true);
    expect(await readRun()).toMatchObject({ state: 'succeeded', errorCode: null });
    await vi.waitFor(() => { expect(web.sandboxes.size, why()).toBe(0); }, { timeout: 45_000, interval: 100 });
    expect(web.state.created).toBe(1);
    await expectPersonTold('Workflow completed', 'completed');
    return;
  }
  if (course === 'own Provider without Allow') {
    // The step doesn't start on anything else, and the person reads which key it needs.
    expect(await working).toMatchObject({ state: 'failed' });
    const opened = JSON.stringify(await openSteps());
    for (const text of ['"code":"hosted_worker_use_not_allowed"', 'Provider connection: Provider key']) expect(opened).toContain(text);
    expect(await readRun()).toMatchObject({ state: 'failed', workflowCustodyState: 'settled' });
    expect(await db.session.count({ where: { accountId } })).toBe(0);
    await vi.waitFor(() => { expect(web.sandboxes.size, why()).toBe(0); }, { timeout: 45_000, interval: 100 });
    return;
  }

  if (course === 'paused while installing') {
    await continueLater();
    expectResult();
  }
  if (pausesAtStart) {
    // Its Session is there, without a task. Continue uses that Session, on the same computer.
    expect(await working).toMatchObject({ state: 'paused' });
    expect([await db.session.count({ where: { accountId } }), await db.sessionPendingMessage.count({ where: { session: { accountId } } }), web.sandboxes.size]).toEqual([1, 0, 1]);
    await expectPersonTold('Workflow paused', 'paused');
    sendPush.mockClear();
    expectResult();
    await personActions.execute({ actionId: 'workflow.run.resume', input: { runId, expectedRevision: (await readRun()).revision, mode: 'boundary' }, context: asPerson });
  }

  // The Agent's process takes the one waiting task and writes its answer, sealed with the Session's key.
  const early = working.then(async result => { throw new Error(`The Run ended before its task: ${JSON.stringify(result)} ${(await readRun()).errorCode}`); });
  const waiting = await Promise.race([early, vi.waitFor(async () =>
    await db.sessionPendingMessage.findFirstOrThrow({ where: { session: { accountId }, status: 'queued' } }), { timeout: 90_000, interval: 50 })]);
  if (appStepSession) {
    const [{ claimWorkflowStepSession }, { Encryption }, { setServerProfileIdentityForUrl, upsertServerProfile },
      { resolveAccountStoredContentCompatibilityHeaders }, { computeAccountEncryptionMigrateKeyFingerprintV1 }] = appStepSession;
    const serverUrl = 'https://broker-step-session.test';
    await upsertServerProfile({ serverUrl, name: 'Broker step Session' });
    const profile = await setServerProfileIdentityForUrl(serverUrl, homeId);
    if (!profile) throw new Error('Expected the App to know the Home identity');
    const scope = { serverId: profile.id, accountId };
    const credentials = { token: personToken, rotatedContent: { contentRoot: encodeBase64(contentRoot),
      recoveryLocator: encodeBase64(person.encryption.recoveryLocator) } };
    const reads: { path: string; status: number }[] = [];
    const request = async (path: string, init?: RequestInit): Promise<Response> => {
      const compatibility = resolveAccountStoredContentCompatibilityHeaders(init?.headers);
      if (compatibility.status !== 'available') throw new Error('Expected the App to support this Home’s content protocol');
      const { headers } = compatibility;
      headers.set('Authorization', `Bearer ${personToken}`);
      const response = await app.inject({ method: init?.method === 'POST' || init?.method === 'PATCH' ? init.method : 'GET',
        url: path, headers: Object.fromEntries(headers), payload: typeof init?.body === 'string' ? init.body : undefined });
      reads.push({ path, status: response.statusCode });
      return new Response(response.payload, { status: response.statusCode });
    };
    const before = await db.session.findUniqueOrThrow({ where: { id: waiting.sessionId }, select: { ownerMetadata: true } });
    const claimedByApp = await claimWorkflowStepSession({ sessionId: waiting.sessionId,
      authority: { scope, request, release: async () => {}, context: { scope: 'scoped', timeoutMs: 0,
        targetServerId: scope.serverId, targetServerUrl: serverUrl, targetAccountId: accountId, token: personToken, credentials,
        encryption: Encryption.createForRotatedAccount({ readContentRoot: async () => contentRoot.slice(),
          contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(currentRecipient.publicKey) }) } },
      guard: { signal: new AbortController().signal, activeScope: scope, isCurrent: () => true, check: () => {} },
    });
    expect(claimedByApp, JSON.stringify(reads)).toBe(true);
    const after = await db.session.findUniqueOrThrow({ where: { id: waiting.sessionId }, select: { ownerMetadata: true } });
    expect(after.ownerMetadata).not.toEqual(before.ownerMetadata);
  }
  // The Run was given back once: the connection was lost, or the person paused it.
  expect((await readRun()).attempt).toBe(course === 'connection lost' || course === 'paused while installing' || pausesAtStart ? 2 : 1);
  // The start names the Workflow this Run was made for. A Team sees the Run only when the Workflow is shared with it.
  expect(await refusedStarts).toEqual(refusedAnswers);
  expect(await readRun()).toMatchObject({ sourceArtifactId: libraryId, visibleTeamId: sharingTeams.length ? 'my-team' : null });
  // The computer reads the Team that sees its Run, signed by itself, and no other.
  const readTeam = async (teamId: string, signed = true) => {
    const { path, body } = bindHomeDomainActionHttpRequestV1('teams.get', { v: 1, teamId });
    return (await axios.post(`http://localhost${path}`, body, { validateStatus: () => true,
      headers: { Authorization: `Bearer ${token}`, ...(signed ? await signAsThisComputer(token)(path, body) : {}) } })).status;
  };
  expect([await readTeam('my-team'), await readTeam('my-team', false), await readTeam('other-team')]).toEqual([sharingTeams.length ? 200 : 403, 403, 403]);
  // A member of that Team opens the Run. A member of another Team can't, also when the Workflow is shared with it too.
  const asMember = async (teamId: string) => createWorkflowRunStorageClient({ machineId: 'phone', token: await auth.createToken(`member of ${teamId}`, undefined,
    { kind: 'account', authority: 'present_user', signIn: { origin: 'password', deviceLabel: 'Member' } }) });
  const openAsMember = async (teamId: string) => (await asMember(teamId)).execute({ operation: 'get', runId });
  if (sharingTeams.length) {
    await expect(openAsMember('my-team')).resolves.toMatchObject({ run: { id: runId, state: 'running' } });
    // The computer gives nobody the key. A device of the person does that later.
    await expect((await asMember('my-team')).execute({ operation: 'run-key.census', runId })).resolves.toMatchObject({ callerDataEncryptionKey: null });
  }
  // The Sessions of its steps stay the person's alone: the computer's signed start shares them with nobody.
  expect(await db.session.findMany({ where: { accountId }, select: { primaryTeamId: true, grants: true } })).toEqual([{ primaryTeamId: null, grants: [] }]);
  if (sharingTeams.includes('other-team')) await expect(openAsMember('other-team')).rejects.toMatchObject({ response: { status: 404 } });
  // The step's computer can't read the person's Providers, so the one it names comes with the start, and its key apart from it.
  if (ownProvider) {
    expect(startedWith?.startValues?.provider).toMatchObject({ machineId, catalog: { connections: [{ id: 'my-provider' }], accountGrants: [{ connectionId: 'my-provider' }], machineGrants: [] } });
    expect(JSON.stringify(startedWith)).not.toContain(providerKey);
    expect(startEnvironment).toEqual({ HAPPIER_SESSION_PROVIDER_KEY_1: providerKey });
  }
  // The Run has begun, so a refused start can't end it any more.
  for (const errorCode of ['target_unavailable', 'waiting_for_keys', 'automation_rearm_required'])
    await expect(reportRefusal!({ errorCode })).rejects.toMatchObject({ response: { status: 404 } });
  expect(await readRun()).toMatchObject({ state: 'running', errorCode: null });
  // It thinks longer than one lease lasts.
  const claimedUntil = (await readRun()).leaseExpiresAt!.getTime();
  await vi.waitFor(async () => expect((await readRun()).leaseExpiresAt!.getTime()).toBeGreaterThan(claimedUntil), { timeout: 15_000, interval: 200 });
  const authentication = createPresentUserSessionAccessAuthentication();
  // The Agent's process takes one waiting task and begins its turn.
  const beginTurn = async (waiting: Awaited<ReturnType<typeof db.sessionPendingMessage.findFirstOrThrow>>) => {
    const { sessionId, localId } = waiting;
    const { workflow: invocation, actionRequestAttributionV1 } = SessionMessageReplyProgressV1Schema.parse(waiting.replyProgress);
    const { lastActiveAt } = await db.session.update({ where: { id: sessionId }, data: { active: true, lastActiveAt: new Date() } });
    const publisherAuthority = { accountId, machineId, sessionId, committedFence: lastActiveAt };
    expect(await materializeNextPendingMessage({ actorUserId: accountId, sessionId, publisherAuthority, deliveryState: 'provider',
      deliveryTiming: 'after_foreground_ready', foregroundState: 'ready' })).toMatchObject({ ok: true, didMaterialize: true });
    expect(await settlePendingInputAdmission({ actorUserId: accountId, sessionId, localId: localId!, publisherAuthority, decision: { kind: 'admit',
      finalContent: SessionStoredMessageContentSchema.parse(waiting.content), validation: { reply: { mode: 'wait', workflow: invocation,
        ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}) } } } })).toMatchObject({ ok: true });
    const envelope = await db.sessionDataKeyEnvelope.findFirstOrThrow({ where: { sessionId, recipientAccountId: accountId } });
    const sessionKey = (await openResourceDataKeyEnvelope({ credentials: person, purpose: 'session',
      dataEncryptionKey: encodeBase64(new Uint8Array(envelope.encryptedDataKey)) }))!;
    const cipher = createSessionDataKeyCipher(sessionKey);
    const input = await db.sessionMessage.findFirstOrThrow({ where: { sessionId, localId } });
    const turn = { v: 1 as const, sessionId, turnId: `turn-${input.seq}` };
    expect(await applySessionTurnMutation({ actorUserId: accountId, authentication, mutation: { ...turn, mutationId: 'begin', action: 'begin', observedAt: Date.now(),
      startingInputId: localId!, transcriptAnchors: { userMessageSeqs: [input.seq] } } })).toMatchObject({ ok: true });
    expect(await resolveAcceptedPendingDelivery({ actorUserId: accountId, sessionId, localId: localId!, publisherAuthority,
      acceptedDelivery: { t: 'encrypted', c: 'accepted' }, acceptedTurn: { kind: 'newTurn', turnId: turn.turnId } })).toMatchObject({ ok: true, didResolve: true });
    const answer = async () => {
      const { purpose: _purpose, ...answered } = invocation!;
      const message = await db.sessionMessage.create({ data: { sessionId, seq: input.seq + 1, messageRole: 'agent', content: { t: 'encrypted',
        c: await cipher.seal({ role: 'agent', content: { type: 'text', text: answerText }, meta: { [WORKFLOW_ANSWER_META_KEY_V1]: answered } }) } } });
      await db.session.update({ where: { id: sessionId }, data: { seq: message.seq } });
      expect(await applySessionTurnMutation({ actorUserId: accountId, authentication, mutation: { ...turn, mutationId: 'complete', action: 'complete', observedAt: Date.now() + 1,
        transcriptAnchors: { startSeqInclusive: input.seq, endSeqInclusive: message.seq, finalAssistantMessageSeq: message.seq } } })).toMatchObject({ ok: true });
    };
    const reachUsageLimit = async () => expect(await applySessionTurnMutation({ actorUserId: accountId, authentication, mutation: { ...turn, mutationId: 'fail', action: 'fail', observedAt: Date.now() + 1,
      issue: { v: 1, scope: 'primary_session', status: 'failed', code: 'FreeUsageLimitError', source: 'usage_limit', occurredAt: Date.now(),
        sanitizedPreview: 'Usage limit reached' } } })).toMatchObject({ ok: true });
    return { sessionId, sessionKey, cipher, turn, answer, reachUsageLimit };
  };
  const { sessionId, sessionKey, cipher, turn, answer, reachUsageLimit } = await beginTurn(waiting);
  const finishTidyStep = async () => {
    const tidy = await vi.waitFor(async () => await db.sessionPendingMessage.findFirstOrThrow({ where: { session: { accountId, id: { not: sessionId } }, status: 'queued' } }),
      { timeout: 60_000, interval: 100 });
    expect(await readRun()).toMatchObject({ state: 'running' });
    await (await beginTurn(tidy)).answer();
  };
  const expectDeletionAfterStop = async () => {
    await vi.waitFor(async () => { expect(web.sandboxes.size, `${why()} ${JSON.stringify(await readRun())}`).toBe(0); }, { timeout: 45_000, interval: 100 });
    // The hours that were held for it and not used are the person's again.
    const lease = await vi.waitFor(async () => {
      const held = await db.hostedSandboxLease.findUniqueOrThrow({ where: { managedMachineId: managedId } });
      expect(held.status).toBe('settled');
      return held;
    }, { timeout: 20_000, interval: 100 });
    expect(lease.settledCredits).toBeLessThan(lease.reservedCredits);
    const { _sum } = await db.sandboxCreditEntry.aggregate({ where: { accountId, bucket: 'purchased' }, _sum: { credits: true } });
    expect(_sum.credits).toBe(10_000 - lease.settledCredits);
    // Nothing of the Run waits for a computer that is gone.
    await vi.waitFor(async () => expect(await readRun()).toMatchObject({ state: 'cancelled', workflowCustodyState: 'settled' }), { timeout: 20_000, interval: 100 });
    expect(web.state.created).toBe(1);
  };
  const stopAndExpectDeletion = async () => {
    await personStorage.execute({ operation: 'cancel', runId, expectedRevision: (await readRun()).revision });
    await expectDeletionAfterStop();
  };
  if (course === 'stopped' || course === 'stopped while off') {
    // Nobody reports the end of this turn: the Agent goes on, or its computer is gone.
    computerAnswers = course === 'stopped';
    await stopAndExpectDeletion();
    return;
  }
  if (course === 'usage limit' || course === 'usage limit with cleanup') {
    await reachUsageLimit();
    const steps = [{ blockId: 'only', lifecycle: 'failed' }];
    if (course === 'usage limit with cleanup') {
      await finishTidyStep();
      steps.push({ blockId: 'tidy', lifecycle: 'completed' });
    }
    // Continue can't reach such a computer, so this is the end and not a wait for the person.
    expect(await working).toMatchObject({ state: 'failed', reason: 'session_input_failed' });
    expect(await readRun()).toMatchObject({ state: 'failed', errorCode: 'session_input_failed', workflowCustodyState: 'settled' });
    // The person reads why with their key. The Home's own row of the Run says only that the step failed.
    const opened = await openSteps();
    expect(JSON.stringify(opened)).toContain('"code":"FreeUsageLimitError","source":"usage_limit"');
    expect(opened.invocationDetails!.flatMap(({ index, progress }) => index.parentRecordId === null ? [] : [{ blockId: progress!.invocationPath.blockId, lifecycle: index.lifecycle }])).toEqual(steps);
    await vi.waitFor(() => { expect(web.sandboxes.size, why()).toBe(0); }, { timeout: 45_000, interval: 100 });
    expect(web.state.created).toBe(1);
    await expectPersonTold('Workflow failed', 'failed');
    return;
  }
  if (course === 'dies in cleanup') {
    const readSteps = async () => (await db.workflowRunInvocation.findMany({ where: { runId }, orderBy: { sequence: 'asc' } })).map(({ lifecycle }) => lifecycle);
    await personStorage.execute({ operation: 'cancel', runId, expectedRevision: (await readRun()).revision });
    await vi.waitFor(async () => expect(await readSteps()).toEqual(['cancel_requested', 'cancel_requested']));
    expect(await applySessionTurnMutation({ actorUserId: accountId, authentication, mutation: { ...turn, mutationId: 'cancel', action: 'cancel', observedAt: Date.now() + 1 } }))
      .toMatchObject({ ok: true });
    await vi.waitFor(async () => expect((await readSteps()).length).toBe(3), { timeout: 20_000, interval: 50 });
    // The cleanup step has begun, so the computer is still needed.
    expect(await readRun()).toMatchObject({ state: 'running' });
    expect(web.sandboxes.size).toBe(1);
    computerAnswers = false;
    void computer.stop();
    await expectDeletionAfterStop();
    expect((await readRun()).errorCode).toBe('workflow_cleanup_machine_offline');
    return;
  }
  if (course === 'restarted') {
    await restart();
    await vi.waitFor(async () => expect(await readRun()).toMatchObject({ state: 'running', attempt: 2 }), { timeout: 30_000, interval: 100 });
  }
  if (pauses) await personActions.execute({ actionId: 'workflow.run.pause', input: { runId, expectedRevision: (await readRun()).revision }, context: asPerson });
  if (agentAsks) {
    const allow = await openBrokerAgentPermission({ app, homeId, accountId, machineId, sessionId, turnId: turn.turnId, sessionKey,
      personToken, contentRoot, recoveryLocator: decodeBase64(requesterBinding.binding.ed25519Pk, 'base64url') });
    await vi.waitFor(async () => {
      expect(await personStorage.execute({ operation: 'get', runId })).toMatchObject({
        run: { state: agentAsksWhilePausing ? 'pause_requested' : 'running', invocationAttentionRequired: true, attentionRequired: true },
      });
      expect((await openSteps()).invocationDetails).toEqual(expect.arrayContaining([
        expect.objectContaining({ index: expect.objectContaining({ lifecycle: 'waiting_for_approval' }),
          progress: expect.objectContaining({ sessionPermissionPending: true }) }),
      ]));
    }, { timeout: 30_000 });
    await vi.waitFor(() => {
      const alerts = sendPush.mock.calls.flatMap(([messages]) => messages).filter(message =>
        typeof message === 'object' && message !== null && 'channelId' in message && message.channelId === 'happier.permissionRequests.urgent.v1');
      expect(alerts).toEqual([expect.objectContaining({ to: personsPhone, data: expect.objectContaining({ sessionId }) })]);
      expect(JSON.stringify(alerts)).not.toContain('private-write.txt');
    });
    sendPush.mockClear();
    await allow();
    await vi.waitFor(async () => {
      expect(await personStorage.execute({ operation: 'get', runId })).toMatchObject({ run: { invocationAttentionRequired: false } });
      expect((await openSteps()).invocations).toEqual(expect.arrayContaining([expect.objectContaining({ lifecycle: 'running' })]));
    }, { timeout: 30_000 });
  }
  await answer();

  if (pauses) {
    expect(await working).toMatchObject({ state: 'paused' });
    expect(web.sandboxes.size).toBe(1);
    expectResult();
    if (agentAsksWhilePausing) {
      await expectPersonTold('Workflow paused', 'paused');
      sendPush.mockClear();
    }
    if (course === 'stopped while paused') {
      await personStorage.execute({ operation: 'cancel', runId, expectedRevision: (await readRun()).revision });
      await finishTidyStep();
      expect(await working).toMatchObject({ state: 'cancelled' });
      await expectDeletionAfterStop();
      expect((await readRun()).errorCode).toBeNull();
      return;
    }
    await personActions.execute({ actionId: 'workflow.run.resume', input: { runId, expectedRevision: (await readRun()).revision, mode: 'boundary' }, context: asPerson });
    await vi.waitFor(async () => expect(await db.sessionPendingMessage.count({ where: { session: { accountId, id: { not: sessionId } } } }),
      JSON.stringify(await readRun())).toBe(1), { timeout: 60_000, interval: 100 });
    expect(await readRun()).toMatchObject({ state: 'running', attempt: 2 });
    if (agentAsksWhilePausing) {
      await finishTidyStep();
    } else {
      await stopAndExpectDeletion();
      return;
    }
  }
  if (waitsForPerson) {
    expect(await working).toMatchObject({ state: 'waiting_for_review' });
    expect(await readRun()).toMatchObject({ state: 'waiting_for_review' });
    await expectPersonTold('A workflow needs you', 'review_required');
    sendPush.mockClear();
    // It waits for the person, so its computer stays.
    expect(web.sandboxes.size).toBe(1);
    if (course === 'restarted, then accepted') await restart();
    else expectResult();
    const { index } = (await openSteps()).invocationDetails!.find(({ progress }) => progress?.invocationPath.blockId === 'only')!;
    await personActions.execute({ actionId: 'workflow.run.invocations.complete_review', input: { runId, invocation: { recordId: index.id },
      expectedContentRevision: index.contentRevision, mode: 'use_result' }, context: asPerson });
  }
  expect(await working).toMatchObject({ state: 'succeeded' });
  expect(heartbeatRun).toHaveBeenCalled();
  expect(await readRun()).toMatchObject({ state: 'succeeded', workflowCustodyState: 'settled', errorCode: null });
  expect(await db.session.count({ where: { accountId } })).toBe(agentAsksWhilePausing ? 2 : 1);
  if (ownProvider) {
    // Only the Run read the key: how it is saved and what else the Home may do with it stay as they were.
    expect((await db.savedSecretResource.findUniqueOrThrow({ where: { id: providerKeyId } })).storedContent).toBe(savedProviderKey);
    expect(await inTx(tx => readOwnedHostedCredentialPinInTx(tx, { requesterAccountId: accountId, resourceId: providerKeyId, purpose: 'api_deploy' })))
      .toMatchObject({ ok: course === 'own Provider with a Home key' });
  } else {
    // The step's Agent has the person's account, for this one Session and readable on this computer only.
    const [lent] = await db.machineSecretGrant.findMany({ where: { sessionId } });
    const recipient = { machineId, installationId: scope.installationId, sessionId };
    expect(await openMachineSessionSecretGrantV1({ ...recipient, issuer: { homeId, accountId }, sessionCipher: cipher,
      installationXWingSeed: await readOrCreateInstallationXWingSeed(guestIdentity), grant: { v: 1, kind: 'session', ...recipient,
        credential: { kind: 'connectedService', ...account }, sealedContent: lent!.contentEnvelope } }))
      .toEqual({ kind: 'connectedService', authenticationModeId: 'api-key', credentialRevision, payload: { v: 1, values: { token: accountKey } } });
  }
  // The step's start asked the Home for its defaults, as on every other computer.
  expect(homeDefaultsAnswers).toEqual(agentAsksWhilePausing ? [200, 200] : [200]);
  // The task reached the Agent, and the person opens the task and the result with their own key only.
  const stored = SessionStoredMessageContentSchema.parse(waiting.content);
  expect(JSON.stringify(await cipher.open(stored.t === 'encrypted' ? stored.c : ''))).toContain(task);
  const opened = await openSteps();
  expect(JSON.stringify(opened)).toContain(answerText);
  expect(JSON.stringify(opened)).not.toContain(providerKey);
  // Nor is the key in anything the computer wrote: its logs, its notes about the Session and its folder.
  for (const folder of [configuration.happyHomeDir, directory]) for (const file of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (file.isFile()) expect(readFileSync(join(file.parentPath, file.name)).includes(providerKey), file.name).toBe(false);
  }
  // Neither database holds a readable word of it. The preset's id is in both, so the search does read them.
  const homeRows = readdirSync(home.baseDir).filter(name => name.startsWith(basename(home.dbPath)))
    .map(name => readFileSync(join(home.baseDir, name), 'latin1')).join('');
  const { rows: brokerTables } = await storage.database.query<{ name: string }>(
    `SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')`);
  const brokerRows = JSON.stringify(await Promise.all(brokerTables.map(async ({ name }) => (await storage.database.query(`SELECT t::text FROM ${name} t`)).rows)));
  for (const stored of [homeRows, brokerRows]) {
    expect(stored.includes(presetId)).toBe(true);
    for (const word of [task, answerText, accountKey, providerKey]) expect([word, Buffer.from(word).toString('hex'), Buffer.from(word).toString('base64').slice(0, 20)]
      .filter(form => stored.includes(form))).toEqual([]);
  }

  // The Run is over, so the Home has the Broker delete the computer.
  await vi.waitFor(() => { expect(web.sandboxes.size, why()).toBe(0); }, { timeout: 45_000, interval: 100 });
  expect(web.state.created).toBe(1);
  await expectPersonTold('Workflow completed', 'completed');
}
