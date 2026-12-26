import { readOwnInstallationRecipient } from '@/daemon/externalActions/openInstalledControllerCodec';
import { createConnectedAccountRequestAuthSubjectRegistry } from '@/daemon/connectedServices/requestAuth/ConnectedAccountRequestAuthSubjectRegistry';
import { takeSessionLaunchSecretValues } from '@/agent/runtime/session/process/agentRuntimeRunnerEnvironment';
import { expectSecretMaskedEverywhere, storeWhatAgentRepeats } from '@/agent/runtime/session/transcripts/repeatedSecret.testkit';
import { beginSessionLaunchSecretRedaction } from '@/plugins/runtime/providerBindings/runtimeDiagnosticRedaction';
import { HAPPIER_CONNECTED_SERVICE_ACCESS_ENDS_AT_MS_ENV_KEY } from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import { readSessionRuntimeIssueNativeAuthAgentId } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { createPreparedSessionStart } from '@/testkit/preparedSessionStart';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { resolveAccountProofKeys } from '@/auth/accountProofKeys';
import { updateMachineRegistration } from '@/daemon/machineIdentity/machineRegistrationStore';
import { createSessionLiveWorkProducer } from '@/daemon/lifecycle/sessionLiveWorkProducer';
import { SessionTurnMutationV1Schema, type SessionTurnMutationV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import { createProviderAccountUsageStore } from '@/daemon/connectedServices/accountUsage/store';
import { activateSessionsRoleForMachineClient } from '@/daemon/testkit/sessionsRole.testkit';
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import axios, { AxiosHeaders, type AxiosRequestConfig, type AxiosResponse } from 'axios';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { ChildProcess, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { IncomingMessage, Server as HttpServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { sealSavedSecretResourceStoredContentV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { SavedSecretResourceMaterialsResponseV1Schema } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { AIBackendProfileSchema } from '@happier-dev/protocol/profiles/backendProfileSchema';
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '@happier-dev/protocol/profiles/v2/schema';
import { RestrictedSessionStartValuesV1Schema, type RestrictedSessionStartValuesV1 } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import {
  PROFILE_RECORD_READ_ROUTE_V1, ProfileRecordV1Schema, ProfileRowReadRequestV1Schema,
  ProfileRowReadWithTransferV1Schema, sealProfileRecordContentV1,
} from '@happier-dev/protocol/profiles/profileRecordV1';
import { artifactListResponse, artifactReadResponse } from '@/testkit/http/artifactHome';
import { startSessionHost } from '@/agent/runtime/lifecycle/sessionHost';
import { sessionProcessEnvironment, readHostedSessionScope, runAddedHostedSession, runInHostedSessionScope } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { SessionHostBridge } from '@/agent/runtime/bridges/session/SessionHostBridge';
import { REQUESTER_SESSION_CREDENTIAL_FILE_ENV } from '../sessionEncryption/requesterSessionCustody';
import { hostedSessionScope } from '@/agent/runtime/lifecycle/hostedSessionScopeStore';
import { registerRunnerTerminationHandlers } from '@/agent/runtime/lifecycle/runnerTerminationHandlers';
import { accountSettingsParse, FeaturesResponseSchema, CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION, ExecutionRunListResponseSchema,
  verifyExternalActionMachineRequestV1 } from '@happier-dev/protocol';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { StopSessionResultSchema } from '@happier-dev/protocol/sessionStop';
import { MACHINE_SESSION_TERMINAL_CAPTURE_EVENT_V1, MachineSessionTerminalCaptureRequestV1Schema } from '@happier-dev/protocol/sessions/control/machineSessionTerminalV1';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1, MachineUpdateOperationProtocolCapabilitiesRequestV1Schema,
  type MachineOperationProtocolCapabilitiesV1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { AgentExecutionTargetV1Schema, CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { AcpCatalogRecordV1Schema, type AcpCatalogSnapshotV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { SESSION_BIRTH_LAUNCH_WITNESS_HEADER_V1, SESSION_BIRTH_PROJECT_HEADER_V1, SessionBirthLaunchWitnessV1Schema, readSessionBirthProjectHeaderV1 } from '@happier-dev/protocol/sessions/creation/sessionBirthLaunchWitnessV1';
import { RuntimeDescriptorV1Schema } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor';
import { configuration } from '@/configuration';
import { ApiClient } from '@/api/api';
import { resetServerFeaturesClientForTests } from '@/features/serverFeaturesClient';
import { writeExecutableShim } from '@/testkit/fs/executableShim';
import { createDeferred } from '@/testkit/async/deferred';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { bindHomeDomainActionHttpRequestV1 } from '@happier-dev/protocol/actions/homeDomainActionFamily';
import { TEAM_CREDENTIAL_RESOURCE_DISCOVERY_PATH_V1 } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { computeTeamCredentialSourceMemberKeyV1 } from '@happier-dev/protocol/teams/credentials/directMaterialV1';
import { readSessionTeamCredentialApplications } from '@/session/services/sessionTeamCredentialProviderCatalog';
import { isSameTeamCredentialBrokerApplication } from '@/providers/broker/teamCredentialModelCatalog';
import { createSpawnHappyCliEnvScope } from '@/testkit/process/spawnHappyCliHarness';
import { SESSION_REQUESTED_DIRECTORY_ENV } from '@/agent/runtime/resolveRequestedSessionDirectory';
import { resolveSessionAttachBaseDir } from '@/agent/runtime/sessionAttachPaths';
import { createConnectedAccountPurposeBindingOwner } from '../connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { resolveQualifiedPurposeBindingSnapshotForAgentSpawn } from '../connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import { QualifiedConnectedAccountPurposeBindingsV1Schema } from '@happier-dev/protocol';
import { setActiveAccountSettingsSnapshot, resetActiveAccountSettingsSnapshotForTests,
  commitActiveAcpCatalog, getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { AgentRuntimeRunnerBootstrapV1Schema } from '@/agent/runtime/session/process/agentRuntimeRunnerProtocol';
import { resolveAccountConfiguredAcpLaunchForAgent } from '@/agent/runtime/registry/engineRegistry/accountConfiguredAcp';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { PLUGIN_MANIFEST as GITHUB, GITHUB_SCM_HOSTING_PROVIDER_ID } from '@happier-dev/plugins-scm-github';
import { resolveSessionHolderExecutablePath } from '@happier-dev/iroh-native/node';
import { resolveProcessCustodySupportExecutable } from '@/subprocess/supervision/processCustody';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { executeSpawnSessionRequest, type ExecuteSpawnSessionRequestParams } from './executeSpawnSessionRequest';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { completeSpawnActionResult, settleActionOutput } from '@happier-dev/protocol/actions/executor/resultProjection';
import { createAgentIsolationMemberPreparationBoundary } from '../agentIsolation/agentIsolationEffects.testkit';
import { createSessionAgentIsolationMemberPreparation } from '../agentIsolation/sessionPreparation';
import { createHostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { prepareCgroupProcessLaunchScope } from '../platform/linux/linuxProcessLaunchScope';
import { SpawnSessionControlErrorResponseSchema, projectSpawnSessionControlErrorResponse } from '@/session/shared/spawnSessionContract';
import { SessionSpawnNewResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { SessionSpawnNewInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import * as organizationPolicyContract from '@happier-dev/protocol/organizationPolicy/organizationPolicyV1';
import { SessionCreationCorrespondenceV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { projectSessionSpawnFailure } from '@/session/creation/projectSessionSpawnFailure';
import { ConnectedServicesDefaultUnavailableError } from '@/session/services/spawnConnectedServicesDefaults';
import { resolveTrackedSessionTerminalPresentation } from '../sessions/resolveTrackedSessionTerminalPresentation';
import { readSessionMarker } from '../sessionRegistry';
import { projectResolvedAgentBackendTarget } from '@/session/creation/resolveSessionCreationAgentTarget';
import { requireCatalogEntry } from '@/agent/catalog/registry';
import { buildHappySessionControlArgs } from '../sessionSpawnArgs';
import { resolveDaemonCliSubcommandFromBackendTarget } from '../backendTargetRouting';
import { HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY } from '@/agent/runtime/session/process/agentRuntimeRunnerProtocol';
import { HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY } from '../agentRuntime/sessionBridgeAuthorization';
import { createManagedProviderAuthorityError } from '../agentRuntime/managedProviderAuthorityError';
import { SessionModelSelectionV1Schema } from '@happier-dev/protocol/providers/model-selection';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { logger } from '@/ui/logger';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { createApiSessionSocketStub, createAvailableSessionSpawnMachineSnapshot, createSessionRuntimeActivityHomeStub, createSessionTranscriptHomeStub } from '@/testkit/backends/apiSessionSocketHarness';
import { createAccountEncryptionCurrentnessFixture, createSessionNotificationContextFixture, createCompactSessionListQueryResponseFixture, createSessionReadBatchResponseFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { writeAcpTestAgentScript } from '@/agent/acp/testkit/subprocessHarness';
import { startDaemonSessionControlRuntime } from './startDaemonSessionControlRuntime';
import { awaitTrackedRunnerAgentSessionOpen } from '../agentRuntime/runnerAgentSessionOpenAttestation';
import type { TrackedSession } from '../types';
import { resolveEntrypointIdentityFromLaunchSpec } from '../sessionRunnerRuntime/resolveRunnerEntrypointIdentity';
import { captureProcessBirthWitness, readProcessIdentityByPid } from '../processIdentity';
import * as processTermination from '@/processes/terminate/terminateProcessTree';
import { createDaemonSessionHost } from '../sessionHost/daemonSessionHost';
import { computeDaemonSpawnRequestKey, createSpawnRequestCoalescer } from '../spawn/spawnRequestCoalescer';
import { createOnHappySessionWebhook } from '../sessions/onHappySessionWebhook';
import { applyConnectedServiceProjectionCredentialUpdate } from '../connectedServices/refresh/applyConnectedServiceProjectionCredentialUpdate';
import { createOnChildExited } from '../sessions/onChildExited';
import { readOrCreateDeviceLocalSecretStorage } from '../deviceLocalSecretStorage';
import { createDaemonSessionMutationCustody } from '../connectedServices/usageLimitRecovery/createDaemonUsageLimitRecoveryMutationCustody';
import { PROCESS_OWNER_ENV_KEY } from '@/processes/ownerTag';
import { SessionMetadataTuplePatchV1Schema, SessionMetadataTuplePatchSuccessV1Schema,
  StoredSessionOwnerMetadataEnvelopeV1Schema, StoredSessionSharedMetadataV1Schema,
  projectSessionOwnerCompatibilityViewV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { readPermissionModeIntentFromMetadata } from '@happier-dev/agents/session/state/metadataReaders';
import { McpServerCatalogV1Schema } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { PromptLibraryCatalogKeyV1Schema } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { emptyPromptLibraryRecordV1 } from '@happier-dev/protocol/prompts/library/promptLibraryCatalogV1';
import { V2SessionByIdResponseSchema, type V2SessionByIdResponse } from '@happier-dev/protocol/sessions/control/contract';
import { AgentRuntimeDaemonServiceRequestV1Schema, AgentRuntimeDaemonServiceResponseV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { createCliActionDeps } from '@/session/actions/createCliActionDeps';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { SessionListQueryV1Schema } from '@happier-dev/protocol/sessions/listing/query';
import { createActionSettingsProvider, createSnapshotActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1 } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { openSelectedProviderCredentialsV1, projectSelectedProviderConnectionV1 } from '@happier-dev/protocol/providers/connections/selectedConnectionV1';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol';
import { composeProviderSettingsV1 } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { createRuntimeProviderModelManagementServices } from '@/providers/modelManagement/runtimeServices';
import { createProviderProbeHttpClient } from '@/providers/probe/client';
import { createProviderRuntimeStateStore } from '@/providers/runtimeState';
import { resolveProviderConnectionForMachine } from '@/providers/registry';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { retainRestrictedSessionBirthCarrier } from '../sessionEncryption/restrictedSessionBirthCarrier';
import { readRequesterAccountActionContext } from '../sessionEncryption/requesterAccountActionContext';
import { createSpawnNewSessionLifecycleActionHandler } from '@/session/actions/lifecycle/createSpawnNewSessionLifecycleActionHandler';
import { createMachineSessionDirectTargetTransport } from '@/rpc/handlers/sessionServerStartLifecycleAdapter';
import { bindRequesterSessionRuntimeMachineAdmissionCurrentness, createRequesterSessionRuntimeContextResolver,
  admitRequesterSessionBootstrap, prepareRequesterSessionBootstrap, readRequesterSessionCredentialsForChild,
  verifyRequesterSessionMachineAdmissionCurrent, releaseUnretainedRequesterSessionRuntimeContext,
  resolveRequesterSessionBootstrapFromCustody, requesterSessionCredentialPath, type RequesterSessionRuntimeContext } from '../sessionEncryption/requesterSessionCredentials';
import { replacePrivateBearerFile } from '../privateBearerFile';
import { readStoredCredentialsForServerId, sameStoredCredentials, writeStoredCredentialsForServerId } from '@/persistence';
import { createRequesterSessionRuntimeContext } from '../sessionEncryption/createRequesterSessionRuntimeContext';
import { ConnectedServiceRuntimeRegistry } from '../connectedServices/runtimeRegistry/registry';
import { readOrCreateInstallationIdentity } from '../identity/store';
import { readInstallationXWingPublicKey } from '../identity/readInstallationXWingPublicKey';
import { encodeBase64 } from '@/api/encryption';
import { deriveAccountMlDsa65PublicKey } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { deriveAccountSigningSeedV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { signMachineInstallationBindingV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { sealMachineInstallationDataKeyEnvelopeV1 } from '@happier-dev/protocol/machines/identity/machineInstallationDataKeyV1';
import { MachineInstallationProofV1Schema, verifyMachineInstallationProof, RequesterSessionCurrentnessPurposeV1Schema } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { SocketRpcMachineAdmissionContextV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { ApiMachineClient } from '@/api/apiMachine';
import { createInstalledProjectFiniteRuntime } from './createInstalledProjectFiniteRuntime';
import { createProjectWorkerAdmission } from '@/workspaces/execution/projectWorkerAdmission';
import { createProjectNativeIo } from '@/workspaces/projectSetup/projectNativeIo';
import { AccountEncryptionModeResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { createDaemonAdmissionDrain } from '../lifecycle/admissionDrain';
import { createBeforeShutdownDrain } from '../lifecycle/createBeforeShutdownDrain';
import { installAxiosRequestMethodAdapter } from '@/testkit/http/axiosAdapter';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { MachinePublishedMetadataV1Schema } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import { notifyDaemonSessionStarted } from '../controlClient';
import * as daemonControlHttp from '../controlHttp';
import { createRunnerAgentSessionRuntimeBootstrap, createRunnerAgentSessionRuntimeSource } from '@/agent/runtime/session/process/runnerAgentSessionRuntimeSource';
import { authorizeResolvedAgentNativeExecLaunchForHost, issueAgentNativeLaunchQualifierForHost } from '@/plugins/runtime/invocation/services/exec';
import { buildSessionMetadataEnvelopeFields } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { requestInactiveSessionResume } from '@/session/services/requestInactiveSessionResume';
import { requestSessionStop } from '@/session/services/requestSessionStop';
import { setSessionArchivedState } from '@/session/services/setSessionArchivedState';
import * as machineRpcTransport from '@/session/transport/rpc/machineRpc';
import { readSessionExplicitStopV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { buildAcpConfiguredBackendV1 } from '@happier-dev/protocol/sessions/metadata/acpConfiguredBackendV1';
import tweetnacl from 'tweetnacl';
import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { ExternalActionExecutionAuthorizationV1Schema, type ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { isActionEnabledByActionsSettings, normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { type RequesterActionChoicesV1, sealExternalActionRequesterAccountContextV1, sealManagedControllerActionCodecV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { bindRestrictedSessionSocketSigningPathV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { openSessionDataKeyBundleV0, sealSessionDataKeyBundleV0 } from '@happier-dev/protocol/crypto/sessionDataKeyBundleWebCrypto';
import { sealMachineSessionSecretGrantV1 } from '@happier-dev/protocol/deployments/machineSessionSecretGrantV1';
import { decodeStoredCredentials, encodeStoredCredentials } from '@/persistence';
import { resolveCliAgentStartContextV1 } from '@/session/actions/resolveCliAgentStartContextV1';
import { resolveSessionRoleRpcOrigin } from '@/session/actions/sessionRoleRpcOrigin';
import type { ActionExecutorContext } from '@happier-dev/protocol';
import { readSessionPreparationFailureDiagnostic } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1, ProjectAccountRowListRequestV1Schema, ProjectAccountRowListResponseV1Schema,
  ProjectAccountRowReadRequestV1Schema, ProjectAccountRowReadResponseV1Schema, ProjectAccountRowV1Schema } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { decodeExternalActionResolvedTargetV1, EXTERNAL_ACTION_EFFECT_ACTION_HEADER,
  EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER, EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER,
  EXTERNAL_ACTION_RESOLVED_TARGET_HEADER } from '@happier-dev/protocol/actions';
import { createInstalledMachineRpcDatabaseBoundary, createInstalledMachineRpcRelay } from '@/daemon/testkit/installedMachineRpcRelay.testkit';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { authorizeMachineRpcRequest } from '@/api/machine/machineRpcAuthorization';
import { projectAdmittedExternalActionMachineContext } from '../externalActions/execution';
import { projectRequesterAccountActionAuthorization } from '../sessionEncryption/requesterAccountActionProjection';
import { createPersistedTakeoverAdmissionWaiter } from '@/daemon/spawn/persistedTakeoverAdmission';
import { resolveExternalSessionOperationAccountScope } from '@/session/actions/externalSessions/operationRecordStore';
import { seedTestServerProfile } from '@/testkit/serverProfiles';
import { readBundledPluginAvailabilityHttpFixture } from '@/plugins/testkit/bundledPluginAvailabilityHttpFixture';
import type { StoredCredentials } from '@/persistence';
import { sealQualifiedConnectedAccountContentEnvelope } from '@happier-dev/protocol/connect/qualifiedConnectedAccountContentEnvelope';
import { createManagedSessionDirectories } from '@/session/creation/managedSessionDirectories';
import { deriveSessionCreationTagV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { QualifiedConnectedAccountGroupV4Schema, QualifiedConnectedAccountListResponseV4Schema, QualifiedConnectedAccountCredentialSnapshotV4Schema,
  ProviderAccountUsageSnapshotV1Schema, buildProviderAccountUsageRecordId, buildQualifiedPluginContributionKey } from '@happier-dev/protocol';
import { createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator } from '../connectedServices/runtimeAuth/createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator';
import { buildInactiveSessionResumeSpawnOptions } from '../sessions/runtimeSnapshot/buildInactiveSessionResumeSpawnOptions';

import { Duplex, PassThrough } from 'node:stream';
import { userInfo } from 'node:os';
import { inspect } from 'node:util';
import { getAgentCliRuntimeSpec } from '@happier-dev/agents';
import { deriveAgentIsolationMemberIdentity } from '@/daemon/agentIsolation/provisioning';
import { buildMemberAgentInstallEnvironment } from '@/capabilities/installJobs/memberInstallEnvironment';
import { runMemberAgentInstallEffect } from '@/capabilities/installJobs/memberInstallEffect';
import { resolveMemberAgentInstallCli } from '@/capabilities/installJobs/memberResolveEffect';
import { NativeSessionDirectoryCommandSchema, executeNativeSessionDirectoryPreparation } from '@/rpc/handlers/fileSystem/sessionDirectoryEffect';
import { SESSION_TRACKING_KEY_ENV, legacyPidSessionTrackingKey, trackedSessionForSingleSessionProcess, type SessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import * as installationStore from '@/daemon/identity/store';
import { readMachineSecretGrantTestSeedForIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';

beforeEach(() => { vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity); });

const sessionChanges = createSessionLiveWorkProducer({
  readSessions: () => [],
  readActivity: async () => ({ session: 'unknown', input: 'unknown' }),
});

const preflightHome = vi.hoisted(() => ({ database: null as ReturnType<typeof createInstalledMachineRpcDatabaseBoundary> | null }));
// Only persistence is substituted. The UI CALL handler produces admission
// from these Machine/grant rows; no test authors a machineAdmission context.
vi.mock('../../../../server/sources/storage/db', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../../server/sources/storage/db')>();
  return {
    ...actual,
    get db() {
      return preflightHome.database?.db ?? actual.db;
    },
    getDbProviderFromEnv: (...args: Parameters<typeof actual.getDbProviderFromEnv>) =>
      preflightHome.database ? 'postgres' : actual.getDbProviderFromEnv(...args),
  };
});

const memberRunAs = vi.hoisted(() => ({ resolvedPath: '', sessionLaunches: null as (string | undefined)[] | null }));
// The member RunAs process is the OS boundary: answer the member's own Agent lookup
// as that process would. Member selection, admission and the spawn path stay real.
vi.mock('@/daemon/agentIsolation/runMemberNativeOperation', async importOriginal => {
  const actual = await importOriginal<typeof import('@/daemon/agentIsolation/runMemberNativeOperation')>();
  return { ...actual, runMemberAgentEffect: async (input: Parameters<typeof actual.runMemberAgentEffect>[0]) => {
    const request = input.request as { kind?: unknown };
    if (!memberRunAs.resolvedPath || request.kind !== 'resolve') return await actual.runMemberAgentEffect(input);
    await input.launch.release();
    return input.readRecord({ t: 'resolved', launch: { source: 'managed', resolvedPath: memberRunAs.resolvedPath,
      command: memberRunAs.resolvedPath, args: [] } });
  } };
});
const storage = vi.hoisted(() => ({ home: '', persistedToken: 'df38-owner-token',
  credentials: { token: 'df38-owner-token', encryption: null }, io: vi.fn(),
  ordinaryStoredCredentials: false,
  runnerCommand: '', runnerExited: false, sourceChecks: null as Array<{ command: string; args: string[] }> | null,
  beforeHostReady: null as (() => Promise<void>) | null,
  beforeHostedRunnerStopRegistration: null as (() => Promise<void>) | null,
  sessionHostCleanups: [] as Array<() => Promise<void>>,
  beforeTerminalAttachmentRead: null as (() => Promise<void>) | null,
  runnerBootstrapPath: '',
  runnerWrapperPid: 0,
  runnerWrapperStartTimeMs: 2,
  procfsRoot: '',
  runnerLaunches: [] as Array<{ command: string; args: string[] }>,
  uncertainTmuxCommands: null as string[][] | null,
  runnerSpawn: null as ((args: string[], env: NodeJS.ProcessEnv, cwd?: string) => import('node:child_process').ChildProcess) | null,
  daemonPort: 0, daemonControlToken: '' }));
vi.mock('socket.io-client', async importOriginal => {
  const actual = await importOriginal<typeof import('socket.io-client')>();
  return { ...actual, io: (...args: Parameters<typeof actual.io>) => {
    const auth = args[1]?.auth;
    const isLoopbackRelayCaller = typeof args[0] === 'string' && args[0].startsWith('http://127.0.0.1:')
      && auth && typeof auth === 'object' && 'uiCaller' in auth;
    return isLoopbackRelayCaller || (auth && typeof auth === 'object' && Reflect.get(auth, 'clientType') === 'user-scoped')
      ? actual.io(...args) : storage.io(...args);
  } };
});
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, readFile: async (...args: Parameters<typeof actual.readFile>) => {
    if (String(args[0]).endsWith('cpr536restart0000000000001.host.json')) {
      await storage.beforeTerminalAttachmentRead?.();
    }
    // A fleet job runs these tests in the jobs slice, where a real Session start needs the host's user manager.
    if (String(args[0]) === '/proc/self/cgroup') return '0::/user.slice\n';
    return actual.readFile(...args);
  }, open: async (...args: Parameters<typeof actual.open>) => {
    const path = String(args[0]);
    if (!storage.procfsRoot || !path.startsWith(`/proc/${storage.runnerWrapperPid}/`)) return actual.open(...args);
    if (storage.runnerExited) throw Object.assign(new Error('Synthetic runner exited'), { code: 'ENOENT' });
    return actual.open(join(storage.procfsRoot, path.slice(`/proc/${storage.runnerWrapperPid}/`.length)), args[1], args[2]);
  }, readdir: (async (...args: Parameters<typeof actual.readdir>) => {
    const path = String(args[0]);
    if (storage.procfsRoot && path === '/proc') return [String(process.pid), ...(storage.runnerExited ? [] : [String(storage.runnerWrapperPid)])];
    if (storage.procfsRoot && path.startsWith(`/proc/${storage.runnerWrapperPid}/`)) {
      if (storage.runnerExited) throw Object.assign(new Error('Synthetic runner exited'), { code: 'ENOENT' });
      return actual.readdir(join(storage.procfsRoot, path.slice(`/proc/${storage.runnerWrapperPid}/`.length)));
    }
    return actual.readdir(...args);
  // Only the procfs string-list overload is substituted; ordinary reads retain theirs.
  }) as typeof actual.readdir };
});
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, spawn: (...args: Parameters<typeof actual.spawn>) => {
    const [command, argv] = args;
    if (storage.uncertainTmuxCommands && command === 'tmux' && Array.isArray(argv)) {
      // The tmux process is the OS boundary. Real terminal admission, window
      // reconciliation and the daemon's uncertain-launch ownership stay active.
      storage.uncertainTmuxCommands.push([...argv]);
      const child = new actual.ChildProcess();
      child.stdin = new PassThrough();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      process.nextTick(() => child.emit('close', argv.includes('new-window') || argv.includes('new-session') || argv.includes('list-windows') || argv.includes('kill-window') ? 1 : 0, null));
      return child;
    }
    if (storage.sourceChecks && command === process.execPath && Array.isArray(argv)
      && argv[0] === join(process.cwd(), 'scripts', 'syncSharedDepsForDev.mjs')) {
      // Observe the obsolete build subprocess at the OS boundary; source
      // launches must resolve current workspace imports without invoking it.
      storage.sourceChecks.push({ command, args: [...argv] });
      const processCheck = new actual.ChildProcess();
      process.nextTick(() => processCheck.emit('close', 0, null));
      return processCheck;
    }
    const options = args[2];
    if (storage.runnerSpawn && Array.isArray(argv) && argv.includes('session-host')) {
      // The OS process is synthetic; the actual host admits each Session over
      // its owner-only endpoint and runs the retained command in its scope.
      const hostProcess = new EventEmitter();
      const child = new actual.ChildProcess();
      Object.defineProperty(child, 'pid', { value: storage.runnerWrapperPid });
      child.stdout = new PassThrough(); child.stderr = new PassThrough();
      // Shutdown kills a host that isn't ready yet and waits for its exit.
      child.kill = signal => { if (signal === 'SIGKILL') void closeHost(); return true; };
      storage.runnerCommand = [command, ...argv].join(' ');
      const exit = (code: number) => { child.exitCode = code; child.emit('exit', code, null); child.emit('close', code, null); };
      const hostReady = startSessionHost({ process: hostProcess, exit,
        readTrustedCaller: () => captureProcessBirthWitness(process.pid),
        runSessionCommand: async sessionArgs => {
          const runChild = storage.runnerSpawn;
          if (!runChild) throw new Error('Missing synthetic Session command');
          storage.runnerSpawn = null;
          const session = runChild([...sessionArgs], sessionProcessEnvironment(), readHostedSessionScope()?.workingDirectory);
          const ended = new Promise<void>(resolve => session.once('exit', () => resolve()));
          await storage.beforeHostedRunnerStopRegistration?.();
          const termination = registerRunnerTerminationHandlers({ process: hostProcess, exit,
            onTerminate: () => { session.exitCode = 0; session.emit('exit', 0, null); } });
          try { await ended; }
          finally { termination.dispose(); }
        },
      });
      let cleanup: Promise<void> | undefined;
      const closeHost = () => cleanup ??= (async () => {
        const host = await hostReady;
        hostProcess.emit('SIGTERM');
        await host.whenEnded;
      })();
      storage.sessionHostCleanups.push(closeHost);
      onTestFinished(closeHost);
      void hostReady.then(async () => {
        await storage.beforeHostReady?.();
        child.stdout?.write(`happier-session-host-ready ${process.pid}\n`);
      }, error => { child.stderr?.write(String(error)); exit(1); });
      return child;
    }
    if (storage.runnerSpawn && storage.runnerBootstrapPath && Array.isArray(argv)
      && options?.env?.HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE === storage.runnerBootstrapPath) {
      storage.runnerLaunches.push({ command, args: [...argv] });
      const entrypoint = resolveEntrypointIdentityFromLaunchSpec({ filePath: command, args: argv });
      if (entrypoint.status !== 'known') throw new Error('Own runner launch has no canonical CLI entrypoint');
      // The route's published startup argv precedes the Session control args.
      // Its physical entrypoint can be source, admitted dist or a binary; the
      // exact private bootstrap scopes this OS adapter to this one child.
      const startupFlagIndex = argv.indexOf('--happy-starting-mode');
      if (startupFlagIndex < 1) throw new Error('Own runner omitted the installed CLI startup contract');
      storage.runnerCommand = [command, ...argv].join(' ');
      const runChild = storage.runnerSpawn;
      storage.runnerSpawn = null;
      return runChild(argv.slice(startupFlagIndex - 1), options.env, options.cwd === undefined ? undefined : String(options.cwd));
    }
    if (memberRunAs.sessionLaunches && Array.isArray(argv) && argv.includes('--happy-starting-mode')) {
      memberRunAs.sessionLaunches.push(options?.env?.[SESSION_REQUESTED_DIRECTORY_ENV]);
      throw new Error('Observed member session launch boundary');
    }
    return actual.spawn(...args);
  } };
});
// The in-process child retains real admission and runtime code; only its OS
// process command identity differs from Vitest's actual worker command.
vi.mock('../processIdentity', async importOriginal => {
  const actual = await importOriginal<typeof import('../processIdentity')>();
  return { ...actual, readProcessIdentityByPid: async (pid: number) => storage.runnerCommand && (pid === process.pid || pid === storage.runnerWrapperPid)
    // The synthetic runner may exit; the Vitest process still owns filesystem locks.
    ? storage.runnerExited && pid === storage.runnerWrapperPid ? null : { pid, command: storage.runnerCommand, processStartTimeMs: pid === storage.runnerWrapperPid ? storage.runnerWrapperStartTimeMs : 1 }
    : await actual.readProcessIdentityByPid(pid) };
});
vi.mock('../processRunState', async importOriginal => {
  const actual = await importOriginal<typeof import('../processRunState')>();
  return { ...actual, readProcessRunState: async (pid: number) => storage.runnerCommand && (pid === process.pid || pid === storage.runnerWrapperPid)
    ? storage.runnerExited ? 'dead' : 'servable'
    : await actual.readProcessRunState(pid) };
});
// OS/environment boundaries only: real admission, catalog, activation, Account custody,
// launch resolution, bootstrap publication and its strict consumer remain in the path.
vi.mock('@/configuration', async importOriginal => {
  const actual = await importOriginal<typeof import('@/configuration')>();
  return { ...actual,
  configuration: { ...actual.configuration, get happyHomeDir() { return storage.home; },
    get settingsFile() { return join(storage.home, 'settings.json'); },
    get activeServerDir() { return join(storage.home, 'servers', 'active'); },
    get daemonStateFile() { return join(storage.home, 'daemon.state.json'); },
    get daemonLockFile() { return join(storage.home, 'daemon.lock'); },
    get logsDir() { return `${storage.home}/logs`; },
    get serversDir() { return join(storage.home, 'servers'); },
    get privateKeyFile() { return join(storage.home, 'private-key.json'); },
    get legacyPrivateKeyFile() { return join(storage.home, 'legacy-private-key.json'); },
    get installationIdentityFile() { return join(storage.home, 'installation-identity.json'); },
    get deviceLocalSecretKeyFile() { return join(storage.home, 'device-local-secret-key.json'); },
    activeServerId: 'df38-home', serverUrl: 'https://df38.example.test',
    apiServerUrl: 'https://df38.example.test', publicServerUrl: 'https://df38.example.test',
    publicReleaseRing: 'stable' },
  };
});
vi.mock('@/persistence', async importOriginal => {
  const actual = await importOriginal<typeof import('@/persistence')>();
  return { ...actual,
  // A privately admitted child must exercise the real scoped-file decoder;
  // the legacy fixture only substitutes the ordinary terminal credential file.
  readStoredCredentials: async () => process.env.HAPPIER_SESSION_REQUESTER_CREDENTIAL_FILE !== undefined
    ? await actual.readStoredCredentials() : storage.ordinaryStoredCredentials
      ? await actual.readStoredCredentialsForServerId('df38-home') : { ...storage.credentials, token: storage.persistedToken },
  readDaemonState: async () => storage.daemonPort ? { pid: process.pid, httpPort: storage.daemonPort,
    controlToken: storage.daemonControlToken, startedAt: 1, startedWithCliVersion: 'test' } : null,
  };
});

let runtime: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>>;
let api: ApiClient;
let runtimeHome = '';
let restoreCatalogReads: (() => void) | undefined;
let fixtureCatalogRow: AcpCatalogSnapshotV1 | undefined;
let spawnEnvironment: ReturnType<typeof createSpawnHappyCliEnvScope>;
let requesterHome: Awaited<ReturnType<typeof createRequesterCurrentnessSocketHarness>>;
beforeAll(async () => {
  storage.home = await mkdtemp(join(tmpdir(), 'happier-df38-spawn-'));
  runtimeHome = storage.home;
  // Account observers are shared with the daemon's plugin runtime. Their Home
  // endpoint must remain available until that runtime retires, across cases.
  requesterHome = await createRequesterCurrentnessSocketHarness();
  installFixturePluginAvailabilityBoundary();
  runtime = await createAdmittedPluginRuntimeFixture({ happyHomeDir: configuration.happyHomeDir,
    controller: pluginReloadController, runtimeOptions: { pluginIds: ['happier.agent.custom-acp', 'happier.agent.claude', 'happier.agent.codex', 'happier.agent.opencode', 'happier.agent.antigravity', 'happier.provider.openrouter', 'happier.scm.backend.git'] } });
  await runtime.registry.activateContributionsOnDemand([
    { pluginId: 'happier.agent.custom-acp', family: 'agents', localId: 'custom-acp' },
    { pluginId: 'happier.agent.claude', family: 'agents', localId: 'claude' },
    { pluginId: 'happier.agent.codex', family: 'agents', localId: 'codex' },
    { pluginId: 'happier.agent.opencode', family: 'agents', localId: 'opencode' },
    { pluginId: 'happier.scm.backend.git', family: 'scmBackends', localId: 'git' },
  ]);
  api = await ApiClient.create(storage.credentials);
});
afterAll(async () => {
  await runtime?.dispose();
  await requesterHome?.close();
  resetActiveAccountSettingsSnapshotForTests();
  await rm(runtimeHome, { recursive: true, force: true });
});
const originalFetch = globalThis.fetch;
async function closeFixtureSessionHosts() {
  await Promise.all(storage.sessionHostCleanups.splice(0).map(close => close()));
}
beforeEach(async () => {
  // Test-finish callbacks run in reverse registration order. Each case first
  // retires its transports, then this shared teardown removes their Home. Only
  // it puts fetch back, so a case that ran out of time can't unstub the next one.
  onTestFinished(async () => {
    vi.stubGlobal('fetch', originalFetch);
    await closeFixtureSessionHosts();
    spawnEnvironment.restore();
    restoreCatalogReads?.();
    restoreCatalogReads = undefined;
    await rm(storage.home, { recursive: true, force: true });
    storage.home = runtimeHome;
  });
  spawnEnvironment = createSpawnHappyCliEnvScope();
  spawnEnvironment.patch({ HAPPIER_CLI_SUBPROCESS_PREFER_TSX: 'true',
    HAPPIER_CLI_SUBPROCESS_ENTRYPOINT: undefined, HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED: '0' });
  // The fixture controller remains one real daemon occurrence, but each
  // process replay owns its own Home/markers, just as distinct workers do.
  storage.home = await mkdtemp(join(tmpdir(), 'happier-df42-runner-'));
  await mkdir(configuration.activeServerDir, { recursive: true });
  await updateMachineRegistration(() => ({ machineId: 'df38-machine' }));
  storage.persistedToken = storage.credentials.token;
  resetServerFeaturesClientForTests();
  installFixturePluginAvailabilityBoundary();
  await seedTestServerProfile({ id: 'df38-home', homeId: 'srv_df38_owner', serverUrl: configuration.serverUrl });
  resetActiveAccountSettingsSnapshotForTests();
  setActiveAccountSettingsSnapshot({ source: 'network', settings: accountSettingsParse({}),
    scopeKey: resolveAccountSettingsScopeKey(storage.credentials), settingsVersion: 4,
    loadedAtMs: 1, settingsSecretsReadKeys: [],
    acpCatalog: { status: 'ready', revision: 4, record: AcpCatalogRecordV1Schema.parse({ v: 1,
      definitions: ['alpha', 'beta', 'missing'].map(id => ({ id, name: id, title: id,
        launch: { kind: 'command', command: id === 'missing' ? join(storage.home, 'missing-goose') : process.execPath, args: [`${id}.mjs`] },
        defaultModel: 'authored/default',
        env: { DF38_SELECTION: { t: 'literal', v: id }, DF41_TARGET_KEY: { t: 'literal', v: buildBackendTargetKeyV2({
          kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: id }) } },
        capabilities: { supportsLoadSession: true, supportsModes: 'unknown', supportsModels: 'unknown',
          supportsConfigOptions: 'unknown', promptImageSupport: 'no' }, createdAt: 1, updatedAt: 2 })) }) } });
  fixtureCatalogRow = getActiveAccountSettingsSnapshot()?.acpCatalog;
  // Account HTTP is the boundary: admission still hydrates and opens the real catalog.
  const reads = vi.spyOn(axios, 'get').mockImplementation(async url => {
    const path = new URL(String(url)).pathname;
    const catalog = readFixtureCatalogResponse(path);
    if (catalog) return catalog;
    if (path === '/v1/account/encryption/currentness') return homeResponse(createAccountEncryptionCurrentnessFixture({ mode: 'plain' }));
    if (path === '/v1/account/encryption') return homeResponse({ mode: 'plain', updatedAt: 1 });
    if (path.startsWith('/v1/account/plugin-settings/')) return homeResponse({ status: 'absent' });
    throw new Error(`Unexpected Home GET ${path}`);
  });
  restoreCatalogReads = () => reads.mockRestore();
});

function params(definitionId: string, beforeSessionRunnerLaunch: () => Promise<boolean>): ExecuteSpawnSessionRequestParams {
  return { options: { directory: storage.home,
      agentTarget: AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId }),
      beforeSessionRunnerLaunch }, credentials: storage.credentials,
    api,
    connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
    connectedServiceRefreshCoordinator: null, connectedServiceQuotasCoordinator: null,
    connectedServiceRuntimeRegistry: { registerTarget: () => {} },
    activateSessionPurposeBindings: createNativePurposeBindingFixture().activateSessionPurposeBindings,
    trackedSessionsByKey: new Map(), spawnAwaiterByKey: new Map(), spawnResultResolverByKey: new Map(),
    spawnWebhookTimeoutByKey: new Map(), spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(),
    resolveCanonicalTrackedSessionId: () => '', onChildExited: () => {},
    processEnv: { ...process.env } };
}

function homeResponse<T>(data: T, status = 200): AxiosResponse<T> {
  return { data, status, statusText: 'OK', headers: {}, config: { headers: new AxiosHeaders() } };
}

function createNativePurposeBindingFixture() {
  let bindings = QualifiedConnectedAccountPurposeBindingsV1Schema.parse({ v: 1, bindings: [] });
  return createConnectedAccountPurposeBindingOwner({
    // Persisted Account configuration is the boundary; binding authority stays real.
    store: { read: async () => bindings, update: async mutate => { bindings = mutate(bindings); return bindings; },
      subscribe: () => ({ dispose() {} }) },
    selectTarget: async () => { throw new Error('Native launch must not select connected credentials'); },
    resolveTarget: async () => null,
    materializeAccount: async () => { throw new Error('Native launch must not materialize connected credentials'); },
    projectTargetAccounts: async () => { throw new Error('Native launch must not list connected Accounts'); },
    assertTargetAccountMaterializable: async () => { throw new Error('Native launch must not disclose connected credentials'); },
  });
}

/** One person's connected Git account, bound as their default while `connected`; the store and credential producer are stand-ins. */
let installedGitAccount = false;
function gitAccountOwner(accountId: string, connected: () => boolean) {
  const service = { pluginId: GITHUB.id, localId: 'github-account' };
  const account = { service, accountId };
  return createConnectedAccountPurposeBindingOwner({
    store: { read: async () => ({ v: 1 as const, bindings: connected() ? [{ purpose: { consumer: { pluginId: GITHUB.id, localId: 'github' },
      purpose: 'authentication' }, target: { kind: 'account' as const, account } }] : [] }),
      update: async () => { throw new Error('A start must not change defaults'); }, subscribe: () => ({ dispose() {} }) },
    selectTarget: async () => { throw new Error('This start selects no other account'); },
    resolveTarget: async target => connected() && target.kind === 'account' && target.account.accountId === accountId ? { displayName: accountId, account } : null,
    assertTargetAccountMaterializable: async () => undefined,
    materializeAccount: async () => ({ kind: 'httpHeaders', headers: { authorization: `Bearer ${accountId}-git` } }),
    projectTargetAccounts: async () => ({ status: 'complete', accounts: connected() ? [{ account, displayName: accountId, state: 'connected',
      connectedAccountOrigins: ['https://github.com'], connectedAccountBases: ['https://github.com'] }] : [] }),
  });
}

function fixtureMachineMetadata() {
  return MachinePublishedMetadataV1Schema.parse({
    host: 'fixture-machine', platform: process.platform, happyCliVersion: '0.3.0',
    homeDir: storage.home, happyHomeDir: storage.home,
  });
}

function machineAdmissionResponse(body: unknown, installation: Awaited<ReturnType<typeof readOrCreateInstallationIdentity>>) {
  if (!body || typeof body !== 'object' || !('context' in body) || !('proof' in body)) throw new Error('Missing actual Machine admission proof');
  const rpcAdmission = { context: SocketRpcMachineAdmissionContextV1Schema.parse(body.context),
    ...('method' in body ? { method: String(body.method) }
      : 'purpose' in body ? { purpose: RequesterSessionCurrentnessPurposeV1Schema.parse(body.purpose) } : {}) };
  const valid = verifyMachineInstallationProof({ publicKey: installation.publicKey,
    proof: MachineInstallationProofV1Schema.parse(body.proof), payload: {
      version: 1, accountId: 'df38-owner', machineId: 'df38-machine', installationId: installation.installationId, rpcAdmission,
    } });
  return homeResponse(valid ? { v: 1, ok: true } : { error: 'access_denied' }, valid ? 200 : 403);
}

async function installMachineReadinessRelay(channel: Awaited<ReturnType<typeof createRequesterCurrentnessSocketHarness>>,
  machine: ApiMachineClient, requester?: Readonly<{ accountId: string; token: string; methods: readonly string[];
    operationProtocol: Readonly<{ capabilities: MachineOperationProtocolCapabilitiesV1; revision: number }>;
    observe: (method: string) => void }>) {
  const installation = await readOrCreateInstallationIdentity();
  const previousDatabase = preflightHome.database;
  preflightHome.database = createInstalledMachineRpcDatabaseBoundary({ machineId: 'df38-machine', ownerAccountId: 'df38-owner', installation,
    ...(requester ? { metadata: fixtureMachineMetadata(), operationProtocol: requester.operationProtocol,
      members: [{ accountId: requester.accountId, accessLevel: 'view' }] } : {}) });
  const manager: unknown = Reflect.get(machine, 'rpcHandlerManager');
  if (!(manager instanceof RpcHandlerManager)) throw new Error('Missing installed directory preflight receiver');
  const previousIo = storage.io.getMockImplementation();
  const actualIo = await vi.importActual<typeof import('socket.io-client')>('socket.io-client');
  storage.io.mockImplementation(actualIo.io);
  let relay: Awaited<ReturnType<typeof createInstalledMachineRpcRelay>>;
  try {
    relay = await createInstalledMachineRpcRelay({ manager, machineId: 'df38-machine', transportOwnerAccountId: 'df38-owner',
      methods: requester?.methods ?? [RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT],
      ui: { installation, ownerAccountId: 'df38-owner' } });
  } finally {
    if (previousIo) storage.io.mockImplementation(previousIo); else storage.io.mockReset();
  }
  const stopForwarding = forwardInstalledMachineRpc(channel, relay, requester);
  return async () => { stopForwarding(); await relay.close(); preflightHome.database = previousDatabase; };
}

function forwardInstalledMachineRpc(channel: Awaited<ReturnType<typeof createRequesterCurrentnessSocketHarness>>,
  relay: Awaited<ReturnType<typeof createInstalledMachineRpcRelay>>,
  requester?: Readonly<{ accountId: string; token: string; observe: (method: string) => void }>) {
  // Redirect only the network endpoint. The actual client CALL carrier passes
  // through Home admission and each installed daemon owner.
  const detach: Array<() => void> = [];
  const connect = (socket: import('socket.io').Socket) => {
    const receive = (packet: unknown, acknowledge: (result: unknown) => void) => {
      if (!packet || typeof packet !== 'object' || !('method' in packet)
        || typeof packet.method !== 'string' || !packet.method.startsWith('df38-machine:') || !('params' in packet)) {
        throw new Error(`Unexpected directory preflight transport method: ${packet && typeof packet === 'object' && 'method' in packet ? String(packet.method) : 'missing'}`);
      }
      const method = packet.method.slice('df38-machine:'.length);
      if (requester && socket.handshake.auth.token !== requester.token) {
        acknowledge({ ok: false, errorCode: 'RPC_FORBIDDEN' });
        return;
      }
      requester?.observe(method);
      void relay.invokeUiRaw(method, packet.params, { packet,
        ...(requester ? { actorAccountId: requester.accountId } : {}) }).then(acknowledge);
    };
    socket.on(SOCKET_RPC_EVENTS.CALL, receive);
    detach.push(() => socket.off(SOCKET_RPC_EVENTS.CALL, receive));
  };
  channel.server.on('connection', connect);
  for (const socket of channel.server.sockets.sockets.values()) connect(socket);
  return () => {
    channel.server.off('connection', connect);
    for (const stop of detach) stop();
  };
}

function createFixturePlainSession(body: unknown, sessionId: string,
  base: V2SessionByIdResponse['session'] = createSessionNotificationContextFixture(sessionId)): V2SessionByIdResponse['session'] {
  if (!body || typeof body !== 'object') throw new Error('Invalid Session create body');
  const sharedMetadata = 'sharedMetadata' in body ? body.sharedMetadata : null;
  if (!sharedMetadata || typeof sharedMetadata !== 'object' || !('ciphertext' in sharedMetadata)
    || typeof sharedMetadata.ciphertext !== 'string') throw new Error('Missing produced shared metadata');
  const ownerMetadata = StoredSessionOwnerMetadataEnvelopeV1Schema.parse('ownerMetadata' in body ? body.ownerMetadata : undefined);
  if (ownerMetadata.t !== 'plain') throw new Error('Expected the plain fixture Account');
  StoredSessionSharedMetadataV1Schema.parse(JSON.parse(sharedMetadata.ciphertext));
  const agentState = 'agentState' in body ? body.agentState : undefined;
  if (typeof agentState !== 'string' && agentState !== null) throw new Error('Invalid produced Agent state');
  if (!('metadataLayoutVersion' in body) || body.metadataLayoutVersion !== 1
    || !('encryptionMode' in body) || body.encryptionMode !== 'plain') throw new Error('Expected plain privacy-layout creation');
  return V2SessionByIdResponseSchema.parse({ session: { ...base, id: sessionId,
    encryptionMode: body.encryptionMode, metadataLayoutVersion: body.metadataLayoutVersion,
    share: null, ownerMetadata, agentState, metadata: sharedMetadata.ciphertext } }).session;
}

function fixturePlainSessionBirthResponse(session: V2SessionByIdResponse['session'], config?: AxiosRequestConfig, created = true) {
  const launchWitness = created && config?.headers?.[SESSION_BIRTH_LAUNCH_WITNESS_HEADER_V1] === '1'
    ? SessionBirthLaunchWitnessV1Schema.parse({
      v: 1, accountEncryptionMode: 'plain', acceptedTeamCredentialBinding: null,
      projectKey: readSessionBirthProjectHeaderV1(config.headers[SESSION_BIRTH_PROJECT_HEADER_V1]) ?? null,
      pendingExecutionRunIds: [],
    })
    : undefined;
  return homeResponse({ session, created, organizationPlacement: { folderId: null, tagIds: [] }, launchWitness });
}

/** Home's owner metadata write for the one Session a case creates. */
function installFixtureSessionMetadataWrites(sessionId: string, read: () => V2SessionByIdResponse['session'] | undefined,
  write: (session: V2SessionByIdResponse['session']) => void) {
  const writes = vi.spyOn(axios, 'patch').mockImplementation(async (url, body) => {
    const path = new URL(String(url)).pathname;
    const session = read();
    if (path !== `/v2/sessions/${sessionId}` || !session) throw new Error(`Unexpected Home PATCH ${path}`);
    const patch = SessionMetadataTuplePatchV1Schema.parse(body);
    if (patch.mode !== 'owner') throw new Error('Expected the ordinary owner metadata tuple');
    const next = V2SessionByIdResponseSchema.parse({ session: { ...session, metadataLayoutVersion: patch.metadataLayoutVersion,
      metadata: patch.sharedMetadata.ciphertext, metadataVersion: patch.sharedMetadata.expectedVersion + 1,
      ownerMetadata: patch.ownerMetadata, agentState: patch.agentState.ciphertext,
      agentStateVersion: patch.agentState.expectedVersion + 1 } }).session;
    write(next);
    return homeResponse(SessionMetadataTuplePatchSuccessV1Schema.parse({ success: true, metadataLayoutVersion: 1,
      sharedMetadata: { version: next.metadataVersion }, agentState: { version: next.agentStateVersion } }));
  });
  onTestFinished(() => writes.mockRestore());
}

function installPlainLaunchFeatures() {
  const fetchHome = globalThis.fetch;
  const homeOrigin = new URL(configuration.serverUrl).origin;
  const features = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === homeOrigin && url.pathname === '/v1/features') {
      return Response.json(FeaturesResponseSchema.parse({
        features: {},
        capabilities: {
          encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' },
        },
      }));
    }
    return fetchHome(input, init);
  });
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    features.mockRestore();
  };
  onTestFinished(restore);
  return restore;
}

function installPlainLaunchHomeBoundary() {
  const restoreFeatures = installPlainLaunchFeatures();
  const homeOrigin = new URL(configuration.serverUrl).origin;
  const post = vi.mocked(axios.post);
  const postToHome = post.getMockImplementation()!;
  post.mockImplementation(async (url, body, config) => {
    const target = new URL(String(url));
    if (target.origin === homeOrigin && target.pathname === '/v1/sessions') {
      const session = createFixturePlainSession(body, 'cplaincommand00000000001');
      return fixturePlainSessionBirthResponse(session, config);
    }
    return postToHome(url, body, config);
  });
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    post.mockImplementation(postToHome);
    restoreFeatures();
  };
  onTestFinished(restore);
  return restore;
}

function installFixturePluginAvailabilityBoundary() {
  vi.spyOn(axios, 'post').mockImplementation(async (url, body: unknown) => {
    const path = new URL(String(url)).pathname;
    const availability = readBundledPluginAvailabilityHttpFixture(path, body);
    if (availability) return homeResponse(availability);
    throw new Error(`Unexpected fixture POST ${path}`);
  });
}

function readFixtureCatalogResponse(path: string) {
  if (path === '/v1/account/entity-rows/connected-accounts/purposes') {
    return homeResponse({ status: 'present', revision: 1,
      content: { t: 'plain', v: { key: 'purposes', value: QualifiedConnectedAccountPurposeBindingsV1Schema.parse({ v: 1, bindings: [] }) } } });
  }
  if (path !== '/v1/account/entity-rows/acp') return undefined;
  const catalog = fixtureCatalogRow;
  if (catalog?.status !== 'ready') throw new Error('Expected the configured ACP fixture');
  return homeResponse({ status: 'present', revision: catalog.revision, content: { t: 'plain', v: catalog.record } });
}

async function prepareFailedSpawnManagedTarget(accountId: string, sessionId: string) {
  const { createLightSqliteHarness } = await import('../../../../server/sources/testkit/lightSqliteHarness');
  const { db } = await import('../../../../server/sources/storage/db');
  const { inTx } = await import('../../../../server/sources/storage/inTx');
  const { initializeServerIdentityCache, getOrCreateServerIdentityId } = await import('../../../../server/sources/app/serverIdentity/serverIdentity');
  const { createAuthenticatedTestApp } = await import('../../../../server/sources/app/api/testkit/sqliteFastify');
  const { registerSessionArchiveRoutes } = await import('../../../../server/sources/app/api/routes/session/registerSessionArchiveRoutes');
  const { bindManagedCreationScopeRetentionInTx } = await import('../../../../server/sources/app/machines/managed/managedCreationBirth');
  const { requireManagedPolicyPurposeInTx } = await import('../../../../server/sources/app/machines/managed/managedMutations');
  const { createReleaseLessDeclarationV1 } = await import('../../../../server/sources/app/plugins/availability/currentDeclaration');
  const { fixture } = await import('@/plugins/runtime/invocation/actions/managedCustody.testkit');
  const { randomUUID } = await import('node:crypto');
  const database = await createLightSqliteHarness({ tempDirPrefix: 'failed-managed-spawn-' });
  const app = createAuthenticatedTestApp();
  onTestFinished(async () => {
    try { await app.close(); }
    finally { await database.close(); }
  });
  registerSessionArchiveRoutes(app);
  await app.ready();
  await initializeServerIdentityCache();
  const homeId = await getOrCreateServerIdentityId();
  await db.account.create({ data: { id: accountId, encryptionMode: 'plain' } });
  const controller = await db.machine.create({ data: { id: randomUUID(), accountId, installationId: randomUUID(),
    installationPublicKey: tweetnacl.sign.keyPair().publicKey, pluginMaterializationRevision: BigInt(1),
    active: true, lastActiveAt: new Date(), metadata: encodePlainMachineStoredContent(fixtureMachineMetadata()),
    dataEncryptionKey: new Uint8Array(decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64')) } });
  const native = fixture({ privateNative: true, supportedIntents: ['stop', 'delete'] });
  const manifest = native.runtimeRegistry.contributes.activationTargets[0]!.manifest;
  const declaration = createReleaseLessDeclarationV1(manifest);
  await db.accountPluginIntent.create({ data: { accountId, pluginId: manifest.id, enabled: true,
    writableCollections: [], releaseLessDeclaration: declaration } });
  await db.pluginMachineMaterialization.create({ data: { accountId, serverIdentityId: homeId, machineId: controller.id,
    materializationId: controller.installationId!, pluginId: manifest.id, version: manifest.version,
    sourceClass: 'bundledFirstParty', portableRelease: false, archiveDigestSha256: declaration.manifestDigestSha256,
    uiArtifacts: [], enabled: true, trustState: 'trusted', observedAt: new Date() } });
  const provider = { pluginId: manifest.id, localId: 'vm' };
  const row = await db.managedMachine.create({ data: { homeId, custodianAccountId: accountId,
    controllerMachineId: controller.id, controllerInstallationId: controller.installationId!,
    admittedActionRequestId: randomUUID(), admittedInput: { enrollmentAccountId: accountId,
      acquisitionMode: 'resource-bound', creationScopeRetention: { effect: 'delete' } },
    allocation: 'bound', creationState: 'active', desired: 'stop', retention: { kind: 'until-delete' },
    launch: { provider, schemaVersion: 1, name: 'Guest', choices: {} },
    resource: { contributionRef: provider, schemaVersion: 1, value: {} }, wakeOnAcceptedMessage: false } });
  const prepareRetentionDelete = () => inTx(async tx => requireManagedPolicyPurposeInTx(tx,
    await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } }), { kind: 'retention' }, { admission: true }));
  return {
    id: row.id,
    async bindSession() {
      await inTx(async tx => {
        await tx.session.create({ data: { id: sessionId, accountId, managedCreationId: row.id,
          tag: sessionId, metadata: '{}', encryptionMode: 'plain' } });
        await bindManagedCreationScopeRetentionInTx(tx, row, { kind: 'session', sessionId });
      });
      await expect(prepareRetentionDelete()).rejects.toMatchObject({ code: 'permission_denied' });
    },
    async archive(url: string, payload: unknown) {
      const response = await app.inject({ method: 'POST', url,
        headers: { 'x-test-user-id': accountId, 'content-type': 'application/json' },
        payload: JSON.stringify(payload ?? {}) });
      expect(response.statusCode, response.body).toBe(200);
      return response.json().archivedAt as number;
    },
    readSession: () => db.session.findUniqueOrThrow({ where: { id: sessionId } }),
    prepareRetentionDelete,
  };
}

/** The terminal snapshot the operation owner publishes, whatever the host's load. */
function observeSettledOperation() {
  const settled = Promise.withResolvers<ActionOperationSnapshotV1>();
  return { settled: settled.promise, publishSnapshot: (snapshot: ActionOperationSnapshotV1) => {
    if (snapshot.settledAt !== undefined) settled.resolve(snapshot);
  } };
}

/** The Session the launch owner tracks first, handed over when it is registered. */
function observeTrackedSession(sessions: Map<SessionTrackingKey, TrackedSession>): Promise<TrackedSession> {
  const tracked = Promise.withResolvers<TrackedSession>();
  const track = sessions.set.bind(sessions);
  sessions.set = (key, session) => {
    const result = track(key, session);
    tracked.resolve(session);
    return result;
  };
  return tracked.promise;
}

describe('Custom ACP fresh daemon launch composition', () => {
  it.each([
    { interrupt: 'disconnect', expected: 'completes exactly one accepted Start' },
    { interrupt: 'cancel', expected: 'settles an explicitly cancelled Start without launching a Session' },
  ] as const)('$expected during cold host readiness', async ({ interrupt }) => {
    installPlainLaunchHomeBoundary();
    const client = new AbortController();
    const ready = Promise.withResolvers<void>();
    let runnerStarts = 0;
    let callerDemand: AbortSignal | undefined;
    let runner: ChildProcess | undefined;
    storage.beforeHostReady = () => ready.promise;
    storage.runnerWrapperPid = process.pid;
    storage.runnerSpawn = () => {
      runnerStarts += 1;
      runner = new ChildProcess();
      return runner;
    };
    const deviceLocalSecretStorage = await readOrCreateDeviceLocalSecretStorage({
      path: configuration.deviceLocalSecretKeyFile,
    });
    const input = { ...params('alpha', async () => true), deviceLocalSecretStorage };
    const sessionId = 'cplaincommand00000000001';
    const options = { ...input.options, spawnNonce: 'disconnect-cold-start', terminal: { mode: 'plain' as const } };
    const sessionHost = createDaemonSessionHost({ processEnv: input.processEnv!, directory: storage.home, logDebug: () => {} });
    const addSession = sessionHost.addSession.bind(sessionHost);
    const addRequested = Promise.withResolvers<void>();
    const add = vi.spyOn(sessionHost, 'addSession').mockImplementation((...args) => {
      addRequested.resolve();
      return addSession(...args);
    });
    const trackedSession = observeTrackedSession(input.trackedSessionsByKey);
    const { settled, publishSnapshot } = observeSettledOperation();
    const operations = createHostActionOperationRuntime({ machineId: 'df38-machine', publishSnapshot,
      resolveAccountId: async () => 'df38-owner', generateOperationId: () => 'cold-start-operation',
      supportsCoreCancellation: () => true });
    const scope = { accountId: 'df38-owner', machineId: 'df38-machine' };
    const coalescer = createSpawnRequestCoalescer();
    let launched: Awaited<ReturnType<typeof executeSpawnSessionRequest>> | undefined;
    const request = operations.observeExecution({ actionId: 'session.spawn_new', input: createPreparedSessionStart('disconnect-cold'),
      actionRequestId: 'disconnect-cold', rpcContext: { signal: client.signal },
      execute: async operation => {
        operation.operationAcceptance!.accept({ type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted' });
        const result = await coalescer.run(computeDaemonSpawnRequestKey(options), freshCallerDemand => {
          callerDemand = freshCallerDemand;
          return executeSpawnSessionRequest({ ...input, options: { ...options, projectSetupOperation: operation },
            freshCallerDemand, sessionHost });
        }, undefined, client.signal);
        launched = result;
        if (operation.signal.aborted) return { ok: true, result: { type: 'error', code: 'cancelled', retryable: true } };
        return result.type === 'success'
          ? { ok: true, result: { type: 'success', disposition: 'created', sessionId: result.sessionId,
              executionTarget: { serverId: 'df38-home', machineId: 'df38-machine' },
              organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'notRequested' } } }
          : { ok: false, errorCode: 'spawn_failed', error: 'Start did not complete' };
      } });
    void request.catch(() => undefined);
    try {
      await Promise.race([addRequested.promise, settled.then(operation => {
        throw new Error(`Start settled before the host Add: ${JSON.stringify({ launched, operation })}`);
      })]);
      expect(add).toHaveBeenCalledOnce();
      expect(runnerStarts).toBe(0);
      expect(operations.store.get(scope, 'cold-start-operation')).toMatchObject({ state: 'running' });
      if (interrupt === 'cancel') {
        expect(await operations.handlers.cancel({ operationId: 'cold-start-operation' })).toEqual({ kind: 'requested' });
        // The daemon must return before readiness. Only the real retained operation
        // signal can end this wait, since the wire caller remains connected.
        await expect(settled).resolves.toMatchObject({ state: 'cancelled' });
        expect(launched).toMatchObject({ type: 'error' });
        ready.resolve();
        await vi.waitFor(() => expect(sessionHost.isRunning?.()).toBe(true));
        expect(runnerStarts).toBe(0);
        expect(input.trackedSessionsByKey.size).toBe(0);
        return;
      }
      client.abort();
      expect(callerDemand?.aborted).toBe(true);
      ready.resolve();
      const tracked = await trackedSession;
      if (tracked.acceptedSpawnMarkerGate) {
        await expect(tracked.acceptedSpawnMarkerGate).resolves.toBe(true);
      }
      const report = createOnHappySessionWebhook({ trackedSessionsByKey: input.trackedSessionsByKey,
        spawnAwaiterByKey: input.spawnAwaiterByKey, readCredentialsFn: async () => null });
      await report(sessionId, { hostPid: tracked.pid, path: storage.home, startedBy: 'daemon' } as Parameters<typeof report>[1],
        undefined, undefined, tracked.trackingKey);
      await expect(settled).resolves.toMatchObject({ state: 'succeeded' });
      expect(launched).toMatchObject({ type: 'success', sessionId });
      expect(runnerStarts).toBe(1);
      expect(input.trackedSessionsByKey.size).toBe(1);
    } finally {
      ready.resolve();
      runner?.emit('exit', 0, null);
      storage.beforeHostReady = null;
      storage.runnerSpawn = null;
      storage.runnerWrapperPid = 0;
      storage.runnerCommand = '';
      add.mockRestore();
    }
  });

  it.each([
    { gate: 'binding_refusal', outcome: 'retires a guest requester when Home refuses custody before Add' },
    { gate: 'birth', outcome: 'retires a cancelled guest requester before binding' },
    { gate: 'add', outcome: 'retains a cancelled guest requester through late admission and Stop refusal' },
  ] as const)('$outcome', async ({ gate }) => {
    const requesterAccountId = 'df38-guest';
    const homeServerIdentityId = 'srv_df38_owner';
    const guestCredentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: requesterAccountId })).toString('base64url')}.signature`, encryption: null };
    const installation = await readOrCreateInstallationIdentity();
    const attribution = { accountId: requesterAccountId, serverId: 'df38-home', machineId: 'df38-machine',
      installationId: installation.installationId };
    const sessionId = 'cguestcommand00000000001';
    const machine = new ApiMachineClient(storage.credentials.token, { id: attribution.machineId, encryptionMode: 'plain',
      metadata: fixtureMachineMetadata(), metadataVersion: 1, daemonState: null, daemonStateVersion: 0 });
    onTestFinished(() => machine.shutdown());
    Reflect.set(machine, 'socket', createApiSessionSocketStub({ connected: true, emitWithAck: (event, payload) => {
      if (event !== MACHINE_SESSION_TERMINAL_CAPTURE_EVENT_V1) {
        throw new Error(`Unexpected guest launch Machine event ${event}`);
      }
      expect(MachineSessionTerminalCaptureRequestV1Schema.parse(payload)).toEqual({ v: 1, sessionId });
      return { v: 1, status: 'already_inactive', sessionId };
    } }));
    const allowBirth = Promise.withResolvers<void>();
    let reachedBirth = false;
    const transportGateReached = Promise.withResolvers<void>();
    let row: V2SessionByIdResponse['session'] | undefined;
    installFixtureSessionMetadataWrites(sessionId, () => row, session => { row = session; });
    const accountForBearer = (bearer: unknown) => bearer === `Bearer ${guestCredentials.token}` ? requesterAccountId : 'df38-owner';
    const fetchHome = globalThis.fetch;
    const fetchBoundary = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === '/v1/account/profile') {
        return Response.json({ id: accountForBearer(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('authorization')) });
      }
      if (url.pathname === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {},
        capabilities: { encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' } } }));
      return fetchHome(input, init);
    });
    const get = vi.mocked(axios.get);
    const getHome = get.getMockImplementation()!;
    get.mockImplementation(async (url, config) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/profile') return homeResponse({ id: accountForBearer(AxiosHeaders.from(config?.headers).get('authorization')) });
      if (path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: {} }, version: 0 });
      if (path === `/v2/sessions/${sessionId}` && row) {
        return gate === 'binding_refusal' ? homeResponse({ error: 'not_found' }, 404) : homeResponse({ session: row });
      }
      return getHome(url, config);
    });
    const post = vi.mocked(axios.post);
    const postHome = post.getMockImplementation()!;
    post.mockImplementation(async (url, body, config) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/sessions') {
        expect(AxiosHeaders.from(config?.headers).get('authorization')).toBe(`Bearer ${guestCredentials.token}`);
        reachedBirth = true;
        if (gate === 'birth') {
          transportGateReached.resolve();
          await allowBirth.promise;
        }
        row = createFixturePlainSession(body, sessionId);
        return fixturePlainSessionBirthResponse(row, config);
      }
      if (path === `/v1/access-keys/${sessionId}/${attribution.machineId}`) return homeResponse({ accessKey: 'guest-machine-control' });
      if (path === `/v2/sessions/${sessionId}/archive`) return homeResponse({ success: true, archivedAt: 123 });
      if (path === '/v1/home/governance/get') return homeResponse({ homeDefaults: null });
      return postHome(url, body, config);
    });
    const admitAdd = Promise.withResolvers<void>();
    const registerStop = Promise.withResolvers<void>();
    let addReachedHost = false;
    const emit = HttpServer.prototype.emit;
    // Gate the actual incoming host Add. The other owner-only HTTP traffic remains live.
    const hostRequests = vi.spyOn(HttpServer.prototype, 'emit').mockImplementation(function (this: HttpServer, event, ...args) {
      const [message] = args;
      if (!addReachedHost && event === 'request' && message instanceof IncomingMessage
        && message.method === 'POST' && message.url === '/v1/session-host/add') {
        addReachedHost = true;
        transportGateReached.resolve();
        void admitAdd.promise.then(() => Reflect.apply(emit, this, [event, ...args]));
        return true;
      }
      return Reflect.apply(emit, this, [event, ...args]);
    });
    const launch = params('alpha', async () => true);
    const trackedSession = observeTrackedSession(launch.trackedSessionsByKey);
    let daemon: Awaited<ReturnType<typeof startDaemonSessionControlRuntime>> | undefined;
    let requester: RequesterSessionRuntimeContext | null = null;
    let prepared: Awaited<ReturnType<typeof prepareRequesterSessionBootstrap>> = null;
    let runner: ChildProcess | undefined;
    const custody = createDaemonSessionMutationCustody({ credentials: storage.credentials });
    storage.beforeHostedRunnerStopRegistration = () => registerStop.promise;
    storage.runnerWrapperPid = process.pid;
    storage.runnerSpawn = () => {
      runner = new ChildProcess();
      return runner;
    };
    try {
      prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: guestCredentials, attribution,
        homeServerIdentityId,
        boundary: { serverId: 'df38-home', serverHttpBaseUrl: configuration.serverUrl, happyHomeDir: storage.home },
        verifyMachineAdmissionCurrent: async () => true });
      if (!prepared) throw new Error('Requester bootstrap preparation failed');
      const { admitted: bootstrap, cleanupOnFailure } = prepared;
      bootstrap.bindRuntimeMachineAdmissionCurrentness(async () => true);
      const connectedServiceRuntimeRegistry = new ConnectedServiceRuntimeRegistry();
      requester = await createRequesterSessionRuntimeContext({ providerAccountUsageStore: createProviderAccountUsageStore(), bootstrap,
        activeServerDir: configuration.activeServerDir, connectedServicesMaterializationBaseDir: launch.connectedServicesMaterializationBaseDir,
        resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', coordinatorInput: {
          machineId: 'df38-machine', machineIdProvider: () => 'df38-machine', runtimeId: 'guest-launch-cancellation', happyHomeDir: storage.home,
          logger: { debug() {}, info() {}, warn() {} }, processEnv: { NODE_ENV: 'test',
            HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
          trackedSessionsByKey: launch.trackedSessionsByKey, connectedServiceRuntimeRegistry,
        } });
      if (!requester) throw new Error('Requester runtime preparation failed');
      await expect(requester.isCurrent()).resolves.toBe(true);
      const runtime = await startDaemonSessionControlRuntime({ ...launch, machineId: 'df38-machine', serverId: 'df38-home',
        serverBaseUrl: configuration.serverUrl, externalActionAccountId: 'df38-owner', daemonSessionMutationCustody: custody,
        resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: attribution.machineId, serverIdentityId: homeServerIdentityId }),
        connectedServiceRuntimeRegistry, createRequesterSessionRuntimeContext: async () => requester,
        releaseRequesterSessionRuntimeContext: context => releaseUnretainedRequesterSessionRuntimeContext(context,
          [...launch.trackedSessionsByKey.values()].map(tracked => tracked.requesterSessionRuntimeContext)),
        deviceLocalSecretStorage: await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile }),
        getConnectedServiceRefreshCoordinator: () => null, getConnectedServiceQuotasCoordinator: () => null,
        getApiMachineForSessions: () => machine, connectedServicesRestartRequestedSessions: new Set(),
        beforeShutdown: async () => {}, onHappySessionWebhook: () => {}, requestShutdown: () => {},
        processEnv: { ...process.env, HAPPIER_DAEMON_MAX_CONCURRENT_SPAWNS: '1' } });
      daemon = runtime;
      const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'df38-guest', creationKey: 'held-host-add' });
      const correspondence = SessionCreationCorrespondenceV1Schema.parse({ v: 1, sessionCreationTag, recipe: {
        execution: { machineId: 'df38-machine', directory: { kind: 'path', path: storage.home } },
        organization: { folderId: null, tagIds: [] }, agentTarget: launch.options.agentTarget,
        modelSelection: null, profileId: null, requestedPermissionMode: 'read-only', agentModeId: null,
        configuration: null, connectedServices: null, capabilitySelection: null, transcriptStorage: 'persisted',
        terminal: null, agentSessionStartupInstructionsMarkerV1: null, checkout: null,
      } });
      const { settled, publishSnapshot } = observeSettledOperation();
      const operations = createHostActionOperationRuntime({ machineId: attribution.machineId, publishSnapshot,
        resolveAccountId: async () => requesterAccountId, generateOperationId: () => 'guest-start-operation',
        supportsCoreCancellation: () => true });
      let result: Awaited<ReturnType<typeof runtime.spawnSession>> | undefined;
      const request = operations.observeExecution({ actionId: 'session.spawn_new', input: createPreparedSessionStart('held-host-add'),
        actionRequestId: 'guest-start', execute: async operation => {
          operation.operationAcceptance!.accept({ type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted' });
          const outcome = await runtime.spawnSession({ ...launch.options, requesterSessionBootstrap: bootstrap,
            requesterWorkAttributionV1: attribution, projectSetupOperation: operation, sessionCreationTag,
            sessionCreationCorrespondence: correspondence, spawnNonce: 'guest-held-host-add',
            permissionMode: 'read-only', terminal: { mode: 'plain' } });
          // The originating requester transport releases its preparation on an error.
          if (outcome.type !== 'success') await cleanupOnFailure();
          result = outcome;
          return operation.signal.aborted
            ? { ok: true, result: { type: 'error', code: 'cancelled', retryable: true } }
            : { ok: false, errorCode: 'spawn_failed', error: 'Guest Start did not complete' };
        } });
      void request.catch(() => undefined);
      if (gate !== 'binding_refusal') {
        await Promise.race([transportGateReached.promise, settled.then(() => {
          throw new Error(`Start settled before the transport gate: ${JSON.stringify(result)}`);
        })]);
        expect(await operations.handlers.cancel({ operationId: 'guest-start-operation' })).toEqual({ kind: 'requested' });
        if (gate === 'birth') allowBirth.resolve();
      }
      await expect(settled).resolves.toMatchObject({ state: gate === 'binding_refusal' ? 'failed' : 'cancelled' });
      expect(result).toMatchObject(gate === 'add' ? { type: 'error', sessionId } : { type: 'error' });
      expect(runner).toBeUndefined();
      // The public reply has settled before the transport gate can release. No
      // tracked Session exists yet to retain the guest runtime.
      expect(launch.trackedSessionsByKey.size).toBe(0);
      if (gate !== 'add') {
        expect(reachedBirth).toBe(true);
        expect(addReachedHost).toBe(false);
        await expect(requester.isCurrent()).resolves.toBe(false);
        return;
      }
      await expect(requester.isCurrent()).resolves.toBe(true);
      admitAdd.resolve();

      const tracked = await trackedSession;
      expect(tracked.requesterSessionRuntimeContext).toBe(requester);
      await expect(tracked.acceptedSpawnMarkerGate).resolves.toBe(true);
      await vi.waitFor(() => expect(tracked.stopRequestedAtMs).toEqual(expect.any(Number)));
      await expect(readSessionMarker(tracked.trackingKey)).resolves.toMatchObject({
        happySessionId: sessionId, requesterWorkAttributionV1: attribution,
      });
      expect(launch.trackedSessionsByKey.get(tracked.trackingKey)).toBe(tracked);
      await expect(tracked.requesterSessionRuntimeContext!.isCurrent()).resolves.toBe(true);

      // The cancellation reached the host before the runner could take it; no second Stop is needed.
      registerStop.resolve();
      await expect.poll(() => launch.trackedSessionsByKey.has(tracked.trackingKey), { timeout: 15_000 }).toBe(false);
      await expect(requester.isCurrent()).resolves.toBe(false);
    } finally {
      allowBirth.resolve();
      admitAdd.resolve();
      registerStop.resolve();
      runner?.emit('exit', 0, null);
      storage.beforeHostedRunnerStopRegistration = null;
      storage.runnerSpawn = null;
      storage.runnerWrapperPid = 0;
      storage.runnerCommand = '';
      hostRequests.mockRestore();
      try { await daemon?.stopControlServer(); }
      finally {
        if (requester) await requester.dispose();
        else await prepared?.admitted.dispose();
        await custody.close();
        get.mockImplementation(getHome);
        post.mockImplementation(postHome);
        fetchBoundary.mockRestore();
      }
    }
  });

  it('retains the hosted launch bootstrap until a start that shutdown cancelled has ended', async () => {
    installPlainLaunchHomeBoundary();
    const allowStopRegistration = Promise.withResolvers<void>();
    const runnerStarted = Promise.withResolvers<string>();
    let runner: ChildProcess | undefined;
    storage.beforeHostedRunnerStopRegistration = () => allowStopRegistration.promise;
    storage.runnerWrapperPid = process.pid;
    storage.runnerSpawn = (_args, env) => {
      const path = env[HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY];
      if (!path) throw new Error('Expected the hosted command to receive its real launch bootstrap');
      runner = new ChildProcess();
      runnerStarted.resolve(path);
      return runner;
    };
    const deviceLocalSecretStorage = await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
    const input = { ...params('alpha', async () => true), deviceLocalSecretStorage };
    const machine = {
      captureMachineSessionTerminal: async (sessionId: string) => ({ v: 1 as const, status: 'already_inactive' as const, sessionId }),
      finalizeMachineSessionTerminal: async () => { throw new Error('Inactive Session cannot finalize again'); },
    } satisfies Pick<ApiMachineClient, 'captureMachineSessionTerminal' | 'finalizeMachineSessionTerminal'>;
    const onChildExited = createOnChildExited({
      trackedSessionsByKey: input.trackedSessionsByKey, spawnResourceCleanupByKey: input.spawnResourceCleanupByKey,
      sessionAttachCleanupByKey: input.sessionAttachCleanupByKey, getApiMachineForSessions: () => machine as ApiMachineClient,
    });
    const sessionHost = createDaemonSessionHost({ processEnv: input.processEnv!, directory: storage.home, logDebug: () => {} });
    const pending = executeSpawnSessionRequest({
      ...input, options: { ...input.options, spawnNonce: 'drain-hosted-bootstrap', terminal: { mode: 'plain' } },
      sessionHost, onChildExited,
    });
    try {
      const tracked = await vi.waitFor(() => {
        const [record] = input.trackedSessionsByKey.values();
        expect(record, 'the real spawn must track its hosted command').toBeDefined();
        return record!;
      });
      const path = await runnerStarted.promise;
      await tracked.acceptedSpawnMarkerGate;
      AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(path, 'utf8')));
      const incomplete = { type: 'error', errorCode: 'SPAWN_FAILED', errorMessage: 'Incomplete startup retirement' } as const;
      const drain = createBeforeShutdownDrain({
        trackedSessionsByKey: input.trackedSessionsByKey, spawnAwaiterByKey: input.spawnAwaiterByKey,
        spawnResultResolverByKey: input.spawnResultResolverByKey, spawnWebhookTimeoutByKey: input.spawnWebhookTimeoutByKey,
        shutdownSpawnDrainGraceMs: 0, shutdownSpawnDrainPollMs: 0, getApiMachineForSessions: () => null,
        buildUnexpectedSpawnResult: errorMessage => ({ type: 'error', errorCode: 'UNEXPECTED', errorMessage }),
        buildIncompleteRetirementResult: () => incomplete,
      });
      const drained = drain();
      expect(input.trackedSessionsByKey.get(tracked.trackingKey)).toBe(tracked);
      AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(path, 'utf8')));

      allowStopRegistration.resolve();
      await drained;
      await expect(pending).resolves.toMatchObject({ type: 'error', errorCode: 'CHILD_EXITED_BEFORE_WEBHOOK' });
      await expect(lstat(path)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(input.trackedSessionsByKey.has(tracked.trackingKey)).toBe(false);
    } finally {
      allowStopRegistration.resolve();
      runner?.emit('exit', 0, null);
      storage.beforeHostedRunnerStopRegistration = null;
      storage.runnerSpawn = null;
      storage.runnerWrapperPid = 0;
      storage.runnerCommand = '';
    }
  });

  it.each(['legacy', 'V2'] as const)('respawns with current %s Profile values and the original explicit invocation value', async format => {
    installPlainLaunchFeatures();
    const sessionId = 'cprofilevalues00000000001';
    const id = 'selected-profile';
    let revision = 1;
    const createProfile = (profileValue: string) => {
      const common = { id, name: 'Selected Profile', createdAt: 1, updatedAt: revision };
      const environment = [{ name: 'PROFILE_VALUE', value: profileValue }, { name: 'EXPLICIT_VALUE', value: 'profile-default' }];
      const definition = format === 'legacy'
        ? { kind: 'legacy', profile: AIBackendProfileSchema.parse({ ...common, environmentVariables: environment }) }
        : { kind: 'inline', profile: LaunchProfileV2Schema.parse({ ...common, v: SESSION_PRESET_BODY_VERSION,
            extraEnvironmentVariables: environment }) };
      return ProfileRecordV1Schema.parse({ v: 1, id, enabled: true, promptStack: [], secretBindings: {}, definition });
    };
    let profile = createProfile('before-edit');
    let row: V2SessionByIdResponse['session'] | undefined;
    const homeRequests: string[] = [];
    const accountLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
    const previousGet = vi.mocked(axios.get).getMockImplementation()!;
    const reads = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
      const path = new URL(String(url)).pathname;
      homeRequests.push(`GET ${path}`);
      if (path === '/v1/account/entity-rows/profiles/reference-guard') return homeResponse({ status: 'ready', revision });
      if (path === '/v1/account/entity-rows/profiles/transfer') return homeResponse({ status: 'absent' });
      if (path === '/v1/account/entity-rows/profiles') return homeResponse({ status: 'listed', rows: [{ id, revision,
        content: sealProfileRecordContentV1({ writePolicy: admitAccountWritePolicy({ mode: 'plain' }), mode: 'plain',
          material: null, record: profile }) }], nextCursor: null, complete: true, diagnostics: [],
        referenceGuardRevision: revision, transferControl: { status: 'absent' } });
      if (path === '/v1/account/encryption') return homeResponse({ mode: 'plain', updatedAt: 1 });
      // With no transfer manifest, the real catalog confirms that the native Account has no predecessor roots.
      if (path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: {} }, version: 4 });
      if (path === '/v1/artifacts') return homeResponse(artifactListResponse(String(url), []));
      if (path === '/v1/account/authoring-memory/lastUsedProfile') return homeResponse({ status: 'absent' });
      if (path === `/v2/sessions/${sessionId}` && row) return homeResponse({ session: row });
      return previousGet(url, config);
    });
    const previousPost = vi.mocked(axios.post).getMockImplementation()!;
    const writes = vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
      const path = new URL(String(url)).pathname;
      homeRequests.push(`POST ${path}`);
      if (path === '/v1/home/governance/get') return homeResponse({ homeDefaults: null });
      if (path === '/v1/sessions') {
        expect(row).toBeUndefined();
        row = createFixturePlainSession(body, sessionId);
        return fixturePlainSessionBirthResponse(row, config);
      }
      if (path.endsWith('/access-key')) return homeResponse({ success: true });
      return previousPost(url, body, config);
    });
    const deviceLocalSecretStorage = await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
    const spawn = async (stored?: NonNullable<TrackedSession['spawnOptions']>) => {
      const input = { ...params('alpha', async () => true), deviceLocalSecretStorage };
      const sessionHost = createDaemonSessionHost({ processEnv: input.processEnv!, directory: storage.home, logDebug: () => {} });
      let runner: ChildProcess | undefined;
      const launched = Promise.withResolvers<{ profile: string | undefined; explicit: string | undefined }>();
      const registered = Promise.withResolvers<void>();
      storage.runnerWrapperPid = process.pid;
      storage.runnerSpawn = (_args, environment) => {
        launched.resolve({ profile: environment.PROFILE_VALUE, explicit: environment.EXPLICIT_VALUE });
        runner = new ChildProcess();
        return runner;
      };
      const request = executeSpawnSessionRequest({
        ...input, sessionHost, onTrackedSessionRegistered: registered.resolve, options: stored
        ? { ...stored, existingSessionId: sessionId, spawnNonce: 'respawn-profile-values',
            beforeSessionRunnerLaunch: input.options.beforeSessionRunnerLaunch }
        : { ...input.options, profileId: id, terminal: { mode: 'plain' }, spawnNonce: 'first-profile-values',
            spawnActionContext: { admittedPresetSecretBindingsV1: { requirements: [], bindings: {} } },
            environmentVariables: { EXPLICIT_VALUE: 'invocation' } },
      });
      try {
        const [launchedValues] = await Promise.race([
          Promise.all([launched.promise, registered.promise]),
          request.then(result => {
            const phase = stored ? 'Respawn' : 'Start';
            const snapshot = getActiveAccountSettingsSnapshot();
            const catalog = snapshot?.profileCatalog;
            const diagnostic = {
              result,
              catalog: { status: catalog?.status ?? 'absent',
                ...(catalog?.status === 'unavailable' ? { reason: catalog.reason } : {}) },
              accountScopeMatches: snapshot?.scopeKey === resolveAccountSettingsScopeKey(input.credentials),
              accountLifetimeMatches: getActiveAccountSettingsSnapshotLifetimeToken() === accountLifetime,
              homeRequests,
            };
            throw new Error(`${phase} settled before runner registration: ${JSON.stringify(diagnostic)}`);
          }),
        ]);
        const [tracked] = input.trackedSessionsByKey.values();
        if (!tracked) throw new Error('Registered runner is missing from tracked Sessions');
        if (tracked.acceptedSpawnMarkerGate) await expect(tracked.acceptedSpawnMarkerGate).resolves.toBe(true);
        const report = createOnHappySessionWebhook({ trackedSessionsByKey: input.trackedSessionsByKey,
          spawnAwaiterByKey: input.spawnAwaiterByKey, deviceLocalSecretStorage, readCredentialsFn: async () => null });
        await report(sessionId, { hostPid: tracked.pid, path: storage.home, startedBy: 'daemon' } as Parameters<typeof report>[1],
          undefined, undefined, tracked.trackingKey);
        await expect(request).resolves.toMatchObject({ type: 'success', sessionId });
        if (!tracked.spawnOptions) throw new Error('Tracked Session has no respawn options');
        return { options: tracked.spawnOptions, launchedValues };
      } finally {
        runner?.emit('exit', 0, null);
        await closeFixtureSessionHosts();
        storage.runnerSpawn = null;
        storage.runnerWrapperPid = 0;
        storage.runnerCommand = '';
      }
    };
    try {
      const first = await spawn();
      expect(first.launchedValues).toEqual({ profile: 'before-edit', explicit: 'invocation' });
      expect.soft(first.options.environmentVariables).not.toHaveProperty('PROFILE_VALUE');
      expect(first.options.environmentVariables).toMatchObject({ EXPLICIT_VALUE: 'invocation' });
      revision += 1;
      profile = createProfile('after-edit');
      const resumed = await spawn(first.options);
      expect(resumed.launchedValues).toEqual({ profile: 'after-edit', explicit: 'invocation' });
    } finally {
      reads.mockRestore();
      writes.mockRestore();
    }
  });

  it('refuses a private Preset at raw Restricted start before Agent validation or Session birth', async () => {
    const effects: string[] = [];
    const post = vi.mocked(axios.post);
    const previousPost = post.getMockImplementation()!;
    post.mockImplementation(async (url, body, config) => {
      if (new URL(String(url)).pathname === '/v1/sessions') effects.push('birth');
      return previousPost(url, body, config);
    });
    const launch = params('unavailable-agent', async () => { effects.push('runner'); return false; });
    const token = `header.${Buffer.from(JSON.stringify({ sub: 'df38-owner', sid: 'installed-sign-in',
      restrictedMachine: { v: 1, homeId: 'df38-home', machineId: 'df38-machine', installationId: 'installed' },
      provenance: { v: 1, kind: 'restricted_machine', authority: 'account_automation' },
    })).toString('base64url')}.signature`;
    const result = await executeSpawnSessionRequest({ ...launch, credentials: { token, encryption: null },
      options: { ...launch.options, profileId: 'private-preset' } });
    expect(result).toMatchObject({ type: 'error', errorDetail: { kind: 'launch_error', code: 'credential_scope_denied' } });
    expect(effects).toEqual([]);
  });

  it.each([
    { code: 'session-managed-target-busy', kind: 'session_creation_managed_target_busy' },
    { code: 'session-content-root-upgrade-pending', kind: 'launch_error' },
  ] as const)('preserves $code at Session birth before any target preparation or runner launch', async ({ code, kind }) => {
    const effects: string[] = [];
    const previousGet = vi.mocked(axios.get).getMockImplementation()!;
    vi.mocked(axios.get).mockImplementation((url, config) => new URL(String(url)).pathname === '/v1/account/profile'
      ? Promise.resolve(homeResponse({ id: 'df38-owner' })) : previousGet(url, config));
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
      if (path === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
        encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' },
      } }));
      if (path === '/v1/account/profile') return Response.json({ id: 'df38-owner' });
      throw new Error(`Unexpected busy target Home fetch ${path}`);
    });
    const previousPost = vi.mocked(axios.post).getMockImplementation()!;
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      if (new URL(String(url)).pathname === '/v1/sessions') {
        effects.push('birth');
        throw Object.assign(new Error('Incumbent Session owns this guest'), { isAxiosError: true,
          response: { status: 409, data: { error: code } } });
      }
      return previousPost(url, body, config);
    });
    const launch = params('alpha', async () => { effects.push('runner'); return false; });
    launch.openManagedSessionTarget = async () => { effects.push('guest'); throw new Error('Guest must not open before birth'); };
    const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'local-sandbox', creationKey: 'busy' });
    const correspondence = SessionCreationCorrespondenceV1Schema.parse({ v: 1, sessionCreationTag, recipe: {
      execution: { machineId: 'df38-machine', directory: { kind: 'path', path: storage.home } },
      organization: { folderId: null, tagIds: [] }, agentTarget: launch.options.agentTarget,
      modelSelection: null, profileId: null, requestedPermissionMode: null, agentModeId: null,
      configuration: null, connectedServices: null, capabilitySelection: null, transcriptStorage: 'persisted', terminal: null,
      agentSessionStartupInstructionsMarkerV1: null, checkout: null,
      managedCreation: { homeId: 'srv_df38_owner', managedId: 'busy-local', controller: { machineId: 'df38-machine', installationId: 'local-installation' } },
    } });
    const result = await executeSpawnSessionRequest({ ...launch, options: { ...launch.options,
      sessionCreationTag, sessionCreationCorrespondence: correspondence,
      managedTargetPlacement: { managedId: 'busy-local', workspaceRoot: '/workspace' } } });
    expect(result, JSON.stringify({ result, effects })).toMatchObject({ type: 'error',
      errorCode: 'SPAWN_VALIDATION_FAILED', errorDetail: { kind, code } });
    if (result.type !== 'error') throw new Error('Home refused Session creation');
    expect(projectSessionSpawnFailure(result)).toMatchObject({ type: 'error', retryable: true, launchError: { code } });
    expect(effects).toEqual(['birth']);
  });
  it.each(['failure', 'transport-disconnect', 'person-cancel', 'permanent-refusal'] as const)(
    'uses the admitted bootstrap requester and retains retryable target births until Cancel and archives permanent refusals (%s)', async outcome => {
    const attribution = { serverId: 'df38-home', accountId: 'df38-owner', machineId: 'df38-machine', installationId: 'requester-installation' };
    const sessionId = 'clocalcustody0000000000001';
    const managedTarget = outcome === 'permanent-refusal'
      ? await prepareFailedSpawnManagedTarget(attribution.accountId, sessionId)
      : undefined;
    const targetEffects: string[] = [];
    const mutations: SessionTurnMutationV1[] = [];
    const placementRefusal = { code: 'credential_scope_denied', phase: 'authentication',
      failureReason: 'permission_denied', providerErrorCode: 'credential_unavailable', retryable: false } as const;
    let row: V2SessionByIdResponse['session'] | undefined;
    if (outcome === 'person-cancel') installFixtureSessionMetadataWrites(sessionId, () => row, next => { row = next; });
    const previousPost = vi.mocked(axios.post).getMockImplementation()!;
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/sessions') {
        targetEffects.push('birth');
        row = createFixturePlainSession(body, sessionId);
        await managedTarget?.bindSession();
        return fixturePlainSessionBirthResponse(row, config);
      }
      // Binding the requester's Session custody grants this Machine control of the new Session.
      if (path === `/v1/access-keys/${sessionId}/${attribution.machineId}`) return homeResponse({ accessKey: 'placed-machine-control' });
      if (path === `/v1/sessions/${sessionId}/turns/mutations`) {
        const mutation = SessionTurnMutationV1Schema.parse(body);
        mutations.push(mutation);
        return homeResponse({ ok: true, receipt: { v: mutation.v, sessionId, mutationId: mutation.mutationId,
          action: mutation.action, ...('turnId' in mutation ? { turnId: mutation.turnId } : {}),
          observedAt: mutation.observedAt, appliedAt: mutation.observedAt, decision: 'applied' } });
      }
      if (path === `/v2/sessions/${sessionId}/archive` && row) {
        const archivedAt = managedTarget ? await managedTarget.archive(path, body) : 123;
        row = { ...row, archivedAt };
        return homeResponse({ success: true, archivedAt });
      }
      return previousPost(url, body, config);
    });
    const previousRead = vi.mocked(axios.get).getMockImplementation()!;
    vi.mocked(axios.get).mockImplementation(async (url, config) => {
      const path = new URL(String(url)).pathname;
      if (path === `/v2/sessions/${sessionId}` && row) return homeResponse({ session: row });
      if (path === '/v1/account/profile') return homeResponse({ id: attribution.accountId });
      if (path === '/v1/account/encryption/currentness') return homeResponse({ mode: 'plain', version: 1,
        updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null });
      if (path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: {} }, version: 0 });
      return previousRead(url, config);
    });
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
      if (path === '/v1/account/profile') return Response.json({ id: attribution.accountId });
      if (path === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
        encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' },
      } }));
      throw new Error(`Unexpected requester fixture fetch ${path}`);
    });
    let requester: RequesterSessionRuntimeContext | null = null;
    try {
      const credentials = { ...storage.credentials, token: `fixture.${Buffer.from(JSON.stringify({ sub: attribution.accountId })).toString('base64url')}.signature` };
      const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials, attribution,
        homeServerIdentityId: 'srv_df38_owner', boundary: { serverId: 'df38-home', serverHttpBaseUrl: configuration.serverUrl, happyHomeDir: storage.home },
        verifyMachineAdmissionCurrent: async () => true });
      if (!prepared) throw new Error('Requester bootstrap preparation failed');
      // The daemon binds runtime Machine admission before a Session custody can bind; this fixture's Machine admission stays current.
      prepared.admitted.bindRuntimeMachineAdmissionCurrentness(async () => true);
      requester = await createRequesterSessionRuntimeContext({ providerAccountUsageStore: createProviderAccountUsageStore(), bootstrap: prepared.admitted,
        activeServerDir: configuration.activeServerDir, connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
        resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', coordinatorInput: {
          machineId: 'df38-machine', machineIdProvider: () => 'df38-machine', runtimeId: 'requester-identity-test', happyHomeDir: storage.home,
          logger: { debug() {}, info() {}, warn() {} }, processEnv: { NODE_ENV: 'test',
            HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
          trackedSessionsByKey: new Map(), connectedServiceRuntimeRegistry: new ConnectedServiceRuntimeRegistry(),
        } });
      if (!requester) throw new Error('Requester runtime preparation failed');
      const launch = params('alpha', async () => { throw new Error('Target refusal must prevent runner launch'); });
      // A requester Session binds its custody to the creation correspondence the Home row carries.
      const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'local-sandbox', creationKey: `placed-${outcome}` });
      const correspondence = SessionCreationCorrespondenceV1Schema.parse({ v: 1, sessionCreationTag, recipe: {
        execution: { machineId: 'df38-machine', directory: { kind: 'path', path: storage.home } },
        organization: { folderId: null, tagIds: [] }, agentTarget: launch.options.agentTarget,
        modelSelection: null, profileId: null, requestedPermissionMode: null, agentModeId: null,
        configuration: null, connectedServices: null, capabilitySelection: null, transcriptStorage: 'persisted', terminal: null,
        agentSessionStartupInstructionsMarkerV1: null, checkout: null,
        managedCreation: { homeId: 'srv_df38_owner', managedId: managedTarget?.id ?? 'unavailable-target',
          controller: { machineId: 'df38-machine', installationId: 'requester-installation' } },
      } });
      const isolated: unknown[] = [];
      const placed: string[] = [];
      const placedBirths: unknown[] = [];
      const operations = createHostActionOperationRuntime({ machineId: attribution.machineId,
        resolveAccountId: async () => attribution.accountId, generateOperationId: () => 'placed-target-operation',
        supportsCoreCancellation: () => true });
      launch.prepareAgentIsolationMember = async input => { isolated.push(input.requesterWorkAttributionV1); return undefined; };
      launch.openManagedSessionTarget = async input => {
        targetEffects.push('guest'); placed.push(input.requesterAccountId);
        placedBirths.push(input);
        if (outcome === 'person-cancel') expect(operations.runner.cancel({ accountId: attribution.accountId,
          machineId: attribution.machineId }, 'placed-target-operation')).toEqual({ kind: 'requested' });
        if (outcome === 'permanent-refusal') {
          throw Object.assign(new Error('credential_scope_denied'), { code: placementRefusal.code, failureCause: placementRefusal });
        }
        throw Object.assign(new Error('unavailable'), { code: 'managed_target_unavailable',
          ...(outcome === 'transport-disconnect' ? { name: 'AbortError' } : {}) });
      };
      let result: Awaited<ReturnType<typeof executeSpawnSessionRequest>> | undefined;
      await operations.observeExecution({ actionId: 'session.spawn_new', input: createPreparedSessionStart('placed-target-request'), actionRequestId: 'placed-target-request',
        execute: async operation => {
          result = await executeSpawnSessionRequest({ ...launch, requesterSessionRuntimeContext: requester,
            options: { ...launch.options, requesterSessionBootstrap: prepared.admitted, projectSetupOperation: operation,
              spawnNonce: 'target-holder-nonce', sessionCreationTag, sessionCreationCorrespondence: correspondence,
              requesterWorkAttributionV1: { ...attribution, accountId: 'different-inherited-account' },
              managedTargetPlacement: { managedId: managedTarget?.id ?? 'unavailable-target', workspaceRoot: '/workspace' } } });
          return { ok: true, result: {} };
        } });
      const code = outcome === 'permanent-refusal' ? 'credential_scope_denied' : 'managed_target_unavailable';
      expect(result).toMatchObject(outcome === 'person-cancel' ? { type: 'error', errorCode: 'cancelled' } : { type: 'error', errorDetail: { code } });
      expect(isolated).toEqual([prepared.admitted.attribution]);
      expect(placed).toEqual([prepared.admitted.attribution.accountId]);
      expect(placedBirths).toEqual([expect.objectContaining({ sessionId: 'target-holder-nonce', committedSessionId: sessionId })]);
      expect(targetEffects).toEqual(['birth', 'guest']);
      // Somebody stopping the start is not an error of the Agent.
      expect(mutations.map(mutation => mutation.action)).toEqual(outcome === 'person-cancel' ? [] : ['begin', 'fail']);
      if (outcome === 'person-cancel') {
        expect(row?.ownerMetadata).toMatchObject({ t: 'plain', v: { runtime: { lifecycleState: 'stopped' } } });
      }
      if (outcome === 'permanent-refusal') {
        expect.soft(mutations[1]).toMatchObject({ issue: { failureCause: placementRefusal } });
      }
      expect.soft(row?.archivedAt).toEqual(outcome === 'permanent-refusal' ? expect.any(Number)
        : outcome === 'person-cancel' ? 123 : null);
      if (managedTarget) {
        await expect.soft(managedTarget.readSession()).resolves.toMatchObject({ archivedAt: expect.any(Date) });
        await expect.soft(managedTarget.prepareRetentionDelete()).resolves.toEqual({ intent: 'delete' });
      }
      if (result?.type !== 'error') throw new Error('Expected committed launch failure');
      const action = settleActionOutput('session.spawn_new', completeSpawnActionResult(projectSessionSpawnFailure(result)));
      expect.soft(action).toMatchObject(outcome === 'person-cancel' ? { ok: false, errorCode: 'cancelled', details: { sessionId, retryable: true } }
        : { ok: false, errorCode: 'spawn_failed', details: {
        sessionId, retryable: outcome !== 'permanent-refusal', launchError: { code,
          ...(outcome === 'permanent-refusal' ? { failureCause: placementRefusal } : {}) },
      } });
    } finally {
      if (requester) await releaseUnretainedRequesterSessionRuntimeContext(requester, []);
    }
  }, 120_000);

  it.skipIf(process.platform !== 'linux')('keeps a native Session folder refusal when the native operation cleanup also fails', async () => {
    const home = join(storage.home, 'member-refusal');
    await mkdir(home);
    const blocked = join(home, 'not-a-folder');
    await writeFile(blocked, 'a file where the Session folder should be');
    const current = userInfo();
    const identity = { ...deriveAgentIsolationMemberIdentity({ homeServerIdentityId: 'home', requester: {
      serverId: 'server', accountId: 'member', machineId: 'df38-machine', installationId: 'installation',
    } }), home, username: current.username, agentUid: current.uid, agentGid: current.gid };
    const snapshot = { enabled: true, memberProvisioning: 'linuxUsersV1' as const,
      status: { kind: 'effective' as const, platform: 'linux' as const }, workspaceRoots: [home] };
    const launch = params('alpha', async () => { throw new Error('A refused Session folder must not reach the runner'); });
    launch.options = { ...launch.options, directory: blocked };
    launch.prepareAgentIsolationMember = async () => ({ kind: 'member', identity, snapshot,
      requesterIdentity: { serverId: 'server', accountId: 'member', machineId: 'df38-machine', installationId: 'installation' } });
    launch.agentIsolation = { managedHappierBinaryPath: '/opt/happier/cli/current/happier', read: () => snapshot };
    // The native process boundary: real folder preparation, then a retire step that fails.
    launch.prepareNativeFilesystemEffect = async () => ({
      request: command => executeNativeSessionDirectoryPreparation(NativeSessionDirectoryCommandSchema.parse(command)),
      async dispose() {
        throw new PluginError({ code: 'requester_material_cleanup_failed', message: 'Requester material cleanup failed' });
      },
    });
    const warn = vi.spyOn(logger, 'warnLocalFile');
    const result = await executeSpawnSessionRequest(launch);
    // The person sees the real cause; the cleanup failure is reported beside it.
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorCode: 'DIRECTORY_CREATE_FAILED' });
    expect(warn.mock.calls.filter(([, detail]) => JSON.stringify(detail)?.includes('requester_material_cleanup_failed'))).toHaveLength(1);
  });

  it.skipIf(process.platform !== 'linux').each(['retired', 'retire-failed'] as const)(
    'launches member-installed Claude with the committed Home Session (native folder operation %s)', async retirement => {
    const home = join(storage.home, 'member');
    await mkdir(home);
    const spec = { ...getAgentCliRuntimeSpec('claude')!, manualInstallRecipes: { linux: [{ cmd: '/bin/sh', args: ['-c',
      'mkdir -p "$HOME/.local/bin"; printf "#!/bin/sh\\necho 2.1.322\\n" > "$HOME/.local/bin/claude"; chmod 755 "$HOME/.local/bin/claude"'] }] } };
    const input = new PassThrough(); const output = new PassThrough();
    let records = '';
    output.on('data', chunk => { records += String(chunk); if (records.includes('"t":"outcome"')) input.end(); });
    input.write(JSON.stringify({ kind: 'install', request: { agentId: 'claude', intent: 'install', consent: { vendorRecipe: true } },
      accountId: 'member', registry: { agents: [{ id: 'claude', runtimeSpec: spec }] }, targetInUse: false, runtimeManagedDependencyId: null }) + '\n');
    try {
      await runMemberAgentInstallEffect(input, output, new AbortController().signal, buildMemberAgentInstallEnvironment(home));
      expect(records).toContain('"kind":"succeeded"');
      expect(resolveMemberAgentInstallCli({ runtimeSpec: spec }, buildMemberAgentInstallEnvironment(home)))
        .toMatchObject({ resolvedPath: join(home, '.local/bin/claude') });
      const current = userInfo();
      const identity = { ...deriveAgentIsolationMemberIdentity({ homeServerIdentityId: 'home', requester: {
        serverId: 'server', accountId: 'member', machineId: 'df38-machine', installationId: 'installation',
      } }), home, username: current.username, agentUid: current.uid, agentGid: current.gid };
      const snapshot = { enabled: true, memberProvisioning: 'linuxUsersV1' as const,
        status: { kind: 'effective' as const, platform: 'linux' as const }, workspaceRoots: [home] };
      // The controller starts in its own cwd and carries the admitted folder to the Session.
      // Observe that handoff at the process boundary, after the Home commit.
      memberRunAs.sessionLaunches = [];
      const launch = params('alpha', async () => true);
      const directory = join(home, 'new-session-folder');
      launch.options = { directory, backendTarget: { kind: 'backend', backendId: 'claude', sourceKind: 'built_in' },
        connectedServices: { v: 2, bindingsByServiceId: {} } };
      launch.processEnv = { HOME: storage.home, PATH: '' };
      // Map only the native process boundary; directory preparation stays real.
      launch.prepareAgentIsolationMember = async () => ({ kind: 'member', identity, snapshot,
        requesterIdentity: { serverId: 'server', accountId: 'member', machineId: 'df38-machine', installationId: 'installation' } });
      // The daemon's Machine-level context, as startDaemon builds it: member placement, installed CLI, no member yet.
      launch.agentIsolation = { managedHappierBinaryPath: '/opt/happier/cli/current/happier', read: () => snapshot };
      memberRunAs.resolvedPath = join(home, '.local/bin/claude');
      launch.prepareNativeFilesystemEffect = async () => ({
        request: command => executeNativeSessionDirectoryPreparation(NativeSessionDirectoryCommandSchema.parse(command)),
        async dispose() {
          if (retirement === 'retire-failed') throw Object.assign(new Error('Requester material cleanup failed', {
            cause: new Error('private-cleanup-cause') }), { code: 'requester_material_cleanup_failed' });
        },
      });
      let committedSessions = 0;
      vi.stubGlobal('fetch', async (input: string | URL | Request) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
        if (path === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
          encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' },
        } }));
        if (path === '/v1/account/profile') return Response.json({ id: 'df38-owner' });
        throw new Error(`Unexpected member launch Home fetch ${path}`);
      });
      const writes = vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
        const path = new URL(String(url)).pathname;
        const availability = readBundledPluginAvailabilityHttpFixture(path, body);
        if (availability) return homeResponse(availability);
        if (path === '/v2/sessions/lookup-by-tags') return homeResponse({ sessions: [] });
        if (path === '/v1/sessions') {
          expect(memberRunAs.sessionLaunches).toEqual([]);
          committedSessions++;
          return fixturePlainSessionBirthResponse(createFixturePlainSession(body, 'cmemberclaude00000000001'), config);
        }
        throw new Error(`Unexpected member launch Home POST ${path}`);
      });
      try {
        const warn = vi.spyOn(logger, 'warnLocalFile');
        const result = await executeSpawnSessionRequest(launch);
        expect({ launches: memberRunAs.sessionLaunches, committedSessions }, JSON.stringify(result))
          .toEqual({ launches: [directory], committedSessions: 1 });
        expect((await lstat(directory)).isDirectory()).toBe(true);
        const warnings = inspect(warn.mock.calls, { depth: null });
        expect(warnings.split("'requester_material_cleanup_failed'")).toHaveLength(retirement === 'retire-failed' ? 2 : 1);
        expect(warnings).not.toContain('private-cleanup-cause');
      } finally { writes.mockRestore(); }
    } finally { memberRunAs.resolvedPath = ''; memberRunAs.sessionLaunches = null; input.destroy(); output.destroy(); }
  });

  it.each(['quota', 'target', 'attach'] as const)('settles a committed Home Voice carrier after a pre-runner refusal (%s)', async refusal => {
    const sessionId = 'cvoiceretrydir111200000001';
    const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
    const accountId = '92fe29be-575b-4551-8e90-edaacc3ec7a4';
    const now = Date.now();
    const group = QualifiedConnectedAccountGroupV4Schema.parse({ v: 1, ref: { service, groupId: 'codex-pool' },
      incarnation: 'voice-retry-pool', displayName: 'Codex pool', policy: { autoSwitch: true, strategy: 'priority' },
      activeConnectedAccountId: accountId, generation: 1, runtimeStateRevision: 0, state: {}, createdAt: now, updatedAt: now,
      members: [{ v: 1, connectedAccountId: accountId, priority: 0, enabled: true, state: {}, createdAt: now, updatedAt: now }] });
    const accounts = QualifiedConnectedAccountListResponseV4Schema.parse({ service, accounts: [{ ref: { service, accountId },
      status: 'connected', authenticationModeId: 'oauth', configurationReady: false, configurationRevision: null,
      revisionSemantics: 'revisioned', credentialRevision: 'csr_abcdefghijklmnopqrstuv', scopes: [], providerIdentity: { accountId: 'voice-work' } }] });
    const usage = createProviderAccountUsageStore();
    const recordKey = { providerId: 'openai-codex', accountSubjectId: 'voice-work', subjectKind: 'account', quotaScope: 'account' } as const;
    usage.recordSnapshot(ProviderAccountUsageSnapshotV1Schema.parse({ v: 1, recordKey,
      recordId: buildProviderAccountUsageRecordId(recordKey), providerId: recordKey.providerId,
      accountSubject: { kind: 'providerSubject', id: 'voice-work' }, observedAtMs: now, fetchedAtMs: now,
      staleAfterMs: 60_000, source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data',
      meters: [{ meterId: 'weekly', label: 'Weekly', remainingPct: 0, utilizationPct: 100, used: 100, limit: 100,
        unit: 'unknown', resetsAt: now + 60_000, status: 'ok', details: {} }] }), {
      sources: [{ serviceId: buildQualifiedPluginContributionKey(service), profileId: accountId,
        bindingKind: 'group_member', groupId: group.ref.groupId, groupGeneration: group.generation }],
    });
    const executable = await writeExecutableShim({ dir: storage.home, fileName: 'codex', contents: `#!${process.execPath}\nprocess.exit(0)\n` });
    const env = createEnvKeyScope(['HAPPIER_CODEX_PATH']);
    env.patch({ HAPPIER_CODEX_PATH: executable });
    let row: V2SessionByIdResponse['session'] | undefined;
    installFixtureSessionMetadataWrites(sessionId, () => row, session => { row = session; });
    const mutations: SessionTurnMutationV1[] = [];
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
      if (path === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
        encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' },
      } }));
      if (path === '/v1/account/profile') return Response.json({ id: 'df38-owner' });
      throw new Error(`Unexpected Voice retry Home fetch ${path}`);
    });
    const originalGet = vi.mocked(axios.get).getMockImplementation();
    const reads = vi.spyOn(axios, 'get').mockImplementation(async (url, options) => {
      const path = new URL(String(url)).pathname;
      if (path === `/v2/sessions/${sessionId}` && row) {
        if (refusal === 'attach') throw new axios.AxiosError('Home unavailable', 'ERR_BAD_RESPONSE', undefined, undefined,
          { ...homeResponse({ error: 'unavailable' }), status: 503 });
        return homeResponse({ session: row });
      }
      if (path === '/v4/connect/qualified/group') return homeResponse({ group });
      if (path === '/v4/connect/qualified/accounts') return homeResponse(accounts);
      if (originalGet) return await originalGet(url, options);
      throw new Error(`Unexpected Voice retry Home GET ${path}`);
    });
    // Home HTTP is the persistence boundary. Keep the real creation, attach,
    // allocation, quota selector, failure cleanup and Resume composition.
    const writes = vi.spyOn(axios, 'post').mockImplementation(async (url, body: unknown, config) => {
      const path = new URL(String(url)).pathname;
      const availability = readBundledPluginAvailabilityHttpFixture(path, body);
      if (availability) return homeResponse(availability);
      if (path === '/v2/sessions/lookup-by-tags') return homeResponse({ sessions: [] });
      if (path === '/v1/sessions') {
        row = createFixturePlainSession(body, sessionId);
        return fixturePlainSessionBirthResponse(row, config);
      }
      if (path === `/v1/sessions/${sessionId}/turns/mutations`) {
        const mutation = SessionTurnMutationV1Schema.parse(body);
        mutations.push(mutation);
        return homeResponse({ ok: true, receipt: { v: mutation.v, sessionId, mutationId: mutation.mutationId,
          action: mutation.action, ...('turnId' in mutation ? { turnId: mutation.turnId } : {}),
          observedAt: mutation.observedAt, appliedAt: mutation.observedAt, decision: 'applied' } });
      }
      if (path === `/v2/sessions/${sessionId}/archive` && row) {
        row = { ...row, archivedAt: 123 };
        return homeResponse({ success: true, archivedAt: row.archivedAt });
      }
      throw new Error(`Unexpected Voice retry Home POST ${path}`);
    });
    try {
      const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'voice-home', creationKey: 'retry-dir-1112' });
      const agentTarget = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: { pluginId: service.pluginId, localId: 'codex' } });
      const connectedServices = { v: 2 as const, bindingsByServiceId: {
        [buildQualifiedPluginContributionKey(service)]: { source: 'connected' as const, selection: 'group' as const, groupId: group.ref.groupId },
      } };
      const correspondence = SessionCreationCorrespondenceV1Schema.parse({ v: 1, sessionCreationTag,
        recipe: { execution: { machineId: 'df38-machine', directory: { kind: 'managed' } },
          organization: { folderId: null, tagIds: [] }, agentTarget, connectedServices,
          modelSelection: null, profileId: null, requestedPermissionMode: null, agentModeId: null,
          configuration: null, capabilitySelection: null, transcriptStorage: 'persisted',
          terminal: null, agentSessionStartupInstructionsMarkerV1: null, checkout: null } });
      const directories = createManagedSessionDirectories();
      const allocation = directories.prepareForCreation({ sessionCreationTag });
      const input = params('alpha', async () => { throw new Error('Exhausted pool must refuse before runner launch'); });
      const createCoordinator: NonNullable<ExecuteSpawnSessionRequestParams['createConnectedServiceLaunchAuthGroupCoordinator']> = async ({ applyGeneration }) =>
        createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({ token: storage.credentials.token,
          accountUsageStore: usage, nowMs: () => Date.now(), applyGeneration });
      const launch = { ...input, processEnv: { ...process.env }, providerAccountUsageStore: usage,
        createConnectedServiceLaunchAuthGroupCoordinator: createCoordinator };
      const quotaRefusal = { type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED', errorMessage: 'no_eligible_member',
        errorDetail: { kind: 'launch_error', code: 'usage_limit', connectedAccountPool: {
          excluded: [expect.objectContaining({ profileId: accountId, reason: 'quota_exhausted' })],
        } } };
      const result = await executeSpawnSessionRequest({ ...launch, options: { ...input.options, agentTarget,
        directory: allocation.directory, directoryKind: 'managed', sessionCreationTag, sessionCreationCorrespondence: correspondence,
        connectedServices, creationAuthorization: { token: 'voice-home-create-admission' },
        ...(refusal === 'target' ? { managedTargetPlacement: { managedId: 'unavailable-target', workspaceRoot: '/workspace' } } : {}),
      } });
      if (refusal === 'target') {
        expect(row).toMatchObject({ archivedAt: null });
        expect(result).toMatchObject({ type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED',
          errorDetail: { kind: 'launch_error', code: 'managed_target_unavailable' } });
        expect(mutations.filter(mutation => mutation.action === 'fail')).toEqual([expect.objectContaining({ issue: expect.objectContaining({ status: 'failed' }) })]);
        expect((await directories.listRecords()).find(record => record.allocationId === allocation.allocationId)).toMatchObject({ sessionId });
        return;
      }
      if (refusal === 'attach') {
        expect(result).toMatchObject({ type: 'error' });
        expect(row).toMatchObject({ archivedAt: 123 });
        expect((await directories.listRecords()).find(record => record.allocationId === allocation.allocationId)).toMatchObject({ sessionId });
        expect((await lstat(allocation.directory)).isDirectory()).toBe(true);
        expect(mutations.filter(mutation => mutation.action === 'fail')).toEqual([expect.objectContaining({ issue: expect.objectContaining({ status: 'failed' }) })]);
        return;
      }
      expect(result).toMatchObject(quotaRefusal);
      expect(mutations.filter(mutation => mutation.action === 'fail')).toEqual([expect.objectContaining({ issue: expect.objectContaining({ status: 'failed' }) })]);
      if (!row) throw new Error('Quota failure must happen after Home commits the carrier');
      expect((await directories.listRecords()).find(record => record.allocationId === allocation.allocationId))
        .toMatchObject({ sessionId });
      expect((await lstat(allocation.directory)).isDirectory()).toBe(true);
      const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row.ownerMetadata);
      if (owner.t !== 'plain') throw new Error('Expected plain fixture carrier');
      const metadata = projectSessionOwnerCompatibilityViewV1({
        sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(JSON.parse(row.metadata!)), ownerMetadata: owner.v,
      });
      const retry = buildInactiveSessionResumeSpawnOptions({ sessionId, rawSession: row, metadata });
      if (!retry) throw new Error('Committed carrier must be eligible for ordinary Resume');
      expect(retry.existingSessionId).toBe(sessionId);
      expect(retry.directory).toBe(allocation.directory);
      // Before the fix rollback removed the unbound allocation here, so this
      // real reattach returned SESSION_DIRECTORY_MISSING instead of quota.
      expect(await executeSpawnSessionRequest({ ...launch, options: { ...retry,
        beforeSessionRunnerLaunch: input.options.beforeSessionRunnerLaunch } })).toMatchObject(quotaRefusal);
      expect(await directories.resolveForSession({ sessionId, path: allocation.directory, sessionCreationTag }))
        .toMatchObject({ ok: true, directory: allocation.directory });
    } finally {
      env.restore(); reads.mockRestore(); writes.mockRestore();
    }
  });

  it('seeds an already committed managed replay-fork before entering its runner launch', async () => {
    const directories = createManagedSessionDirectories();
    const source = await directories.materializeForFreshSpawn({ sessionCreationTag: 'replay-source' });
    await directories.bind({ allocationId: source.allocationId, sessionId: 'replay-source' });
    await writeFile(join(source.directory, 'retained.txt'), 'fork workspace contents');
    const sessionId = 'creplayseed000000000000001';
    const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'session.fork:replay-source', creationKey: 'seeded-child' });
    const target = directories.prepareForCreation({ sessionCreationTag });
    let reachedRunnerLaunch = false;
    const prepared = params('alpha', async () => {
      expect(await readFile(join(target.directory, 'retained.txt'), 'utf8')).toBe('fork workspace contents');
      reachedRunnerLaunch = true;
      // The process boundary refuses launch; committed birth and seeded files
      // must survive this ordinary pre-launch refusal.
      return false;
    });
    const correspondence = SessionCreationCorrespondenceV1Schema.parse({ v: 1, sessionCreationTag,
      recipe: { execution: { machineId: 'df38-machine', directory: { kind: 'managed' } },
        organization: { folderId: null, tagIds: [] }, agentTarget: prepared.options.agentTarget,
        modelSelection: null, profileId: null, requestedPermissionMode: null, agentModeId: null,
        configuration: null, connectedServices: null, capabilitySelection: null, transcriptStorage: null,
        terminal: null, agentSessionStartupInstructionsMarkerV1: null, checkout: null },
    });
    const fields = buildSessionMetadataEnvelopeFields({ writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }), credentials: storage.credentials, accountEncryptionMode: 'plain',
      storedContentMode: 'plain', agentState: null, metadata: { path: target.directory, machineId: 'df38-machine',
        sessionDirectoryV1: { v: 1, kind: 'managed' }, sessionCreationCorrespondenceV1: correspondence } });
    const row = V2SessionByIdResponseSchema.parse({ session: { ...createSessionNotificationContextFixture(sessionId),
      encryptionMode: 'plain', metadataLayoutVersion: 1, machineId: 'df38-machine', share: null,
      metadata: fields.sharedMetadata.ciphertext, ownerMetadata: fields.ownerMetadata, agentState: fields.agentState } }).session;
    const originalGet = vi.mocked(axios.get).getMockImplementation();
    const reads = vi.spyOn(axios, 'get').mockImplementation(async (url, options) => {
      if (new URL(String(url)).pathname === `/v2/sessions/${sessionId}`) return homeResponse({ session: row });
      if (originalGet) return await originalGet(url, options);
      throw new Error('Missing replay-fork Home read boundary');
    });
    try {
      const result = await executeSpawnSessionRequest({ ...prepared, options: { ...prepared.options,
        directory: target.directory, directoryKind: 'managed', existingSessionId: sessionId,
        sessionCreationTag, freshSessionCreation: true,
        managedDirectorySeed: { sourceSessionId: 'replay-source', sourceSessionCreationTag: 'replay-source', sourcePath: source.directory },
      } });
      expect(await directories.listRecords()).toEqual(expect.arrayContaining([
        expect.objectContaining({ allocationId: target.allocationId, sessionId, sessionCreationTag }),
      ]));
      expect(reachedRunnerLaunch, result.type === 'error' ? result.errorMessage : result.type).toBe(true);
      expect(result).toMatchObject({ type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' });
      expect(await readFile(join(target.directory, 'retained.txt'), 'utf8')).toBe('fork workspace contents');
      expect(await readFile(join(source.directory, 'retained.txt'), 'utf8')).toBe('fork workspace contents');
    } finally { reads.mockRestore(); }
  });

  it.each([{ created: true, uncertain: false }, { created: false, uncertain: false }, { created: true, uncertain: true },
    { created: true, uncertain: false, signedOut: 'Crew member' as const }, { created: true, uncertain: false, signedOut: 'own start' as const },
    { created: true, uncertain: false, runner: 'exits' as const }, { created: false, uncertain: false, runner: 'exits' as const },
    { created: true, uncertain: false, runner: 'reports, then exits' as const }, { created: true, uncertain: false, runner: 'stays silent' as const },
  ])('retires only its newly created Session that no runner ever served (created: $created, uncertain: $uncertain, signed out: $signedOut, runner: $runner)', async ({ created, uncertain, signedOut, runner }) => {
    const settles = created && !uncertain && (!runner || runner === 'exits');
    const sourceRoot = join(storage.home, 'source-bundle');
    const sourceEntrypoint = join(sourceRoot, 'apps/cli/src/index.mjs');
    const markerPath = join(storage.home, 'installed-dependencies');
    await mkdir(join(sourceRoot, 'apps/cli/src'), { recursive: true });
    await writeFile(sourceEntrypoint, runner === 'exits' ? 'process.exit(1);' : runner ? 'setInterval(() => {}, 1_000);'
      : uncertain || signedOut ? '// Valid source entrypoint fixture.' : 'import "./removed-dependency.mjs";');
    await writeFile(markerPath, JSON.stringify({ identity: 'after-refresh' }));
    await writeFile(join(sourceRoot, 'source-bundle.json'), JSON.stringify({
      identity: 'refused-spawn-source-fixture', entrypoint: sourceEntrypoint,
      dependencyPublication: { identity: uncertain || signedOut || runner ? 'after-refresh' : 'before-refresh', generation: null, writerActive: false,
        markerPath, generationPath: join(storage.home, 'dependency-generation') },
    }));
    const sourceEnv = {
      HAPPIER_CLI_SUBPROCESS_ENTRYPOINT: sourceEntrypoint,
      HAPPIER_STACK_CLI_ROOT_DIR: join(sourceRoot, 'apps/cli'),
      HAPPIER_CLI_ROOT_DIR: join(sourceRoot, 'apps/cli'),
      HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED: '0',
      HAPPIER_CLI_SUBPROCESS_DIST_ENTRYPOINT: undefined,
      HAPPIER_CLI_SUBPROCESS_DAEMON_DIST_CLOSURE_FINGERPRINT: undefined,
      HAPPIER_MANAGED_NODE_BIN: process.execPath,
      ...(runner === 'stays silent' ? { HAPPIER_DAEMON_SESSION_WEBHOOK_TIMEOUT_MS: '1000' } : {}),
    };
    const env = createEnvKeyScope(Object.keys(sourceEnv));
    const sessionId = 'crefusedsource000000000001';
    let row: V2SessionByIdResponse['session'] | undefined;
    let committedStartingAt: number | undefined;
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
      if (path === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
        encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' },
      } }));
      if (path === '/v1/account/profile') return Response.json({ id: 'df38-owner' });
      throw new Error(`Unexpected refused-spawn Home fetch ${path}`);
    });
    const mutations: SessionTurnMutationV1[] = [];
    const originalSocket = storage.io.getMockImplementation();
    storage.io.mockReturnValue(createApiSessionSocketStub({ connected: true }));
    const originalGet = vi.mocked(axios.get).getMockImplementation();
    const reads = vi.spyOn(axios, 'get').mockImplementation(async (url, options) => {
      if (new URL(String(url)).pathname === `/v2/sessions/${sessionId}` && row) return homeResponse({ session: row });
      if (originalGet) return await originalGet(url, options);
      throw new Error('Missing fixture Account read boundary');
    });
    const writes = vi.spyOn(axios, 'post').mockImplementation(async (url, body: unknown, config) => {
      const path = new URL(String(url)).pathname;
      const availability = readBundledPluginAvailabilityHttpFixture(path, body);
      if (availability) return homeResponse(availability);
      if (path === '/v2/sessions/lookup-by-tags') return homeResponse({ sessions: [] });
      if (path === '/v1/sessions') {
        row = createFixturePlainSession(body, sessionId);
        const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row.ownerMetadata);
        if (owner.t !== 'plain') throw new Error('Expected the Plain Account birth');
        // Seed the already committed Starting shape so this test isolates
        // settlement even on the pre-fix birth writer.
        committedStartingAt = created ? owner.v.runtime?.lifecycleStateSince ?? 45 : 45;
        row = { ...row, ownerMetadata: { ...owner, v: {
          ...owner.v, runtime: { ...owner.v.runtime, lifecycleState: 'starting', lifecycleStateSince: committedStartingAt },
        } } };
        return fixturePlainSessionBirthResponse(row, config, created);
      }
      if (path === `/v1/sessions/${sessionId}/turns/mutations`) {
        const mutation = SessionTurnMutationV1Schema.parse(body);
        mutations.push(mutation);
        return homeResponse({ ok: true, receipt: { v: mutation.v, sessionId, mutationId: mutation.mutationId,
          action: mutation.action, ...('turnId' in mutation ? { turnId: mutation.turnId } : {}),
          observedAt: mutation.observedAt, appliedAt: mutation.observedAt, decision: 'applied' } });
      }
      if (path === `/v2/sessions/${sessionId}/archive` && row) {
        row = { ...row, archivedAt: 123 };
        return homeResponse({ success: true, archivedAt: row.archivedAt });
      }
      throw new Error(`Unexpected refused-spawn Home POST ${path}`);
    });
    const metadataWrites = vi.spyOn(axios, 'patch').mockImplementation(async (url, body) => {
      if (!row || new URL(String(url)).pathname !== `/v2/sessions/${sessionId}`) throw new Error('Unexpected Home PATCH');
      const patch = SessionMetadataTuplePatchV1Schema.parse(body);
      if (patch.mode !== 'owner') throw new Error('Expected the Session owner metadata tuple');
      expect(patch.sharedMetadata.expectedVersion).toBe(row.metadataVersion);
      expect(patch.agentState.expectedVersion).toBe(row.agentStateVersion);
      row = V2SessionByIdResponseSchema.parse({ session: { ...row, metadataLayoutVersion: patch.metadataLayoutVersion,
        metadata: patch.sharedMetadata.ciphertext, metadataVersion: row.metadataVersion + 1,
        ownerMetadata: patch.ownerMetadata, agentState: patch.agentState.ciphertext,
        agentStateVersion: row.agentStateVersion + 1 } }).session;
      return homeResponse(SessionMetadataTuplePatchSuccessV1Schema.parse({ success: true, metadataLayoutVersion: 1,
        sharedMetadata: { version: row.metadataVersion }, agentState: { version: row.agentStateVersion } }));
    });
    try {
      env.patch(sourceEnv);
      if (uncertain) {
        storage.uncertainTmuxCommands = [];
        await writeExecutableShim({ dir: storage.home, fileName: 'claude', contents: '#!/bin/sh\necho 2.1.322\n' });
      }
      const input = params('alpha', async () => true);
      const onChildExited = createOnChildExited({
        trackedSessionsByKey: input.trackedSessionsByKey, spawnResourceCleanupByKey: input.spawnResourceCleanupByKey,
        sessionAttachCleanupByKey: input.sessionAttachCleanupByKey, getApiMachineForSessions: () => null,
      });
      const codex = signedOut ? await writeExecutableShim({ dir: storage.home, fileName: 'codex',
        contents: process.platform === 'win32' ? '@echo off\r\nexit /b 1\r\n' : '#!/bin/sh\nexit 1\n' }) : undefined;
      const pending = executeSpawnSessionRequest({ ...input, ...(runner ? { onChildExited,
        deviceLocalSecretStorage: await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile }) } : {}), processEnv: { ...process.env,
        ...(codex ? { OPENAI_API_KEY: '', CODEX_API_KEY: '', CODEX_HOME: storage.home, HAPPIER_CODEX_PATH: codex } : {}),
        ...(uncertain ? { PATH: `${storage.home}${delimiter}${process.env.PATH ?? ''}` } : {}) },
        options: { ...input.options, approvalProfileId: 'builtin:read-propose',
          ...(runner ? { spawnNonce: 'runner-never-reports', terminal: { mode: 'plain' as const } } : {}),
          ...(uncertain ? {
            agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
            connectedServices: { v: 2 as const, bindingsByServiceId: {} },
            environmentVariables: { PATH: `${storage.home}${delimiter}${process.env.PATH ?? ''}`, ANTHROPIC_API_KEY: 'fixture-native-launch-only' },
            terminal: { mode: 'tmux' as const, tmux: { sessionName: 'uncertain-fixture', isolated: true } },
          } : {}),
          ...(signedOut ? { agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } : {}),
          ...(signedOut === 'Crew member' ? { initialSessionRolesV1: { overrides: {}, sessionRoles: {}, notes: '',
            startedCrewRow: { rowId: 'writer', title: 'Writer', job: 'Write' } } } : {}) } });
      const tracked = runner && runner !== 'exits' ? await vi.waitFor(() => {
        const [record] = input.trackedSessionsByKey.values();
        expect(record, 'the start must track its runner').toBeDefined();
        return record!;
      }, { timeout: 15_000 }) : undefined;
      if (tracked && runner === 'reports, then exits') {
        // What the runner's own report leaves on its record.
        tracked.happySessionMetadataFromLocalWebhook = { path: storage.home, host: 'fixture', homeDir: storage.home,
          happyHomeDir: storage.home, happyLibDir: storage.home, happyToolsDir: storage.home };
        await tracked.acceptedSpawnMarkerGate;
        process.kill(tracked.pid, 'SIGKILL');
      }
      const result = await pending;
      if (tracked && runner === 'stays silent') await vi.waitFor(() => expect(() => process.kill(tracked.pid, 0)).toThrow());
      if (runner) {
        expect(result, JSON.stringify(result)).toMatchObject({ type: 'error',
          errorCode: runner === 'stays silent' ? 'SESSION_WEBHOOK_TIMEOUT' : 'CHILD_EXITED_BEFORE_WEBHOOK' });
        expect(mutations.map(mutation => mutation.action)).toEqual(settles ? ['begin', 'fail'] : []);
      } else if (uncertain) {
        expect(storage.uncertainTmuxCommands?.some(args => args.includes('new-window') || args.includes('new-session')), JSON.stringify(result)).toBe(true);
        expect(result).toMatchObject({ type: 'error', errorCode: 'SPAWN_FAILED' });
        expect(mutations).toEqual([]);
      } else if (signedOut) {
        expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorCode: 'agent_signed_out', agentId: 'codex' });
        // The issue names the Agent to sign in to, which is what the App's Sign in step opens.
        expect(mutations.map(mutation => mutation.action === 'fail' ? readSessionRuntimeIssueNativeAuthAgentId(mutation.issue) : mutation.action))
          .toEqual(['begin', 'codex']);
      } else {
        expect(result).toMatchObject({ type: 'error', errorCode: 'SPAWN_FAILED',
          errorDetail: { kind: 'launch_error', code: 'SOURCE_RUNTIME_RELOAD_REQUIRED' } });
      }
      expect(row, JSON.stringify(result)).toBeDefined();
      // A Crew member waits on its row until its Agent is signed in.
      expect(row?.archivedAt).toBe(settles && signedOut !== 'Crew member' ? 123 : null);
      if (runner !== 'stays silent') expect(input.trackedSessionsByKey.size).toBe(0);
      expect(input.spawnWebhookTimeoutByKey.size).toBe(0);
      const persisted = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row?.ownerMetadata);
      if (persisted.t !== 'plain') throw new Error('Expected persisted Plain Account owner metadata');
      if (!runner || settles) expect(persisted.v.runtime).toMatchObject(settles
        ? { lifecycleState: 'stopped', lifecycleStateSince: expect.any(Number) }
        : { lifecycleState: 'starting', lifecycleStateSince: committedStartingAt });
      if (settles) expect(persisted.v.runtime?.lifecycleStateSince).toBeGreaterThanOrEqual(committedStartingAt!);
    } finally {
      storage.uncertainTmuxCommands = null;
      env.restore(); reads.mockRestore(); writes.mockRestore(); metadataWrites.mockRestore();
      storage.io.mockReset();
      if (originalSocket) storage.io.mockImplementation(originalSocket);
    }
  });

  it('refuses an unavailable recovered checkout before entering the runner launch', async () => {
    let enteredRunner = false;
    const prepared = params('alpha', async () => { enteredRunner = true; return false; });
    const result = await executeSpawnSessionRequest({ ...prepared, options: { ...prepared.options,
      checkoutCreationDraft: { kind: 'git_worktree', displayName: 'missing-source', baseRef: null, branchMode: 'new' },
    } });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorCode: 'SPAWN_FAILED',
      errorDetail: { kind: 'launch_error', code: 'SPAWN_FAILED', message: 'checkout_unavailable' } });
    expect(enteredRunner).toBe(false);
  });

  it('realizes a recovered checkout draft and carries its nested directory to the Agent', async () => {
    installPlainLaunchHomeBoundary();
    const repository = join(storage.home, 'repository');
    const sourceDirectory = join(repository, 'packages', 'app');
    await mkdir(sourceDirectory, { recursive: true });
    await writeFile(join(sourceDirectory, 'tracked.txt'), 'retained checkout source');
    // Git acts only on this isolated test repository; the shared checkout is untouched.
    const git = (...args: string[]) => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8' });
    git('init', '--initial-branch=main');
    git('add', 'packages/app/tracked.txt');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-m', 'fixture');
    let runnerDirectory: string | undefined;
    let requestedDirectory: string | undefined;
    const prepared = params('alpha', async () => {
      const bootstrapDirectory = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
      const [file] = await readdir(bootstrapDirectory);
      storage.runnerBootstrapPath = join(bootstrapDirectory, file!);
      storage.sourceChecks = [];
      storage.runnerSpawn = (_args, env, cwd) => {
        runnerDirectory = cwd;
        requestedDirectory = env[SESSION_REQUESTED_DIRECTORY_ENV];
        throw new Error('Observed checkout runner launch boundary');
      };
      return true;
    });
    try {
      const result = await executeSpawnSessionRequest({ ...prepared, options: { ...prepared.options,
        directory: sourceDirectory,
        checkoutCreationDraft: { kind: 'git_worktree', displayName: 'bot-checkout', baseRef: 'main', branchMode: 'new' },
      } });
      const listed = git('worktree', 'list', '--porcelain');
      const checkout = listed.split('\n').find(line => line.startsWith('worktree ') && line !== `worktree ${repository}`)?.slice('worktree '.length);
      expect(checkout, JSON.stringify(result)).toBeDefined();
      expect(runnerDirectory, JSON.stringify(result)).toBe(process.cwd());
      expect(requestedDirectory, JSON.stringify(result)).toBe(join(checkout!, 'packages', 'app'));
      expect(await readFile(join(requestedDirectory!, 'tracked.txt'), 'utf8')).toBe('retained checkout source');
      expect(git('branch', '--show-current').trim()).toBe('main');
    } finally {
      storage.runnerSpawn = null;
      storage.runnerBootstrapPath = '';
      storage.sourceChecks = null;
    }
  });

  it('M-COV: materializes a first-Session directory through UI admission and refuses member preflight before filesystem effects', async () => {
    const originalCredentials = storage.credentials;
    const originalStoredCredentials = storage.ordinaryStoredCredentials;
    const originalIo = storage.io.getMockImplementation();
    onTestFinished(() => {
      storage.credentials = originalCredentials;
      storage.ordinaryStoredCredentials = originalStoredCredentials;
      storage.persistedToken = originalCredentials.token;
      if (originalIo) storage.io.mockImplementation(originalIo); else storage.io.mockReset();
      preflightHome.database = null;
    });
    const actualIo = await vi.importActual<typeof import('socket.io-client')>('socket.io-client');
    storage.io.mockImplementation(actualIo.io);
    storage.credentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: 'df38-owner', tokenEpoch: 1,
      provenance: { v: 1, kind: 'terminal', authority: 'present_user' } })).toString('base64url')}.signature`, encryption: null };
    storage.persistedToken = storage.credentials.token;
    await writeStoredCredentialsForServerId('df38-home', storage.credentials);
    storage.ordinaryStoredCredentials = true;
    const snapshot = getActiveAccountSettingsSnapshot();
    if (!snapshot) throw new Error('Missing canonical Account settings fixture');
    setActiveAccountSettingsSnapshot({ ...snapshot, scopeKey: resolveAccountSettingsScopeKey(storage.credentials) });
    await seedTestServerProfile({ id: 'df38-home', homeId: 'srv_preflight_owner', serverUrl: configuration.serverUrl });
    const installation = await readOrCreateInstallationIdentity();
    const database = createInstalledMachineRpcDatabaseBoundary({ machineId: 'df38-machine', ownerAccountId: 'df38-owner', installation,
      members: [{ accountId: 'member-use', accessLevel: 'view' }, { accountId: 'member-manage', accessLevel: 'admin' }] });
    preflightHome.database = database;
    let createdSession: V2SessionByIdResponse['session'] | undefined;
    const originalGet = vi.mocked(axios.get).getMockImplementation();
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url, options) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/profile') return homeResponse({ id: 'df38-owner' });
      if (path === '/v1/account/encryption') return homeResponse({ mode: 'plain', updatedAt: 1 });
      if (path === '/v1/machines/df38-machine') return homeResponse({ machine: {
        ...createAvailableSessionSpawnMachineSnapshot('df38-machine'), installationId: installation.installationId,
        metadata: encodePlainMachineStoredContent(fixtureMachineMetadata()), metadataVersion: 1, daemonState: null, daemonStateVersion: 0,
        access: { custodian: { accountId: 'df38-owner', displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' },
      } });
      if (path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: snapshot.settings }, version: 4 });
      if (path === '/v1/account/settings') return homeResponse({ settings: null, settingsVersion: 0 });
      if (createdSession && path === `/v2/sessions/${createdSession.id}`) return homeResponse({ session: createdSession });
      if (originalGet) return originalGet(url, options);
      throw new Error(`Unexpected preflight GET ${path}`);
    });
    onTestFinished(() => get.mockRestore());
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body: unknown, config) => {
      const path = new URL(String(url)).pathname;
      const availability = readBundledPluginAvailabilityHttpFixture(path, body);
      if (availability) return homeResponse(availability);
      if (path === '/v2/sessions/lookup-by-tags') return homeResponse({ sessions: [] });
      if (path === '/v1/sessions') {
        createdSession = createFixturePlainSession(body, 'cmcovfirstowner00000000001');
        return fixturePlainSessionBirthResponse(createdSession, config);
      }
      if (path.endsWith('/access-key')) return homeResponse({ success: true });
      if (path === '/v1/machines/df38-machine/admission/verify') {
        if (!body || typeof body !== 'object' || !('context' in body) || !('proof' in body) || !('method' in body)) {
          throw new Error('Missing installation-signed admission request');
        }
        const context = SocketRpcMachineAdmissionContextV1Schema.parse(body.context);
        const proof = MachineInstallationProofV1Schema.parse(body.proof);
        const valid = verifyMachineInstallationProof({ publicKey: installation.publicKey, proof, payload: {
          version: 1, accountId: 'df38-owner', machineId: 'df38-machine', installationId: installation.installationId,
          rpcAdmission: { context, method: String(body.method) },
        } });
        return homeResponse(valid ? { v: 1, ok: true } : { error: 'access_denied' }, valid ? 200 : 403);
      }
      if (path === '/v1/home/governance/get') return homeResponse({ homeDefaults: null });
      throw new Error(`Unexpected preflight POST ${path}`);
    });
    onTestFinished(() => post.mockRestore());
    vi.stubGlobal('fetch', async (url: Parameters<typeof fetch>[0]) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/profile') return Response.json({ id: 'df38-owner' });
      if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json(FeaturesResponseSchema.parse({
        features: { sharing: { enabled: true, session: { enabled: true } } }, capabilities: { serverIdentity: { serverIdentityId: 'srv_preflight_owner' },
          encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' } },
      }));
      throw new Error(`Unexpected preflight fetch ${path}`);
    });
    const requesterChannel = requesterHome;
    const restoreRequestAdapter = installAxiosRequestMethodAdapter();
    onTestFinished(restoreRequestAdapter);
    const machine = new ApiMachineClient(storage.credentials.token, { id: 'df38-machine', encryptionMode: 'plain',
      metadata: fixtureMachineMetadata(), metadataVersion: 1, daemonState: null, daemonStateVersion: 0 }, undefined,
      { resolveCurrentServerIdentityId: () => 'srv_preflight_owner' });
    onTestFinished(() => machine.shutdown());
    const preflightDirectories: string[] = [];
    const ownerDirectory = join(storage.home, 'first-owner-directory');
    await activateSessionsRoleForMachineClient(machine, machine.setRPCHandlers({ spawnSession: async options => {
      const input = params('alpha', async () => {
        expect((await lstat(options.directory)).isDirectory()).toBe(true);
        preflightDirectories.push(options.directory);
        // The external runner process is outside this preflight contract.
        return false;
      });
      return await executeSpawnSessionRequest({ ...input, options: { ...options,
        beforeSessionRunnerLaunch: input.options.beforeSessionRunnerLaunch } });
    }, stopSession: async () => true, requestShutdown() {} }, {
      // Real startup registration supplies this observer even when launch refuses.
      awaitAgentSessionOpen: input => awaitTrackedRunnerAgentSessionOpen({ subscribeChanges: listener => sessionChanges.subscribe(listener), ...input, getTrackedSessions: () => [] }),
    }));
    const manager: unknown = Reflect.get(machine, 'rpcHandlerManager');
    if (!(manager instanceof RpcHandlerManager)) throw new Error('Missing installed Session receiver');
    const relay = await createInstalledMachineRpcRelay({ manager, machineId: 'df38-machine', transportOwnerAccountId: 'df38-owner',
      methods: [RPC_METHODS.SESSION_SPAWN_NEW, RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT],
      ui: { installation, ownerAccountId: 'df38-owner' } });
    const stopForwarding = forwardInstalledMachineRpc(requesterChannel, relay);
    let cleanup: Promise<void> | undefined;
    const close = () => cleanup ??= (async () => {
      stopForwarding();
      await relay.close();
      await machine.shutdown();
    })();
    onTestFinished(close);
    const request = (actor: string, directory: string) => SessionSpawnNewInputV2Schema.parse({ creationKey: `preflight-${actor}`,
      executionTarget: { serverId: 'df38-home', machineId: 'df38-machine' }, directory: { kind: 'path', path: directory },
      organizationPlacement: { folderId: null, tagIds: [] }, agentTarget: { kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1,
        definitionId: 'alpha' }, connectedServices: { v: 2, bindingsByServiceId: {} } });
    try {
      const ownerRaw = await relay.invokeUi(RPC_METHODS.SESSION_SPAWN_NEW, request('owner', ownerDirectory));
      // The declared RPC binding carries a Session spawn refusal as its typed result, not an Action envelope.
      expect(ownerRaw, JSON.stringify(ownerRaw)).toMatchObject({ type: 'error', code: expect.any(String) });
      expect(preflightDirectories, JSON.stringify(ownerRaw)).toEqual([ownerDirectory]);
      expect((await lstat(ownerDirectory)).isDirectory()).toBe(true);
      for (const actorAccountId of ['member-use', 'member-manage']) {
        const directory = join(storage.home, actorAccountId);
        const result = await relay.invokeUi(RPC_METHODS.SESSION_SPAWN_NEW, request(actorAccountId, directory), { actorAccountId });
        expect(result).not.toMatchObject({ type: 'success' });
        expect(result).toHaveProperty('errorCode');
        await expect(lstat(directory)).rejects.toMatchObject({ code: 'ENOENT' });
      }
      expect(preflightDirectories).toEqual([ownerDirectory]);
    } finally {
      await close();
    }
  });

  it.each([
    ['claude', 'unifiedTerminal', 'runtime'], ['claude', 'agentSdk', undefined],
    ['opencode', 'server', 'runtime'],
  ] as const)('carries the selected %s %s terminal owner into the private runner bootstrap', async (agentId, backendMode, terminalHostOwner) => {
    installPlainLaunchHomeBoundary();
    const previousFeature = process.env.HAPPIER_FEATURE_AGENTS_CLAUDE_UNIFIED_TERMINAL__ENABLED;
    process.env.HAPPIER_FEATURE_AGENTS_CLAUDE_UNIFIED_TERMINAL__ENABLED = '1';
    let inspected = false;
    try {
      const executable = await writeExecutableShim({ dir: storage.home, fileName: agentId, contents: `#!${process.execPath}\nif (process.argv.slice(2).join(' ') === 'auth list') console.log('1 credential');\nprocess.exit(0)\n` });
      const prepared = params('alpha', async () => {
        const directory = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
        const [file] = await readdir(directory);
        const bootstrapFilePath = join(directory, file!);
        const bootstrap = AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(bootstrapFilePath, 'utf8')));
        expect(bootstrap.launch).toMatchObject({ runtimeDescriptorV1: { agent: { backendMode } } });
        expect(bootstrap.launch).toEqual(expect.objectContaining(terminalHostOwner ? { terminalHostOwner } : {}));
        if (!terminalHostOwner) expect(bootstrap.launch).not.toHaveProperty('terminalHostOwner');
        const source = await createRunnerAgentSessionRuntimeBootstrap({ happyHomeDir: storage.home,
          publicReleaseRing: configuration.publicReleaseRing, bootstrapFilePath,
          authorityFilePath: join(storage.home, 'unclaimed-runner-authority.json') });
        expect(source).not.toBeNull();
        if (terminalHostOwner) expect(source).toMatchObject({ startupTerminalHostOwner: terminalHostOwner });
        else expect(source).not.toHaveProperty('startupTerminalHostOwner');
        inspected = true;
        return false;
      });
      const result = await executeSpawnSessionRequest({ ...prepared,
        processEnv: { ...prepared.processEnv, [agentId === 'claude' ? 'HAPPIER_CLAUDE_PATH' : 'HAPPIER_OPENCODE_PATH']: executable }, options: {
        directory: storage.home, backendTarget: { kind: 'backend', backendId: agentId, sourceKind: 'built_in' },
        connectedServices: { v: 2, bindingsByServiceId: {} },
        runtimeDescriptorV1: { v: 1, agentId, agent: { backendMode, terminalHostKind: 'tmux' } },
        terminal: { mode: 'tmux', tmux: { sessionName: 'owner-test' } },
        beforeSessionRunnerLaunch: prepared.options.beforeSessionRunnerLaunch,
      } });
      expect(inspected, JSON.stringify(result)).toBe(true);
    } finally {
      if (previousFeature === undefined) delete process.env.HAPPIER_FEATURE_AGENTS_CLAUDE_UNIFIED_TERMINAL__ENABLED;
      else process.env.HAPPIER_FEATURE_AGENTS_CLAUDE_UNIFIED_TERMINAL__ENABLED = previousFeature;
    }
  });

  it.each(['started', 'child-failed', 'stale-caller-resume', 'retained-requester-resume', 'retained-requester-automatic-resume',
    'retained-requester-automatic-home-replaced-during-read-resume', 'retained-requester-automatic-home-replaced-in-hook-resume',
    'retained-requester-withdrawn-resume', 'retained-requester-foreign-home-resume', 'retained-requester-incomplete-resume',
    'retained-requester-same-bearer-unavailable-resume',
    'delayed-local-stop-resume', 'stopped-before-restart', 'archive-during-explicit-resume',
    'signed-stop', 'stale-signed-stop', 'foreign-machine-stop', 'manager-child-resume', 'archived-before-launch',
    'automation-forged-resume', 'manager-not-parent-resume', 'manager-person-hold-resume', 'manager-settings-disabled-resume',
    'manager-approval-required-resume', 'manager-launch-failed-resume', 'manager-replaced-at-launch-resume',
    'manager-stopped-at-launch-resume', 'manager-home-unavailable-resume',
    'manager-prior-lead-hold-resume', 'manager-restart-resume', 'manager-home-replaced-resume',
    'manager-shared-child-resume', 'manager-requester-retired-resume', 'manager-forwarded-resume',
    'manager-member-resume', 'manager-member-unowned-resume',
    'manager-issued-resume', 'manager-issued-member-resume', 'manager-issued-member-unowned-resume'] as const)('keeps exact resume tied to canonical runner startup while the pending capability lookup is unavailable (%s)', async outcome => {
    const retainedRequesterResume = outcome.startsWith('retained-requester-');
    const automaticRetainedResume = outcome.startsWith('retained-requester-automatic');
    const lateHomeReplacement = automaticRetainedResume && outcome !== 'retained-requester-automatic-resume';
    const retainedSourceRefused = retainedRequesterResume && outcome !== 'retained-requester-resume' && !automaticRetainedResume;
    const sameBearerRecoveryUnavailable = outcome === 'retained-requester-same-bearer-unavailable-resume';
    const nativeResume = outcome === 'stale-caller-resume' || outcome === 'delayed-local-stop-resume' || retainedRequesterResume;
    const signedStop = outcome === 'signed-stop' || outcome === 'stale-signed-stop';
    const managerResume = outcome.startsWith('manager-');
    const successfulManagerResume = outcome === 'manager-child-resume' || outcome === 'manager-prior-lead-hold-resume'
      || outcome === 'manager-restart-resume' || outcome === 'manager-requester-retired-resume'
      || outcome === 'manager-forwarded-resume' || outcome === 'manager-member-resume'
      || outcome === 'manager-issued-resume' || outcome === 'manager-issued-member-resume'
      // An Agent may resume any of its person's Sessions, also one another Session leads.
      || outcome === 'manager-not-parent-resume'
      || outcome === 'manager-replaced-at-launch-resume';
    // The manager's own Machine issues the root from the manager Session's custody, so the Resume
    // crosses the installed Machine RPC admission instead of calling the lifecycle owner directly.
    const issuedManager = outcome.startsWith('manager-issued-');
    const unownedChild = outcome === 'manager-member-unowned-resume' || outcome === 'manager-issued-member-unowned-resume';
    // A shared-Machine member manages their own Session: the requester Account differs from the
    // Machine's installed Account, so the Stop hold clear must be signed by the member's own bearer.
    const memberManager = outcome === 'manager-member-resume' || outcome === 'manager-issued-member-resume' || unownedChild;
    const accountBearer = (accountId: string, credentialId: string) => ({ token: `fixture.${Buffer.from(JSON.stringify({
      sub: accountId, tokenEpoch: 1, credentialId, provenance: { v: 1, kind: 'account', authority: 'present_user' },
    })).toString('base64url')}.signature`, encryption: null });
    const requesterAccountId = memberManager ? 'df38-member' : 'df38-owner';
    const managerRequesterCredentials = memberManager ? accountBearer('df38-member', 'member-requester')
      : accountBearer('df38-owner', 'manager-requester');
    // Authorization headers of every owner-metadata write Home accepted from the daemon.
    const acceptedMetadataBearers: unknown[] = [];
    let managerHomeChanged = false;
    let managerHomeUnavailable = false;
    let managerRequesterRetired = false;
    let retainedSourceCurrent = true;
    let retainedHomeIdentity = memberManager ? 'df38-home' : 'srv_df38_owner';
    let retainedSourceUnavailable = false;
    let accountPreparationAfterSourceLoss = 0;
    let retainedRecoveryProofObserved = false;
    let retainedRecoverySettingsRefusals = 0;
    let retainedCustodyBound = false;
    let automaticPrivateSessionReads = 0;
    let automaticDaemonSessionReadRefusals = 0;
    let homeReplacementObserved = false;
    let privateSessionReadsAfterHomeReplacement = 0;
    let heldStopBeforeResume: unknown = null;
    const admittedControl = signedStop || managerResume;
    const restoreRequestAdapter = admittedControl || nativeResume ? installAxiosRequestMethodAdapter() : undefined;
    const refusalDiagnostics = admittedControl || nativeResume ? vi.spyOn(logger, 'warnLocalFile') : undefined;
    const ordinaryCredentials = storage.credentials;
    const requesterLifetime = new AbortController();
    // Seeding can fail before the daemon cleanup exists. Register process-wide
    // fixture restoration as soon as these resources are acquired.
    onTestFinished(() => {
      requesterLifetime.abort();
      restoreRequestAdapter?.();
      refusalDiagnostics?.mockRestore();
      storage.credentials = ordinaryCredentials;
      storage.ordinaryStoredCredentials = false;
      storage.persistedToken = ordinaryCredentials.token;
    });
    if (admittedControl || nativeResume) {
      // The installed external ingress derives its Account from the issued
      // credential, just as the incumbent signed-Action fixture does. The CLI
      // login stores a terminal credential; a stored Account bearer is refused.
      storage.credentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: 'df38-owner', tokenEpoch: 1,
        provenance: { v: 1, kind: 'terminal', authority: 'present_user' } })).toString('base64url')}.signature`, encryption: null };
      storage.persistedToken = storage.credentials.token;
      const account = getActiveAccountSettingsSnapshot();
      if (account) setActiveAccountSettingsSnapshot({ ...account, scopeKey: resolveAccountSettingsScopeKey(storage.credentials) });
    }
    if (nativeResume) {
      storage.ordinaryStoredCredentials = true;
      await writeStoredCredentialsForServerId('df38-home', storage.credentials);
    }
    const installedCredentials = nativeResume ? await readStoredCredentialsForServerId('df38-home') : memberManager ? storage.credentials : null;
    if (nativeResume && !installedCredentials) throw new Error('Missing original resume Account credentials');
    const resumeApi = nativeResume ? await ApiClient.create(installedCredentials!) : api;
    const resumeInstallation = nativeResume || memberManager ? await readOrCreateInstallationIdentity() : null;
    const nativeObservedPath = join(storage.home, 'resumed-native.json');
    if (nativeResume) await writeFile(join(storage.home, 'alpha.mjs'), `import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(nativeObservedPath)}, JSON.stringify({ pid: process.pid, definitionId: process.env.DF38_SELECTION }));\n`);
    const sessionId = 'cfixlive22pendingresume000001';
    // A separately issued bearer for the same Account is retained by the
    // canonical private custody writer, never substituted with daemon sign-in.
    const privateCredentials = memberManager ? managerRequesterCredentials : sameBearerRecoveryUnavailable ? installedCredentials : retainedRequesterResume ? { token: `fixture.${Buffer.from(JSON.stringify({
      sub: 'df38-owner', tokenEpoch: 1, credentialId: 'retained-requester',
      provenance: { v: 1, kind: 'account', authority: 'present_user' },
    })).toString('base64url')}.signature`, encryption: null } : null;
    const managerId = 'cfixlive22manager0000000001';
    const target = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'alpha' });
    const trackedSessions = new Map<SessionTrackingKey, TrackedSession>();
    const spawnAwaiterByKey = new Map<SessionTrackingKey, (session: TrackedSession) => void>();
    const spawnResultResolverByKey: ExecuteSpawnSessionRequestParams['spawnResultResolverByKey'] = new Map();
    const spawnWebhookTimeoutByKey = new Map<SessionTrackingKey, NodeJS.Timeout>();
    const spawnResourceCleanupByKey: ExecuteSpawnSessionRequestParams['spawnResourceCleanupByKey'] = new Map();
    const sessionAttachCleanupByKey: ExecuteSpawnSessionRequestParams['sessionAttachCleanupByKey'] = new Map();
    let daemon: Awaited<ReturnType<typeof startDaemonSessionControlRuntime>> | undefined;
    let projectMachine: ApiMachineClient | undefined;
    const requesterRuntimes: RequesterSessionRuntimeContext[] = [];
    let originalRequester: Awaited<ReturnType<typeof admitRequesterSessionBootstrap>> | undefined;
    const requesterChannel = retainedRequesterResume ? requesterHome : null;
    const actualSockets = retainedRequesterResume ? await vi.importActual<typeof import('socket.io-client')>('socket.io-client') : null;
    let child: ChildProcess | undefined;
    let report: Promise<void> | undefined;
    let lookupUnavailable = false;
    let physicalLaunches = 0;
    let beforePhysicalLaunchCalls = 0;
    let receivedResumeAuthorization: unknown;
    const stopWriteStarted = createDeferred();
    const releaseStopWrite = createDeferred();
    let localStop: Promise<Response> | undefined;
    const originalSocket = storage.io.getMockImplementation();
    let retainedDescriptor: ReturnType<typeof RuntimeDescriptorV1Schema.parse> | undefined;
    if (nativeResume || outcome === 'delayed-local-stop-resume' || managerResume) {
      const restoreLaunchHome = installPlainLaunchHomeBoundary();
      try {
        const descriptorPreparation = await executeSpawnSessionRequest(params('alpha', async () => {
          const directory = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
          const [file] = await readdir(directory);
          const bootstrap = AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(join(directory, file!), 'utf8')));
          retainedDescriptor = bootstrap.launch?.runtimeDescriptorV1;
          return false;
        }));
        if (!retainedDescriptor) throw new Error(`Real preparation must produce the retained resume descriptor: ${JSON.stringify(descriptorPreparation)}`);
      } finally {
        restoreLaunchHome();
      }
    }
    const sourceStop = { v: 1, cause: 'explicit_stop', requestId: 'signed-stop-attempt', requestedAtMs: 1,
      ...(managerResume && outcome !== 'manager-person-hold-resume' ? {
        managerSessionId: outcome === 'manager-prior-lead-hold-resume' ? 'previous-manager' : managerId,
      } : {}),
    } as const;
    const owningMachineId = outcome === 'foreign-machine-stop' ? 'another-machine' : 'df38-machine';
    const callerMetadata = { path: storage.home, machineId: owningMachineId,
      ...(outcome === 'signed-stop' || managerResume || outcome === 'automation-forged-resume' ? { sessionExplicitStopV1: sourceStop } : {}),
      ...(retainedDescriptor ? { runtimeDescriptorV1: retainedDescriptor,
        acpConfiguredBackendV1: buildAcpConfiguredBackendV1({ updatedAt: 1, backendId: 'alpha', title: 'alpha' }),
      } : {}) };
    const fields = buildSessionMetadataEnvelopeFields({ writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }), credentials: storage.credentials, accountEncryptionMode: 'plain',
      storedContentMode: 'plain', metadata: callerMetadata, agentState: null });
    let row: V2SessionByIdResponse['session'] = { ...createSessionNotificationContextFixture(sessionId),
      ...(outcome === 'archived-before-launch' ? { archivedAt: 1 } : {}),
      encryptionMode: 'plain', metadataLayoutVersion: 1, machineId: owningMachineId, share: null,
      ...(managerResume ? { manager: { sessionId: outcome === 'manager-not-parent-resume' ? 'another-manager' : managerId } } : {}),
      metadata: fields.sharedMetadata.ciphertext, ownerMetadata: fields.ownerMetadata, agentState: fields.agentState };
    const metadataWrites = vi.spyOn(axios, 'patch').mockImplementation(async (_url, body, config) => {
      const patch = SessionMetadataTuplePatchV1Schema.parse(body);
      if (patch.mode !== 'owner') throw new Error('Expected the owner tuple from Stop/Resume');
      // Home (isInstalledSessionLifecycleHttpPurpose) lets a Session-origin session.open root
      // write only its caller's own Session, so it refuses the managed child's hold clear
      // (#1060 QA10 row 3: 401 verification_purpose).
      const effect = new axios.AxiosHeaders(config?.headers as never).get(EXTERNAL_ACTION_EFFECT_ACTION_HEADER);
      if (managerResume && effect === 'session.open') {
        throw new axios.AxiosError('verification_purpose', 'ERR_BAD_REQUEST', undefined, undefined,
          { ...homeResponse({ error: 'action_forbidden', requiredFact: 'verification_purpose' }), status: 401 });
      }
      // Home authorizes the Session's owner metadata by the bearer's own Account, so only the
      // member who owns the managed Session can write it, never the Machine's installed Account.
      const bearer = AxiosHeaders.from(config?.headers).get('Authorization');
      if (memberManager && bearer !== `Bearer ${managerRequesterCredentials.token}`) {
        throw new axios.AxiosError('access_denied', 'ERR_BAD_REQUEST', undefined, undefined, { ...homeResponse({ error: 'access_denied' }, 403), status: 403 });
      }
      if (managerResume) acceptedMetadataBearers.push(bearer);
      if (outcome === 'delayed-local-stop-resume' && patch.ownerMetadata.t === 'plain'
        && patch.ownerMetadata.v.runtime?.sessionExplicitStopV1) {
        stopWriteStarted.resolve();
        await releaseStopWrite.promise;
      }
      row = { ...row, metadata: patch.sharedMetadata.ciphertext, ownerMetadata: patch.ownerMetadata,
        metadataVersion: patch.sharedMetadata.expectedVersion + 1, agentState: patch.agentState.ciphertext,
        agentStateVersion: patch.agentState.expectedVersion + 1 };
      return homeResponse(SessionMetadataTuplePatchSuccessV1Schema.parse({ success: true, metadataLayoutVersion: 1,
        sharedMetadata: { version: row.metadataVersion }, agentState: { version: row.agentStateVersion } }));
    });
    const originalMachineRpc = machineRpcTransport.callMachineRpc;
    const stopTransport = vi.spyOn(machineRpcTransport, 'callMachineRpc').mockImplementation(async input => {
      if (input.method === RPC_METHODS.STOP_SESSION && input.request && typeof input.request === 'object'
        && Reflect.get(input.request, 'sessionId') === sessionId) {
        const result = await daemon!.stopSession(sessionId);
        if (outcome === 'archive-during-explicit-resume') row = { ...row, active: false };
        return result;
      }
      return await originalMachineRpc(input);
    });
    const deviceLocalSecretStorage = await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
    const mutationCustody = createDaemonSessionMutationCustody({ credentials: storage.credentials });
    const onHappySessionWebhook = createOnHappySessionWebhook({ trackedSessionsByKey: trackedSessions, spawnAwaiterByKey,
      deviceLocalSecretStorage,
      getParentPidFn: pid => pid === process.pid ? storage.runnerWrapperPid : null });
    const unsignedSessionReadStacks: string[] = [];
    const reads = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
      const path = new URL(String(url)).pathname;
      if (automaticRetainedResume && retainedCustodyBound && path === `/v2/sessions/${sessionId}`) {
        if (AxiosHeaders.from(config?.headers).get('Authorization') !== `Bearer ${privateCredentials!.token}`) {
          automaticDaemonSessionReadRefusals += 1;
          return homeResponse({ error: 'access_denied' }, 403);
        }
        automaticPrivateSessionReads += 1;
        if (lateHomeReplacement && retainedSourceUnavailable) privateSessionReadsAfterHomeReplacement += 1;
        if (outcome === 'retained-requester-automatic-home-replaced-during-read-resume' && !homeReplacementObserved) {
          // Automatic admission reads persisted state before native preparation.
          // Replace Home during that actual read, after private custody exists.
          homeReplacementObserved = true;
          retainedHomeIdentity = 'srv_foreign_late_resume';
          retainedSourceUnavailable = true;
        }
      }
      // A genuine settings denial after the signed recovery proof prevents
      // reconstructing the retained runtime, even when its bearer equals sign-in.
      // Acquisition reads are allowed; falling through to global preparation is not.
      if (retainedSourceUnavailable && sameBearerRecoveryUnavailable
        && retainedRecoveryProofObserved && path === '/v2/account/settings') {
        retainedRecoverySettingsRefusals += 1;
        return homeResponse({ error: 'access_denied' }, 403);
      }
      if (retainedSourceUnavailable && (path === '/v2/account/settings' || path === '/v1/account/entity-rows/acp')) {
        accountPreparationAfterSourceLoss += 1;
      }
      if (nativeResume && (path === '/v1/machines/df38-machine' || path === `/v2/sessions/${sessionId}`)
        && ![installedCredentials!.token, privateCredentials?.token].some(token => token
          && AxiosHeaders.from(config?.headers).get('Authorization') === `Bearer ${token}`)) {
        return homeResponse({ error: 'access_denied' }, 403);
      }
      const catalog = readFixtureCatalogResponse(path);
      if (catalog) return catalog;
      if (path === '/v1/account/encryption/currentness') return homeResponse(createAccountEncryptionCurrentnessFixture({ mode: 'plain' }));
      if (nativeResume && path === '/v1/account/profile') return homeResponse({ id: 'df38-owner' });
      if (nativeResume && path === '/v1/account/encryption') return homeResponse({ mode: 'plain', updatedAt: 1 });
      if (nativeResume && path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: {} }, version: 4 });
      if (nativeResume && path === '/v1/machines/df38-machine') return homeResponse({ machine: {
        id: 'df38-machine', installationId: resumeInstallation!.installationId,
        metadata: encodePlainMachineStoredContent(fixtureMachineMetadata()), metadataVersion: 1, daemonState: null, daemonStateVersion: 0,
        access: { custodian: { accountId: 'df38-owner', displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' },
      } });
      if (admittedControl && path === '/v1/account/profile') {
        return homeResponse({ id: memberManager && AxiosHeaders.from(config?.headers).get('Authorization') === `Bearer ${managerRequesterCredentials.token}`
          ? 'df38-member' : 'df38-owner' });
      }
      if (memberManager && path === '/v1/machines/df38-machine') {
        if (AxiosHeaders.from(config?.headers).get('Authorization') !== `Bearer ${managerRequesterCredentials.token}`) return homeResponse({ error: 'access_denied' }, 403);
        return homeResponse({ machine: {
          id: 'df38-machine', installationId: resumeInstallation!.installationId,
          metadata: encodePlainMachineStoredContent(fixtureMachineMetadata()), metadataVersion: 1, daemonState: null, daemonStateVersion: 0,
          access: { custodian: { accountId: 'df38-owner', displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' },
        } });
      }
      if (admittedControl && path === '/v1/account/security') return homeResponse({ v: 1, encryptionMode: 'plain',
        nativeEmail: null, password: { status: 'not_enrolled', revision: null } });
      if (admittedControl && path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: {} }, version: 4 });
      if (managerResume && path === `/v2/sessions/${managerId}`) return homeResponse({ session: {
        ...createSessionNotificationContextFixture(managerId), encryptionMode: 'plain', metadataLayoutVersion: 0, share: null,
        machineId: 'df38-machine', metadata: JSON.stringify({ path: storage.home, machineId: 'df38-machine', flavor: 'claude',
          runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} } }),
      } });
      if (path === '/v1/auth/ping') return homeResponse({ ok: true });
      if ((retainedRequesterResume || memberManager) && path.startsWith('/v1/access-keys/')) return homeResponse({ accessKey: 'retained-machine-control' });
      if (path === '/v1/artifacts') return homeResponse([]);
      if (path === `/v2/sessions/${sessionId}`) {
        if (signedStop && !AxiosHeaders.from(config?.headers).has(EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER)) {
          unsignedSessionReadStacks.push(new Error('Unsigned native Stop Session read').stack ?? 'missing stack');
        }
        if (lookupUnavailable) return homeResponse({}, 404);
        if (managerHomeUnavailable) throw new axios.AxiosError('Service unavailable', 'ERR_BAD_RESPONSE', undefined, undefined,
          { ...homeResponse({ error: 'service_unavailable' }), status: 503 });
        // The member owns this Session. Home refuses the Machine's installed Account bearer; the
        // member's own reads arrive as their bearer or under the root their custody signed.
        if (memberManager && AxiosHeaders.from(config?.headers).get('Authorization') === `Bearer ${storage.credentials.token}`) {
          return homeResponse({ error: 'access_denied' }, 403);
        }
        return homeResponse({ session: row });
      }
      if (path === '/v2/sessions') return homeResponse({ sessions: [], hasNext: false });
      throw new Error(`Unexpected resume Home GET ${path}`);
    });
    const writes = vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
      const path = new URL(String(url)).pathname;
      const availability = readBundledPluginAvailabilityHttpFixture(path, body);
      if (availability) return homeResponse(availability);
      if (nativeResume && path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) {
        if (![installedCredentials!.token, privateCredentials?.token].some(token => token
          && AxiosHeaders.from(config?.headers).get('Authorization') === `Bearer ${token}`)) {
          return homeResponse({ error: 'access_denied' }, 403);
        }
        ProjectAccountRowListRequestV1Schema.parse(body);
        return homeResponse(ProjectAccountRowListResponseV1Schema.parse({ status: 'listed', coverage: 'complete', rows: [] }));
      }
      if (path === '/v2/sessions/read-batch') return homeResponse(createSessionReadBatchResponseFixture({ request: body, sessions: lookupUnavailable ? [] : [row] }));
      if ((retainedRequesterResume || memberManager) && path.endsWith('/access-key')) return homeResponse({ success: true });
      if ((retainedRequesterResume || memberManager) && path === '/v1/machines/df38-machine/admission/verify') {
        if (!body || typeof body !== 'object' || !('context' in body) || !('purpose' in body) || !('proof' in body)) {
          throw new Error('Missing actual retained requester proof');
        }
        const proof = verifyMachineInstallationProof({ publicKey: resumeInstallation!.publicKey,
          proof: body.proof as Parameters<typeof verifyMachineInstallationProof>[0]['proof'], payload: {
            version: 1, accountId: 'df38-owner', machineId: 'df38-machine', installationId: resumeInstallation!.installationId,
            rpcAdmission: { context: SocketRpcMachineAdmissionContextV1Schema.parse(body.context),
              purpose: RequesterSessionCurrentnessPurposeV1Schema.parse(body.purpose) } } });
        const current = proof && retainedSourceCurrent;
        if (retainedSourceUnavailable && sameBearerRecoveryUnavailable && current) retainedRecoveryProofObserved = true;
        return homeResponse(current ? { v: 1, ok: true } : { error: 'access_denied' }, current ? 200 : 403);
      }
      if (outcome === 'archive-during-explicit-resume' && path === `/v2/sessions/${sessionId}/archive`) {
        if (row.active) return homeResponse({ error: 'session_active' }, 409);
        row = { ...row, archivedAt: 123 };
        return homeResponse({ success: true, archivedAt: row.archivedAt });
      }
      if (path === '/v2/sessions/query') {
        const query = SessionListQueryV1Schema.parse(body);
        return homeResponse(createCompactSessionListQueryResponseFixture({ sessions: managerResume && query.storage === 'active' ? [row] : [],
          nextCursor: null, hasNext: false, attentionNextCursor: null, attentionHasNext: false }));
      }
      if (admittedControl && path.endsWith('/execution-authorization/verify')) return homeResponse({ ok: !managerRequesterRetired });
      if (path === '/v1/home/governance/get') return homeResponse({ homeDefaults: null });
      throw new Error(`Unexpected resume Home POST ${path}`);
    });
    const actualKill = process.kill;
    const kill = vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (Math.abs(pid) === storage.runnerWrapperPid || pid === process.pid) {
        if (signal !== 0) throw new Error('Synthetic child must not signal its worker');
        return true;
      }
      return actualKill(pid, signal);
    });
    storage.sourceChecks = [];
    storage.runnerWrapperPid = process.pid + 1_000_000;
    storage.runnerCommand = `${process.execPath} ${join(process.cwd(), 'src', 'index.ts')} custom-acp`;
    storage.runnerExited = false;
    storage.io.mockImplementation((...args: Parameters<typeof import('socket.io-client')['io']>) => {
      const auth = args[1]?.auth;
      return actualSockets && auth && typeof auth === 'object' && Reflect.get(auth, 'clientType') === 'user-scoped'
        ? actualSockets.io(...args)
        : createApiSessionSocketStub({ emitWithAck: () => ({ ok: false, error: 'RPC method not available' }) });
    });
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname === '127.0.0.1') return originalFetch(input, init);
      if (url.pathname === '/v1/account/profile') return Response.json({ id: 'df38-owner' });
      if (url.pathname.startsWith('/v1/features')) return Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
        ...(nativeResume || memberManager ? { serverIdentity: { serverIdentityId: retainedHomeIdentity } } : {}),
        encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' },
      } }));
      return new Response('{}', { status: 404 });
    });
    let cleanupCompletion: Promise<void> | undefined;
    const cleanup = () => cleanupCompletion ??= (async () => {
      releaseStopWrite.resolve();
      await localStop?.catch(() => {});
      // Retire the real supervisor before ending its synthetic runner. A bare
      // child exit admits automatic respawn work into the next fixture's Home.
      await daemon?.stopSession(sessionId);
      storage.runnerExited = true;
      const hostedEnds = [...trackedSessions.values()].flatMap(tracked => tracked.hostedSession ? [tracked.hostedSession.observed] : []);
      if (child) {
        child.exitCode = 0; child.emit('exit', 0, null);
        if (hostedEnds.length === 0) await daemon?.onChildExited(storage.runnerWrapperPid, { reason: 'process-exited', code: 0, signal: null });
      }
      await closeFixtureSessionHosts();
      await Promise.all(hostedEnds);
      await report?.catch(() => {});
      // Runner exit schedules managed-service retirement in the daemon. Join
      // that owner before shutdown and before removing this case's Home.
      await daemon?.retireEndedRunnerOwnedState();
      await daemon?.stopControlServer();
      requesterLifetime.abort();
      for (const requester of requesterRuntimes) await requester.dispose();
      await originalRequester?.cleanupOnFailure();
      await projectMachine?.shutdown();
      await mutationCustody.close();
      reads.mockRestore(); writes.mockRestore(); kill.mockRestore(); metadataWrites.mockRestore(); stopTransport.mockRestore();
      if (originalSocket) storage.io.mockImplementation(originalSocket); else storage.io.mockReset();
      storage.runnerCommand = ''; storage.runnerExited = false; storage.runnerWrapperPid = 0;
      storage.runnerSpawn = null; storage.runnerBootstrapPath = ''; storage.sourceChecks = null;
    })();
    onTestFinished(cleanup);
    try {
      if (nativeResume && installedCredentials) {
        const finite = createInstalledProjectFiniteRuntime({ api: resumeApi, credentials: installedCredentials,
          externalActionAccountId: 'df38-owner', finiteServerId: 'df38-home', finiteServerHttpBaseUrl: configuration.serverUrl,
          nativeIo: createProjectNativeIo(), successHomeDir: join(storage.home, 'resume-project-success'),
          registeredMachineId: 'df38-machine', admission: createProjectWorkerAdmission({ machineId: 'df38-machine',
            admissionDrain: createDaemonAdmissionDrain(), readPolicy: async () => ({ status: 'ready',
              policy: { accepting: true, runAtMost: 1 }, source: 'default', metadataVersion: 1 }) }),
          // This synthetic OS child shares the worker environment. Retain the
          // daemon's real file-backed Account, not any child's private credential env.
          isCurrent: async () => sameStoredCredentials(installedCredentials, decodeStoredCredentials(JSON.parse(
            await readFile(join(configuration.serversDir, 'df38-home', 'access.key'), 'utf8')))),
          prepareBetween: async () => { throw new Error('No resume workspace transfer expected'); },
          resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: retainedHomeIdentity, machineId: 'df38-machine' }),
        });
        projectMachine = new ApiMachineClient(installedCredentials.token, { id: 'df38-machine', encryptionMode: 'plain',
          dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER, metadata: fixtureMachineMetadata(), metadataVersion: 1, daemonState: null, daemonStateVersion: 0 },
          undefined, { createProjectFiniteRuntime: finite });
        await activateSessionsRoleForMachineClient(projectMachine, projectMachine.setRPCHandlers({ spawnSession: async () => { throw new Error('No replacement Session expected'); },
          stopSession: async () => true, requestShutdown() {} }));
      }
      const connectedServiceRuntimeRegistry = new ConnectedServiceRuntimeRegistry();
      const createResumeRequesterRuntime = async (bootstrap: Parameters<typeof createRequesterSessionRuntimeContext>[0]['bootstrap']) => {
        // Match startDaemon's factory: recovered custody retains the local Home owner.
        bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap, boundary: {
          machineId: 'df38-machine', daemonToken: installedCredentials!.token,
          isHomeCurrent: () => retainedSourceCurrent, getObservedServerIdentityId: () => retainedHomeIdentity,
          readInstallation: () => resumeInstallation,
        } });
        const requester = await createRequesterSessionRuntimeContext({ providerAccountUsageStore: createProviderAccountUsageStore(), bootstrap,
          activeServerDir: configuration.activeServerDir,
          connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
          resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', coordinatorInput: {
            machineId: 'df38-machine', machineIdProvider: () => 'df38-machine', runtimeId: 'retained-resume-runtime',
            happyHomeDir: storage.home, logger: { debug() {}, info() {}, warn() {} },
            processEnv: { NODE_ENV: 'test', HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
            trackedSessionsByKey: trackedSessions, connectedServiceRuntimeRegistry,
            connectedServiceAuthGroupPreTurnSwitchCoordinator: daemon?.connectedServiceAuthGroupPreTurnSwitchCoordinator,
          } });
        if (requester) requesterRuntimes.push(requester);
        return requester;
      };
      const resolveRequesterRuntime = createRequesterSessionRuntimeContextResolver({ trackedSessions,
        getCreateRuntime: () => nativeResume || memberManager ? createResumeRequesterRuntime : undefined,
        recoverBootstrap: async ({ sessionId: id, attribution }) => await resolveRequesterSessionBootstrapFromCustody({
          happyHomeDir: storage.home, serverId: 'df38-home', sessionId: id, serverHttpBaseUrl: configuration.serverUrl,
          ...(attribution ? { expectedAttribution: attribution } : {}), machineAdmissionBoundary: {
            machineId: 'df38-machine', daemonToken: installedCredentials!.token,
            isHomeCurrent: () => retainedSourceCurrent, getObservedServerIdentityId: () => retainedHomeIdentity, readInstallation: () => resumeInstallation,
          } }),
      });
      if ((retainedRequesterResume || memberManager) && privateCredentials && installedCredentials && resumeInstallation) {
        const attribution = { serverId: 'df38-home', accountId: requesterAccountId, machineId: 'df38-machine',
          installationId: resumeInstallation.installationId };
        const boundary = { machineId: 'df38-machine', daemonToken: installedCredentials.token,
          isHomeCurrent: () => retainedSourceCurrent, getObservedServerIdentityId: () => retainedHomeIdentity, readInstallation: () => resumeInstallation };
        originalRequester = await admitRequesterSessionBootstrap({ existingSessionId: sessionId,
          bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: encodeStoredCredentials(privateCredentials) },
          boundary: { serverId: 'df38-home', serverHttpBaseUrl: configuration.serverUrl, happyHomeDir: storage.home,
            getObservedServerIdentityId: () => retainedHomeIdentity }, context: { signal: requesterLifetime.signal,
            machineAdmission: SocketRpcMachineAdmissionContextV1Schema.parse({ actorAccountId: requesterAccountId, custodianAccountId: 'df38-owner',
              machineId: 'df38-machine', installationId: resumeInstallation.installationId, role: 'manage', encryptionMode: 'plain' }),
            verifyMachineAdmissionCurrent: async signal => await verifyRequesterSessionMachineAdmissionCurrent({
              credentials: privateCredentials, sessionId, attribution, serverHttpBaseUrl: configuration.serverUrl, boundary, signal }),
          } });
        if (!originalRequester) throw new Error('Real retained requester admission refused');
        bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap: originalRequester.admitted, boundary });
        const custody = await originalRequester.admitted.bindExistingSession(sessionId);
        expect(Boolean(custody), 'Actual verified binding must publish original private custody').toBe(true);
        expect(privateCredentials.token === installedCredentials.token).toBe(sameBearerRecoveryUnavailable);
        // The member's Agent Session keeps its admitted custody for the Action it forwards.
        if (!memberManager) await originalRequester.admitted.dispose();
        retainedCustodyBound = true;
      }
      const installation = admittedControl ? await readOrCreateInstallationIdentity() : null;
      const createDaemon = () => startDaemonSessionControlRuntime({ machineId: 'df38-machine', serverId: 'df38-home',
        serverBaseUrl: configuration.serverUrl, credentials: installedCredentials ?? storage.credentials, api: resumeApi, daemonSessionMutationCustody: mutationCustody,
        connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
        getConnectedServiceRefreshCoordinator: () => null, getConnectedServiceQuotasCoordinator: () => null,
        trackedSessionsByKey: trackedSessions, spawnAwaiterByKey, spawnResultResolverByKey, spawnWebhookTimeoutByKey,
        getApiMachineForSessions: () => projectMachine ?? null, spawnResourceCleanupByKey, sessionAttachCleanupByKey,
        deviceLocalSecretStorage, connectedServicesRestartRequestedSessions: new Set(), beforeShutdown: async () => {},
        ...(admittedControl ? { externalActionAccountId: 'df38-owner',
          resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: managerHomeChanged ? 'replacement-home' : 'df38-home', machineId: 'df38-machine' }) } : {}),
        ...(nativeResume ? { externalActionAccountId: 'df38-owner',
          resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: retainedHomeIdentity, machineId: 'df38-machine' }) } : {}),
        ...(nativeResume || memberManager ? { connectedServiceRuntimeRegistry,
          ...(memberManager ? { createRequesterSessionRuntimeContext: createResumeRequesterRuntime } : {}),
          resolveRequesterSessionRuntimeContext: resolveRequesterRuntime,
          releaseRequesterSessionRuntimeContext: context => releaseUnretainedRequesterSessionRuntimeContext(context,
            [...trackedSessions.values()].map(tracked => tracked.requesterSessionRuntimeContext)) } : {}),
        onHappySessionWebhook, requestShutdown: () => {}, processEnv: { ...process.env } });
      daemon = await createDaemon();
      if (outcome === 'foreign-machine-stop') {
        const response = await originalFetch(`http://127.0.0.1:${daemon.controlPort}/stop-session`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-happier-daemon-token': daemon.controlToken },
          body: JSON.stringify({ sessionId }),
        });
        expect(response.status).toBe(200);
        expect(StopSessionResultSchema.parse(await response.json())).toEqual({
          status: 'incomplete', reason: 'explicit_stop_failed',
        });
        expect(metadataWrites, 'Local control may not claim Stop custody for a Session owned by another Machine').not.toHaveBeenCalled();
        return;
      }
      if (signedStop) {
        if (!installation) throw new Error('Expected installed Stop signer');
        const target = { kind: 'machine' as const, machineId: 'df38-machine' };
        const purpose = { kind: 'machine_rpc' as const, method: RPC_METHODS.STOP_SESSION, params: { sessionId } };
        const authorization = sealExternalActionRequesterAccountContextV1({
          authorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'signed-stop-root', binding: {
            accountId: 'df38-owner', custodianAccountId: 'df38-owner', authentication: { kind: 'account', tokenEpoch: 1 },
            accountEncryptionMode: 'plain', serverIdentityId: 'df38-home', machineId: 'df38-machine',
            installationId: installation.installationId, actionId: 'session.stop', requestId: sourceStop.requestId,
            target, requestEnvelopeDigest: 'a'.repeat(43),
          } }),
          credentials: { token: storage.credentials.token }, accountProofKeys: resolveAccountProofKeys(storage.credentials), purpose,
          invocation: { caller: { kind: 'host' }, surface: 'ui', authority: 'present_user' },
          ...await readOwnInstallationRecipient(installation), randomBytes: tweetnacl.randomBytes,
        });
        const admitted = await daemon.externalActionIngressOwner?.prepareRequesterAccountContext?.({ authorization, purpose });
        expect(admitted, JSON.stringify({ ingress: Boolean(daemon.externalActionIngressOwner), refusals: refusalDiagnostics?.mock.calls })).toBeTruthy();
        if (!admitted) throw new Error('Installed Stop requester unavailable');
        try {
          const result = await admitted.executor.execute('session.stop', { sessionId }, { surface: 'ui', authority: 'present_user',
            actionRequestId: sourceStop.requestId, externalActionExecutionAuthorization: admitted.authorization,
            externalActionTarget: target, serverId: 'df38-home' });
          expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
          const sessionReads = reads.mock.calls.filter(([url]) => new URL(String(url)).pathname === `/v2/sessions/${sessionId}`);
          expect(sessionReads.length).toBeGreaterThan(0);
          for (const [, config] of sessionReads) {
            const headers = AxiosHeaders.from(config?.headers);
            const resolved = decodeExternalActionResolvedTargetV1(String(headers.get(EXTERNAL_ACTION_RESOLVED_TARGET_HEADER) ?? ''));
            expect(headers.get(EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER), unsignedSessionReadStacks.join('\n')).toBe('signed-stop-root');
            expect(resolved).toEqual(target);
            expect(verifyExternalActionMachineRequestV1({ authorizationToken: 'signed-stop-root', effectActionId: 'session.stop',
              target, installationId: installation.installationId, requestId: sourceStop.requestId,
              method: 'GET', path: `/v2/sessions/${sessionId}`, publicKey: decodeBase64(installation.publicKey, 'base64url'),
              signature: String(headers.get(EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER) ?? ''),
            })).toBe(true);
            expect(headers.get(EXTERNAL_ACTION_EFFECT_ACTION_HEADER)).toBe('session.stop');
          }
          const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row.ownerMetadata);
          if (owner.t !== 'plain') throw new Error('Expected keyless Plain Stop owner');
          expect(readSessionExplicitStopV1FromMetadata(projectSessionOwnerCompatibilityViewV1({
            sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(JSON.parse(row.metadata!)), ownerMetadata: owner.v,
          }))).toEqual(outcome === 'signed-stop' ? sourceStop : null);
        } finally { await admitted.dispose(); }
        return;
      }
      // A committed person Stop is authored through the existing requester
      // service. Only its remote machine transport is replaced at the boundary.
      const callerRow = row;
      if (outcome === 'stopped-before-restart' || nativeResume && !automaticRetainedResume && outcome !== 'delayed-local-stop-resume') {
        await requestSessionStop({ stopIntent: 'explicit_stop', credentials: storage.credentials, idOrPrefix: sessionId });
        const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row.ownerMetadata);
        if (owner.t !== 'plain') throw new Error('Expected plain Stop owner metadata');
        heldStopBeforeResume = readSessionExplicitStopV1FromMetadata(projectSessionOwnerCompatibilityViewV1({
          sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(JSON.parse(row.metadata!)), ownerMetadata: owner.v,
        }));
        expect(heldStopBeforeResume).toMatchObject({ cause: 'explicit_stop' });
      }
      if (retainedSourceRefused) {
        // Invalidate only after the real admission/bind writer and explicit
        // Stop have settled, so every case exercises public cold recovery.
        if (outcome === 'retained-requester-withdrawn-resume') retainedSourceCurrent = false;
        if (outcome === 'retained-requester-foreign-home-resume') retainedHomeIdentity = 'srv_foreign_resume';
        if (outcome === 'retained-requester-incomplete-resume') {
          const path = requesterSessionCredentialPath({ happyHomeDir: storage.home, sessionId,
            attribution: { serverId: 'df38-home' } });
          const capsule: unknown = JSON.parse(await readFile(path, 'utf8'));
          if (!capsule || typeof capsule !== 'object' || !('homeServerIdentityId' in capsule)) {
            throw new Error('Real private custody writer omitted retained Home identity');
          }
          await replacePrivateBearerFile({ path, contents: JSON.stringify(Object.fromEntries(
            Object.entries(capsule).filter(([key]) => key !== 'homeServerIdentityId'),
          )) });
        }
        retainedSourceUnavailable = true;
      }
      if (outcome === 'stopped-before-restart' || outcome === 'manager-restart-resume') {
        await daemon.stopControlServer();
        daemon = await createDaemon();
      }
      const control = daemon;
      if (outcome === 'delayed-local-stop-resume') {
        localStop = originalFetch(`http://127.0.0.1:${control.controlPort}/stop-session`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-happier-daemon-token': control.controlToken },
          body: JSON.stringify({ sessionId }),
        });
        await Promise.race([stopWriteStarted.promise, localStop.then(async response => {
          throw new Error(`Stop completed before its controlled metadata write: ${response.status} ${await response.text()}`);
        })]);
      }
      const resumeOptions = { directory: storage.home, agentTarget: target,
        existingSessionId: sessionId, spawnNonce: 'fixlive22-exact-resume',
        executionAuthorization: { provenance: 'user_request', requestId: 'fixlive22-pending' },
        beforeSessionRunnerLaunch: async () => {
          beforePhysicalLaunchCalls += 1;
          if (outcome === 'retained-requester-automatic-home-replaced-in-hook-resume') {
            homeReplacementObserved = true;
            retainedHomeIdentity = 'srv_foreign_late_resume';
            retainedSourceUnavailable = true;
          }
          if (outcome === 'manager-replaced-at-launch-resume') {
            row = { ...row, manager: { sessionId: 'replacement-manager' } };
          }
          if (outcome === 'manager-stopped-at-launch-resume') await daemon!.stopSession(sessionId);
          const bootstrapDir = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
          const [file] = await readdir(bootstrapDir);
          if (!file) throw new Error('Real spawn omitted the runner bootstrap');
          storage.runnerBootstrapPath = join(bootstrapDir, file);
          const bootstrap = AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(storage.runnerBootstrapPath, 'utf8')));
          if (outcome === 'archive-during-explicit-resume') {
            // The live cleanup overlapped cold launch preparation. Exercise the
            // real Archive -> Stop path before the final native launch check.
            row = { ...row, active: true };
            expect(await setSessionArchivedState({ credentials: storage.credentials, idOrPrefix: sessionId, archived: true }))
              .toEqual({ ok: true, sessionId, archivedAt: 123 });
          }
          storage.runnerSpawn = (_args, environment) => {
            physicalLaunches += 1;
            if (outcome === 'child-failed' || outcome === 'manager-launch-failed-resume') throw new Error('Physical child creation failed');
            // Only the OS child is synthetic. The real daemon route consumes
            // the production bootstrap and publishes canonical runner custody.
            child = new ChildProcess();
            Object.defineProperty(child, 'pid', { value: storage.runnerWrapperPid });
            child.kill = () => true;
            // The synthetic runner is its own process: it never inherits the daemon's shared-host Session scope.
            report = hostedSessionScope.exit(() => Promise.resolve().then(async () => {
              const trackingKey = environment[SESSION_TRACKING_KEY_ENV];
              // The real host starts its command while the daemon consumes the
              // add acknowledgement. Observe the daemon's resulting registration.
              const tracked = await vi.waitFor(() => {
                const current = trackingKey ? trackedSessions.get(trackingKey as SessionTrackingKey)
                  : trackedSessionForSingleSessionProcess(trackedSessions, storage.runnerWrapperPid);
                expect(current).toBeDefined();
                return current!;
              });
              if (tracked.acceptedSpawnMarkerGate && !await tracked.acceptedSpawnMarkerGate) throw new Error('Real child custody was not accepted');
              lookupUnavailable = !nativeResume && outcome !== 'delayed-local-stop-resume'
                && outcome !== 'automation-forged-resume' && !managerResume;
              const response = await originalFetch(`http://127.0.0.1:${control.controlPort}/session-started`, {
                method: 'POST', headers: { 'content-type': 'application/json', 'x-happier-daemon-token': control.controlToken },
                // Like the real runner report, name the Session by the key its daemon spawn handed it.
                body: JSON.stringify({ sessionId, ...(trackingKey ? { trackingKey } : {}), metadata: createTestMetadata({ path: storage.home,
                  happyHomeDir: storage.home, hostPid: process.pid, startedBy: 'daemon', flavor: 'custom-acp',
                  runtimeDescriptorV1: bootstrap.launch?.runtimeDescriptorV1 }) }),
              });
              expect(response.status, await response.text()).toBe(200);
              if (lateHomeReplacement) return;
              if (managerResume) {
                // The synthetic OS runner sends the same authenticated open
                // report as its native adapter. Recording and observing it stay real.
                const authorityFilePath = environment[HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY];
                if (!authorityFilePath) throw new Error('Hosted runner omitted private service authority');
                const source = await createRunnerAgentSessionRuntimeSource({ happyHomeDir: storage.home,
                  publicReleaseRing: configuration.publicReleaseRing, authorityFilePath, expectedSessionId: sessionId,
                  occurrenceId: bootstrap.descriptor.occurrenceId, runtimeAuthority: bootstrap.descriptor.runtimeAuthority });
                if (!source?.attestSessionOpen) throw new Error('Missing hosted runner open reporter');
                try {
                  await source.attestSessionOpen({ phase: 'commit', request: { kind: 'create', sessionId, cwd: storage.home },
                    providerSessionId: null, signal: new AbortController().signal });
                } finally { await source.retire?.(); }
              }
              if (nativeResume) {
                if (retainedRequesterResume) {
                  const path = environment.HAPPIER_SESSION_REQUESTER_CREDENTIAL_FILE;
                  if (!path) throw new Error('Public resume omitted retained private credentials');
                  const originalSessionEnv = process.env.HAPPIER_SESSION_REQUESTER_SESSION_ID;
                  process.env.HAPPIER_SESSION_REQUESTER_SESSION_ID = sessionId;
                  try {
                    const credentials = await readRequesterSessionCredentialsForChild(path);
                    expect(credentials?.token === privateCredentials?.token, 'The child must retain the private bearer').toBe(true);
                    expect(credentials?.token === installedCredentials?.token, 'The child must not borrow daemon credentials').toBe(false);
                    expect(credentials?.requesterSessionCredentialScope?.requesterSession).toEqual({ sessionId,
                      homeServerIdentityId: 'srv_df38_owner', attribution: { serverId: 'df38-home', accountId: 'df38-owner',
                        machineId: 'df38-machine', installationId: resumeInstallation!.installationId },
                      machineAdmission: { custodianAccountId: 'df38-owner', role: 'manage' } });
                  } finally {
                    if (originalSessionEnv === undefined) delete process.env.HAPPIER_SESSION_REQUESTER_SESSION_ID;
                    else process.env.HAPPIER_SESSION_REQUESTER_SESSION_ID = originalSessionEnv;
                  }
                }
                // Consume the original actual SPAWN authority only after its
                // webhook adopts this exact resumed Session/runner. This is
                // resolved-native PluginExec, not a synthetic public process grant.
                const authorityFilePath = environment[HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY];
                if (!authorityFilePath) throw new Error('Resumed runner omitted its private service authority');
                const source = await createRunnerAgentSessionRuntimeSource({ happyHomeDir: storage.home,
                  publicReleaseRing: configuration.publicReleaseRing, authorityFilePath, expectedSessionId: sessionId,
                  occurrenceId: bootstrap.descriptor.occurrenceId, runtimeAuthority: bootstrap.descriptor.runtimeAuthority });
                if (!source) throw new Error('Missing original resumed runner source');
                const lifetime = new AbortController();
                let nativePhase = 'configured_launch';
                try {
                  const configured = await resolveAccountConfiguredAcpLaunchForAgent({ identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1,
                    agentTarget: target, startupRuntimeDescriptorV1: bootstrap.launch?.runtimeDescriptorV1 });
                  if (!configured) throw new Error('Missing retained configured ACP launch');
                  const launch = await configured.resolveHostLaunch({ cwd: storage.home });
                  nativePhase = 'runner_services';
                  const services = await source.createInvocationServices({ pluginId: bootstrap.descriptor.pluginId,
                    pluginVersion: bootstrap.descriptor.pluginVersion, agentId: bootstrap.descriptor.agentId,
                    occurrenceId: bootstrap.descriptor.occurrenceId, correlationId: sessionId,
                    processOwner: { kind: 'session', sessionId }, cwd: storage.home, environment: {},
                    providerBindingActive: false, signal: lifetime.signal, isOccurrenceCurrent: () => true });
                  nativePhase = 'native_admission';
                  const native = await authorizeResolvedAgentNativeExecLaunchForHost(services.exec,
                    { command: launch.command, args: [...launch.args], cwd: storage.home, env: launch.env }, lifetime.signal,
                    issueAgentNativeLaunchQualifierForHost(services.exec));
                  try {
                    nativePhase = 'native_process';
                    const os = await vi.importActual<typeof import('node:child_process')>('node:child_process');
                    const vendor = os.spawn(native.command, [...native.args], { cwd: native.cwd, env: native.env, stdio: 'ignore' });
                    const exitCode = await new Promise<number | null>((resolve, reject) => {
                      vendor.once('error', reject); vendor.once('exit', code => resolve(code));
                    });
                    expect(exitCode).toBe(0);
                  } finally { await native.release(); }
                } catch (error) {
                  // Never print a caught private plugin payload into retained test output.
                  const failure = readSessionPreparationFailureDiagnostic(error);
                  const ownData = (value: unknown, key: string): unknown => {
                    if (!value || typeof value !== 'object') return undefined;
                    try {
                      const descriptor = Object.getOwnPropertyDescriptor(value, key);
                      return descriptor && 'value' in descriptor ? descriptor.value : undefined;
                    } catch { return undefined; }
                  };
                  const code = ownData(error, 'code');
                  const p11 = refusalDiagnostics?.mock.calls.filter(([message]) =>
                    message === '[P11] Native execution admission refused').at(-1)?.[1];
                  const witness = {
                    isolationRefusal: code === 'agent_isolation_unavailable',
                    projectRequesterRefusal: code === 'project_requester_credentials_unavailable',
                    projectFiniteRefusal: code === 'project_finite_execution_unavailable',
                    nativeAuthorityRefusal: code === 'native_agent_privileged_effect_authority_unavailable',
                    nativeOutcomeUnknown: code === 'native_agent_privileged_effect_outcome_unknown',
                    nativeExecUnavailable: code === 'plugin_exec_native_launch_unavailable',
                    projectWorkspaceUnavailable: code === 'project_workspace_unavailable',
                    p11Phase: ownData(p11, 'phase') === 'native_execution_admission',
                    requesterUnavailable: ownData(p11, 'reason') === 'requester_authority_unavailable',
                    sessionRequesterUnavailable: ownData(p11, 'reason') === 'session_requester_unavailable',
                    memberIsolationRequired: ownData(p11, 'reason') === 'member_isolation_required',
                    workspaceNotReady: ownData(p11, 'reason') === 'workspace_not_ready',
                  };
                  throw new Error(`Resumed native launch failed (${nativePhase}: ${failure.originalCode}/${failure.reason}; ${JSON.stringify(witness)})`);
                } finally { lifetime.abort(); await source.retire?.(); }
              }
            }));
            void report.catch(() => {});
            return child;
          };
          return true;
        } } satisfies Parameters<typeof control.spawnSession>[0];
      const { executionAuthorization: _explicitAuthorization, ...automaticOptions } = resumeOptions;
      if (outcome === 'manager-restart-resume') {
        expect(await control.spawnSession(automaticOptions)).toMatchObject({ type: 'error' });
        expect(physicalLaunches).toBe(0);
        const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row.ownerMetadata);
        if (owner.t !== 'plain') throw new Error('Expected retained manager Stop after daemon recreation');
        expect(owner.v.runtime?.sessionExplicitStopV1).toEqual(sourceStop);
      }
      const resumeManagedChild = async () => {
        if (!installation) throw new Error('Expected installed manager signer');
        const targetMachine = { kind: 'machine' as const, machineId: 'df38-machine' };
        const agentStartContext = resolveCliAgentStartContextV1({ sessionId: managerId, machineId: 'df38-machine',
          directory: storage.home, backendTarget: { kind: 'backend', backendId: 'claude', sourceKind: 'built_in' },
          metadata: {}, starterDepth: 0, turnDepth: 1, callerPermissionMode: 'default', settings: accountSettingsParse({}), roles: {},
        });
        if (!agentStartContext || 'ok' in agentStartContext) throw new Error('Expected admitted manager context');
        const context: ActionExecutorContext = { surface: 'agent', authority: 'account_automation',
          actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'session.open': {
            ...(outcome === 'manager-settings-disabled-resume' ? { enabled: false } : {}),
            ...(outcome === 'manager-approval-required-resume' ? { approvalRequiredSurfaces: ['agent'] } : {}),
          } } }),
          actionRequestId: 'manager-resume-attempt', serverId: 'df38-home', callerPermissionMode: 'default',
          actionCaller: { kind: 'session', sessionId: managerId, starterDepth: 0, turnDepth: 1 },
          sessionInputSource: { sourceSessionId: managerId, sourceTurnId: 'manager-turn', via: 'action' },
          agentStartContext,
        };
        // A manager on another of this Account's Machines forwards Home's root through the
        // relay without a sealed requester box (#1060 QA9 row 3); this Machine spends its own
        // Account custody for that root, as for an original own-Account Action.
        const forwarded = outcome === 'manager-forwarded-resume';
        const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'manager-resume-root', binding: {
          accountId: requesterAccountId, custodianAccountId: 'df38-owner', authentication: { kind: 'account', tokenEpoch: 1 },
          accountEncryptionMode: 'plain', serverIdentityId: 'df38-home', machineId: 'df38-machine',
          installationId: installation.installationId, actionId: 'session.open', requestId: context.actionRequestId,
          ...(issuedManager ? { admittedMachineRole: memberManager ? 'use' : 'manage' } : {}), target: targetMachine, requestEnvelopeDigest: 'b'.repeat(43),
          sessionActionOrigin: resolveSessionRoleRpcOrigin(context),
          sessionActionSource: forwarded ? { machineId: 'df38-manager-machine', installationId: 'df38-manager-installation' }
            : { machineId: 'df38-machine', installationId: installation.installationId },
        } });
        const issuerAttribution = { serverId: 'df38-home', accountId: requesterAccountId, machineId: 'df38-machine',
          installationId: installation.installationId };
        const memberIssuer = issuedManager && memberManager ? await admitRequesterSessionBootstrap({ existingSessionId: managerId,
          bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: encodeStoredCredentials(managerRequesterCredentials) },
          boundary: { serverId: 'df38-home', serverHttpBaseUrl: configuration.serverUrl, happyHomeDir: storage.home,
            getObservedServerIdentityId: () => 'df38-home' }, context: { signal: requesterLifetime.signal,
            machineAdmission: SocketRpcMachineAdmissionContextV1Schema.parse({ actorAccountId: requesterAccountId, custodianAccountId: 'df38-owner',
              machineId: 'df38-machine', installationId: installation.installationId, role: 'use', encryptionMode: 'plain' }),
            verifyMachineAdmissionCurrent: async () => true } }) : null;
        if (issuedManager && memberManager && !memberIssuer) throw new Error('Real member manager admission refused');
        const issueAuthorization = async () => {
          const issued = memberIssuer ? await memberIssuer.admitted.projectExternalActionAuthorization(root, 'df38-home')
            : await projectRequesterAccountActionAuthorization({ authorization: root, serverIdentityId: 'df38-home', bootstrap: {
              credentials: storage.credentials, attribution: issuerAttribution, serverHttpBaseUrl: configuration.serverUrl,
              isCurrent: async () => true, getBoundSessionId: () => managerId } });
          if (!issued) throw new Error('Session issuer refused its own root');
          return { authorization: issued, dispose: async () => { await memberIssuer?.cleanupOnFailure(); } };
        };
        const authorization = forwarded ? root : sealExternalActionRequesterAccountContextV1({
          authorization: root,
          credentials: { token: managerRequesterCredentials.token }, accountProofKeys: resolveAccountProofKeys(managerRequesterCredentials), purpose: { kind: 'external_action' },
          ...await readOwnInstallationRecipient(installation), randomBytes: tweetnacl.randomBytes,
        });
        const admitted = issuedManager ? await issueAuthorization()
          : await control.externalActionIngressOwner?.prepareRequesterAccountContext?.({ authorization });
        expect(admitted, JSON.stringify(refusalDiagnostics?.mock.calls)).toBeTruthy();
        if (!admitted) throw new Error('Installed manager requester unavailable');
        try {
          const lifecycle = createSpawnNewSessionLifecycleActionHandler({
            ...(memberManager ? { serverId: 'df38-home' } : {}),
            stopSession: control.stopSession,
            awaitAgentSessionOpen: control.awaitAgentSessionOpen,
            spawnSession: options => {
            receivedResumeAuthorization = options.executionAuthorization;
            return control.spawnSession({ ...options, beforeSessionRunnerLaunch: resumeOptions.beforeSessionRunnerLaunch });
          } });
          // The issuer path reaches the lifecycle owner through the installed Machine RPC admission.
          const machineRpc = new RpcHandlerManager({ scopePrefix: 'df38-machine', encryptionMode: 'plain', logger: () => {},
            authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'df38-machine',
              resolveInstallationId: () => installation.installationId, resolveCustodianAccountId: async () => 'df38-owner',
              verifyMachineAdmission: async () => true }) });
          const installedLifecycle = createSpawnNewSessionLifecycleActionHandler({ serverId: 'df38-home',
            stopSession: control.stopSession, awaitAgentSessionOpen: control.awaitAgentSessionOpen,
            spawnSession: options => {
              receivedResumeAuthorization = options.executionAuthorization;
              return control.spawnSession({ ...options, beforeSessionRunnerLaunch: resumeOptions.beforeSessionRunnerLaunch });
            } });
          machineRpc.registerHandler(RPC_METHODS.SPAWN_HAPPY_SESSION, installedLifecycle);
          machineRpc.registerHandler(RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE, installedLifecycle);
          const deps = createCliActionDeps({ token: memberManager ? managerRequesterCredentials.token : storage.credentials.token, credentials: memberManager ? managerRequesterCredentials : storage.credentials,
            sessionId: managerId, serverId: 'df38-home', serverIdentityId: 'df38-home', mode: 'plain', ctx: null,
            externalActionMachineInstallationId: installation.installationId,
            externalActionMachineRequestPrivateKey: installation.privateKey,
            actionsSettingsProvider: createActionSettingsProvider({ scopeKey: resolveAccountSettingsScopeKey(storage.credentials),
              getAccountSettings: () => readRequesterAccountActionContext(admitted.authorization)?.accountSettingsContext?.settings ?? null }),
            machineActionDirectTargetTransport: { machineId: 'df38-machine', invoke: async (method, request, options) => {
              if (outcome === 'manager-shared-child-resume' || unownedChild) row = { ...row,
                effectiveAccess: { ...row.effectiveAccess, level: 'edit' } };
              managerHomeChanged = outcome === 'manager-home-replaced-resume';
              managerHomeUnavailable = outcome === 'manager-home-unavailable-resume';
              // The request already crossed the admission owner. Withdrawal
              // affects the next request while this accepted Resume finishes.
              managerRequesterRetired = outcome === 'manager-requester-retired-resume';
              if (issuedManager) return await machineRpc.invokeLocal(method, request, options);
              return lifecycle(request, { ...(options?.signal ? { signal: options.signal } : {}),
                ...(memberManager && originalRequester ? { requesterSessionBootstrap: originalRequester.admitted } : {}),
                ...(options?.localActionContext ? { localActionContext: options.localActionContext } : {}) });
            } },
          });
          return await createActionExecutor(deps).execute('session.open', { sessionId, serverId: 'df38-home', intent: 'resume',
            resumeRequest: { type: 'resume-session', sessionId, directory: storage.home, agentTarget: target },
          }, issuedManager ? projectAdmittedExternalActionMachineContext({ ...context, externalActionTarget: targetMachine,
            externalActionExecutionAuthorization: admitted.authorization, sessionActionOrigin: root.binding.sessionActionOrigin,
            verifyMachineAdmissionCurrent: async () => true }, 'df38-machine', 'plain')
            : { ...context, externalActionExecutionAuthorization: admitted.authorization, externalActionTarget: targetMachine });
        } finally { await admitted.dispose(); }
      };
      const resuming = outcome === 'automation-forged-resume'
        ? createSpawnNewSessionLifecycleActionHandler({ spawnSession: options => control.spawnSession({ ...options,
            beforeSessionRunnerLaunch: resumeOptions.beforeSessionRunnerLaunch }) })({
            type: 'resume-session', sessionId, directory: storage.home, agentTarget: target,
            executionAuthorization: resumeOptions.executionAuthorization,
          }, { localActionContext: { surface: 'rpc', authority: 'account_automation' } })
        : managerResume ? resumeManagedChild()
        : outcome === 'stopped-before-restart' || outcome === 'archived-before-launch' || automaticRetainedResume ? daemon.spawnSession(automaticOptions)
        : nativeResume || outcome === 'delayed-local-stop-resume'
        ? requestInactiveSessionResume({ credentials: storage.credentials, sessionId, requestId: 'resume-after-committed-stop',
            rawSession: callerRow, metadata: callerMetadata, executionAuthority: 'present_user',
            spawnSession: options => {
              receivedResumeAuthorization = options.executionAuthorization;
              return daemon!.spawnSession({ ...options,
                beforeSessionRunnerLaunch: resumeOptions.beforeSessionRunnerLaunch });
            },
          })
        : daemon.spawnSession(resumeOptions);
      if (outcome === 'delayed-local-stop-resume') {
        // The controlled Home write is still pending. Resume must join the
        // daemon's existing Stop barrier before entering native preparation.
        await new Promise(resolve => setTimeout(resolve, 100));
        expect(beforePhysicalLaunchCalls).toBe(0);
        releaseStopWrite.resolve();
        expect((await localStop!).status).toBe(200);
      }
      const result = await resuming;
      await report;
      if (automaticRetainedResume && !lateHomeReplacement) {
        expect(automaticDaemonSessionReadRefusals, 'Automatic persisted-state reads must retain the private requester').toBe(0);
        expect(automaticPrivateSessionReads).toBeGreaterThan(0);
        expect(result).toMatchObject({ type: 'success', sessionId });
      }
      if (retainedSourceRefused || lateHomeReplacement) {
        if (lateHomeReplacement) {
          expect(homeReplacementObserved, 'Home replacement must occur at the actual admission or launch boundary').toBe(true);
          expect(privateSessionReadsAfterHomeReplacement).toBe(0);
          expect(automaticDaemonSessionReadRefusals).toBe(0);
          expect(result).toMatchObject({ type: 'error', errorCode: outcome === 'retained-requester-automatic-home-replaced-during-read-resume'
            ? 'DAEMON_RPC_UNAVAILABLE' : 'SPAWN_VALIDATION_FAILED',
            errorDetail: { kind: 'launch_error', code: 'requester_session_custody_unavailable' } });
        } else expect(result).toMatchObject({ ok: false, code: 'requester_session_custody_unavailable' });
        expect(beforePhysicalLaunchCalls).toBe(outcome === 'retained-requester-automatic-home-replaced-in-hook-resume' ? 1 : 0);
        expect(physicalLaunches).toBe(0);
        // A Home change during the admission read can precede its catalog
        // preparation. The refusal still prevents native preparation/launch.
        if (outcome !== 'retained-requester-automatic-home-replaced-during-read-resume') expect(accountPreparationAfterSourceLoss).toBe(0);
        if (sameBearerRecoveryUnavailable) expect(retainedRecoverySettingsRefusals).toBeGreaterThan(0);
        const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row.ownerMetadata);
        if (owner.t !== 'plain') throw new Error('Expected the original held Stop after refused recovery');
        expect(readSessionExplicitStopV1FromMetadata(projectSessionOwnerCompatibilityViewV1({
          sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(JSON.parse(row.metadata!)), ownerMetadata: owner.v,
        }))).toEqual(heldStopBeforeResume);
        return;
      }
      if (nativeResume) {
        expect(result, JSON.stringify(result)).toMatchObject(automaticRetainedResume ? { type: 'success', sessionId } : { ok: true });
        const observed: { pid: number; definitionId: string } = JSON.parse(await readFile(nativeObservedPath, 'utf8'));
        expect(observed.definitionId).toBe('alpha');
        expect(Number.isSafeInteger(observed.pid) && observed.pid > 0).toBe(true);
        expect(await readProcessIdentityByPid(observed.pid)).toBeNull();
      }
      if (outcome === 'archive-during-explicit-resume') {
        expect(result).toMatchObject({ type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' });
        expect(physicalLaunches).toBe(0);
        expect(row.archivedAt).toBe(123);
        return;
      }
      if (outcome === 'archived-before-launch' || outcome === 'automation-forged-resume') {
        expect(result).toMatchObject({ type: 'error' });
        expect(physicalLaunches).toBe(0);
        return;
      }
      if (managerResume && !successfulManagerResume) {
        const errorCode = outcome === 'manager-settings-disabled-resume' ? 'action_disabled'
          // The real approval owner also requires an accepted original for a durable proposal.
          : outcome === 'manager-approval-required-resume' ? 'approval_origin_unavailable'
          : outcome === 'manager-person-hold-resume' ? 'held_by_person'
          // The launch owner's typed refusal reaches the manager unchanged.
          : outcome === 'manager-launch-failed-resume' ? 'CHILD_EXITED_BEFORE_WEBHOOK'
          : outcome === 'manager-stopped-at-launch-resume' ? 'intent_changed'
          : outcome === 'manager-home-unavailable-resume' ? 'project_requester_home_unavailable' : 'manager_resume_authority_unavailable';
        expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode });
        expect(physicalLaunches).toBe(outcome === 'manager-launch-failed-resume' ? 1 : 0);
        // Refused before any clear: Home accepted no owner-metadata write from the daemon, except the person's own new Stop.
        const stoppedAtLaunch = outcome === 'manager-stopped-at-launch-resume';
        if (!stoppedAtLaunch) expect(acceptedMetadataBearers).toEqual([]);
        const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row.ownerMetadata);
        if (owner.t !== 'plain') throw new Error('Expected held manager-child owner metadata');
        expect(readSessionExplicitStopV1FromMetadata(projectSessionOwnerCompatibilityViewV1({
          sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(JSON.parse(row.metadata!)), ownerMetadata: owner.v,
        }))).toMatchObject(stoppedAtLaunch ? { cause: 'explicit_stop' } : sourceStop);
        return;
      }
      if (outcome === 'stopped-before-restart') {
        expect(result).toMatchObject({ type: 'error' });
        expect(physicalLaunches).toBe(0);
        const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row.ownerMetadata);
        if (owner.t !== 'plain') throw new Error('Expected plain held owner metadata');
        expect(readSessionExplicitStopV1FromMetadata(projectSessionOwnerCompatibilityViewV1({
          sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(JSON.parse(row.metadata!)), ownerMetadata: owner.v,
        }))).toMatchObject({ cause: 'explicit_stop' });
        return;
      }
      expect(physicalLaunches, JSON.stringify({ result, beforePhysicalLaunchCalls, receivedResumeAuthorization })).toBe(1);
      if (outcome !== 'child-failed') {
        expect(result, JSON.stringify(result)).toMatchObject(!automaticRetainedResume && (nativeResume || outcome === 'delayed-local-stop-resume' || managerResume)
          ? { ok: true } : { type: 'success', sessionId });
        expect([...trackedSessions.values()]).toContainEqual(expect.objectContaining({ happySessionId: sessionId, sessionRunnerPid: process.pid }));
        if (nativeResume || outcome === 'delayed-local-stop-resume' || managerResume) {
          const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(row.ownerMetadata);
          if (owner.t !== 'plain') throw new Error('Expected plain owner metadata');
          expect(readSessionExplicitStopV1FromMetadata(projectSessionOwnerCompatibilityViewV1({
            sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(JSON.parse(row.metadata!)), ownerMetadata: owner.v,
          }))).toBeNull();
          if (managerResume) expect(receivedResumeAuthorization).toBeUndefined();
          if (managerResume) {
            // The clear is signed by the admitted requester's own credential: the sealed requester
            // bearer, or the installed own custody only when a forwarded manager spends its own Account.
            const expectedBearer = `Bearer ${(outcome === 'manager-forwarded-resume' || issuedManager && !memberManager ? storage.credentials : managerRequesterCredentials).token}`;
            expect(acceptedMetadataBearers.length).toBeGreaterThan(0);
            expect(acceptedMetadataBearers.every(bearer => bearer === expectedBearer)).toBe(true);
            if (memberManager) expect(acceptedMetadataBearers).not.toContain(`Bearer ${storage.credentials.token}`);
          }
        }
      } else expect(result).toMatchObject({ type: 'error', errorCode: 'CHILD_EXITED_BEFORE_WEBHOOK' });
    } finally {
      await cleanup();
    }
  });

  it.each(['default', 'explicit', 'unsupported_binding', 'admitted_home_unavailable', 'admitted_requester_refused', 'cancelled_at_launch'] as const)('admits a configured definition from the Action front door to the launch boundary (%s)', async scenario => {
    const previousIo = storage.io.getMockImplementation();
    const actualIo = await vi.importActual<typeof import('socket.io-client')>('socket.io-client');
    storage.io.mockImplementation(actualIo.io);
    const requesterChannel = requesterHome;
    const restoreRequestAdapter = installAxiosRequestMethodAdapter();
    const installation = await readOrCreateInstallationIdentity();
    const machine = new ApiMachineClient(storage.credentials.token, { id: 'df38-machine', encryptionMode: 'plain',
      metadata: fixtureMachineMetadata(), metadataVersion: 1, daemonState: null, daemonStateVersion: 0 }, undefined,
      { resolveCurrentServerIdentityId: () => 'srv_df38_owner' });
    await activateSessionsRoleForMachineClient(machine, machine.setRPCHandlers({
      spawnSession: async () => { throw new Error('The configured Agent uses the installed direct spawn transport'); },
      stopSession: async () => true, requestShutdown() {},
    }));
    const closePreflight = await installMachineReadinessRelay(requesterChannel, machine);
    const withModel = scenario === 'explicit';
    const unsupportedBinding = scenario === 'unsupported_binding';
    const cancellation = new AbortController();
    const definitionId = withModel ? 'beta' : 'alpha';
    const target = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1,
      definitionId });
    let reachedLaunch = false;
    let admissionChecks = 0;
    let daemonResult: unknown;
    const boundaryReads: string[] = [];
    const createdSessionId = 'cfix54actionfront000000001';
    let createdSession: V2SessionByIdResponse['session'] | undefined;
    installFixtureSessionMetadataWrites(createdSessionId, () => createdSession, session => { createdSession = session; });
    const snapshot = getActiveAccountSettingsSnapshot();
    if (snapshot?.acpCatalog?.status !== 'ready') throw new Error('Expected the configured ACP fixture');
    const savedCatalog = snapshot.acpCatalog;
    // A definition saved by another client is newer than the daemon's last ready projection.
    resetActiveAccountSettingsSnapshotForTests();
    setActiveAccountSettingsSnapshot({ ...snapshot,
      acpCatalog: { status: 'ready', revision: 3, record: { v: 1, definitions: [] } } });
    expect(getActiveAccountSettingsSnapshot()?.acpCatalog).toMatchObject({ record: { definitions: [] } });
    const reads = vi.spyOn(axios, 'get').mockImplementation(async url => {
      const path = new URL(String(url)).pathname;
      boundaryReads.push(path);
      if (path === '/v1/account/profile') return homeResponse({ id: 'df38-owner' });
      if (path === '/v1/account/encryption') return homeResponse({ mode: 'plain', updatedAt: 1 });
      if (path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: snapshot.settings }, version: 4 });
      if (path === '/v1/account/settings') return homeResponse({ settings: null, settingsVersion: 0 });
      if (path === '/v1/machines/df38-machine') return homeResponse({ machine: {
        ...createAvailableSessionSpawnMachineSnapshot('df38-machine'), installationId: installation.installationId,
        metadata: encodePlainMachineStoredContent(fixtureMachineMetadata()), metadataVersion: 1, daemonState: null, daemonStateVersion: 0,
        access: { custodian: { accountId: 'df38-owner', displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' },
      } });
      if (path === '/v1/account/entity-rows/acp') return homeResponse({ status: 'present', revision: savedCatalog.revision,
        content: { t: 'plain', v: savedCatalog.record } });
      const catalog = readFixtureCatalogResponse(path);
      if (catalog) return catalog;
      if (path === '/v1/account/encryption/currentness') return homeResponse(createAccountEncryptionCurrentnessFixture({ mode: 'plain' }));
      if (createdSession && path === `/v2/sessions/${createdSession.id}`) return homeResponse({ session: createdSession });
      throw new Error(`Unexpected FIX54 Home read ${path}`);
    });
    const network = vi.spyOn(axios, 'post').mockImplementation(async (url, body: unknown, config) => {
      const path = new URL(String(url)).pathname;
      const availability = readBundledPluginAvailabilityHttpFixture(path, body);
      if (availability) return homeResponse(availability);
      boundaryReads.push(path);
      if (path === '/v1/machines/df38-machine/admission/verify') return machineAdmissionResponse(body, installation);
      if (path === '/v1/home/governance/get') return homeResponse({ homeDefaults: null });
      if (path === '/v2/sessions/lookup-by-tags') return homeResponse({ sessions: [] });
      if (path === '/v1/sessions') {
        createdSession = createFixturePlainSession(body, createdSessionId);
        return fixturePlainSessionBirthResponse(createdSession, config);
      }
      if (path.endsWith('/access-key')) return homeResponse({ success: true });
      throw new Error(`Unexpected FIX54 Home read ${path}`);
    });
    vi.stubGlobal('fetch', async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/profile') return new Response(JSON.stringify({ id: 'df38-owner' }), { status: 200 });
      if (path === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {
        sharing: { enabled: true, session: { enabled: true } } }, capabilities: {
        encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' },
      } }));
      throw new Error(`Unexpected FIX54 Home fetch ${path}`);
    });
    try {
      const handler = createSpawnNewSessionLifecycleActionHandler({ spawnSession: async options => {
        const input = params(definitionId, async () => {
          reachedLaunch = true;
          if (scenario === 'cancelled_at_launch') cancellation.abort();
          return false;
        });
        const result = await executeSpawnSessionRequest({ ...input, options: { ...options,
          beforeSessionRunnerLaunch: input.options.beforeSessionRunnerLaunch,
          verifyRequesterMachineAdmissionCurrent: async () => {
            admissionChecks += 1;
            // Machine withdrawal affects the next admission. An accepted start
            // reaches local launch custody without asking the Machine again.
            if (admissionChecks > 1 && scenario === 'admitted_home_unavailable') {
              throw Object.assign(new Error('Home unavailable'), { response: { status: 503 } });
            }
            return scenario !== 'admitted_requester_refused' || admissionChecks === 1;
          } } });
        daemonResult = result;
        return result;
      } });
      const deps = createCliActionDeps({ token: storage.credentials.token, credentials: storage.credentials,
        sessionId: '', mode: 'plain', ctx: null,
        sessionSpawnDirectTargetTransport: createMachineSessionDirectTargetTransport({ machineId: 'df38-machine',
          spawnLifecycleHandler: handler }) });
      const result = await createActionExecutor(deps).execute('session.spawn_new', {
        creationKey: `fix54-${scenario}`,
        executionTarget: { serverId: 'df38-home', machineId: 'df38-machine' },
        directory: { kind: 'path', path: storage.home }, agentTarget: target,
        connectedServices: { v: 2, bindingsByServiceId: unsupportedBinding ? {
          'happier.agent.claude/claude-subscription': { source: 'connected', selection: 'profile', profileId: 'unsupported-account' },
        } : {} }, permissionMode: 'default',
        ...(withModel ? { modelSelection: { v: 1, updatedAt: 1,
          ref: { agentTargetKey: buildBackendTargetKeyV2(target), providerConnectionId: null, modelId: 'free/model' } } } : {}),
      }, { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' }, signal: cancellation.signal });
      const observed = { result, daemonResult, boundaryReads, reachedLaunch };
      expect(observed, JSON.stringify(observed)).toMatchObject(unsupportedBinding ? { reachedLaunch: false,
        daemonResult: { type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED' },
        result: { ok: false, errorCode: 'spawn_failed', details: { type: 'error', code: 'spawn_failed',
          launchError: { code: 'connected_service_qualified_purpose_authority_unavailable' } } },
      // Local cancellation after dispatch retains the existing unknown outcome.
      } : scenario === 'cancelled_at_launch' ? { reachedLaunch: true,
        result: { ok: true, result: { type: 'pending', retryWithSameCreationKey: true, outcome: 'unknown' } },
      } : { reachedLaunch: true, daemonResult: { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' } });
      expect(admissionChecks).toBe(1);
      expect(boundaryReads).toContain('/v1/account/entity-rows/acp');
    } finally {
      await closePreflight(); await machine.shutdown();
      if (previousIo) storage.io.mockImplementation(previousIo); else storage.io.mockReset();
      reads.mockRestore(); network.mockRestore();
      restoreRequestAdapter();
    }
  });

  it('reads retained bundled Agent resources from the admitted development source root', async () => {
    const registration = [...runtime.registry.agentRuntimesByAgentId.values()]
      .find(value => value.pluginId === CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1.pluginId);
    const binding = registration?.sessionRunnerFactoryBinding;
    const createServices = runtime.registry.createRetainedRunnerAgentInvocationServices;
    if (!binding || !createServices) throw new Error('Expected real admitted retained Agent services');
    const lifetime = new AbortController();
    try {
      const invocation = await createServices({ binding, sessionId: 'cdf41resources000000000001',
        runnerSnapshotIdentity: `path:${process.cwd()}`,
        correlationId: 'df41-retained-resource', cwd: storage.home, environment: {},
        providerBindingActive: false, signal: lifetime.signal, isOccurrenceCurrent: () => true });
      const resource = await invocation.services.resources.read('brand-icon');
      expect(resource).toMatchObject({ kind: 'asset', contentType: 'image/png' });
      expect(resource.bytes).toEqual(new Uint8Array(await readFile(new URL(
        '../../../../../packages/plugins/custom-acp/assets/brand.png', import.meta.url))));
    } finally {
      lifetime.abort();
    }
  });

  it.each([
    { definitionId: 'alpha', failure: null, earlyExit: false },
    { definitionId: 'beta', failure: null },
    { definitionId: 'claude-action', failure: null },
    { definitionId: 'claude-ui', failure: null },
    { definitionId: 'alpha', failure: null, ordinaryPlacement: 'unassociated' },
    { definitionId: 'alpha', failure: null, ordinaryPlacement: 'associated' },
    { definitionId: 'alpha', failure: null, ordinaryPlacement: 'associated', secretPrecedence: 'project' },
    { definitionId: 'alpha', failure: null, ordinaryPlacement: 'associated', secretPrecedence: 'profile' },
    { definitionId: 'alpha', failure: null, ordinaryPlacement: 'associated', secretPrecedence: 'invocation' },
    { definitionId: 'alpha', failure: 'registry_miss' },
    { definitionId: 'alpha', failure: 'custody_mismatch' },
    { definitionId: 'alpha', failure: 'authority_refusal' },
    { definitionId: 'alpha', failure: null, earlyExit: true },
  ] as const)('carries qualified $definitionId runner preparation through the real daemon route ($failure, $ordinaryPlacement; secret precedence: $secretPrecedence; early exit: $earlyExit)', async scenario => {
    const { definitionId, failure } = scenario;
    const lifecycleCase = 'earlyExit' in scenario;
    const earlyExit = lifecycleCase && scenario.earlyExit;
    const ordinaryPlacement = 'ordinaryPlacement' in scenario ? scenario.ordinaryPlacement : undefined;
    const secretPrecedence = 'secretPrecedence' in scenario ? scenario.secretPrecedence : undefined;
    const secretSources = ['project', 'profile', 'invocation'] as const;
    const secretRef = (source: typeof secretSources[number]) => formatSharedSavedSecretRefV1(`native-${source}-secret`);
    const secretValue = (source: typeof secretSources[number]) => `private-${source}-value`;
    const profile = ProfileRecordV1Schema.parse({ v: 1, id: 'native-profile', enabled: true, promptStack: [],
      secretBindings: { TOKEN: secretRef('profile') }, definition: { kind: 'legacy', profile: AIBackendProfileSchema.parse({
        id: 'native-profile', name: 'Native Profile', envVarRequirements: [{ name: 'TOKEN', kind: 'secret', required: true }],
      }) } });
    const storedProfile = { revision: 1, content: sealProfileRecordContentV1({
      writePolicy: admitAccountWritePolicy({ mode: 'plain' }), mode: 'plain', material: null, record: profile }) };
    const originalCredentials = storage.credentials;
    storage.credentials = { token: `e30.${Buffer.from(JSON.stringify({ sub: 'df38-owner', session: 'ordinary-owner-terminal' })).toString('base64url')}.fixture`, encryption: null };
    storage.persistedToken = storage.credentials.token;
    storage.ordinaryStoredCredentials = true;
    const originalSnapshot = getActiveAccountSettingsSnapshot();
    if (!originalSnapshot) throw new Error('Missing original owner fixture settings');
    setActiveAccountSettingsSnapshot({ ...originalSnapshot, scopeKey: resolveAccountSettingsScopeKey(storage.credentials) });
    if (ordinaryPlacement === 'associated') {
      await mkdir(join(storage.home, '.happier'), { recursive: true });
      await writeFile(join(storage.home, '.happier/project.json'), JSON.stringify({ version: 1,
        ...(secretPrecedence ? { environmentVariables: [{ name: 'TOKEN', kind: 'secret', required: true }] } : {}) }));
    }
    const spawnApi = await ApiClient.create(storage.credentials);
    const builtInClaude = definitionId.startsWith('claude-');
    const requesterChannel = requesterHome;
    const actualSockets = await vi.importActual<typeof import('socket.io-client')>('socket.io-client');
    const fatal = vi.spyOn(logger, 'fatal').mockImplementation(() => {});
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('df41-child-exit'); });
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    const debug = vi.spyOn(logger, 'debug');
    const startupInfo = vi.spyOn(logger, 'info');
    const constructionInfo = vi.spyOn(logger, 'infoFile');
    const refusalLog = vi.spyOn(logger, 'warnLocalFile');
    const retainedServicesDescriptor = Object.getOwnPropertyDescriptor(runtime.registry, 'createRetainedRunnerAgentInvocationServices');
    const actualFetch = globalThis.fetch;
    const networkSpies: Array<{ mockRestore(): void }> = [];
    networkSpies.push({ mockRestore: installAxiosRequestMethodAdapter() });
    const daemonServiceDeliveries: Array<{ request: ReturnType<typeof AgentRuntimeDaemonServiceRequestV1Schema.parse>;
      response: ReturnType<typeof AgentRuntimeDaemonServiceResponseV1Schema.parse> }> = [];
    const daemonServiceObservations: Array<{ operation: string; status: number; ok: boolean; errorCode?: string }> = [];
    const homeObservations: Array<{ method: string; path: string }> = [];
    let daemon: Awaited<ReturnType<typeof startDaemonSessionControlRuntime>> | undefined;
    const daemonMutationCustody = createDaemonSessionMutationCustody({ credentials: storage.credentials });
    const snapshot = getActiveAccountSettingsSnapshot();
    if (!snapshot) throw new Error('Expected the admitted fixture Account');
    const rawSettings = { ...snapshot.settings };
    setActiveAccountSettingsSnapshot({ ...snapshot, rawSettings, loadedAtMs: Date.now(),
      settings: accountSettingsParse(rawSettings),
      mcpServerCatalog: { status: 'ready', authority: 'active', revision: 1, diagnostics: [],
        catalog: McpServerCatalogV1Schema.parse({ v: 1, servers: [], bindings: [] }) },
      promptLibraryCatalog: { status: 'ready', rows: PromptLibraryCatalogKeyV1Schema.options
        .map(key => ({ record: emptyPromptLibraryRecordV1(key, 1), revision: 1 })), tombstones: [], diagnostics: [] } });
    const initialProcessOwner = process.env[PROCESS_OWNER_ENV_KEY];
    const daemonEnvironment = { ...process.env, HAPPIER_ACCOUNT_SETTINGS_MODE: 'auto',
      ...(builtInClaude ? { PATH: `${storage.home}${delimiter}${process.env.PATH ?? ''}` } : {}) };
    vi.stubEnv(PROCESS_OWNER_ENV_KEY, initialProcessOwner);
    storage.runnerCommand = `${process.execPath} ${join(process.cwd(), 'src', 'index.ts')}`;
    // The managed Linux launch has an OS wrapper and a distinct Session runner.
    // Model those process identities at the OS boundary instead of making the
    // worker stand in for both roles, which skips canonical child adoption.
    storage.runnerWrapperPid = process.pid + 1_000_000;
    storage.sourceChecks = [];
    storage.runnerLaunches = [];
    let sessionId = 'cdf41qualified000000000001';
    let sessionRow: V2SessionByIdResponse['session'] = createSessionNotificationContextFixture(sessionId);
    let earlyExitStartingAt: number | undefined;
    let bornStartingAt: number | undefined;
    let acceptedRunningAt: number | undefined;
    const trackedSessions = new Map<SessionTrackingKey, TrackedSession>();
    const installation = await readOrCreateInstallationIdentity();
    const connectedServiceRuntimeRegistry = new ConnectedServiceRuntimeRegistry();
    let requester: RequesterSessionRuntimeContext | null = null;
    let requesterRecoveryStage = 'not_requested';
    const createRequesterRuntime = (bootstrap: Parameters<typeof createRequesterSessionRuntimeContext>[0]['bootstrap']) =>
      createRequesterSessionRuntimeContext({ providerAccountUsageStore: createProviderAccountUsageStore(), bootstrap, activeServerDir: configuration.activeServerDir,
        connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
        resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', coordinatorInput: {
          machineId: 'df38-machine', machineIdProvider: () => 'df38-machine', runtimeId: 'fix63-runtime', happyHomeDir: storage.home,
          logger: { debug() {}, info() {}, warn() {} }, processEnv: { NODE_ENV: 'test',
            HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
          trackedSessionsByKey: trackedSessions, connectedServiceRuntimeRegistry,
          connectedServiceAuthGroupPreTurnSwitchCoordinator: daemon?.connectedServiceAuthGroupPreTurnSwitchCoordinator } });
    const resolveRequesterRuntime = createRequesterSessionRuntimeContextResolver({
      trackedSessions,
      getCreateRuntime: () => async bootstrap => {
        requesterRecoveryStage = 'runtime';
        requester = await createRequesterRuntime(bootstrap);
        requesterRecoveryStage = requester ? 'ready' : 'runtime_refused';
        return requester;
      },
      recoverBootstrap: async ({ sessionId: id, attribution }) => {
        if (id !== sessionId) return null;
        requesterRecoveryStage = 'bootstrap';
        const bootstrap = await resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: storage.home,
          serverId: 'df38-home', sessionId: id, serverHttpBaseUrl: configuration.serverUrl,
          ...(attribution ? { expectedAttribution: attribution } : {}),
          legacyOwnerCredentials: storage.credentials, machineAdmissionBoundary: { machineId: 'df38-machine',
            daemonToken: storage.credentials.token, isHomeCurrent: () => true, readInstallation: () => installation } });
        if (!bootstrap) requesterRecoveryStage = 'bootstrap_refused';
        return bootstrap;
      },
    });
    await writeStoredCredentialsForServerId('df38-home', storage.credentials);
    const installedCredentials = await readStoredCredentialsForServerId('df38-home');
    if (!installedCredentials) throw new Error('Missing installed credentials');
    const finite = createInstalledProjectFiniteRuntime({ api: spawnApi, credentials: installedCredentials,
      externalActionAccountId: 'df38-owner', finiteServerId: 'df38-home', finiteServerHttpBaseUrl: configuration.serverUrl,
      nativeIo: createProjectNativeIo(), successHomeDir: join(storage.home, 'project-success'),
      registeredMachineId: 'df38-machine', admission: createProjectWorkerAdmission({ machineId: 'df38-machine',
        admissionDrain: createDaemonAdmissionDrain(), readPolicy: async () => ({ status: 'ready', policy: { accepting: true, runAtMost: 1 }, source: 'default', metadataVersion: 1 }) }),
      // This daemon and its synthetic child share Vitest's environment, unlike
      // real processes. Read the daemon-owned file at the filesystem boundary;
      // the child's private credential environment must not retarget that host.
      isCurrent: async () => sameStoredCredentials(installedCredentials, decodeStoredCredentials(JSON.parse(
        await readFile(join(configuration.serversDir, 'df38-home', 'access.key'), 'utf8')))),
      prepareBetween: async () => { throw new Error('No workspace transfer expected'); },
      resolveCurrentMachineExecutionOriginContext: async () => null });
    const projectMachine = new ApiMachineClient(storage.credentials.token, { id: 'df38-machine', encryptionMode: 'plain',
      dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER, metadata: fixtureMachineMetadata(), metadataVersion: 1, daemonState: null, daemonStateVersion: 0 },
      undefined, { createProjectFiniteRuntime: finite });
    await activateSessionsRoleForMachineClient(projectMachine, projectMachine.setRPCHandlers({ spawnSession: async () => { throw new Error('No replacement Session expected'); },
      stopSession: async () => true, requestShutdown() {} }));
    const closePreflight = await installMachineReadinessRelay(requesterChannel, projectMachine);
    const spawnAwaiterByKey = new Map<SessionTrackingKey, (session: TrackedSession) => void>();
    const spawnResultResolverByKey: ExecuteSpawnSessionRequestParams['spawnResultResolverByKey'] = new Map();
    const spawnWebhookTimeoutByKey = new Map<SessionTrackingKey, NodeJS.Timeout>();
    const spawnResourceCleanupByKey: ExecuteSpawnSessionRequestParams['spawnResourceCleanupByKey'] = new Map();
    const sessionAttachCleanupByKey: ExecuteSpawnSessionRequestParams['sessionAttachCleanupByKey'] = new Map();
    const deviceLocalSecretStorage = await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
    const exitSettlements: Promise<void>[] = [];
    const observeChildExit = createOnChildExited({ trackedSessionsByKey: trackedSessions, spawnResourceCleanupByKey,
      sessionAttachCleanupByKey, getApiMachineForSessions: () => null });
    const onChildExited: typeof observeChildExit = (pid, exit) => {
      const settlement = observeChildExit(pid, exit);
      exitSettlements.push(settlement);
      return settlement;
    };
    const onHappySessionWebhook = createOnHappySessionWebhook({ trackedSessionsByKey: trackedSessions, spawnAwaiterByKey,
      deviceLocalSecretStorage,
      getParentPidFn: pid => pid === process.pid ? storage.runnerWrapperPid : null });
    let child: ChildProcess | undefined;
    let borrowed: Awaited<ReturnType<typeof prepareRequesterSessionBootstrap>> | undefined;
    const actualKill = process.kill;
    networkSpies.push(vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (storage.runnerCommand && (Math.abs(pid) === process.pid || Math.abs(pid) === storage.runnerWrapperPid)) {
        if (signal !== 0) throw new Error('A synthetic runner must never signal the Vitest worker');
        if (pid < 0 || storage.runnerExited) throw Object.assign(new Error('Synthetic runner is absent'), { code: 'ESRCH' });
        return true;
      }
      return actualKill(pid, signal);
    }));
    const terminateActualProcess = processTermination.terminateProcessTree;
    networkSpies.push(vi.spyOn(processTermination, 'terminateProcessTree').mockImplementation(async (processToStop, options) => {
      if (processToStop !== child) return await terminateActualProcess(processToStop, options);
      storage.runnerExited = true;
      if (child) { child.exitCode = 0; child.emit('exit', 0, null); }
    }));
    const features = FeaturesResponseSchema.parse({ features: { sessions: { enabled: true },
      sharing: { enabled: true, session: { enabled: true } } }, capabilities: {
      serverIdentity: { serverIdentityId: 'srv_df38_owner' },
      accountStoredContentCompatibility: { v: 1, minimumProtocolVersion: 2,
        currentProtocolVersion: CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION,
        declarationTransport: 'http-header-and-socket-auth-v1' },
      encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' },
      session: { runtimeActivity: { protocolVersion: 2 }, publisherAuthority: { protocolVersion: 1 } },
    } });
    const workspaceRow = ProjectAccountRowV1Schema.parse({ key: { kind: 'workspace-ref', serverId: 'df38-home', id: 'df41-workspace' },
      revision: 1, content: { t: 'plain', v: { key: { kind: 'workspace-ref', serverId: 'df38-home', id: 'df41-workspace' },
        value: { id: 'df41-workspace', serverId: 'df38-home', machineId: 'df38-machine', rootPath: storage.home,
          projectKey: 'df41-project', createdAtMs: 1 } } } });
    const activity = createSessionRuntimeActivityHomeStub({ machineId: 'df38-machine' });
    const transcript = createSessionTranscriptHomeStub();
    const socket = createApiSessionSocketStub({ connected: true,
      emitWithAck: (event, payload) => activity.answer(event, payload) ?? transcript.answer(event, payload) ?? { ok: true, result: 'success',
        version: 1, id: 'df41-message', seq: 1, localId: 'df41-message' },
      emit: (event, args) => {
        const callback = args.at(-1);
        if (typeof callback === 'function') callback(activity.answer(event, args[0]) ?? transcript.answer(event, args[0]) ?? { ok: true, result: 'success', version: 1 });
      } });
    storage.io.mockImplementation((...args: Parameters<typeof actualSockets.io>) => {
      const auth = args[1]?.auth;
      // Home Account observation owns a separate socket lifetime. Session
      // shutdown/handler replacement must not retire requester currentness.
      return typeof args[0] === 'string' && args[0].startsWith('http://127.0.0.1:')
        || auth && typeof auth === 'object' && Reflect.get(auth, 'clientType') === 'user-scoped'
        ? actualSockets.io(...args) : socket;
    });
    try {
      // Home HTTP/Socket.IO are external boundaries. Session construction,
      // metadata/privacy serialization, authority, installed command, native
      // Agent factory and ACP transport all execute their production owners.
      vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
          return actualFetch(input, init);
        }
        if (url.pathname.startsWith('/v1/features')) return Response.json(features);
        if (url.pathname === '/v1/account/profile') return Response.json({ id: 'df38-owner' });
        return new Response('{}', { status: 404 });
      }));
      const readControlHttp = daemonControlHttp.readDaemonControlHttpResponse;
      networkSpies.push(vi.spyOn(daemonControlHttp, 'readDaemonControlHttpResponse').mockImplementation(async params => {
          // Decorate the real HTTP adapter: current control traffic uses its
          // own Undici dispatcher and deliberately bypasses global fetch.
          const serviceRequest = AgentRuntimeDaemonServiceRequestV1Schema.safeParse(params.body);
          if (serviceRequest?.success && serviceRequest.data.operation.kind === 'plugin_services.prepare_v1') {
            // Force actual owner inputs/registry wiring, never substitute its
            // preparation, authority, custody verifier or refusal implementation.
            if (failure === 'registry_miss') {
              Reflect.deleteProperty(runtime.registry, 'createRetainedRunnerAgentInvocationServices');
            } else if (failure === 'custody_mismatch') {
              const tracked = [...trackedSessions.values()].find(value => value.happySessionId === sessionId);
              const authorityPath = tracked?.agentRuntimeDaemonServiceAuthorityFilePath;
              if (!authorityPath) throw new Error('Expected the produced private runner authority');
              const authority = JSON.parse(await readFile(authorityPath, 'utf8'));
              // The real HTTP reader consumes a retained binding whose version
              // no longer matches its actual source manifest. The original
              // capability, process identity and source custody remain exact.
              authority.retainedAgent.pluginVersion = 'df43-unavailable-version';
              await writeFile(authorityPath, JSON.stringify(authority), 'utf8');
            } else if (failure === 'authority_refusal') {
              const request = AgentRuntimeDaemonServiceRequestV1Schema.parse({ ...serviceRequest.data,
                operation: { ...serviceRequest.data.operation, witness: { turnId: 'df43-unadmitted-turn',
                  inputId: 'df43-unadmitted-input', userMessageSeq: null, userMessageSeqs: [] } } });
              params = { ...params, body: request };
            }
          }
          const response = await readControlHttp(params);
          if (serviceRequest?.success) {
            const output = AgentRuntimeDaemonServiceResponseV1Schema.safeParse(JSON.parse(response.body));
            daemonServiceObservations.push({ operation: serviceRequest.data.operation.kind, status: response.status,
              ok: output.success && output.data.ok,
              ...(output.success && !output.data.ok ? { errorCode: output.data.error.code } : {}) });
          }
          if (response.ok && serviceRequest?.success && serviceRequest.data.operation.kind === 'plugin_services.prepare_v1') {
            daemonServiceDeliveries.push({ request: serviceRequest.data,
              response: AgentRuntimeDaemonServiceResponseV1Schema.parse(JSON.parse(response.body)) });
          }
          return response;
      }));
      networkSpies.push(vi.spyOn(axios, 'get').mockImplementation(async url => {
        const path = new URL(String(url)).pathname;
        homeObservations.push({ method: 'GET', path });
        if (secretPrecedence) {
          if (path === '/v1/account/entity-rows/profiles/reference-guard') return homeResponse({ status: 'ready', revision: 1 });
          if (path === '/v1/account/entity-rows/profiles/transfer') return homeResponse({ status: 'absent' });
          if (path === '/v1/account/entity-rows/profiles') return homeResponse({ status: 'listed',
            rows: [{ id: profile.id, ...storedProfile }],
            nextCursor: null, complete: true, diagnostics: [], referenceGuardRevision: 1, transferControl: { status: 'absent' } });
          if (path === '/v1/account/authoring-memory/lastUsedProfile') return homeResponse({ status: 'absent' });
          if (path === '/v1/account/saved-secrets/resources/materials') return homeResponse(SavedSecretResourceMaterialsResponseV1Schema.parse({
            resources: secretSources.map(source => ({ resourceId: `native-${source}-secret`, encryptionMode: 'plain', recipientEnvelope: null,
              storedContent: sealSavedSecretResourceStoredContentV1({ resourceId: `native-${source}-secret`, mode: 'plain',
                content: { v: 1, name: source, kind: 'token', value: secretValue(source) } }),
              entry: { ref: secretRef(source), source: 'shared_resource', relationship: 'owner', ownerAccountId: 'df38-owner',
                name: source, kind: 'token', revision: 1, materialStatus: 'ready',
                capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } } })) }));
        }
        const catalog = readFixtureCatalogResponse(path);
        if (catalog) return catalog;
        if (path === '/v1/auth/ping') return homeResponse({ ok: true });
        if (path === '/v1/account/profile') return homeResponse({ id: 'df38-owner' });
        if (path === '/v1/account/encryption') return homeResponse(AccountEncryptionModeResponseSchema.parse({ mode: 'plain', updatedAt: 1 }));
        if (path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: rawSettings }, version: 4 });
        if (path === '/v1/machines/df38-machine') return homeResponse({ machine: { ...createAvailableSessionSpawnMachineSnapshot('df38-machine'), installationId: installation.installationId,
          metadata: encodePlainMachineStoredContent(fixtureMachineMetadata()), metadataVersion: 1, daemonState: null, daemonStateVersion: 0,
          access: { custodian: { accountId: 'df38-owner', displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' } } });
        if (path === '/v1/account/encryption/currentness') return homeResponse(createAccountEncryptionCurrentnessFixture({ mode: 'plain' }));
        if (path === `/v2/sessions/${sessionId}`) return homeResponse(V2SessionByIdResponseSchema.parse({ session: sessionRow }));
        if (path.startsWith('/v1/access-keys/')) return homeResponse({ accessKey: 'df41-machine-control' });
        if (path === '/v1/artifacts') return homeResponse(artifactListResponse(String(url), []));
        if (path.endsWith('/messages')) return homeResponse({ messages: [], hasMore: false });
        throw new Error(`Unexpected Home GET ${path}`);
      }));
      networkSpies.push(vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
        const parsedUrl = new URL(String(url));
        if (parsedUrl.hostname === '127.0.0.1' || parsedUrl.hostname === 'localhost') {
          const headers = new Headers();
          for (const [key, value] of Object.entries(AxiosHeaders.from(config?.headers).toJSON())) {
            if (value !== undefined && value !== null && value !== false) headers.set(key, String(value));
          }
          if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
          const signal = config?.signal;
          if (signal && !(signal instanceof AbortSignal)) throw new Error('Expected an AbortSignal at the HTTP boundary');
          const response = await actualFetch(String(url), { method: 'POST', headers, body: JSON.stringify(body), signal });
          return homeResponse(await response.json(), response.status);
        }
        homeObservations.push({ method: 'POST', path: parsedUrl.pathname });
        const availability = readBundledPluginAvailabilityHttpFixture(parsedUrl.pathname, body);
        if (availability) return homeResponse(availability);
        if (parsedUrl.pathname === '/v1/home/governance/get') return homeResponse({ homeDefaults: null });
        if (secretPrecedence && parsedUrl.pathname === PROFILE_RECORD_READ_ROUTE_V1) {
          expect(ProfileRowReadRequestV1Schema.parse(body)).toEqual({ id: profile.id, includeTransferControl: true });
          return homeResponse(ProfileRowReadWithTransferV1Schema.parse({
            row: { status: 'present', ...storedProfile }, transferControl: { status: 'absent' },
          }));
        }
        if (parsedUrl.pathname === '/v1/sessions') {
          sessionRow = createFixturePlainSession(body, sessionId, sessionRow);
          if (lifecycleCase && !earlyExit) {
            const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(sessionRow.ownerMetadata);
            if (owner.t === 'plain' && owner.v.runtime?.lifecycleState === 'starting') {
              bornStartingAt = owner.v.runtime.lifecycleStateSince;
            }
          }
          if (earlyExit) {
            const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(sessionRow.ownerMetadata);
            if (owner.t !== 'plain') throw new Error('Expected the born Plain Session');
            // Isolate exit settlement from the new Starting birth writer.
            earlyExitStartingAt = owner.v.runtime?.lifecycleStateSince ?? 45;
            sessionRow = { ...sessionRow, ownerMetadata: { ...owner, v: {
              ...owner.v, runtime: { ...owner.v.runtime, lifecycleState: 'starting', lifecycleStateSince: earlyExitStartingAt },
            } } };
          }
          return fixturePlainSessionBirthResponse(sessionRow, config);
        }
        if (parsedUrl.pathname === '/v2/sessions/lookup-by-tags') return homeResponse({ sessions: [] });
        if (parsedUrl.pathname === '/v1/machines/df38-machine/admission/verify') return machineAdmissionResponse(body, installation);
        if (parsedUrl.pathname === '/v1/account/project-rows/list') {
          const request = ProjectAccountRowListRequestV1Schema.parse(body);
          if (ordinaryPlacement === 'unassociated' || request.serverId && request.serverId !== 'df38-home') {
            return homeResponse(ProjectAccountRowListResponseV1Schema.parse({ status: 'listed', coverage: 'complete', rows: [] }));
          }
          return homeResponse(ProjectAccountRowListResponseV1Schema.parse({ status: 'listed', coverage: 'complete', rows: [workspaceRow] }));
        }
        if (parsedUrl.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`) {
          const { key } = ProjectAccountRowReadRequestV1Schema.parse(body);
          if (secretPrecedence && key.kind === 'project-organization') return homeResponse(ProjectAccountRowReadResponseV1Schema.parse({
            status: 'present', row: { key, revision: 1, content: { t: 'plain', v: { key, value: {
              environmentBindings: { v: 1, bindings: { TOKEN: { ref: secretRef('project'), revision: 1 } } },
            } } } } }));
          return homeResponse(ProjectAccountRowReadResponseV1Schema.parse(ordinaryPlacement !== 'unassociated'
            && key.kind === 'workspace-ref' && key.serverId === 'df38-home' && key.id === 'df41-workspace'
            ? { status: 'present', row: workspaceRow } : { status: 'absent' }));
        }
        if (parsedUrl.pathname.endsWith('/access-key')) return homeResponse({ success: true });
        throw new Error(`Unexpected Home POST ${parsedUrl.pathname}`);
      }));
      networkSpies.push(vi.spyOn(axios, 'patch').mockImplementation(async (url, body) => {
        if (new URL(String(url)).pathname !== `/v2/sessions/${sessionId}`) throw new Error('Unexpected Home PATCH');
        const patch = SessionMetadataTuplePatchV1Schema.parse(body);
        if (patch.mode !== 'owner') throw new Error('Expected the ordinary owner metadata tuple');
        if (lifecycleCase && !earlyExit) {
          const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(patch.ownerMetadata);
          if (owner.t === 'plain' && owner.v.runtime?.lifecycleState === 'running') {
            acceptedRunningAt ??= owner.v.runtime.lifecycleStateSince;
          }
        }
        sessionRow = V2SessionByIdResponseSchema.parse({ session: { ...sessionRow, metadataLayoutVersion: patch.metadataLayoutVersion,
          metadata: patch.sharedMetadata.ciphertext, metadataVersion: patch.sharedMetadata.expectedVersion + 1,
          ownerMetadata: patch.ownerMetadata, agentState: patch.agentState.ciphertext,
          agentStateVersion: patch.agentState.expectedVersion + 1 } }).session;
        return homeResponse(SessionMetadataTuplePatchSuccessV1Schema.parse({ success: true, metadataLayoutVersion: 1,
          sharedMetadata: { version: sessionRow.metadataVersion }, agentState: { version: sessionRow.agentStateVersion } }));
      }));
      borrowed = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: installedCredentials,
        attribution: { accountId: 'df38-owner', serverId: 'df38-home', machineId: 'df38-machine', installationId: installation.installationId },
        homeServerIdentityId: 'srv_df38_owner',
        boundary: { serverId: 'df38-home', serverHttpBaseUrl: configuration.serverUrl, happyHomeDir: storage.home },
        verifyMachineAdmissionCurrent: async () => true });
      expect(borrowed).not.toBeNull();
      daemon = await startDaemonSessionControlRuntime({ machineId: 'df38-machine', serverId: 'df38-home',
        serverBaseUrl: configuration.serverUrl, credentials: installedCredentials, api: spawnApi,
        resolveCurrentMachineExecutionOriginContext: async () => ({
          serverIdentityId: 'srv_df38_owner', machineId: 'df38-machine' }),
        daemonSessionMutationCustody: daemonMutationCustody,
        connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
        getConnectedServiceRefreshCoordinator: () => null, getConnectedServiceQuotasCoordinator: () => null,
        trackedSessionsByKey: trackedSessions, spawnAwaiterByKey, spawnResultResolverByKey, spawnWebhookTimeoutByKey,
        getApiMachineForSessions: () => projectMachine, spawnResourceCleanupByKey, sessionAttachCleanupByKey,
        externalActionAccountId: 'df38-owner', connectedServiceRuntimeRegistry,
        resolveRequesterSessionRuntimeContext: resolveRequesterRuntime,
        releaseRequesterSessionRuntimeContext: context => releaseUnretainedRequesterSessionRuntimeContext(context,
          [...trackedSessions.values()].map(tracked => tracked.requesterSessionRuntimeContext)),
        deviceLocalSecretStorage,
        connectedServicesRestartRequestedSessions: new Set(), beforeShutdown: async () => {},
        onHappySessionWebhook, requestShutdown: () => {}, processEnv: daemonEnvironment });
      storage.daemonPort = daemon.controlPort;
      storage.daemonControlToken = daemon.controlToken;
      if (builtInClaude && borrowed) {
        bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap: borrowed.admitted,
          boundary: { machineId: 'df38-machine', daemonToken: storage.credentials.token,
            isHomeCurrent: () => true, readInstallation: () => installation } });
        requester = await createRequesterRuntime(borrowed.admitted);
        expect(requester).not.toBeNull();
      }
      {
        sessionId = definitionId === 'alpha' ? 'cdf41qualified00000000000a' : 'cdf41qualified00000000000b';
        sessionRow = createSessionNotificationContextFixture(sessionId);
        vi.unstubAllEnvs();
        vi.stubEnv(PROCESS_OWNER_ENV_KEY, initialProcessOwner);
        storage.runnerExited = false;
        const observedPath = join(storage.home, `${definitionId}-first-model.json`);
        const script = writeAcpTestAgentScript({ dir: storage.home, fileName: `${definitionId}.mjs`, source: `
          import { writeFileSync } from 'node:fs';
          import { createHash } from 'node:crypto';
          let buffer = '';
          process.stdin.on('data', chunk => {
            buffer += chunk;
            const lines = buffer.split('\\n'); buffer = lines.pop();
            for (const line of lines) {
              if (!line.trim()) continue;
              const request = JSON.parse(line);
              if (request.method === 'session/set_model') {
                writeFileSync(${JSON.stringify(observedPath)}, JSON.stringify({ definitionId: process.env.DF38_SELECTION,
                  agentTargetKey: process.env.DF41_TARGET_KEY, pid: process.pid, request,
                  secretSha256: createHash('sha256').update(process.env.TOKEN ?? '').digest('hex') }));
                process.exit(0);
              }
              const result = request.method === 'initialize' ? { protocolVersion: 1, agentCapabilities: { loadSession: true }, authMethods: [] }
                : request.method === 'session/new' ? { sessionId: 'df41-vendor', models: { currentModelId: 'other', availableModels: [{ modelId: 'ollama/qwen2.5:3b', name: 'Qwen' }] } }
                : {};
              if (request.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\\n');
            }
          });
        ` });
        expect(script).toBe(join(storage.home, `${definitionId}.mjs`));
        if (builtInClaude) await writeExecutableShim({ dir: storage.home, fileName: 'claude', contents: `#!${process.execPath}
          const { writeFileSync } = require('node:fs');
          if (process.argv.includes('--version')) { process.stdout.write('2.1.0 (Claude Code)\\n'); process.exit(0); }
          writeFileSync(${JSON.stringify(observedPath)}, JSON.stringify({ pid: process.pid, args: process.argv.slice(2) }));
          // Deliberate vendor failure after observing actual qualified native
          // process creation. No provider tenant or assistant reply is simulated.
          process.exit(17);
        ` });
        if (builtInClaude) vi.stubEnv('PATH', daemonEnvironment.PATH);
        let runnerFailure: unknown;
        let runnerPublicationCurrent: boolean | undefined;
        let runnerCompletion: Promise<void> | undefined;
        storage.runnerSpawn = (args, environment) => {
          // The OS adapter runs the child in this worker. All argv, environment,
          // tracked registration, markers and private authority come from the
          // production spawn and webhook producers, never a fixture reassembly.
          child = new ChildProcess();
          Object.defineProperty(child, 'pid', { value: storage.runnerWrapperPid });
          child.kill = () => true;
          runnerCompletion = Promise.resolve().then(async () => {
            try {
              // Match the canonical Session-host harness: initialized runner
              // reporting follows tracked registration and accepted custody.
              const tracked = await vi.waitFor(() => {
                const current = environment[SESSION_TRACKING_KEY_ENV]
                  ? trackedSessions.get(environment[SESSION_TRACKING_KEY_ENV] as SessionTrackingKey)
                  : trackedSessionForSingleSessionProcess(trackedSessions, storage.runnerWrapperPid);
                if (!current) throw new Error('Session not tracked yet');
                return current;
              });
              if (tracked.acceptedSpawnMarkerGate && !await tracked.acceptedSpawnMarkerGate) {
                throw new Error('Real spawn marker was not accepted');
              }
              if (earlyExit) return;
              for (const [key, value] of Object.entries(environment)) vi.stubEnv(key, value);
              const command = args[0];
              if (!command) throw new Error('Real spawn produced no Agent command');
              if (builtInClaude) {
                // The OS child boundary consumes the actual birth metadata,
                // bootstrap and daemon-issued authority. Run the real runner
                // source/Exec path without sharing a second CLI process's
                // Account catalog singleton with this in-process daemon.
                const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(sessionRow.ownerMetadata);
                if (owner.t !== 'plain') throw new Error('Expected the born Plain Session');
                const metadata = projectSessionOwnerCompatibilityViewV1({
                  sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(JSON.parse(sessionRow.metadata!)), ownerMetadata: owner.v });
                await notifyDaemonSessionStarted(sessionId, { ...metadata, path: storage.home, host: 'fixture',
                  version: 'test', os: 'linux', hostPid: process.pid, startedBy: 'daemon', happyHomeDir: storage.home },
                { sessionCreationOutcome: { disposition: 'created', organizationPlacement: { folderId: null, tagIds: [] } } });
                const bootstrap = AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(storage.runnerBootstrapPath, 'utf8')));
                const authorityFilePath = environment[HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY];
                if (!authorityFilePath) throw new Error('The real spawn omitted runner service authority');
                const source = await createRunnerAgentSessionRuntimeSource({ happyHomeDir: storage.home,
                  publicReleaseRing: configuration.publicReleaseRing, authorityFilePath, expectedSessionId: sessionId,
                  occurrenceId: bootstrap.descriptor.occurrenceId, runtimeAuthority: bootstrap.descriptor.runtimeAuthority });
                if (!source) throw new Error('Missing admitted runner source');
                const lifetime = new AbortController();
                try {
                  const services = await source.createInvocationServices({ pluginId: bootstrap.descriptor.pluginId,
                    pluginVersion: bootstrap.descriptor.pluginVersion, agentId: bootstrap.descriptor.agentId,
                    occurrenceId: bootstrap.descriptor.occurrenceId, correlationId: sessionId,
                    processOwner: { kind: 'session', sessionId }, cwd: storage.home, environment: {},
                    providerBindingActive: false, signal: lifetime.signal, isOccurrenceCurrent: () => true });
                  const native = await authorizeResolvedAgentNativeExecLaunchForHost(services.exec,
                    { command: join(storage.home, 'claude'), args: ['--output-format', 'stream-json'],
                      cwd: storage.home, env: { PATH: environment.PATH } }, lifetime.signal,
                    issueAgentNativeLaunchQualifierForHost(services.exec));
                  try {
                    const os = await vi.importActual<typeof import('node:child_process')>('node:child_process');
                    const vendor = os.spawn(native.command, [...native.args], { cwd: native.cwd, env: native.env, stdio: 'ignore' });
                    await new Promise<void>((resolve, reject) => { vendor.once('error', reject); vendor.once('exit', () => resolve()); });
                  } finally { await native.release(); }
                } finally { lifetime.abort(); await source.retire?.(); }
                return;
              }
              runnerPublicationCurrent = pluginReloadController.isRuntimeRegistryCurrent(runtime.registry);
              const handler = await requireCatalogEntry(command).getCliCommandHandler!();
              fatal.mockClear();
              if (ordinaryPlacement) {
                try { await handler({ args, rawArgv: ['happier', ...args], terminalRuntime: null }); }
                catch (error) { if (!(error instanceof Error) || error.message !== 'df41-child-exit') throw error; }
              } else await expect(handler({ args, rawArgv: ['happier', ...args], terminalRuntime: null })).rejects.toThrow('df41-child-exit');
              runnerFailure = fatal.mock.calls.at(-1)?.[0];
            } catch (error) {
              runnerFailure = error;
            } finally {
              storage.runnerExited = true;
              if (child) {
                const code = earlyExit ? 17 : 0;
                child.exitCode = code;
                child.emit('exit', code, null);
              }
            }
          });
          return child;
        };
        const spawnInput = { ...params(builtInClaude ? 'alpha' : definitionId, async () => {
          const bootstrapDir = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
          const files = await readdir(bootstrapDir);
          expect(files).toHaveLength(1);
          storage.runnerBootstrapPath = join(bootstrapDir, files[0]!);
          const bootstrap = AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(storage.runnerBootstrapPath, 'utf8')));
          if (builtInClaude) expect(bootstrap.descriptor.agentId).toBe('claude');
          else expect(bootstrap.launch?.runtimeDescriptorV1.agent.definitionId).toBe(definitionId);
          return true;
        }), api: spawnApi, ...(lifecycleCase ? { machineId: 'df38-machine' } : {}) };
        // Fresh daemon startup is correlated by the request's existing nonce;
        // the real marker owner requires it when adopting a PID placeholder.
        spawnInput.options.spawnNonce = `df41-${definitionId}-launch`;
        // The Home-issued birth authorization makes the real daemon create
        // owner commit the Session before the wrapped runner attaches to it.
        spawnInput.options.creationAuthorization = { token: 'df42-home-create-authorization' };
        // Restricted runners deliberately cannot read hosting Account defaults.
        // The public spawn request carries the user's admitted permission intent.
        spawnInput.options.permissionMode = definitionId === 'alpha' ? 'read-only' : 'yolo';
        const admittedTarget = AgentExecutionTargetV1Schema.parse(builtInClaude
          ? { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }
          : { kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId });
        spawnInput.options.agentTarget = admittedTarget;
        if (builtInClaude) spawnInput.options.environmentVariables = {
          PATH: `${storage.home}${delimiter}${process.env.PATH ?? ''}`, ANTHROPIC_API_KEY: 'fixture-native-launch-only',
        };
        spawnInput.options.modelSelection = SessionModelSelectionV1Schema.parse({ v: 1, updatedAt: 1, ref: {
          agentTargetKey: buildBackendTargetKeyV2(admittedTarget),
          providerConnectionId: null, modelId: builtInClaude ? 'claude-haiku-4-5' : 'ollama/qwen2.5:3b' } });
        let result: Awaited<ReturnType<typeof executeSpawnSessionRequest>> | undefined;
        const spawnSession = async (options: typeof spawnInput.options) => {
          result = await executeSpawnSessionRequest({ ...spawnInput, options: { ...spawnInput.options, ...options },
            trackedSessionsByKey: trackedSessions, spawnAwaiterByKey, spawnResultResolverByKey, spawnWebhookTimeoutByKey,
            spawnResourceCleanupByKey, sessionAttachCleanupByKey, deviceLocalSecretStorage, onChildExited,
            ...(requester ? { requesterSessionRuntimeContext: requester,
              activateSessionPurposeBindings: requester.activateSessionPurposeBindings } : {}),
            processEnv: daemonEnvironment, resolveCanonicalTrackedSessionId: trackingKey => trackedSessions.get(trackingKey)?.happySessionId ?? '' });
          return result;
        };
        if (failure || earlyExit) await spawnSession(spawnInput.options);
        else {
          const handler = createSpawnNewSessionLifecycleActionHandler({ serverId: 'df38-home', spawnSession });
          const deps = createCliActionDeps({ token: storage.credentials.token, credentials: storage.credentials,
            sessionId: '', mode: 'plain', ctx: null,
            sessionSpawnDirectTargetTransport: createMachineSessionDirectTargetTransport({ machineId: 'df38-machine',
              spawnLifecycleHandler: builtInClaude ? (request, context) => handler(request, {
                ...context, requesterSessionBootstrap: borrowed?.admitted,
              }) : handler }) });
          const action = await createActionExecutor(deps).execute('session.spawn_new', SessionSpawnNewInputV2Schema.parse({
            creationKey: `fix63-native-${definitionId}`, executionTarget: { serverId: 'df38-home', machineId: 'df38-machine' },
            directory: { kind: 'path', path: storage.home }, agentTarget: spawnInput.options.agentTarget,
            connectedServices: { v: 2, bindingsByServiceId: {} },
            permissionMode: spawnInput.options.permissionMode, modelSelection: spawnInput.options.modelSelection,
            ...(secretPrecedence && secretPrecedence !== 'project' ? { profileId: profile.id } : {}),
            ...(secretPrecedence === 'invocation' ? { secretReferenceOverlay: { v: 1,
              bindings: { TOKEN: { ref: secretRef('invocation'), revision: 1 } } } } : {}),
            ...(builtInClaude ? { environmentVariables: spawnInput.options.environmentVariables } : {}),
          }), { surface: definitionId === 'claude-ui' ? 'rpc' : 'cli', authority: 'present_user', actionCaller: { kind: 'host' } });
          expect(action, JSON.stringify(action)).toMatchObject({ ok: true });
          expect(result, JSON.stringify(action)).toBeDefined();
        }
        await runnerCompletion;
        storage.runnerSpawn = null;
        if (earlyExit) {
          expect(runnerFailure).toBeUndefined();
          expect(result).toMatchObject({ type: 'error', errorDetail: { code: 'CHILD_EXITED_BEFORE_WEBHOOK' } });
          expect(exitSettlements).not.toHaveLength(0);
          await Promise.all(exitSettlements);
          const owner = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(sessionRow.ownerMetadata);
          if (owner.t !== 'plain') throw new Error('Expected the persisted Plain Session');
          expect(owner.v.runtime?.lifecycleState).toBe('stopped');
          expect(owner.v.runtime?.lifecycleStateSince).toBeGreaterThanOrEqual(earlyExitStartingAt!);
          return;
        }
        if (ordinaryPlacement) expect(daemonServiceObservations).toContainEqual({
          operation: 'plugin_exec.resolved_agent_launch.authorize_v1', status: 200, ok: true,
        });
        const observed = await readFile(observedPath, 'utf8').catch(() => null);
        if (failure) {
          const cause = failure === 'registry_miss'
            ? { code: 'plugin_services_retained_generation_unavailable', stage: 'retained_agent_services' }
            : failure === 'custody_mismatch'
              ? { code: 'plugin_services_retained_managed_dependency_unavailable', stage: 'retained_agent_services' }
              : { code: 'plugin_services_turn_authority_unavailable', stage: 'turn_authority' };
          expect(daemonServiceDeliveries, 'The refusal must traverse the strict real HTTP consumer').toHaveLength(1);
          expect(daemonServiceDeliveries[0]?.response).toEqual({ ok: false, error: {
            code: cause.code, message: `Runner PluginServices preparation failed (${cause.stage}: ${cause.code})`, cause,
            retryable: false, failureCause: { phase: 'dispatch', errorClass: 'Error', errorCode: cause.code, httpStatus: null } } });
          expect(runnerFailure).toMatchObject({ name: 'PluginError', code: cause.code, details: { cause } });
          expect(refusalLog.mock.calls.filter(([message]) => message.includes('runner_plugin_services_prepare_refused'))
            .map(([message]) => JSON.parse(message)))
            .toEqual([expect.objectContaining({ kind: 'runner_plugin_services_prepare_refused', cause })]);
          expect(observed, 'A refused preparation must not start the vendor model operation').toBeNull();
          return;
        }
        const snapshotFailure = debug.mock.calls.filter(([message]) => String(message).includes('Failed to sync session snapshot')).at(-1);
        const requesterRefusals = debug.mock.calls.filter(([message]) => String(message).includes('Native launch requester refusal'));
        const projectRefusals = debug.mock.calls.filter(([message]) => String(message).includes('[ProjectFinite] Runtime resolution refused'));
        expect(observed, `Spawn result: ${JSON.stringify(result)}\nOwn OS launch: ${JSON.stringify(storage.runnerLaunches)}\nRunner failed before native model call: ${runnerFailure instanceof Error
          ? runnerFailure.stack : String(runnerFailure)}\nRunner publication current: ${runnerPublicationCurrent}\nRunner startup phases: ${JSON.stringify(startupInfo.mock.calls
            .filter(([message]) => String(message).includes(' startup phase')))}\nRunner construction phases: ${JSON.stringify(constructionInfo.mock.calls
            .filter(([message]) => String(message).includes('Startup phase') || String(message).includes('Session construction failed')))}\nRunner cause code: ${runnerFailure && typeof runnerFailure === 'object'
            ? String(Reflect.get(runnerFailure, 'code')) : 'none'}\nDaemon operation outcomes: ${JSON.stringify(daemonServiceObservations)}\nHome paths: ${JSON.stringify(homeObservations.slice(-30))}\nRequester recovery: ${requesterRecoveryStage}\nRequester refusal: ${JSON.stringify(requesterRefusals)}\nProject refusal: ${JSON.stringify(projectRefusals)}\nRunner stderr: ${JSON.stringify(stderr.mock.calls)}\nSnapshot transport: ${JSON.stringify(snapshotFailure?.slice(1))}\nSpawn boundary: ${JSON.stringify(debug.mock.calls
              .filter(([message]) => String(message).includes('preflight') || String(message).includes('Failed to spawn')
                || String(message).includes('Canonical Session startup readiness failed')
                || String(message).includes('Canonical adoption ownership mismatch')).slice(-3)
              .map(([message, cause]) => [message, cause instanceof Error ? cause.stack : cause]))}`).not.toBeNull();
        const prepared = daemonServiceDeliveries.filter(({ request }) => request.context.sessionId === sessionId);
        expect(prepared, 'Installed runner must prepare PluginServices through the real daemon loopback route').not.toHaveLength(0);
        expect(prepared.map(({ response }) => response)).toEqual(expect.arrayContaining([
          expect.objectContaining({ ok: true, result: expect.objectContaining({ kind: 'plugin_services.result_v1' }) }),
        ]));
        expect(result).toMatchObject({ type: 'success', sessionId });
        if (lifecycleCase) {
          expect(bornStartingAt, 'The daemon should commit Starting before a runner attaches').toEqual(expect.any(Number));
          expect(acceptedRunningAt, 'The accepted runner should replace the persisted Starting state').toBeGreaterThanOrEqual(bornStartingAt!);
        }
        expect(storage.sourceChecks).toEqual([]);
        // ACP itself transports a native model id, not host Agent identity.
        // The real selected definition's environment qualifies the physical
        // vendor process receiving that first model request.
        const firstModel = JSON.parse(observed!);
        if (secretPrecedence) expect(firstModel.secretSha256, 'The native child must receive Project < Profile < invocation secret precedence')
          .toBe(createHash('sha256').update(secretValue(secretPrecedence)).digest('hex'));
        if (builtInClaude) expect(firstModel.args).toContain('--output-format');
        else expect(firstModel).toMatchObject({ definitionId, agentTargetKey: buildBackendTargetKeyV2(admittedTarget), request: {
          method: 'session/set_model', params: { modelId: 'ollama/qwen2.5:3b' } } });
        const ownerMetadata = StoredSessionOwnerMetadataEnvelopeV1Schema.parse(sessionRow.ownerMetadata);
        if (ownerMetadata.t !== 'plain') throw new Error('Expected the plain produced owner metadata');
        const producedMetadata = projectSessionOwnerCompatibilityViewV1({
          sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(JSON.parse(sessionRow.metadata!)),
          ownerMetadata: ownerMetadata.v });
        if (builtInClaude) {
          expect(SessionCreationCorrespondenceV1Schema.parse(producedMetadata.sessionCreationCorrespondenceV1)
            .recipe.requestedPermissionMode).toBe('yolo');
        } else expect(readPermissionModeIntentFromMetadata(producedMetadata), 'Session startup must preserve the admitted permission intent')
          .toMatchObject({ permissionMode: definitionId === 'alpha' ? 'read-only' : 'yolo' });
        expect(Number.isSafeInteger(firstModel.pid) && firstModel.pid > 0).toBe(true);
        expect(await readProcessIdentityByPid(firstModel.pid), 'The real owned ACP vendor process must be retired').toBeNull();
        expect(storage.runnerExited, 'The owned in-process runner must be retired').toBe(true);
        if (builtInClaude) {
          expect(exitSettlements, 'The OS exit must reach the canonical Session exit owner').not.toHaveLength(0);
          await Promise.all(exitSettlements);
          expect(await requester!.isCurrent(), 'Session exit must retire requester authority before fixture teardown').toBe(false);
        }
      }
    } finally {
      if (retainedServicesDescriptor) Object.defineProperty(runtime.registry, 'createRetainedRunnerAgentInvocationServices', retainedServicesDescriptor);
      await closeFixtureSessionHosts();
      await Promise.all(exitSettlements);
      await daemon?.retireEndedRunnerOwnedState();
      await daemon?.stopControlServer();
      await requester?.dispose();
      await borrowed?.cleanupOnFailure();
      await closePreflight();
      await projectMachine.shutdown();
      await daemonMutationCustody.close();
      for (const spy of networkSpies.reverse()) spy.mockRestore();
      vi.unstubAllGlobals(); vi.unstubAllEnvs();
      storage.runnerCommand = ''; storage.runnerExited = false; storage.sourceChecks = null;
      storage.runnerWrapperPid = 0;
      storage.runnerSpawn = null;
      storage.runnerBootstrapPath = '';
      storage.daemonPort = 0; storage.daemonControlToken = '';
      storage.ordinaryStoredCredentials = false;
      storage.credentials = originalCredentials;
      storage.persistedToken = originalCredentials.token;
      fatal.mockRestore(); exit.mockRestore(); stderr.mockRestore(); debug.mockRestore(); refusalLog.mockRestore();
      startupInfo.mockRestore(); constructionInfo.mockRestore();
    }
  }, 180_000);

  it.each(['internal-stop', 'previous-stop', 'late-stop', 'topology-repair', 'topology-repair-stop', 'post-stop-resume', 'retained-authority-unavailable'] as const)('admits stopped Sessions and fences retired replacements through the real spawn owner (%s)', async (retirement) => {
    const originalCredentials = storage.credentials;
    onTestFinished(() => {
      storage.ordinaryStoredCredentials = false;
      storage.credentials = originalCredentials;
      storage.persistedToken = originalCredentials.token;
      vi.unstubAllEnvs();
    });
    storage.credentials = { token: `e30.${Buffer.from(JSON.stringify({ sub: 'df38-owner', session: 'retained-owner-terminal' })).toString('base64url')}.fixture`, encryption: null };
    storage.persistedToken = storage.credentials.token;
    storage.ordinaryStoredCredentials = true;
    await writeStoredCredentialsForServerId('df38-home', storage.credentials);
    const installedCredentials = await readStoredCredentialsForServerId('df38-home');
    if (!installedCredentials) throw new Error('Missing retained owner credentials');
    const originalSnapshot = getActiveAccountSettingsSnapshot();
    if (!originalSnapshot) throw new Error('Missing retained owner settings');
    setActiveAccountSettingsSnapshot({ ...originalSnapshot, scopeKey: resolveAccountSettingsScopeKey(installedCredentials) });
    const spawnApi = await ApiClient.create(installedCredentials);
    const installation = await readOrCreateInstallationIdentity();
    if (retirement === 'late-stop') vi.stubEnv('HAPPIER_CLI_SUBPROCESS_PREFER_TSX', 'true');
    let daemon: Awaited<ReturnType<typeof startDaemonSessionControlRuntime>> | undefined;
    const daemonMutationCustody = createDaemonSessionMutationCustody({ credentials: storage.credentials });
    storage.sourceChecks = [];
    let launchReached = false;
    let launchAdmissionChecks = 0;
    let signalSent = false;
    let physicalLaunchReached = false;
    let secondResume: ReturnType<Awaited<ReturnType<typeof startDaemonSessionControlRuntime>>['spawnSession']> | undefined;
    const repairsTopology = retirement === 'topology-repair' || retirement === 'topology-repair-stop' || retirement === 'post-stop-resume';
    const sessionId = 'cpr536restart0000000000001';
    const spies: Array<{ mockRestore(): void }> = [{ mockRestore: installAxiosRequestMethodAdapter() }];
    onTestFinished(() => { for (const spy of spies.reverse()) spy.mockRestore(); });
    installPlainLaunchHomeBoundary();
    const target = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'alpha' });
    const base = params('alpha', async () => false);
    let producedDescriptor: ReturnType<typeof RuntimeDescriptorV1Schema.parse> | undefined;
    const descriptorPreparation = await executeSpawnSessionRequest(params('alpha', async () => {
      const bootstrapDir = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
      const [file] = await readdir(bootstrapDir);
      const bootstrap = AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(join(bootstrapDir, file!), 'utf8')));
      producedDescriptor = bootstrap.launch?.runtimeDescriptorV1;
      return false;
    }));
    if (!producedDescriptor) throw new Error(`Real spawn preparation did not publish the retained descriptor: ${JSON.stringify(descriptorPreparation)}`);
    storage.runnerWrapperPid = process.pid + 1_000_000;
    storage.runnerCommand = `${process.execPath} /tmp/versions/0.2.10/package-dist/index.mjs custom-acp --happy-starting-mode remote --started-by daemon`;
    storage.runnerExited = false;
    // The synthetic launcher already has an OS identity above. Supply its same
    // native generation to the real census/tree owner, using actual file handles.
    storage.runnerWrapperStartTimeMs = 1000;
    storage.procfsRoot = join(storage.home, 'fixture-runner-proc');
    await mkdir(join(storage.procfsRoot, 'task', String(storage.runnerWrapperPid)), { recursive: true });
    const stat = Array<string>(22).fill('0');
    stat[0] = 'S'; stat[1] = '1'; stat[2] = String(storage.runnerWrapperPid); stat[3] = String(storage.runnerWrapperPid); stat[19] = '100';
    await Promise.all([
      writeFile(join(storage.procfsRoot, 'stat'), `${storage.runnerWrapperPid} (fixture-runner) ${stat.join(' ')}`),
      writeFile(join(storage.procfsRoot, 'status'), `Uid:\t${process.getuid?.() ?? 1000}\t0\t0\t0\n`),
      writeFile(join(storage.procfsRoot, 'cmdline'), storage.runnerCommand.split(' ').join('\0')),
      ...['environ', 'cgroup', join('task', String(storage.runnerWrapperPid), 'children')].map(path => writeFile(join(storage.procfsRoot, path), '')),
    ]);
    const preparePhysicalLaunchSentinel = async () => {
      const bootstrapDir = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
      const [file] = await readdir(bootstrapDir);
      storage.runnerBootstrapPath = join(bootstrapDir, file!);
      storage.runnerSpawn = () => { physicalLaunchReached = true; throw new Error('Observed physical launch boundary'); };
    };
    const tracked: TrackedSession = { trackingKey: legacyPidSessionTrackingKey(storage.runnerWrapperPid), startedBy: 'daemon', pid: storage.runnerWrapperPid,
      happySessionId: sessionId, processCommand: storage.runnerCommand, processStartTimeMs: storage.runnerWrapperStartTimeMs,
      processCommandHash: (await import('node:crypto')).createHash('sha256').update(storage.runnerCommand).digest('hex'),
      vendorResumeId: 'pr536-native-thread', spawnOptions: { ...base.options, agentTarget: target,
        backendTarget: projectResolvedAgentBackendTarget(target, producedDescriptor.agentId),
        runtimeDescriptorV1: producedDescriptor, existingSessionId: sessionId, resume: 'pr536-native-thread',
        beforeSessionRunnerLaunch: async () => {
          launchReached = true;
          launchAdmissionChecks += 1;
          await preparePhysicalLaunchSentinel();
          if (retirement === 'late-stop') {
            // Source subprocesses no longer build workspace dists. The spawn
            // owner admits a launch once, at its final commit; retire there.
            if (launchAdmissionChecks === 1) {
              await daemon?.stopSession(sessionId);
              signalSent = true;
            }
          } else if (retirement === 'internal-stop') await daemon?.stopSession(sessionId);
          return true;
        } } };
    const trackedSessions = new Map([[tracked.trackingKey, tracked]]);
    const metadata = buildSessionMetadataEnvelopeFields({ writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }), credentials: installedCredentials, accountEncryptionMode: 'plain',
      storedContentMode: 'plain', agentState: null, metadata: { path: storage.home, machineId: 'df38-machine',
        hostPid: tracked.pid, hostProcessStartTimeMs: tracked.processStartTimeMs, terminal: { mode: 'plain' },
        runtimeDescriptorV1: producedDescriptor, acpConfiguredBackendV1: buildAcpConfiguredBackendV1({
          updatedAt: 1, backendId: 'alpha', title: 'alpha' }) } });
    let row = V2SessionByIdResponseSchema.parse({ session: { ...createSessionNotificationContextFixture(sessionId),
      encryptionMode: 'plain', metadataLayoutVersion: 1, share: null, machineId: 'df38-machine',
      metadata: metadata.sharedMetadata.ciphertext, ownerMetadata: metadata.ownerMetadata, agentState: metadata.agentState } }).session;
    const actualKill = process.kill;
    spies.push(vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (Math.abs(pid) === tracked.pid) {
        if (signal === 0 && storage.runnerExited) throw Object.assign(new Error('Synthetic predecessor exited'), { code: 'ESRCH' });
        if (signal !== 0) {
          signalSent = true;
        }
        return true;
      }
      return actualKill(pid, signal);
    }));
    spies.push(vi.spyOn(axios, 'get').mockImplementation(async url => {
      const pathname = new URL(String(url)).pathname;
      const catalog = readFixtureCatalogResponse(pathname);
      if (catalog) return catalog;
      if (pathname === `/v2/sessions/${sessionId}`) return homeResponse({ session: row });
      if (pathname === '/v1/machines/df38-machine') return homeResponse({ machine: { id: 'df38-machine',
        installationId: installation.installationId, metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
        access: { custodian: { accountId: 'df38-owner', displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' } } });
      if (pathname === '/v1/account/encryption/currentness') return homeResponse(createAccountEncryptionCurrentnessFixture({ mode: 'plain' }));
      if (pathname === '/v1/auth/ping') return homeResponse({ ok: true });
      if (pathname === '/v1/artifacts') return homeResponse([]);
      throw new Error(`Unexpected test Home GET ${pathname}`);
    }));
    spies.push(vi.spyOn(axios, 'patch').mockImplementation(async (url, body) => {
      if (new URL(String(url)).pathname !== `/v2/sessions/${sessionId}`) throw new Error('Unexpected retirement Home PATCH');
      const patch = SessionMetadataTuplePatchV1Schema.parse(body);
      if (patch.mode !== 'owner') throw new Error('Expected the retained owner tuple');
      row = V2SessionByIdResponseSchema.parse({ session: { ...row, metadata: patch.sharedMetadata.ciphertext,
        metadataVersion: patch.sharedMetadata.expectedVersion + 1, ownerMetadata: patch.ownerMetadata,
        agentState: patch.agentState.ciphertext, agentStateVersion: patch.agentState.expectedVersion + 1 } }).session;
      return homeResponse(SessionMetadataTuplePatchSuccessV1Schema.parse({ success: true, metadataLayoutVersion: 1,
        sharedMetadata: { version: row.metadataVersion }, agentState: { version: row.agentStateVersion } }));
    }));
    const previousSocketBoundary = storage.io.getMockImplementation();
    const idleChildRuns = ExecutionRunListResponseSchema.parse({ runs: [] });
    // The Session Home RPC is a network boundary. A planned restart observes
    // its real child-Run guard instead of inheriting a previous case's socket.
    storage.io.mockImplementation((_url, options) => {
      expect(options?.auth).toMatchObject({ clientType: 'user-scoped', token: storage.credentials.token });
      return createApiSessionSocketStub({ emitWithAck: (event, payload) => {
        expect(event).toBe(SOCKET_RPC_EVENTS.CALL);
        if (payload && typeof payload === 'object'
          && Reflect.get(payload, 'method') === `${sessionId}:${SESSION_RPC_METHODS.SESSION_PROVIDER_INPUT_ADMISSION}`) {
          const request: unknown = Reflect.get(payload, 'params');
          if (!request || typeof request !== 'object') throw new Error('Expected restart admission request');
          // The planned-restart gate reads the live host's settled activity before it signals.
          if (Reflect.get(request, 'action') === 'activity_read') {
            return { ok: true, result: { nativeRuntimeActivity: 'settled', session: 'settled', input: 'settled' } };
          }
          expect(request).toMatchObject({ expectedPid: tracked.pid });
          return { ok: true, result: { status: 'ready' } };
        }
        const method = `${sessionId}:${SESSION_RPC_METHODS.EXECUTION_RUN_LIST}`;
        expect(payload).toMatchObject({ method, params: {}, timeoutMs: null });
        return { ok: true, result: idleChildRuns };
      } });
    });
    let cleanupCompletion: Promise<void> | undefined;
    const cleanup = () => cleanupCompletion ??= (async () => {
      await daemon?.stopControlServer();
      await daemonMutationCustody.close();
      if (previousSocketBoundary) storage.io.mockImplementation(previousSocketBoundary);
      else storage.io.mockReset();
      storage.runnerCommand = ''; storage.runnerExited = false; storage.runnerWrapperPid = 0;
      storage.runnerWrapperStartTimeMs = 2; storage.procfsRoot = '';
      storage.runnerSpawn = null; storage.runnerBootstrapPath = '';
      storage.sourceChecks = null;
      storage.beforeTerminalAttachmentRead = null;
    })();
    onTestFinished(cleanup);
    try {
      const features = FeaturesResponseSchema.parse({ features: { sessions: { enabled: true } },
        capabilities: { serverIdentity: { serverIdentityId: 'srv_df38_owner' },
          encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' } } });
      vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        return url.pathname.startsWith('/v1/features') ? Response.json(features) : await originalFetch(input, init);
      });
      daemon = await startDaemonSessionControlRuntime({ machineId: 'df38-machine', serverId: 'df38-home',
        serverBaseUrl: configuration.serverUrl, credentials: installedCredentials, api: spawnApi,
        resolveCurrentMachineExecutionOriginContext: async () => ({
          serverIdentityId: 'srv_df38_owner', machineId: 'df38-machine' }),
        daemonSessionMutationCustody: daemonMutationCustody, externalActionAccountId: 'df38-owner',
        // A late Stop reaches final launch admission only after the accepted spawn marker is persisted.
        ...(retirement === 'late-stop'
          ? { deviceLocalSecretStorage: await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile }) } : {}),
        connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
        getConnectedServiceRefreshCoordinator: () => null, getConnectedServiceQuotasCoordinator: () => null,
        trackedSessionsByKey: trackedSessions, spawnAwaiterByKey: new Map(), spawnResultResolverByKey: new Map(), spawnWebhookTimeoutByKey: new Map(),
        getApiMachineForSessions: () => null, spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(),
        connectedServicesRestartRequestedSessions: new Set(), beforeShutdown: async () => {}, onHappySessionWebhook: () => {},
        ...(repairsTopology ? { startupTerminalRecovery: { disconnectedTerminalHostCandidates: [],
          unresolvedTerminalHostSessionIds: [sessionId] } } : {}),
        requestShutdown: () => {}, processEnv: { ...process.env } });
      if (retirement === 'retained-authority-unavailable') {
        // The daemon discovered a surviving runner that cannot reuse its authority.
        // A Resume of that instance is a recovery result, so it admits no launch.
        tracked.agentRuntimeRunnerRestartDisposition = 'runner_authority_unavailable';
        const evaluations = vi.spyOn(organizationPolicyContract, 'evaluateOrganizationPolicyLaunchCeiling');
        spies.push(evaluations);
        await expect(daemon.spawnSession(tracked.spawnOptions!)).resolves.toMatchObject({
          type: 'error', runtimeFailureReason: 'runner_authority_unavailable',
        });
        expect(evaluations).not.toHaveBeenCalled();
        expect(launchReached).toBe(false);
        return;
      }
      // The public runtime entry feeds Machine RPC. An earlier Stop must
      // allow new explicit Resume, while Stop during preparation still fences it.
      trackedSessions.delete(tracked.trackingKey);
      storage.runnerExited = true;
      if (retirement === 'previous-stop') await daemon.stopSession(sessionId);
      let repairReadStarted!: () => void;
      let releaseRepairRead!: () => void;
      const repairRead = new Promise<void>(resolve => { repairReadStarted = resolve; });
      const repairRelease = new Promise<void>(resolve => { releaseRepairRead = resolve; });
      if (retirement === 'topology-repair-stop' || retirement === 'post-stop-resume') storage.beforeTerminalAttachmentRead = async () => {
        storage.beforeTerminalAttachmentRead = null;
        repairReadStarted();
        await repairRelease;
      };
      const resume = daemon.spawnSession(tracked.spawnOptions!);
      let externalStop: ReturnType<typeof daemon.stopSession> | undefined;
      if (retirement === 'topology-repair-stop' || retirement === 'post-stop-resume') {
        // Hold only descriptor filesystem I/O inside the real repair Stop.
        // External Stop then joins that retirement's coalesced physical operation.
        await repairRead;
        externalStop = daemon.stopSession(sessionId);
        releaseRepairRead();
      }
      if (retirement === 'post-stop-resume') {
        await externalStop;
        secondResume = daemon.spawnSession({ ...tracked.spawnOptions!, beforeSessionRunnerLaunch: async () => {
          await preparePhysicalLaunchSentinel();
          return true;
        } });
      }
      const response = await resume;
      await externalStop;
      if (retirement === 'previous-stop' || retirement === 'topology-repair') {
        expect(physicalLaunchReached, JSON.stringify(response)).toBe(true);
      } else {
        if (retirement !== 'topology-repair-stop' && retirement !== 'post-stop-resume') expect(launchReached).toBe(true);
        if (retirement === 'late-stop') expect(signalSent, 'Stop must complete at final launch admission').toBe(true);
        expect(response, JSON.stringify(response)).toMatchObject({ type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' });
        if (response.type !== 'error') throw new Error('Expected retired launch custody refusal');
        expect(SpawnSessionControlErrorResponseSchema.parse(projectSpawnSessionControlErrorResponse(response)))
          .toMatchObject({ errorCode: 'DAEMON_RPC_UNAVAILABLE' });
      }
      if (retirement === 'post-stop-resume') {
        expect(secondResume, 'A fresh Resume must be issued after Stop completes').toBeDefined();
        expect(await secondResume, 'The post-Stop Resume must reach its own launch, not join the stale predecessor')
          .toMatchObject({ type: 'error', errorCode: 'SPAWN_FAILED' });
      }
      expect(physicalLaunchReached).toBe(retirement === 'previous-stop' || retirement === 'topology-repair' || retirement === 'post-stop-resume');
      await vi.waitFor(() => expect(daemon?.hasPendingRunnerRestarts()).toBe(false));
    } finally {
      await cleanup();
    }
  });

  it.each(['Custom ACP Start from the admitted requester and refuses the installed Account definition',
    'OpenCode mode from the admitted requester, not from the installed Account',
    'OpenCode mode the requester chose in 0.2 and never saved again',
    'OpenCode start of a requester whose encrypted settings stay closed on this Machine'])('resolves protected %s', async subject => {
    installPlainLaunchFeatures();
    const installed = getActiveAccountSettingsSnapshot();
    const installedCatalog = installed?.acpCatalog;
    if (!installed || installedCatalog?.status !== 'ready') throw new Error('Missing installed Account catalog');
    const requesterId = 'df38-requester';
    const keptFromReleased = subject.includes('in 0.2');
    const closedSettings = subject.includes('stay closed');
    const credentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: requesterId })).toString('base64url')}.signature`,
      encryption: null };
    const sessionId = 'cplaincommand00000000001';
    const attribution = { accountId: requesterId, serverId: 'df38-home', machineId: 'df38-machine',
      installationId: (await readOrCreateInstallationIdentity()).installationId };
    const machineAdmission = { actorAccountId: requesterId, custodianAccountId: 'df38-owner', role: 'use' as const };
    const catalog = AcpCatalogRecordV1Schema.parse({ v: 1, definitions: installedCatalog.record.definitions
      .filter(definition => definition.id === 'alpha').map(definition => ({ ...definition, defaultModel: 'requester/model' })) });
    const catalogReaders: string[] = [];
    let row: V2SessionByIdResponse['session'] | undefined;
    const post = vi.mocked(axios.post).getMockImplementation()!;
    vi.mocked(axios.post).mockImplementation(async (url, body, options) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/sessions') {
        expect(AxiosHeaders.from(options?.headers).get('Authorization')).toBe(`Bearer ${credentials.token}`);
        row = createFixturePlainSession(body, sessionId);
        return fixturePlainSessionBirthResponse(row, options);
      }
      if (path === `/v1/access-keys/${sessionId}/${attribution.machineId}`) return homeResponse({ accessKey: 'fixture-machine-control' });
      return post(url, body, options);
    });
    onTestFinished(() => { vi.mocked(axios.post).mockImplementation(post); });
    const get = vi.mocked(axios.get).getMockImplementation()!;
    const reads = vi.spyOn(axios, 'get').mockImplementation(async (url, options) => {
      const path = new URL(String(url)).pathname;
      const requester = AxiosHeaders.from(options?.headers).get('Authorization') === `Bearer ${credentials.token}`;
      if (path === '/v1/account/profile') return homeResponse({ id: requester ? requesterId : machineAdmission.custodianAccountId });
      if (closedSettings && requester && path === '/v1/account/encryption') return homeResponse({ mode: 'e2ee', updatedAt: 1 });
      if (closedSettings && requester && path === '/v1/account/encryption/currentness') {
        return homeResponse(createAccountEncryptionCurrentnessFixture({ mode: 'e2ee' }));
      }
      if (path === '/v2/account/settings') return homeResponse({ content: { t: 'plain',
        v: requester && keptFromReleased ? { opencodeBackendMode: 'acp' } : {} }, version: 4 });
      if (path.startsWith('/v1/account/plugin-settings/')) return homeResponse(
        closedSettings && requester ? { status: 'present', revision: 1, content: { t: 'encrypted', c: 'sealed-to-the-requester' } }
          : keptFromReleased && requester ? { status: 'absent' }
            : { status: 'present', revision: 1, content: { t: 'plain', v: { v: 1, values: { opencodeBackendMode: requester ? 'acp' : 'server' } } } });
      if (path === `/v2/sessions/${sessionId}` && row && requester) return homeResponse({ session: row });
      if (path === '/v1/account/entity-rows/acp') {
        catalogReaders.push(requester ? 'requester' : 'other');
        return homeResponse({ status: 'present', revision: 5, content: { t: 'plain', v: requester ? catalog : installedCatalog.record } });
      }
      return get(url, options);
    });
    onTestFinished(() => reads.mockRestore());
    const boundary = { serverId: attribution.serverId, serverHttpBaseUrl: configuration.serverUrl, happyHomeDir: storage.home };
    const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials, attribution, boundary, machineAdmission,
      homeServerIdentityId: 'srv_df38_owner', verifyMachineAdmissionCurrent: async () => true });
    if (!prepared) throw new Error('Missing admitted requester');
    onTestFinished(prepared.cleanupOnFailure);
    prepared.admitted.bindRuntimeMachineAdmissionCurrentness(async () => true);
    const requesterRuntime = await createRequesterSessionRuntimeContext({ providerAccountUsageStore: createProviderAccountUsageStore(),
      bootstrap: prepared.admitted, activeServerDir: configuration.activeServerDir,
      connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
      resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', coordinatorInput: {
        machineId: attribution.machineId, machineIdProvider: () => attribution.machineId, runtimeId: 'protected-custom-acp',
        happyHomeDir: storage.home, logger: { debug() {}, info() {}, warn() {} }, processEnv: { NODE_ENV: 'test',
          HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
        trackedSessionsByKey: new Map(), connectedServiceRuntimeRegistry: new ConnectedServiceRuntimeRegistry(),
      } });
    if (!requesterRuntime) throw new Error('Missing admitted requester runtime');
    onTestFinished(() => requesterRuntime.dispose());
    let runner: Promise<unknown> | undefined;
    const openCode = await writeExecutableShim({ dir: storage.home, fileName: 'opencode', contents: '#!/bin/sh\necho 1.18.25\n' });
    let openCodeMode: unknown;
    const start = (definitionId: string, agentTarget?: ReturnType<typeof params>['options']['agentTarget']) => {
      const custom = params(definitionId, async () => true);
      const startParams = agentTarget ? { ...custom, options: { ...custom.options, agentTarget,
        // The person's App names its accounts itself where the Machine can't open their defaults.
        ...(closedSettings ? { connectedServices: { v: 2 as const, bindingsByServiceId: {} } } : {}) },
        processEnv: { ...custom.processEnv, HAPPIER_OPENCODE_PATH: openCode } } : custom;
      const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'local-sandbox',
        creationKey: `protected-configured-acp-${definitionId}` });
      const correspondence = SessionCreationCorrespondenceV1Schema.parse({ v: 1, sessionCreationTag, recipe: {
        execution: { machineId: attribution.machineId, directory: { kind: 'path', path: storage.home } },
        organization: { folderId: null, tagIds: [] }, agentTarget: startParams.options.agentTarget,
        modelSelection: null, profileId: null, requestedPermissionMode: 'default', agentModeId: null,
        configuration: null, connectedServices: null, capabilitySelection: null, transcriptStorage: 'persisted', terminal: null,
        agentSessionStartupInstructionsMarkerV1: null, checkout: null,
      } });
      return executeSpawnSessionRequest({ ...startParams, requesterSessionRuntimeContext: requesterRuntime,
        processEnv: { ...startParams.processEnv,
          [HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY]: join(storage.home, 'not-yet-open.json') },
        options: { ...startParams.options, requesterSessionBootstrap: prepared.admitted, permissionMode: 'default',
          sessionCreationTag, sessionCreationCorrespondence: correspondence },
        // The separate host process is the boundary. Consume the daemon's actual Add request and credential file.
        sessionHost: {
          isRunning: () => true,
          prestart: async () => {}, setIdleWarmth: async () => {}, readIdleHost: async () => undefined,
          stopIdleHost: async () => {}, adoptReattachedSessions: () => 0,
          addSession: async request => {
            if (agentTarget) {
              openCodeMode = request.launch?.runnerBootstrap?.bootstrap.launch?.runtimeDescriptorV1?.agent.backendMode;
              return { status: 'failed', result: { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE', errorMessage: 'Fixture host settled' } };
            }
            if (definitionId !== 'alpha') throw new Error('The installed Account definition reached the host');
            const runnerBootstrap = request.launch?.runnerBootstrap;
            if (!runnerBootstrap) throw new Error('Daemon Start omitted the runner bootstrap');
            // The requester's admitted definition reaches the runner as non-secret facts; its env stays daemon-held.
            expect(runnerBootstrap.bootstrap.launch?.configuredAcp).toMatchObject({ definitionId: 'alpha', defaultModel: 'requester/model' });
            expect(JSON.stringify(runnerBootstrap)).not.toContain('DF38_SELECTION');
            resetActiveAccountSettingsSnapshotForTests();
            runner = runAddedHostedSession({ environment: request.env, workingDirectory: request.cwd,
              end: () => {}, runnerBootstrap }, async () => {
              const credentialFile = request.env[REQUESTER_SESSION_CREDENTIAL_FILE_ENV];
              if (!credentialFile) throw new Error('Daemon Start omitted the requester credential custody');
              const child = await readRequesterSessionCredentialsForChild(credentialFile);
              expect(child?.requesterSessionCredentialScope?.requesterSession?.attribution.accountId).toBe(requesterId);
              if (!child) throw new Error('Could not open the admitted child credentials');
              const descriptor = RuntimeDescriptorV1Schema.parse(runnerBootstrap.bootstrap.launch?.runtimeDescriptorV1);
              const plan = await new SessionHostBridge().createSessionRuntime(runnerBootstrap.bootstrap.descriptor.backendId, {
                credentials: child, startedBy: 'daemon', directory: request.cwd, happyHomeDir: storage.home,
                runtimeDescriptorV1: descriptor,
              });
              try { return { kind: plan.kind, definitionId: plan.opts.runtimeDescriptorV1?.agent.definitionId }; }
              finally { await plan.config.pluginRuntimeRegistryLease?.release(); }
            }).finally(() => setActiveAccountSettingsSnapshot(installed));
            await runner.catch(() => undefined);
            return { status: 'failed', result: { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE', errorMessage: 'Fixture host settled' } };
          },
        },
      });
    };
    if (subject.startsWith('OpenCode')) {
      const started = await start('opencode', AgentExecutionTargetV1Schema.parse({ kind: 'agent',
        identity: { pluginId: 'happier.agent.opencode', localId: 'opencode' } }));
      // An encrypted Session is born on the person's own device; without the refusal the start gets as far as that birth.
      if (closedSettings) expect(started).toMatchObject({ type: 'error', errorDetail: { code: 'encryption_material_unavailable' } });
      else expect(openCodeMode, JSON.stringify(started)).toBe('acp');
      return;
    }
    const refused = await start('beta');
    expect(refused).toMatchObject({ type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED',
      errorDetail: { kind: 'launch_error', code: 'ACP_CATALOG_UNAVAILABLE' } });
    expect(row).toBeUndefined();
    const started = await start('alpha');
    expect(runner, JSON.stringify(started)).toBeDefined();
    await expect(runner).resolves.toEqual({ kind: 'hostSessionRuntimePlan', definitionId: 'alpha' });
    expect(catalogReaders).not.toContain('other');
  });

  it('carries the admitted bootstrap through the real catalog runner into strict model ingress', async () => {
    // Process exit and file logging are OS boundaries. No runner, catalog,
    // model resolver or host runtime is replaced. Absent daemon authority
    // stops this in-process child before a real vendor process can start.
    installPlainLaunchHomeBoundary();
    const fatal = vi.spyOn(logger, 'fatal').mockImplementation(() => {});
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('df40-child-exit'); });
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const definitionId of ['alpha', 'beta']) {
        let enteredRunner = false;
        const failures: Array<Readonly<{ modelDefinition: string; error: unknown }>> = [];
        const result = await executeSpawnSessionRequest(params(definitionId, async () => {
          const bootstrapDir = join(configuration.happyHomeDir, 'tmp', 'runner-agent-session-bootstraps');
          const [file] = await readdir(bootstrapDir);
          const bootstrapPath = join(bootstrapDir, file!);
          const bootstrap = AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(bootstrapPath, 'utf8')));
          const target = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId });
          const backendTarget = projectResolvedAgentBackendTarget(target, bootstrap.descriptor.agentId);
          const command = resolveDaemonCliSubcommandFromBackendTarget(backendTarget)!;
          const handler = await requireCatalogEntry(command).getCliCommandHandler!();
          vi.stubEnv(HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY, bootstrapPath);
          vi.stubEnv(HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY, '');
          for (const modelDefinition of [definitionId, 'wrong-definition']) {
            fatal.mockClear();
            const selection = SessionModelSelectionV1Schema.parse({ v: 1, updatedAt: 1,
              ref: { agentTargetKey: `agent:happier.agent.custom-acp/custom-acp:definition:${modelDefinition}`,
                providerConnectionId: null, modelId: 'ollama/qwen2.5:3b' } });
            const args = [command, '--started-by', 'daemon', ...buildHappySessionControlArgs({ backendTarget, modelSelection: selection })];
            await expect(handler({ args, rawArgv: ['happier', ...args], terminalRuntime: null })).rejects.toThrow('df40-child-exit');
            failures.push({ modelDefinition, error: fatal.mock.calls.at(-1)?.[0] });
          }
          enteredRunner = true;
          return false;
        }));
        expect({ enteredRunner, result }, JSON.stringify(result)).toMatchObject({ enteredRunner: true,
          result: { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' } });
        expect(failures[0]?.error).toMatchObject({ code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING' });
        expect(failures[1]?.error).toMatchObject({ code: 'model_selection_agent_target_mismatch' });
      }
    } finally {
      vi.unstubAllEnvs();
      fatal.mockRestore();
      exit.mockRestore();
      stderr.mockRestore();
    }
  });

  it('carries each qualified definition through execution surfaces and bootstrap into its exact spawn specification', async () => {
    installPlainLaunchHomeBoundary();
    for (const definitionId of ['alpha', 'beta']) {
      let reachedLaunch = false;
      const result = await executeSpawnSessionRequest(params(definitionId, async () => {
        const bootstrapDir = join(configuration.happyHomeDir, 'tmp', 'runner-agent-session-bootstraps');
        const files = await readdir(bootstrapDir);
        expect(files).toHaveLength(1);
        const bootstrap = AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(join(bootstrapDir, files[0]!), 'utf8')));
        const descriptor = RuntimeDescriptorV1Schema.parse(bootstrap.launch?.runtimeDescriptorV1);
        expect(descriptor.agent.definitionId).toBe(definitionId);
        const selectedTarget = AgentExecutionTargetV1Schema.parse({ kind: 'agent',
          identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId });
        expect(await resolveTrackedSessionTerminalPresentation({ trackingKey: legacyPidSessionTrackingKey(process.pid), startedBy: 'daemon', pid: process.pid,
          spawnOptions: { directory: storage.home, agentTarget: selectedTarget,
            backendTarget: projectResolvedAgentBackendTarget(selectedTarget, descriptor.agentId),
            runtimeDescriptorV1: descriptor } }, 'plain')).toEqual({ kind: 'none' });
        const launch = await resolveAccountConfiguredAcpLaunchForAgent({ identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1,
          startupRuntimeDescriptorV1: descriptor });
        expect(await launch?.resolveHostLaunch({ cwd: storage.home })).toMatchObject({
          command: process.execPath, args: [`${definitionId}.mjs`], env: { DF38_SELECTION: definitionId } });
        reachedLaunch = true;
        // The production pre-launch custody hook refuses physical execution;
        // the test observes the real spec without launching another daemon.
        return false;
      }));
      expect({ reachedLaunch, result }, JSON.stringify(result)).toMatchObject({ reachedLaunch: true,
        result: { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' } });
    }
  });

  it.each([{ permissionCeiling: 'default' as const }, {}])('carries ceiling-admitted permission in the protected runner bootstrap (%j)', async limits => {
    installPlainLaunchHomeBoundary();
    let launchBootstrap: ReturnType<typeof AgentRuntimeRunnerBootstrapV1Schema.parse> | undefined;
    const request = params('alpha', async () => {
      const bootstrapDir = join(configuration.happyHomeDir, 'tmp', 'runner-agent-session-bootstraps');
      const files = await readdir(bootstrapDir);
      expect(files).toHaveLength(1);
      launchBootstrap = AgentRuntimeRunnerBootstrapV1Schema.parse(JSON.parse(await readFile(join(bootstrapDir, files[0]!), 'utf8')));
      return false;
    });
    const result = await executeSpawnSessionRequest({ ...request,
      options: { ...request.options, permissionMode: 'default', permissionModeUpdatedAt: 17 },
      organizationPolicy: { status: 'loaded', policy: {
        schemaVersion: 3, organization: 'Restricted Machine', limits,
      } },
    });
    expect(result).toMatchObject({ type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' });
    expect(launchBootstrap).toBeDefined();
    expect(launchBootstrap?.admittedPermission).toEqual(limits.permissionCeiling === undefined
      ? undefined : { mode: 'default', updatedAt: 17 });
  });

  it('opens the forwarded Preset Saved Secret on the receiving Machine as the requester', async () => {
    installPlainLaunchFeatures();
    const restoreRequest = installAxiosRequestMethodAdapter();
    onTestFinished(restoreRequest);
    const requesterAccountId = 'df38-secret-requester';
    const credentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: requesterAccountId,
      tokenEpoch: 0, provenance: { v: 1, kind: 'terminal', authority: 'present_user' },
    })).toString('base64url')}.signature`, encryption: null };
    // The source terminal signed into the same Home as a different person.
    // Read its real stored credential from a separate configuration directory.
    const machineHome = storage.home;
    const sourceHome = await mkdtemp(join(tmpdir(), 'happier-forwarded-preset-source-'));
    onTestFinished(() => rm(sourceHome, { recursive: true, force: true }));
    const sourceCredentials = await (async () => {
      storage.home = sourceHome;
      try {
        await writeStoredCredentialsForServerId('df38-home', credentials);
        const stored = await readStoredCredentialsForServerId('df38-home');
        if (!stored) throw new Error('Requester terminal has no stored credential');
        return stored;
      } finally {
        storage.home = machineHome;
      }
    })();
    const installedToken = storage.credentials.token;
    const secretRef = formatSharedSavedSecretRefV1('preset-launch-secret');
    const material = { [requesterAccountId]: 'requester fixture material', 'df38-owner': 'custodian fixture material' };
    const profile = ProfileRecordV1Schema.parse({
      v: 1, id: 'guest-preset', enabled: true, secretBindings: { TOKEN: secretRef },
      definition: { kind: 'legacy', profile: AIBackendProfileSchema.parse({
        id: 'guest-preset', name: 'Guest Preset', envVarRequirements: [{ name: 'TOKEN', kind: 'secret', required: true }],
      }) },
    });
    const storedProfile = { revision: 1, content: sealProfileRecordContentV1({
      writePolicy: admitAccountWritePolicy({ mode: 'plain' }), mode: 'plain', material: null, record: profile,
    }) };
    const installation = await readOrCreateInstallationIdentity();
    const attribution = { accountId: requesterAccountId, serverId: 'df38-home', machineId: 'df38-machine',
      installationId: installation.installationId };
    const lifecycleBoundary = {
      machineId: 'df38-machine', daemonToken: installedToken, isHomeCurrent: () => true,
      getObservedServerIdentityId: () => 'srv_df38_owner', readInstallation: () => installation,
    };
    const beforeGet = vi.mocked(axios.get).getMockImplementation()!;
    const beforePost = vi.mocked(axios.post).getMockImplementation()!;
    let requesterMaterial: 'absent' | 'unauthenticated' | 'ready' = 'absent';
    let operationProtocol: Readonly<{ capabilities: MachineOperationProtocolCapabilitiesV1; revision: number }> | undefined;
    const materialAccounts: string[] = [];
    const sessionId = 'csavedsecret0000000000001';
    let births = 0;
    let session: V2SessionByIdResponse['session'] | undefined;
    vi.mocked(axios.get).mockImplementation(async (url, config) => {
      const path = new URL(String(url)).pathname;
      const bearer = AxiosHeaders.from(config?.headers).get('Authorization');
      const actor = bearer === `Bearer ${credentials.token}` ? requesterAccountId : 'df38-owner';
      if (path === '/v1/account/profile') return homeResponse({ id: actor });
      if (path === '/v1/account/encryption') return homeResponse({ mode: 'plain', updatedAt: 1 });
      if (path === '/v1/account/encryption/currentness') return homeResponse(createAccountEncryptionCurrentnessFixture({ mode: 'plain' }));
      if (path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: {} }, version: 4 });
      if (path === '/v1/auth/ping') return homeResponse({ ok: true });
      if (path === '/v2/changes') {
        return homeResponse({ changes: [], nextCursor: Number(new URL(String(url)).searchParams.get('after') ?? 0) });
      }
      if (path === `/v2/sessions/${sessionId}`) {
        return actor === requesterAccountId && session ? homeResponse({ session }) : homeResponse({ error: 'Session not found' }, 404);
      }
      if (path === '/v1/machines/df38-machine') return homeResponse({ machine: {
        ...createAvailableSessionSpawnMachineSnapshot('df38-machine'), installationId: installation.installationId,
        metadata: encodePlainMachineStoredContent(fixtureMachineMetadata()), metadataVersion: 1, daemonState: null, daemonStateVersion: 0,
        operationProtocolCapabilities: operationProtocol?.capabilities ?? null,
        operationProtocolCapabilitiesRevision: operationProtocol?.revision ?? 0,
        access: { custodian: { accountId: 'df38-owner', displayName: 'Owner' },
          role: actor === requesterAccountId ? 'use' : 'manage', resourceMode: 'plain', accessState: 'ready' },
      } });
      if (path === '/v1/account/entity-rows/profiles/reference-guard') return homeResponse({ status: 'ready', revision: 1 });
      if (path === '/v1/account/entity-rows/profiles/transfer') return homeResponse({ status: 'absent' });
      if (path === '/v1/account/authoring-memory/lastUsedProfile') return homeResponse({ status: 'absent' });
      if (path === '/v1/account/entity-rows/profiles') return homeResponse({ status: 'listed',
        rows: actor === requesterAccountId ? [{ id: profile.id, ...storedProfile }] : [],
        nextCursor: null, complete: true, diagnostics: [], referenceGuardRevision: 1, transferControl: { status: 'absent' } });
      if (path === '/v1/account/saved-secrets/resources/materials') {
        materialAccounts.push(actor);
        if (actor === requesterAccountId && requesterMaterial === 'unauthenticated') {
          return homeResponse({ error: 'not_authenticated', message: 'private Home refusal text' }, 401);
        }
        return homeResponse(SavedSecretResourceMaterialsResponseV1Schema.parse({
          resources: actor === requesterAccountId && requesterMaterial === 'absent' ? [] : [{
            resourceId: 'preset-launch-secret', encryptionMode: 'plain', recipientEnvelope: null,
            storedContent: sealSavedSecretResourceStoredContentV1({ resourceId: 'preset-launch-secret', mode: 'plain',
              content: { v: 1, name: 'TOKEN', kind: 'token', value: material[actor] } }),
            entry: { ref: secretRef, source: 'shared_resource', relationship: 'owner', ownerAccountId: actor,
              name: 'TOKEN', kind: 'token', revision: 1, materialStatus: 'ready',
              capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } },
          }],
        }));
      }
      if (path === '/v1/artifacts') return homeResponse(artifactListResponse(String(url), []));
      return beforeGet(url, config);
    });
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      const path = new URL(String(url)).pathname;
      if (path === PROFILE_RECORD_READ_ROUTE_V1) {
        const request = ProfileRowReadRequestV1Schema.parse(body);
        expect(request).toEqual({ id: profile.id, includeTransferControl: true });
        expect(AxiosHeaders.from(config?.headers).get('Authorization')).toBe(`Bearer ${credentials.token}`);
        // This requester has a stored legacy row without an active transfer,
        // which sends the real client through the retained catalog opener.
        return homeResponse(ProfileRowReadWithTransferV1Schema.parse({
          row: { status: 'present', ...storedProfile },
          transferControl: { status: 'absent' },
        }));
      }
      if (path === '/v1/machines/df38-machine/admission/verify') return machineAdmissionResponse(body, installation);
      if (path === '/v1/home/governance/get') return homeResponse({ homeDefaults: null });
      if (path === '/v1/artifacts/read') return artifactReadResponse(body, () => null);
      if (path === '/v2/sessions/lookup-by-tags') return homeResponse({ sessions: [] });
      if (path === '/v1/account/project-rows/list') return homeResponse({ status: 'listed', coverage: 'complete', rows: [] });
      if (path === '/v1/sessions') {
        expect(AxiosHeaders.from(config?.headers).get('Authorization')).toBe(`Bearer ${credentials.token}`);
        births++;
        session = { ...createFixturePlainSession(body, sessionId), metadataVersion: 0 };
        return fixturePlainSessionBirthResponse(session, config);
      }
      if (path === `/v1/access-keys/${sessionId}/${attribution.machineId}`) {
        const requester = AxiosHeaders.from(config?.headers).get('Authorization') === `Bearer ${credentials.token}`;
        return requester && session ? homeResponse({ success: true }) : homeResponse({ error: 'Session or machine not found' }, 404);
      }
      return beforePost(url, body, config);
    });
    // Native Agent readiness and Session spawn have distinct exact-Machine ports.
    const machine = new ApiMachineClient(installedToken, { id: attribution.machineId, encryptionMode: 'plain',
      metadata: fixtureMachineMetadata(), metadataVersion: 1, daemonState: null, daemonStateVersion: 0 }, undefined,
      { resolveCurrentServerIdentityId: () => 'srv_df38_owner' });
    onTestFinished(() => machine.shutdown());
    await activateSessionsRoleForMachineClient(machine, machine.setRPCHandlers({
      spawnSession: async () => { throw new Error('The receiving Session lifecycle owns the spawn'); },
      stopSession: async () => true, requestShutdown() {},
    }));
    // The real Machine publisher supplies the enrolled facts observed by the
    // Home admission below. Only its Socket.IO acknowledgement is substituted.
    const publication = createApiSessionSocketStub({ connected: true, emitWithAck: (event, payload) => {
      if (event !== MACHINE_UPDATE_OPERATION_PROTOCOL_CAPABILITIES_EVENT_V1) {
        throw new Error('Unexpected Machine publication transport: ' + event);
      }
      const request = MachineUpdateOperationProtocolCapabilitiesRequestV1Schema.parse(payload);
      expect(request.machineId).toBe(attribution.machineId);
      operationProtocol = { capabilities: request.capabilities, revision: 1 };
      return { v: 1, result: 'success', revision: operationProtocol.revision };
    } });
    Reflect.set(machine, 'socket', publication);
    try {
      await machine.refreshProviderBrokerIngressAdvertisement(FeaturesResponseSchema.parse({
        features: {}, capabilities: { machines: { requesterExecutionIsolation: { protocolVersions: [1] } } },
      }));
    } finally {
      Reflect.set(machine, 'socket', null);
    }
    if (!operationProtocol) throw new Error('Machine did not publish its operation capabilities');
    const readinessMethods: string[] = [];
    const closeReadiness = await installMachineReadinessRelay(requesterHome, machine, {
      accountId: requesterAccountId, token: sourceCredentials.token, operationProtocol,
      methods: [RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE, RPC_METHODS.CAPABILITIES_DETECT],
      observe: method => { readinessMethods.push(method); },
    });
    onTestFinished(closeReadiness);
    let runnerSecretDigest: string | undefined;
    let spawnResult: Awaited<ReturnType<typeof executeSpawnSessionRequest>> | undefined;
    const readSpawnResult = () => spawnResult;
    const launch = params('alpha', async () => {
      const bootstrapDirectory = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
      const [file] = await readdir(bootstrapDirectory);
      storage.runnerBootstrapPath = join(bootstrapDirectory, file!);
      storage.sourceChecks = [];
      storage.runnerSpawn = (_args, environment) => {
        runnerSecretDigest = createHash('sha256').update(environment.TOKEN ?? '').digest('hex');
        throw new Error('Observed the receiving Machine launch environment');
      };
      return true;
    });
    try {
      // The requester, rather than the test, supplies the Preset inputs through
      // the Action owner and the receiving Machine's lifecycle handler.
      const handler = createSpawnNewSessionLifecycleActionHandler({ serverId: attribution.serverId, spawnSession: async options => {
        const admitted = options.requesterSessionBootstrap;
        if (!admitted) throw new Error('Receiving lifecycle omitted requester custody');
        const context = await createRequesterSessionRuntimeContext({ providerAccountUsageStore: createProviderAccountUsageStore(), bootstrap: admitted,
          activeServerDir: configuration.activeServerDir, connectedServicesMaterializationBaseDir: launch.connectedServicesMaterializationBaseDir,
          resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', coordinatorInput: {
            machineId: attribution.machineId, machineIdProvider: () => attribution.machineId, runtimeId: 'preset-secret-guest',
            happyHomeDir: storage.home, logger: { debug() {}, info() {}, warn() {} },
            processEnv: { NODE_ENV: 'test', HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
            trackedSessionsByKey: launch.trackedSessionsByKey, connectedServiceRuntimeRegistry: new ConnectedServiceRuntimeRegistry(),
          } });
        if (!context) throw new Error('Receiving Machine could not open requester runtime');
        try {
          spawnResult = await executeSpawnSessionRequest({ ...launch, options: { ...launch.options, ...options },
            requesterSessionRuntimeContext: context });
          return spawnResult;
        } finally { await context.dispose(); }
      } });
      const invoke = async (creationKey: string) => {
        const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials, attribution, homeServerIdentityId: 'srv_df38_owner',
          boundary: { serverId: attribution.serverId, serverHttpBaseUrl: configuration.serverUrl, happyHomeDir: storage.home },
          verifyMachineAdmissionCurrent: signal => verifyRequesterSessionMachineAdmissionCurrent({
            credentials, attribution, sessionId: creationKey, serverHttpBaseUrl: configuration.serverUrl, boundary: lifecycleBoundary, signal,
          }) });
        if (!prepared) throw new Error('Requester bootstrap failed at the Machine boundary');
        bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap: prepared.admitted, boundary: lifecycleBoundary });
        const sourceLifetime = new AbortController();
        try {
          // The terminal and receiving daemon share this test process. Capture
          // the terminal's own Settings without replacing the daemon's Account.
          const serverHttpBaseUrl = configuration.serverUrl;
          const snapshot = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => bootstrapAccountSettingsContext({
            credentials: sourceCredentials, mode: 'blocking', refresh: 'force', publication: 'invocation',
            honorAccountSettingsModeEnv: false, expectedAccountEncryptionMode: 'plain', signal: sourceLifetime.signal,
          }));
          const savedSecretOperationContext = runWithServerHttpBaseUrl(serverHttpBaseUrl,
            () => createInvocationSavedSecretOperationContextV1({
              credentials: sourceCredentials, snapshot, serverHttpBaseUrl,
              isCurrent: async () => !sourceLifetime.signal.aborted,
            }));
          const deps = createCliActionDeps({ credentials: sourceCredentials, token: sourceCredentials.token,
            sessionId: '', mode: 'plain', ctx: null, serverId: attribution.serverId, serverHttpBaseUrl,
            savedSecretOperationContext,
            actionsSettingsProvider: createSnapshotActionSettingsProvider(() => {
              const current = savedSecretOperationContext.readSnapshot();
              if (!current) throw new Error('Requester terminal has no live Settings');
              return current;
            }, savedSecretOperationContext),
            sessionSpawnDirectTargetTransport: createMachineSessionDirectTargetTransport({ machineId: attribution.machineId,
              spawnLifecycleHandler: (request, context) => handler(request, { ...context, requesterSessionBootstrap: prepared.admitted }) }),
          });
          return await createActionExecutor(deps).execute('session.spawn_new', SessionSpawnNewInputV2Schema.parse({
            creationKey, executionTarget: { serverId: attribution.serverId, machineId: attribution.machineId },
            directory: { kind: 'managed' }, agentTarget: launch.options.agentTarget,
            profileId: profile.id, connectedServices: { v: 2, bindingsByServiceId: {} },
          }), { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' }, signal: sourceLifetime.signal });
        } finally {
          sourceLifetime.abort();
          await prepared.cleanupOnFailure();
        }
      };
      const refused = await invoke('secret-guest-refused');
      expect(refused, JSON.stringify({ refused, readinessMethods })).toMatchObject({ ok: false });
      expect(readinessMethods).toContain(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
      expect(readinessMethods).toContain(RPC_METHODS.CAPABILITIES_DETECT);
      // A shared reference omitted from a ready catalog is forbidden to this requester.
      expect(spawnResult, !refused.ok ? refused.errorCode : undefined).toMatchObject({
        type: 'error', errorDetail: { providerError: { code: 'provider_secret_missing', savedSecretReason: 'reference_forbidden' } },
      });
      expect(materialAccounts).toContain(requesterAccountId);
      expect(materialAccounts).not.toContain('df38-owner');
      expect(births).toBe(0);
      expect(runnerSecretDigest).toBeUndefined();

      requesterMaterial = 'unauthenticated';
      const readsBeforeAuthRefusal = materialAccounts.length;
      const unavailable = await invoke('secret-guest-not-authenticated');
      expect(unavailable).toMatchObject({ ok: false });
      expect(spawnResult).toMatchObject({ type: 'error', errorDetail: { providerError: {
        code: 'provider_secret_unavailable', savedSecretReason: 'reference_unavailable', failureCause: {
          phase: 'profiles.saved_secret_acquire', errorClass: 'HttpStatusError', errorCode: 'not_authenticated', httpStatus: 401,
        },
      } } });
      expect(JSON.stringify(spawnResult)).not.toContain('private Home refusal text');
      expect(new Set(materialAccounts.slice(readsBeforeAuthRefusal))).toEqual(new Set([requesterAccountId]));
      expect(births).toBe(0);
      expect(runnerSecretDigest).toBeUndefined();

      requesterMaterial = 'ready';
      const readsBeforeRetry = materialAccounts.length;
      const permitted = await invoke('secret-guest-admitted');
      expect(materialAccounts.slice(readsBeforeRetry)).toEqual(expect.arrayContaining([requesterAccountId]));
      expect(materialAccounts).not.toContain('df38-owner');
      expect(births).toBe(1);
      const received = readSpawnResult();
      const receiveFailure = received?.type === 'error' ? received : undefined;
      const diagnostic = JSON.stringify({
        action: permitted.ok ? 'ok' : permitted.errorCode,
        receive: receiveFailure?.errorCode,
        launch: receiveFailure?.errorDetail?.kind === 'launch_error' ? receiveFailure.errorDetail.code : undefined,
      });
      expect(runnerSecretDigest, diagnostic).toBe(createHash('sha256').update(material[requesterAccountId]).digest('hex'));
    } finally {
      storage.runnerSpawn = null;
      storage.runnerBootstrapPath = '';
      storage.sourceChecks = null;
      vi.mocked(axios.get).mockImplementation(beforeGet);
      vi.mocked(axios.post).mockImplementation(beforePost);
    }
  });

  it('verifies member Machine authority once per start and independently admits the next start', async () => {
    installPlainLaunchFeatures();
    const memberCredentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: 'df38-member' })).toString('base64url')}.signature`,
      encryption: null };
    const installation = await readOrCreateInstallationIdentity();
    const snapshot = getActiveAccountSettingsSnapshot();
    if (!snapshot) throw new Error('Expected admitted Account settings');
    setActiveAccountSettingsSnapshot({ ...snapshot, scopeKey: resolveAccountSettingsScopeKey(memberCredentials) });
    const originalGet = vi.mocked(axios.get).getMockImplementation();
    let access = true;
    const admissionRequests: unknown[] = [];
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url, options) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/profile') return homeResponse({ id: 'df38-member' });
      if (path === '/v1/machines/df38-machine') return homeResponse({ machine: {
        id: 'df38-machine', installationId: installation.installationId,
        metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
        access: { custodian: { accountId: 'df38-owner', displayName: 'Owner' }, role: 'use',
          resourceMode: 'plain', accessState: 'ready' },
      } });
      if (originalGet) return originalGet(url, options);
      throw new Error(`Unexpected member start GET ${path}`);
    });
    const postedPaths: string[] = [];
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body: unknown, config) => {
      const path = new URL(String(url)).pathname;
      postedPaths.push(path);
      const availability = readBundledPluginAvailabilityHttpFixture(path, body);
      if (availability) return homeResponse(availability);
      if (path === '/v2/sessions/lookup-by-tags') return homeResponse({ sessions: [] });
      if (path === '/v1/sessions') {
        return fixturePlainSessionBirthResponse(createFixturePlainSession(body, 'cmemberstart000000000001'), config);
      }
      if (path !== '/v1/machines/df38-machine/admission/verify') throw new Error(`Unexpected member start POST ${path}`);
      if (!body || typeof body !== 'object' || !('context' in body) || !('purpose' in body) || !('proof' in body)) {
        throw new Error('Missing signed member admission request');
      }
      const context = SocketRpcMachineAdmissionContextV1Schema.parse(body.context);
      const purpose = RequesterSessionCurrentnessPurposeV1Schema.parse(body.purpose);
      const proof = MachineInstallationProofV1Schema.parse(body.proof);
      const valid = context.actorAccountId === 'df38-member' && context.custodianAccountId === 'df38-owner'
        && context.role === 'use' && verifyMachineInstallationProof({ publicKey: installation.publicKey, proof,
          payload: { version: 1, accountId: 'df38-owner', machineId: 'df38-machine', installationId: installation.installationId,
            rpcAdmission: { context, purpose } } });
      admissionRequests.push({ actorAccountId: context.actorAccountId, valid });
      return homeResponse(access && valid ? { v: 1, ok: true } : { error: 'access_denied' }, access && valid ? 200 : 403);
    });
    let launchPreparations = 0;
    const originalPersistedToken = storage.persistedToken;
    try {
      // Configured ACP opens the selected Account's ordinary credential file.
      // Keep the custodian daemon bearer separate for signed Home admission.
      storage.persistedToken = memberCredentials.token;
      const input = { ...params('alpha', async () => { launchPreparations++; return false; }),
        credentials: memberCredentials, api: await ApiClient.create(memberCredentials) };
      input.options.verifyRequesterMachineAdmissionCurrent = () => verifyRequesterSessionMachineAdmissionCurrent({
        credentials: memberCredentials, attribution: { serverId: 'df38-home', accountId: 'df38-member',
          machineId: 'df38-machine', installationId: installation.installationId }, sessionId: 'member-start',
        serverHttpBaseUrl: configuration.serverUrl, boundary: { machineId: 'df38-machine', daemonToken: storage.credentials.token,
          isHomeCurrent: () => true, readInstallation: () => installation },
      });
      const admitted = await executeSpawnSessionRequest(input);
      expect({ launchPreparations, admitted }, JSON.stringify(admitted.type === 'error'
        ? projectSpawnSessionControlErrorResponse(admitted) : admitted)).toMatchObject({ launchPreparations: 1,
        admitted: { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' } });
      // This counts the signed Home authority boundary, through the real start
      // and preparation owners, rather than calls to an internal helper spy.
      const admittedRequests = [...admissionRequests];
      access = false;
      const refused = await executeSpawnSessionRequest(input);
      expect(refused).toMatchObject({ type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' });
      expect(launchPreparations).toBe(1);
      expect(admissionRequests.slice(admittedRequests.length)).toEqual([{ actorAccountId: 'df38-member', valid: true }]);
      expect(admittedRequests).toEqual([{ actorAccountId: 'df38-member', valid: true }]);
      // Start readiness leaves a guest's own definition to this launch. An absent
      // command or a definition the guest has not saved is refused here with the
      // Agent's typed code, before runner launch and before any Session row.
      access = true;
      for (const definitionId of ['missing', 'not-saved-by-member']) {
        const postsBefore = postedPaths.length;
        const refusedLaunch = await executeSpawnSessionRequest({ ...input, options: { ...input.options,
          agentTarget: AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId }) } });
        expect({ definitionId, refusedLaunch }, JSON.stringify(refusedLaunch)).toMatchObject({ definitionId,
          refusedLaunch: definitionId === 'missing' ? { type: 'error', errorCode: 'agent_cli_missing', agentId: 'custom-acp' }
            : { type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED',
                errorDetail: { kind: 'launch_error', code: 'ACP_CATALOG_UNAVAILABLE' } } });
        expect(launchPreparations).toBe(1);
        expect(postedPaths.slice(postsBefore).filter(path => path.startsWith('/v1/sessions') || path.startsWith('/v2/sessions')
          && path !== '/v2/sessions/lookup-by-tags')).toEqual([]);
      }
      if (process.platform !== 'linux') return;
      const nativeAdmissionStart = admissionRequests.length;

      const attribution = { serverId: 'df38-home', accountId: 'df38-member', machineId: 'df38-machine',
        installationId: installation.installationId };
      const requesterIdentity = { kind: 'isolated' as const, requester: attribution, separationRequired: true,
        homeServerIdentityId: 'srv_df38_owner' };
      const native = createAgentIsolationMemberPreparationBoundary({ activeServerDir: storage.home, requesterIdentity,
        custodianAccountId: 'df38-owner', encryptionMode: 'plain', uid: 2401, adminAccess: { version: 1, mode: 'none' } });
      const machine = new ApiMachineClient(storage.credentials.token, { id: 'df38-machine', encryptionMode: 'plain',
        metadata: fixtureMachineMetadata(), metadataVersion: 1, daemonState: null, daemonStateVersion: 0 });
      Reflect.set(machine, 'agentIsolationMemberOperations', native.members);
      try {
        const prepareMember = createSessionAgentIsolationMemberPreparation({
          machineId: attribution.machineId, custodianAccountId: 'df38-owner',
          agentIsolation: { read: () => ({ enabled: true, memberProvisioning: 'linuxUsersV1',
            status: { kind: 'effective', platform: 'linux' }, workspaceRoots: [] }),
            prepareMember: request => machine.prepareAgentIsolationMember(request) },
          resolveCurrentMachineExecutionOriginContext: async () => ({
            machineId: attribution.machineId, serverIdentityId: requesterIdentity.homeServerIdentityId,
          }),
        });
        const nativeRefusal = await executeSpawnSessionRequest({ ...input,
          options: { ...input.options, requesterWorkAttributionV1: attribution },
          prepareAgentIsolationMember: prepareMember({ bootstrap: { attribution,
            homeServerIdentityId: requesterIdentity.homeServerIdentityId,
            savedSecretOperationContext: { machineAdmission: {
              actorAccountId: attribution.accountId, custodianAccountId: 'df38-owner', role: 'use',
            } } },
          }, new AbortController().signal),
        });
        expect(launchPreparations).toBe(1);
        expect(admissionRequests.slice(nativeAdmissionStart)).toEqual([{ actorAccountId: attribution.accountId, valid: true }]);
        if (nativeRefusal.type !== 'error') throw new Error('Expected native setup refusal before runner launch');
        const response = SpawnSessionControlErrorResponseSchema.parse(projectSpawnSessionControlErrorResponse(nativeRefusal));
        expect(response.errorDetail).toMatchObject({ kind: 'launch_error', code: 'agent_isolation_unavailable',
          agentIsolationRefusal: { reason: 'member_setup_required', phase: 'native_execution_preparation',
            remedy: { kind: 'ask_machine_manager' } } });
        const result = projectSessionSpawnFailure({
          errorCode: response.errorCode!, errorMessage: response.error, errorDetail: response.errorDetail,
        });
        const action = settleActionOutput('session.spawn_new', completeSpawnActionResult(result));
        expect(action).toMatchObject({ ok: false, failureCause: {
          errorCode: 'agent_isolation_unavailable', phase: 'agent_isolation.native_execution_preparation',
          nativeErrorReason: 'member_setup_required',
        } });
      } finally { await machine.shutdown(); }
    } finally {
      storage.persistedToken = originalPersistedToken;
      get.mockRestore();
      post.mockRestore();
    }
  });

  it.each(['requester_machine_admission_unavailable', 'requester_home_unavailable', 'session_handoff_launch_custody_unavailable'] as const)(
    'identifies the start admission and handoff refusal cause (%s)', async (cause) => {
      const diagnostic = vi.spyOn(logger, 'infoFile');
      onTestFinished(() => diagnostic.mockRestore());
      if (cause === 'session_handoff_launch_custody_unavailable') installPlainLaunchHomeBoundary();
      const input = params('alpha', async () => cause !== 'session_handoff_launch_custody_unavailable');
      // Requester authority is checked at admission; the independent handoff
      // custody boundary remains immediately before the physical launch.
      input.options.verifyRequesterMachineAdmissionCurrent = async () => {
        if (cause === 'requester_home_unavailable') {
          throw Object.assign(new Error('Home unavailable'), { response: { status: 503 } });
        }
        return cause !== 'requester_machine_admission_unavailable';
      };
      const result = await executeSpawnSessionRequest(input);
      expect(result).toMatchObject({ type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' });
      expect(diagnostic).toHaveBeenCalledWith('[DAEMON RUN] Spawn launch admission refused', expect.objectContaining({ cause }));
      if (result.type !== 'error') throw new Error('Expected launch admission refusal');
      expect(SpawnSessionControlErrorResponseSchema.parse(projectSpawnSessionControlErrorResponse(result)))
        .toMatchObject({ errorCode: 'DAEMON_RPC_UNAVAILABLE',
          errorDetail: cause === 'requester_home_unavailable' ? { kind: cause } : { kind: 'launch_error', code: cause } });
    },
  );

  it('carries a typed launch-readiness refusal through the daemon spawn result', async () => {
    installPlainLaunchHomeBoundary();
    const failureCause = {
      phase: 'session_spawn.scope_readiness', errorClass: 'Error',
      errorCode: 'session_scope_exit_helper_unavailable', httpStatus: null,
    } as const;
    const result = await executeSpawnSessionRequest(params('alpha', async () => {
      // The final launch-readiness boundary refused before native spawn.
      throw createActionExecuteFailureError({ ok: false, errorCode: 'SPAWN_FAILED',
        error: 'Session scope exit helper unavailable', effectAttempted: false, failureCause });
    }));
    expect(result).toMatchObject({
      type: 'error', errorCode: 'SPAWN_FAILED', failureCause, effectAttempted: false,
    });
  });

  it.each(['permission', 'ceiling'] as const)('retains a thrown typed %s launch cause through the Session result presenter', async cause => {
    installPlainLaunchHomeBoundary();
    const code = cause === 'ceiling' ? 'SPAWN_VALIDATION_FAILED' : 'EACCES';
    const result = await executeSpawnSessionRequest(params('alpha', async () => {
      if (cause === 'ceiling') {
        await prepareCgroupProcessLaunchScope({ memoryHighBytes: 1073741824,
          procfsRootDir: join(storage.home, 'missing-proc'), environment: { PATH: storage.home },
          systemdUserResourceGovernorExecFile: async () => { throw new Error('No user manager'); } });
        return false;
      }
      throw Object.assign(new Error('Launch permission refused'), { code: 'EACCES' });
    }));
    expect(result).toMatchObject({ type: 'error', errorCode: 'SPAWN_FAILED',
      errorDetail: { kind: 'launch_error', code, message: expect.any(String) } });
    if (result.type !== 'error') throw new Error('Expected a launch failure');
    const response = SpawnSessionControlErrorResponseSchema.parse(projectSpawnSessionControlErrorResponse(result));
    expect(SessionSpawnNewResultV1Schema.parse(projectSessionSpawnFailure({
      errorCode: response.errorCode!, errorMessage: response.error, errorDetail: response.errorDetail,
    }))).toMatchObject({ code: 'spawn_failed', launchError: { code, message: result.errorDetail?.kind === 'launch_error' ? result.errorDetail.message : '' } });
  });

  it('starts the speculative host hold with the plain launch and before provider authorization finishes', async () => {
    const phases: string[] = [];
    const log = logger.infoFile.bind(logger);
    const diagnostic = vi.spyOn(logger, 'infoFile').mockImplementation((message, ...args) => {
      if (message === '[DAEMON RUN] Spawn preparation phase' && args[0] && typeof args[0] === 'object'
        && 'phase' in args[0] && typeof args[0].phase === 'string') {
        phases.push(args[0].phase);
      }
      log(message, ...args);
    });
    const demand = new AbortController();
    const input = params('alpha', async () => false);
    let hostSignal: AbortSignal | undefined;
    const unavailable = () => { throw new Error('The refused request must not admit a Session to the host'); };
    try {
      const result = await executeSpawnSessionRequest({
        ...input,
        options: { ...input.options, terminal: { mode: 'plain' } },
        freshCallerDemand: demand.signal,
        // The external host takes the hold without finishing startup. The real Spawn must
        // reach provider authorization without waiting for this process to settle.
        sessionHost: {
          prestart: async signal => {
            hostSignal = signal;
            phases.push('host_prestart');
            if (!signal.aborted) await new Promise<void>(resolve =>
              signal.addEventListener('abort', () => resolve(), { once: true }));
          },
          addSession: unavailable,
          readIdleHost: unavailable,
          stopIdleHost: unavailable,
          adoptReattachedSessions: unavailable,
        },
      });
      expect(result).toMatchObject({ type: 'error' });
      expect(phases.filter(phase => ['request_admission', 'host_prestart', 'provider_authorization'].includes(phase)))
        .toEqual(['host_prestart', 'request_admission', 'provider_authorization']);
      expect(hostSignal?.aborted).toBe(true);
    } finally {
      demand.abort();
      diagnostic.mockRestore();
    }
  });

  it('refuses a missing selected executable with the Agent-not-installed code before runner launch', async () => {
    const result = await executeSpawnSessionRequest(params('missing', async () => {
      throw new Error('A missing executable must never reach runner admission');
    }));
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorCode: 'agent_cli_missing', agentId: 'custom-acp' });
  });

  it('refuses a launch for a backend disabled in Account Settings before runner launch', async () => {
    const snapshot = getActiveAccountSettingsSnapshot();
    if (!snapshot) throw new Error('Expected the fixture Account Settings snapshot');
    setActiveAccountSettingsSnapshot({ ...snapshot, settingsVersion: snapshot.settingsVersion + 1, settings: accountSettingsParse({
      backendEnabledByTargetKey: { [buildBackendTargetKeyV2({
        kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'alpha' })]: false },
    }) });
    const result = await executeSpawnSessionRequest(params('alpha', async () => {
      throw new Error('A disabled backend must never reach runner admission');
    }));
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorCode: 'backend_disabled' });
  });

  // Another person's Restricted start arrives signed for this installation; the
  // installed Account only carries it. Every name and value here is synthetic.
  async function launchForAnotherPerson(selection: Partial<ExecuteSpawnSessionRequestParams['options']>,
    installed: ExecuteSpawnSessionRequestParams['credentials'] = storage.credentials, startValues?: RestrictedSessionStartValuesV1,
    host: Pick<ExecuteSpawnSessionRequestParams, 'resolveProvidersFeatureEnabled' | 'readMachineMetadataSnapshot'> = {}) {
    const claude = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } });
    const snapshot = getActiveAccountSettingsSnapshot();
    if (!snapshot) throw new Error('Expected the fixture Account Settings snapshot');
    setActiveAccountSettingsSnapshot({ ...snapshot, settingsVersion: snapshot.settingsVersion + 1, settings: accountSettingsParse({
      backendEnabledByTargetKey: { [buildBackendTargetKeyV2(claude)]: false },
    }) });
    const executable = await writeExecutableShim({ dir: storage.home, fileName: 'claude', contents: '#!/bin/sh\necho 2.1.322\n' });
    const openCode = selection.agentTarget?.identity.localId === 'opencode'
      ? await writeExecutableShim({ dir: storage.home, fileName: 'opencode',
        contents: process.platform === 'win32' ? '@echo off\r\necho 1.19.0\r\n' : '#!/bin/sh\necho 1.19.0\n' })
      : undefined;
    const homeWrites = vi.mocked(axios.post);
    const writeHome = homeWrites.getMockImplementation()!;
    const antigravity = selection.agentTarget?.identity.localId === 'antigravity'
      ? await writeExecutableShim({ dir: storage.home, fileName: 'agy',
        contents: process.platform === 'win32' ? '@echo off\r\necho 1.5.25\r\n' : '#!/bin/sh\necho 1.5.25\n' })
      : undefined;
    let births = 0, sharedHostUses = 0;
    // The daemon's warm Session host holds the installed Account's sign-in.
    const sharedHost = async (): Promise<never> => { sharedHostUses += 1; throw new Error('This Session must not join the shared host'); };
    homeWrites.mockImplementation(async (url, body, config) => {
      if (new URL(String(url)).pathname !== '/v1/sessions') return await writeHome(url, body, config);
      births += 1;
      throw new axios.AxiosError('refused by the fixture Home', 'ERR_BAD_REQUEST', undefined, undefined,
        { ...homeResponse({ error: 'forbidden' }), status: 403 });
    });
    const readsBefore = vi.mocked(axios.get).mock.calls.length;
    const input = params('alpha', async () => { throw new Error('This launch must settle before runner admission'); });
    const binding = { actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'plain',
      accountId: 'another-person', custodianAccountId: 'df38-owner', serverIdentityId: 'srv_df38_owner', machineId: 'df38-machine',
      installationId: 'df38-installation', requestId: 'another-person-start', requestEnvelopeDigest: 'a'.repeat(64),
      target: { kind: 'machine', machineId: 'df38-machine' }, restrictedTarget: true,
      // Only an encrypted Account's start brings its custom Agent and launch profile.
      ...(startValues ? { accountEncryptionMode: 'e2ee' as const, restrictedSessionSpawnCodec: true as const,
        restrictedSpawnBeforeActionSelection: [] } : {}) } as const;
    const authorization: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'home-signed-spawn', binding,
      ...(startValues ? { requesterAccountContext: { kind: 'installation_sealed_v1' as const, installationId: binding.installationId,
        ciphertext: 'sealed-start' } } : {}),
      requesterHttpProjection: { accountId: binding.accountId, serverId: 'df38-home', serverIdentityId: binding.serverIdentityId,
        serverHttpBaseUrl: configuration.serverUrl, accountEncryptionMode: binding.accountEncryptionMode,
        isCurrent: async () => true, createRequestHeaders: async () => ({}) } };
    if (startValues) retainRestrictedSessionBirthCarrier(authorization, {
      birth: { ownerMetadata: { t: 'encrypted', c: 'sealed-to-the-person' }, dataEncryptionKey: 'sealed-to-the-person',
        sessionDataKey: encodeBase64(new Uint8Array(32).fill(7)) },
      startValues });
    try {
      const result = await executeSpawnSessionRequest({ ...input, ...host, credentials: installed, freshCallerDemand: new AbortController().signal,
        sessionHost: { prestart: sharedHost, addSession: sharedHost, setIdleWarmth: sharedHost,
          readIdleHost: sharedHost, stopIdleHost: sharedHost, adoptReattachedSessions: sharedHost },
        processEnv: { ...process.env, HAPPIER_CLAUDE_PATH: executable, ANTHROPIC_API_KEY: 'owner-native',
          OPENAI_API_KEY: 'owner-openai-sign-in', OPENCODE_API_KEY: 'owner-opencode-sign-in',
          ...(openCode ? { HAPPIER_OPENCODE_PATH: openCode } : {}), ...(antigravity ? { HAPPIER_ANTIGRAVITY_PATH: antigravity } : {}) },
        options: { ...input.options, agentTarget: claude, terminal: { mode: 'plain' }, ...selection,
          ...(selection.existingSessionId ? {} : { spawnActionContext: { ...selection.spawnActionContext, externalActionExecutionAuthorization: authorization } }) },
      });
      const ownerReads = vi.mocked(axios.get).mock.calls.slice(readsBefore).map(([url]) => new URL(String(url)).pathname)
        .filter(path => /\/(?:settings|entity-rows|connect)(?:\/|$)/u.test(path));
      return { result, births, ownerReads, sharedHostUses };
    } finally { homeWrites.mockImplementation(writeHome); }
  }

  const unusableCredential = { errorMessage: expect.stringContaining('can’t be used on someone else’s computer yet'),
    errorDetail: { code: 'connected_account_session_binding_unavailable' } };
  it.each([
    { label: 'an account group selected', selection: { connectedServices: { v: 2 as const, bindingsByServiceId: {
      'happier.agent.claude/claude-subscription': { source: 'connected' as const, selection: 'group' as const, groupId: 'work' } } } },
      refusal: unusableCredential },
    { label: 'a Team credential selected', selection: { connectedServices: { v: 2 as const, bindingsByServiceId: {
      'happier.agent.claude/claude-subscription': { source: 'team_resource' as const, resourceId: 'team-key', deliveryMode: 'brokered' as const } } } },
      refusal: unusableCredential },
    { label: 'a launch profile selected', selection: { profileId: 'owner-profile' },
      refusal: { errorMessage: expect.stringContaining('its instructions and skills stay in your library'),
        errorDetail: { code: 'profile_launch_unavailable', profileRefusal: { profileId: 'owner-profile' } } } },
    { label: "a Crew row's launch profile selected", selection: { spawnActionContext: { admittedPresetSecretBindingsV1: {
      presetId: 'owner-profile', requirements: [], bindings: {} } } },
      refusal: { errorMessage: expect.stringContaining('its instructions and skills stay in your library'),
        errorDetail: { code: 'profile_launch_unavailable', profileRefusal: { profileId: 'owner-profile' } } } },
    // The Machine owner has 'alpha' in their own catalog; it is not the other person's definition.
    { label: 'a custom Agent that only the Machine owner defined',
      selection: { agentTarget: AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'alpha' }) },
      refusal: { errorMessage: 'The selected Custom ACP definition is unavailable.', errorDetail: { code: 'ACP_CATALOG_UNAVAILABLE' } } },
  ])("refuses another person's Restricted start with $label before a Session exists", async ({ selection, refusal }) => {
    const { result, ...reached } = await launchForAnotherPerson(selection);
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', ...refusal });
    expect(reached).toEqual({ births: 0, ownerReads: [], sharedHostUses: 0 });
  });

  it.each([
    { label: 'public OpenCode model', agent: 'opencode', modelId: 'opencode/nemotron-3.5-lightning-free', admitsBirth: true },
    { label: 'sign-in-required OpenCode model', agent: 'opencode', modelId: 'anthropic/claude-sonnet-4-6', admitsBirth: true },
    { label: 'signed-out Claude', agent: 'claude', modelId: undefined, admitsBirth: false },
    { label: 'signed-out Codex', agent: 'codex', modelId: undefined, admitsBirth: false },
    { label: 'signed-out Antigravity', agent: 'antigravity', modelId: undefined, admitsBirth: false },
  ])('scoped native credential inventory defers only Agent-owned sign-in: $label', async ({ agent, modelId, admitsBirth }) => {
    const agentTarget = AgentExecutionTargetV1Schema.parse({ kind: 'agent',
      identity: { pluginId: `happier.agent.${agent}`, localId: agent } });
    const modelSelection = modelId === undefined ? undefined : { v: 2 as const, updatedAt: 1,
      ref: { source: 'native' as const, agentTargetKey: buildBackendTargetKeyV2(agentTarget), modelId } };
    const { result, ...reached } = await launchForAnotherPerson({ agentTarget, ...(modelSelection ? { modelSelection } : {}) });
    expect(reached).toEqual({ births: admitsBirth ? 1 : 0, ownerReads: [], sharedHostUses: 0 });
    // The test Home refuses birth. The live controls continue through the vendor's reply or typed refusal.
    expect(result).toMatchObject(admitsBirth
      ? { type: 'error', errorDetail: { code: 'credential_scope_denied' } }
      : { type: 'error', errorCode: 'agent_signed_out', agentId: agent });
    if (!admitsBirth && result.type === 'error') {
      expect(SessionSpawnNewResultV1Schema.parse(projectSessionSpawnFailure(result))).toMatchObject({
        code: 'agent_signed_out', agentId: agent,
        launchError: { failureCause: { code: 'requester_agent_credential_required', phase: 'authentication' } },
      });
    }
  });

  it.each([
    { agent: 'claude', key: 'ANTHROPIC_API_KEY' },
    { agent: 'antigravity', key: 'GEMINI_API_KEY' },
  ])("starts another person's $agent Session from its own key without reading the Machine owner's Settings", async ({ agent, key }) => {
    const { result, ...reached } = await launchForAnotherPerson({ environmentVariables: { [key]: 'selected-key' },
      agentTarget: AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: { pluginId: `happier.agent.${agent}`, localId: agent } }) });
    // The owner disabled this Agent for themselves; the launch still reaches its one birth, which the fixture Home refuses.
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorDetail: { code: 'credential_scope_denied' } });
    expect(reached).toEqual({ births: 1, ownerReads: [], sharedHostUses: 0 });
  });

  it.each([
    { chosenBy: 'the person', selected: { profileId: 'their-profile' } },
    { chosenBy: 'a Crew row', selected: { spawnActionContext: { admittedPresetSecretBindingsV1: { presetId: 'their-profile', requirements: [], bindings: {} } } } },
    { chosenBy: "a Crew row over its lead's", selected: { profileId: 'lead-profile',
      spawnActionContext: { admittedPresetSecretBindingsV1: { presetId: 'their-profile', requirements: [], bindings: {} } } } },
  ])("starts another person's Session with the launch profile its start brought, chosen by $chosenBy", async ({ selected }) => {
    const { result, ...reached } = await launchForAnotherPerson({ ...selected, environmentVariables: { ANTHROPIC_API_KEY: 'selected-key' } },
      undefined, RestrictedSessionStartValuesV1Schema.parse({
        launchProfile: LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: 'their-profile', name: 'Work', createdAt: 1, updatedAt: 1 }) }));
    // Neither this Machine nor its owner holds that profile; the launch still reaches its one birth.
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorDetail: { code: 'credential_scope_denied' } });
    expect(reached).toEqual({ births: 1, ownerReads: [], sharedHostUses: 0 });
  });

  it.each([undefined, 'acp'])("starts an encrypted Account's OpenCode Session on another person's Machine (chosen mode: %s)", async picked => {
    const { result, ...reached } = await launchForAnotherPerson({
      agentTarget: AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: { pluginId: 'happier.agent.opencode', localId: 'opencode' } }),
      ...(picked ? { sessionConfigOptionOverrides: { v: 1, updatedAt: 1,
        overrides: { opencodeBackendMode: { value: picked, updatedAt: 1 } } } } : {}) },
    undefined, RestrictedSessionStartValuesV1Schema.parse({}));
    // Nobody's saved mode is asked for here; the launch reaches its one birth, which the fixture Home refuses.
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorDetail: { code: 'credential_scope_denied' } });
    expect(reached).toEqual({ births: 1, ownerReads: [], sharedHostUses: 0 });
  });

  it("starts another person's Session with the experimental model they confirmed from this computer's own list", async () => {
    const machineId = 'df38-machine';
    const connectionId = ProviderConnectionIdSchema.parse('pc_their_router');
    const modelId = 'openai/gpt-4.1-mini';
    const agentTarget = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: { pluginId: 'happier.agent.opencode', localId: 'opencode' } });
    const agentTargetKey = buildBackendTargetKeyV2(agentTarget);
    let catalog = { ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
      connections: [{ v: 1 as const, id: connectionId, source: { kind: 'contribution' as const, contributionKey: 'happier.provider.openrouter/openrouter' },
        role: 'named' as const, displayName: 'Router', displayNameMode: 'custom' as const, revision: 1, createdAt: 1, updatedAt: 1 }],
      secretBindingsByConnectionId: { [connectionId]: { account: { apiKey: formatSharedSavedSecretRefV1('their-router-key') } } } };
    const resolved = resolveProviderConnectionForMachine({ connectionId, machineId, registry: runtime.registry.contributes,
      providerSettings: composeProviderSettingsV1(catalog, {}), dnsEvidenceByEndpointUrl: new Map([
        ['https://openrouter.ai/api/v1', ['1.1.1.1']], ['https://openrouter.ai/api', ['1.1.1.1']]]) });
    if (resolved.status !== 'resolved') throw new Error(`Expected the person's connection: ${resolved.status}`);
    catalog = { ...catalog, machineGrants: [{ v: 1, connectionId, machineId, confirmedAt: 1,
      connectionSecurityFingerprint: resolved.record.connectionSecurityFingerprint, endpointSetFingerprint: resolved.record.endpointSetFingerprint }] };
    const select = () => {
      const selected = projectSelectedProviderConnectionV1({ snapshot: { status: 'ready', revision: 1, catalog }, machineId, connectionId });
      if (!selected) throw new Error("Expected the person's selected connection");
      return selected;
    };
    // Their own token and key reach this computer only for the list; the start brings the connection without either.
    const token = `header.${Buffer.from(JSON.stringify({ sub: 'another-person' })).toString('base64url')}.signature`;
    const operation = createInvocationSavedSecretOperationContextV1({ credentials: { token, encryption: null }, snapshot: null, settingsWithheld: true,
      selectedProviderConnection: await openSelectedProviderCredentialsV1({ selectedProviderConnection: select() }, async () => 'their-router-key-value'),
      serverHttpBaseUrl: configuration.serverUrl, isCurrent: async () => true,
      machineAdmission: { actorAccountId: 'another-person', custodianAccountId: 'df38-owner', role: 'use' } });
    const services = createRuntimeProviderModelManagementServices({ machineId, runtimeStore: createProviderRuntimeStateStore({
      happyHomeDir: configuration.happyHomeDir, machineId }), acquireRuntimeLease: async () => runtime.lease, featureGate: { isEnabled: () => true },
    getAccountSettingsSnapshot: () => { throw new Error("Read the Machine owner's Account"); }, resolveAddresses: async () => ['1.1.1.1'],
    modelSettingsMutation: async () => { throw new Error('A list changes no settings'); },
    client: createProviderProbeHttpClient({ resolveAddresses: async () => ['1.1.1.1'], transport: async ({ url }) => ({ status: 200,
      headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(new URL(url).pathname === '/api/v1/presets'
        ? { data: [], total_count: 0 } : { data: [{ id: modelId, name: modelId, supported_parameters: ['tools'] }] })) }) }) });
    const listed = await services.projectModelsForAccount({ machineId, agentTargetKey, sourceConnectionId: connectionId, mode: 'management' },
      { savedSecretOperationContext: operation, getAccountSettingsSnapshot: operation.readSnapshot, isCurrent: () => true,
        signal: new AbortController().signal, resolveManagedPurposeBindingIntent: async () => { throw new Error('An external connection binds no account'); } });
    if (listed.status !== 'success') throw new Error(JSON.stringify(listed));
    const compatibility = listed.groups.flatMap(group => group.rows).find(row => row.descriptor.id === modelId)?.compatibility;
    if (compatibility?.result.status !== 'experimental') throw new Error(JSON.stringify(listed));
    const start = () => launchForAnotherPerson({ agentTarget, machineId, modelSelection: { v: 2, updatedAt: 1,
      ref: { source: 'account_provider_connection', agentTargetKey, providerConnectionId: connectionId, modelId } } },
    undefined, RestrictedSessionStartValuesV1Schema.parse({ provider: select() }), { resolveProvidersFeatureEnabled: () => true });

    const { result, ...reached } = await start();
    // The launch reaches its one birth, which the fixture Home refuses.
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorDetail: { code: 'credential_scope_denied' } });
    expect(reached).toEqual({ births: 1, ownerReads: [], sharedHostUses: 0 });
  });

  // The Machine owner's own 'missing' points at a command that isn't there, and their 'alpha' at one that is.
  it.each([
    { label: 'that only they have', id: 'their-agent', installed: true, expected: { errorDetail: { code: 'credential_scope_denied' } }, births: 1 },
    { label: "whose id the Machine owner's uninstalled Agent also has", id: 'missing', installed: true,
      expected: { errorDetail: { code: 'credential_scope_denied' } }, births: 1 },
    { label: "that isn't installed, though the Machine owner's Agent with that id is", id: 'alpha', installed: false,
      expected: { errorCode: 'agent_cli_missing' }, births: 0 },
  ])("starts another person's Session only with the custom Agent its start brought: one $label", async ({ id, installed, expected, births }) => {
    const command = installed ? await writeExecutableShim({ dir: storage.home, fileName: 'their-agent',
      contents: process.platform === 'win32' ? '@echo off\r\nexit /b 0\r\n' : '#!/bin/sh\nexit 0\n' }) : join(storage.home, 'not-installed');
    const { result, ...reached } = await launchForAnotherPerson({ agentTarget: AgentExecutionTargetV1Schema.parse({ kind: 'agent',
      identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: id }) }, undefined,
    RestrictedSessionStartValuesV1Schema.parse({ agent: { id, name: id, title: 'Their Agent',
      launch: { kind: 'command', command, args: [] }, env: {}, createdAt: 1, updatedAt: 1 } }));
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', ...expected });
    expect(reached).toEqual({ births, ownerReads: [], sharedHostUses: 0 });
  });

  it("stops another person's custom-Agent Session through the Agent its start brought", async () => {
    const { agent } = RestrictedSessionStartValuesV1Schema.parse({ agent: { id: 'their-agent', name: 'their-agent', title: 'Their Agent',
      launch: { kind: 'command', command: process.execPath, args: [] }, env: {}, createdAt: 1, updatedAt: 1 } });
    const agentTarget = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'their-agent' });
    const runtimeDescriptorV1 = RuntimeDescriptorV1Schema.parse({ v: 1, agentId: 'custom-acp', agent: { definitionId: 'their-agent' } });
    // Stop and terminal supervision read the Session's Agent again; the installed Account has no 'their-agent'.
    expect(await resolveTrackedSessionTerminalPresentation({ trackingKey: legacyPidSessionTrackingKey(process.pid), startedBy: 'daemon',
      pid: process.pid, scopedSessionAgent: { definition: agent!, accountId: 'another-person' },
      spawnOptions: { directory: storage.home, agentTarget, runtimeDescriptorV1,
        backendTarget: projectResolvedAgentBackendTarget(agentTarget, runtimeDescriptorV1.agentId) } }, 'plain')).toEqual({ kind: 'none' });
  });

  it.each([
    // Only the person's next message brings the start they signed; any other Resume names just the Session.
    { reopened: 'by a Resume without their signed start', selection: { existingSessionId: 'canotherpersonreopen00001' },
      refusal: { errorDetail: { code: 'restricted_machine_session_requires_trusted_fork' } } },
    { reopened: 'by their message, without the key it started with', selection: { scopedSessionReopen: {
      sessionId: 'canotherpersonreopen00001', waitingMessageId: 'their-next-message', requestedAt: 1, requester: { homeServerIdentityId: 'srv_df38_owner',
        attribution: { serverId: 'srv_df38_owner', accountId: 'another-person', machineId: 'df38-machine', installationId: 'df38-installation' } } } },
      refusal: { errorCode: 'agent_signed_out' } },
  ])("starts nothing when another person's Session on a Restricted installation is reopened $reopened", async ({ selection, refusal }) => {
    const { result, ...reached } = await launchForAnotherPerson(selection, { encryption: null,
      token: `header.${Buffer.from(JSON.stringify({ sub: 'df38-owner', sid: 'installation-sign-in',
        restrictedMachine: { v: 1, homeId: 'srv_df38_owner', machineId: 'df38-machine', installationId: 'df38-installation' },
        provenance: { v: 1, kind: 'restricted_machine', authority: 'account_automation' } })).toString('base64url')}.signature` },
      undefined, { readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1, metadata: {} }) });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', ...refusal });
    expect(reached).toEqual({ births: 0, ownerReads: [], sharedHostUses: 0 });
  });

  // A member starts on this Machine and picks their own Anthropic account.
  // The Machine owner has a sign-in for the same service. Every value is synthetic.
  const memberKey = 'sk-ant-member-picked-account';
  // Or they pick their Team's shared Anthropic account: the material their own device opened.
  const teamKey = 'sk-ant-team-shared-work';
  /** Its Agent repeats a value it was started with, in its answer, a tool's output and an error. The real start's
   *  environment goes through the runner's own registration and transcript writer: nothing stored or logged has the value. */
  async function expectNeverStored(launched: NodeJS.ProcessEnv | undefined, secret: string) {
    await runInHostedSessionScope({ environment: { ...launched } }, async () => {
      const lease = beginSessionLaunchSecretRedaction(takeSessionLaunchSecretValues(sessionProcessEnvironment()));
      try {
        expectSecretMaskedEverywhere(await storeWhatAgentRepeats(secret), secret);
      } finally {
        lease.close();
      }
    });
  }
  async function launchWithPickedAccount(input: Readonly<{ grant: 'served' | 'missing' | 'withheld';
    pick?: 'account' | 'team direct' | 'team brokered'; runs?: true;
    /** The start picks a Team's model; its Home records the pick unless it says otherwise. */
    teamModel?: 'direct' | 'brokered'; recorded?: false; subscriptionEndsAtMs?: number;
    /** The person has Restricted access here, so their sign-in stays on their device. */
    restricted?: true;
    /** The start's Preset fills this name from a saved secret of the person who starts. */
    presetKeyName?: string;
    /** The Off and Ask choices the person's App sealed into the start. */
    actionChoices?: RequesterActionChoicesV1;
    resolveRequesterSessionRuntimeContext?: Parameters<typeof executeSpawnSessionRequest>[0]['resolveRequesterSessionRuntimeContext'];
    modelSelection?: Parameters<typeof executeSpawnSessionRequest>[0]['options']['modelSelection'];
    resolveManagedPurposeBindingIntentSelection?: Parameters<typeof executeSpawnSessionRequest>[0]['resolveManagedPurposeBindingIntentSelection'] }>) {
    const sessionId = 'cmemberpickedaccount00001';
    const homeId = 'srv_df38_owner';
    const machineId = 'df38-machine';
    const custodianAccountId = 'df38-owner';
    const identity = await readOrCreateInstallationIdentity();
    const installationXWingPk = await readInstallationXWingPublicKey(identity);
    const installed = { token: `header.${Buffer.from(JSON.stringify({ sub: custodianAccountId, sid: 'installation-sign-in' })).toString('base64url')}.signature`, encryption: null };
    await updateMachineRegistration(current => ({ ...current, accountId: custodianAccountId, machineId, confirmedByServer: true }));
    const scope = { v: 1 as const, homeId, machineId, installationId: identity.installationId };
    const recipient = { ...scope, accountId: custodianAccountId, installationEd25519Pk: identity.publicKey, installationXWingPk };
    const recoverySecret = randomBytes(32);
    const accountMlDsa65Pk = Buffer.from(await deriveAccountMlDsa65PublicKey(deriveAccountSigningSeedV2(recoverySecret))).toString('base64url');
    const paired = await signMachineInstallationBindingV1({ payload: recipient, recoverySecret, accountMlDsa65Pk, randomBytes });
    if (!paired) throw new Error('Expected the installation binding');
    const dataKey = new Uint8Array(randomBytes(32));
    const birth = { sessionId, sessionDataKey: encodeBase64(dataKey),
      ...(input.restricted ? {} : { credentials: { token: 'synthetic-person-sign-in' } }),
      ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({ material: { type: 'dataKey', machineKey: new Uint8Array(randomBytes(32)) },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), ownerMetadata: { v: 1 }, randomBytes }),
      dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', contentRoot: randomBytes(32), purpose: 'session', dataKey, randomBytes })) };
    const envelope = await sealMachineInstallationDataKeyEnvelopeV1({ dataKey, binding: paired, expected: recipient, accountMlDsa65Pk,
      scope: { purpose: 'session', sessionId }, randomBytes });
    if (!envelope) throw new Error('Expected the Session key sealed to this installation');
    const binding = { actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'e2ee',
      accountId: 'another-person', custodianAccountId, serverIdentityId: homeId, machineId, installationId: identity.installationId,
      requestId: 'another-person-picked-account', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId },
      restrictedTarget: true, restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection: [],
      // Full access on both sides: the start carries the person's sign-in.
      ...(input.restricted ? {} : { sealsRequesterSignIn: true as const }),
    } as const;
    const { requesterAccountContext } = sealManagedControllerActionCodecV1({
      authorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-signed-spawn', binding }),
      material: { type: 'dataKey', machineKey: new Uint8Array(randomBytes(32)) }, restrictedSessionBirth: birth,
      invocation: { surface: 'ui', authority: 'present_user', caller: { kind: 'host' } },
      ...await readOwnInstallationRecipient(identity), randomBytes });
    const socketProof = { [EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]: 'home-signed-spawn',
      [EXTERNAL_ACTION_EFFECT_ACTION_HEADER]: 'session.spawn_new', [EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER]: 'installed-session-signature',
      [EXTERNAL_ACTION_RESOLVED_TARGET_HEADER]: 'encoded-machine' };
    const authorization = { v: 1 as const, token: 'home-signed-spawn', binding, requesterAccountContext,
      requesterHttpProjection: { accountId: binding.accountId, serverId: 'df38-home', serverIdentityId: homeId,
        serverHttpBaseUrl: configuration.serverUrl, accountEncryptionMode: 'e2ee' as const, isCurrent: async () => true,
        createRequestHeaders: async ({ path }: { path: string }): Promise<Readonly<Record<string, string>>> =>
          // The installation signs the Session's socket and its detail read; nothing else.
          [bindRestrictedSessionSocketSigningPathV1(sessionId), `/v2/sessions/${sessionId}`].includes(path)
            ? { ...socketProof, [EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER]: `installed-signature ${path}` } : { 'x-test-action-proof': 'member' } } };
    retainRestrictedSessionBirthCarrier(authorization, { birth, ...(input.actionChoices ? { invocation: { surface: 'ui' as const, authority: 'present_user' as const,
      caller: { kind: 'host' as const }, requesterPolicy: { actionId: 'session.spawn_new' as const, requestId: binding.requestId, approvalRequired: false,
        actionChoices: input.actionChoices } } } : {}) });
    // The member's device sealed their picked account to this installation for this Session, under the Session's own key.
    const sessionCipher = {
      seal: async (value: unknown) => encodeBase64(await sealSessionDataKeyBundleV0(value, dataKey)),
      open: async (sealed: string) => await openSessionDataKeyBundleV0(decodeBase64(sealed), dataKey),
    };
    const pickedService = input.subscriptionEndsAtMs === undefined ? 'anthropic' : 'claude-subscription';
    const grant = await sealMachineSessionSecretGrantV1({ sessionCipher, issuer: { homeId, accountId: binding.accountId },
      subject: { v: 1, kind: 'session', sessionId, machineId, installationId: identity.installationId,
        credential: { kind: 'connectedService', service: { pluginId: 'happier.agent.claude', localId: pickedService }, accountId: 'member-work' } },
      installationXWingPublicKey: decodeBase64(installationXWingPk, 'base64url'),
      content: { kind: 'connectedService', credentialRevision: 'csr_abcdefghijklmnopqrstuv',
        ...(input.subscriptionEndsAtMs === undefined ? { authenticationModeId: 'api-key', payload: { v: 1, values: { token: memberKey } } }
          : { authenticationModeId: 'oauth', payload: { v: 1, values: { accessToken: memberKey, expiresAtMs: String(input.subscriptionEndsAtMs) } } }) }, randomBytes });

    // A Team pick names the shared member account and the purpose the Claude Agent declares for its
    // Anthropic service, derived by the daemon's own launch projection from this plugin registry.
    const anthropic = { pluginId: 'happier.agent.claude', localId: 'anthropic' };
    const team = { teamId: 'team-shared', resourceId: 'team-anthropic-key', resourceRevision: 3 };
    const deliveryMode = input.pick === 'team brokered' ? 'brokered' as const : 'direct' as const;
    const teamSelection = deliveryMode === 'direct'
      ? { source: 'team_resource' as const, resourceId: team.resourceId, deliveryMode,
        disclosedMember: { service: anthropic, accountId: 'shared-work' } }
      : { source: 'team_resource' as const, resourceId: team.resourceId, deliveryMode };
    const declared = resolveQualifiedPurposeBindingSnapshotForAgentSpawn({ agentId: 'claude', purposeDemand: 'agent',
      bindings: { v: 2, bindingsByServiceId: { 'happier.agent.claude/anthropic': { source: 'team_resource', resourceId: team.resourceId,
        deliveryMode: 'direct', disclosedMember: { service: anthropic, accountId: 'shared-work' } } } },
      contributions: runtime.registry.contributes, catalogEntry: await runtime.registry.acquireAgentCatalogEntry?.('claude') ?? null });
    const [declaredOrigin] = declared?.directMaterialOrigins ?? [];
    if (!declaredOrigin) throw new Error('Expected the Claude Agent to declare a purpose for its Anthropic service');
    const teamSubject = { v: 1 as const, kind: 'session' as const, sessionId, machineId, installationId: identity.installationId,
      credential: { kind: 'teamCredential' as const, ...team } };
    const teamGrant = await sealMachineSessionSecretGrantV1({ sessionCipher, issuer: { homeId, accountId: binding.accountId }, subject: teamSubject,
      installationXWingPublicKey: decodeBase64(installationXWingPk, 'base64url'),
      content: { kind: 'teamCredential', payload: { v: 1, domain: 'happier.team-credential-direct-material', homeServerIdentityId: homeId,
        ...team, recipientAccountId: binding.accountId,
        sourceMember: { kind: 'connected_account', service: anthropic, connectedAccountId: 'shared-work' }, sourceVersion: 'source-version-1',
        material: { kind: 'qualified_connected_account', credential: { v: 1, values: { token: teamKey } }, configuration: null,
          authenticationModeId: 'api-key' } } }, randomBytes });
    const agentTargetKey = buildBackendTargetKeyV2({ kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } });
    const [application] = readSessionTeamCredentialApplications({ agentId: 'claude', agentTargetKey, lease: {
      registry: runtime.registry, source: 'active', durableRevision: 1, release: async () => undefined } });
    if (!application) throw new Error('Expected a Provider the Claude Agent can use');
    const teamModelRow = { teamId: team.teamId, resourceId: team.resourceId, expectedResourceRevision: team.resourceRevision,
      deliveryMode: input.teamModel ?? 'direct', agentTargetKey, modelId: 'team-claude' };
    const teamModelBinding = { v: 1 as const, slot: { kind: 'provider_model' as const }, teamId: team.teamId, resourceId: team.resourceId,
      expectedResourceRevision: team.resourceRevision, deliveryMode: teamModelRow.deliveryMode, providerModelSelection: { agentTargetKey, modelId: 'team-claude' } };
    const sourceMember = { kind: 'provider_credential_slot' as const, connectionId: 'team-gateway', credentialSlotId: 'apiKey' };
    const credentialTransport = { id: 'api-key', protocols: [application.protocol], uses: ['runtime' as const],
      destination: { kind: 'httpHeader' as const, name: 'x-api-key', format: 'raw' as const } };
    const teamModelGrant = await sealMachineSessionSecretGrantV1({ sessionCipher, issuer: { homeId, accountId: binding.accountId }, subject: teamSubject,
      installationXWingPublicKey: decodeBase64(installationXWingPk, 'base64url'),
      content: { kind: 'teamCredential', payload: { v: 1, domain: 'happier.team-credential-direct-material', homeServerIdentityId: homeId,
        ...team, recipientAccountId: binding.accountId, sourceMember, sourceVersion: 'source-version-1',
        material: { kind: 'provider_api_key', value: teamKey, runtimeBinding: {
          provider: { identity: application.implementationIdentity, definitionRevision: 1 },
          endpoints: [{ endpointTemplateId: application.endpointTemplateId, normalizedUrl: 'https://team-models.example.test/v1',
            protocol: application.protocol, publicHeaders: {}, credentialTransport }] } } } }, randomBytes });
    const teamPick = input.pick === 'team direct' || input.pick === 'team brokered';
    const presetKey = { resourceId: 'preset-key', revision: 7 };
    const presetGrant = await sealMachineSessionSecretGrantV1({ sessionCipher, issuer: { homeId, accountId: binding.accountId },
      subject: { v: 1, kind: 'session', sessionId, machineId, installationId: identity.installationId,
        credential: { kind: 'savedSecret', resourceId: presetKey.resourceId, resourceRevision: presetKey.revision } },
      installationXWingPublicKey: decodeBase64(installationXWingPk, 'base64url'),
      content: { kind: 'savedSecret', value: 'the-preset-own-key' }, randomBytes });
    const grantRead = input.grant === 'withheld' ? { ok: true, grants: [], withheld: [{ subject: teamSubject, reason: 'access_removed' }] }
      : { ok: true, grants: input.grant === 'missing' ? [] : [...input.teamModel === 'brokered' ? []
        : [input.teamModel ? teamModelGrant : teamPick ? teamGrant : grant], ...(input.presetKeyName ? [presetGrant] : [])] };

    const claude = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } });
    const executable = await writeExecutableShim({ dir: storage.home, fileName: 'claude', contents: '#!/bin/sh\necho 2.1.322\n' });
    let bornSession: ReturnType<typeof createSessionRecordFixture> | undefined;
    const homeCalls: string[] = [];
    const settledAs: { path: string; sent: string }[] = [];
    const homeWrites = vi.mocked(axios.post);
    const writeHome = homeWrites.getMockImplementation()!;
    homeWrites.mockImplementation(async (url, body, config) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/sessions') {
        homeCalls.push('birth');
        const created = body as { sharedMetadata: { ciphertext: string }; ownerMetadata: unknown; agentState: string | null };
        bornSession = createSessionRecordFixture({ id: sessionId, encryptionMode: 'e2ee', metadataLayoutVersion: 1, share: null,
          metadata: created.sharedMetadata.ciphertext, ownerMetadata: created.ownerMetadata as never, agentState: created.agentState });
        return homeResponse({ created: true, session: { id: sessionId, encryptionMode: 'e2ee' } });
      }
      if (path === `/v1/sessions/${sessionId}/machine-secret-grants`) {
        homeCalls.push('grant read');
        return homeResponse(grantRead);
      }
      const settlement = [`/v1/sessions/${sessionId}/turns/mutations`, `/v2/sessions/${sessionId}/archive`].includes(path);
      // Sent through the real client, which adds this Session's proof; only the network is replaced.
      if (settlement) return await axios.request({ ...config, method: 'post', url: String(url), data: body, adapter: async sent => {
        settledAs.push({ path, sent: String(sent.data) });
        return homeResponse(path.endsWith('/archive') ? { success: true, archivedAt: 123 } : { ok: true });
      } });
      return await writeHome(url, body, config);
    });
    const reads = vi.mocked(axios.get);
    const readHome = reads.getMockImplementation()!;
    const ownerReads: string[] = [];
    // Whose sign-in read the Team's models and the Session's record of the pick.
    const teamReads: string[] = [];
    const asWhom = (config: AxiosRequestConfig | undefined) => AxiosHeaders.from(config?.headers as never).get('Authorization');
    if (input.teamModel) vi.spyOn(axios, 'request').mockImplementation(async request => {
      const path = new URL(String(request.url)).pathname;
      teamReads.push(`models ${asWhom(request)}`);
      const resource = {
        id: team.resourceId, teamId: team.teamId, displayName: null,
        resourceRevision: team.resourceRevision, readiness: { kind: 'available' }, recoveryAction: null,
        mayBroker: input.teamModel === 'brokered', mayReceiveDirect: input.teamModel === 'direct',
        directMaterialState: input.teamModel === 'direct' ? 'current' : 'never_delivered', sessionUsePolicy: 'personal_allowed',
        sourcePresentation: null,
        providerModels: [{ selection: { kind: 'team_credential_provider_model', ...teamModelRow }, application,
          descriptor: { id: 'team-claude', name: 'Team Claude' }, sourceRevision: 'source-1', availability: 'available',
          sourceFacts: { endpoint: { id: application.endpointTemplateId, protocol: application.protocol, capabilities: { streaming: 'supported',
            toolRoundTrips: 'supported', statefulResponses: 'supported', reasoningControls: 'supported' } },
            credential: { kind: 'apiKey', required: true, slotId: 'apiKey', transports: [credentialTransport] } },
          ...(input.teamModel === 'direct' ? { direct: { sourceMemberKey: computeTeamCredentialSourceMemberKeyV1(sourceMember),
            sourceVersion: 'source-version-1' } } : {}) }],
      };
      if (path === bindHomeDomainActionHttpRequestV1('teams.credentials.entitled.list', { teamId: team.teamId }).path) {
        return homeResponse({ nextCursor: null, resources: [resource] });
      }
      if (path === TEAM_CREDENTIAL_RESOURCE_DISCOVERY_PATH_V1) {
        // One page for each Provider asked about; only one of them offers the model.
        const { applications } = (typeof request.data === 'string' ? JSON.parse(request.data) : request.data) as { applications?: readonly (typeof application)[] };
        if (applications && !applications.some(asked => isSameTeamCredentialBrokerApplication(asked, application))) {
          throw new Error(`Nobody asked for the Provider of the Team's model: ${JSON.stringify({ application, applications })}`);
        }
        return homeResponse({ nextCursor: null, failures: [], resources: [resource],
          ...(applications ? { applicationPages: applications.map(asked => ({ nextCursor: null,
            resources: isSameTeamCredentialBrokerApplication(asked, application) ? [resource] : [] })) } : {}) });
      }
      throw new Error(`Unexpected Team Home request: ${path}`);
    });
    reads.mockImplementation(async (url, config) => {
      const path = new URL(String(url)).pathname;
      if (input.teamModel && path === `/v2/sessions/${sessionId}` && asWhom(config) !== `Bearer ${installed.token}`) {
        teamReads.push(`pick ${asWhom(config)}`);
        return homeResponse({ session: { ...bornSession, acceptedTeamCredentialBinding: input.recorded === false ? null : teamModelBinding } });
      }
      if (path === `/v2/sessions/${sessionId}`) {
        homeCalls.push('attach');
        // Only the signed start of this Session learns which Team model was recorded for it.
        return homeResponse({ session: { ...bornSession, ...(input.restricted && input.teamModel && input.recorded !== false
          && AxiosHeaders.from(config?.headers as never).get(EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER) === `installed-signature ${path}`
          ? { acceptedTeamCredentialBinding: teamModelBinding } : {}) },
          accessKey: { machineEnvelope: encodeBase64(envelope) }, restrictedRuntimeAdmission: { v: 1 } });
      }
      // The Machine owner's connected accounts and Settings live here; this launch must not read them.
      if (/\/(?:settings|entity-rows|connect)(?:\/|$)/u.test(path)) ownerReads.push(path);
      return await readHome(url, config);
    });
    let launched: NodeJS.ProcessEnv | undefined;
    const prepared = params('alpha', async () => {
      const bootstrapDirectory = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
      const [file] = await readdir(bootstrapDirectory);
      storage.runnerBootstrapPath = join(bootstrapDirectory, file!);
      storage.runnerSpawn = (_args, env) => {
        launched = env;
        if (!input.runs) throw new Error('Observed picked-account launch boundary');
        runner = new ChildProcess();
        Object.defineProperty(runner, 'pid', { value: storage.runnerWrapperPid });
        runner.kill = () => true;
        return runner;
      };
      return true;
    });
    let runner: ChildProcess | undefined;
    const accountTargets = new ConnectedServiceRuntimeRegistry();
    const unusedHost = async (): Promise<never> => { throw new Error('This Session must not join the shared host'); };
    try {
      if (input.runs) storage.runnerWrapperPid = process.pid;
      const deviceLocalSecretStorage = await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
      const request = executeSpawnSessionRequest({ ...prepared, credentials: installed, freshCallerDemand: new AbortController().signal,
        connectedServiceRuntimeRegistry: accountTargets, deviceLocalSecretStorage,
        connectedAccountRequestAuthRegistry: createConnectedAccountRequestAuthSubjectRegistry(), connectedAccountRequestAuthHttpPort: 18_765,
        ...(input.modelSelection || input.teamModel ? { resolveProvidersFeatureEnabled: () => true } : {}),
        resolveManagedPurposeBindingIntentSelection: input.resolveManagedPurposeBindingIntentSelection,
        ...(input.resolveRequesterSessionRuntimeContext ? { resolveRequesterSessionRuntimeContext: input.resolveRequesterSessionRuntimeContext } : {}),
        sessionHost: { prestart: unusedHost, addSession: unusedHost, setIdleWarmth: unusedHost,
          readIdleHost: unusedHost, stopIdleHost: unusedHost, adoptReattachedSessions: unusedHost },
        // The Machine owner's own Anthropic sign-in on this computer.
        processEnv: { ...process.env, HAPPIER_CLAUDE_PATH: executable, ANTHROPIC_API_KEY: 'sk-ant-machine-owner' },
        options: { ...prepared.options, agentTarget: claude, terminal: { mode: 'plain' },
          ...(input.teamModel ? { modelSelection: { v: 2 as const, updatedAt: 1, ref: { source: 'team_resource' as const, ...teamModelRow } } } : {}),
          ...(input.modelSelection ? { modelSelection: input.modelSelection } : {}),
          connectedServices: { v: 2, bindingsByServiceId: input.teamModel ? {} : { [`happier.agent.claude/${pickedService}`]: teamPick ? teamSelection
            : { source: 'connected', selection: 'profile', profileId: 'member-work' } } },
          ...(input.presetKeyName ? { secretReferenceOverlay: { v: 1 as const, bindings: { [input.presetKeyName]: {
            ref: formatSharedSavedSecretRefV1(presetKey.resourceId), revision: presetKey.revision } } } } : {}),
          ...(teamPick ? { teamCredentialBindings: [{ v: 1 as const, slot: { kind: 'connected_service_purpose' as const, purpose: declaredOrigin.purpose },
            resourceId: team.resourceId, expectedResourceRevision: team.resourceRevision, deliveryMode, teamId: team.teamId }] } : {}),
          spawnActionContext: { externalActionExecutionAuthorization: authorization } },
      });
      if (input.runs) {
        const tracked = await Promise.race([vi.waitFor(() => {
          const [current] = prepared.trackedSessionsByKey.values();
          if (!current) throw new Error('Runner not tracked yet');
          return current;
        }, { timeout: 15_000 }), request.then((settled): never => {
          throw new Error(`The start settled before its runner was registered: ${JSON.stringify(settled)}`);
        })]);
        if (tracked.acceptedSpawnMarkerGate) await expect(tracked.acceptedSpawnMarkerGate).resolves.toBe(true);
        const report = createOnHappySessionWebhook({ trackedSessionsByKey: prepared.trackedSessionsByKey,
          spawnAwaiterByKey: prepared.spawnAwaiterByKey, deviceLocalSecretStorage, readCredentialsFn: async () => null });
        await report(sessionId, { hostPid: tracked.pid, path: storage.home, startedBy: 'daemon' } as Parameters<typeof report>[1],
          undefined, undefined, tracked.trackingKey);
      }
      return { result: await request, launched, homeCalls, settledAs, ownerReads, accountTargets, teamReads,
        teamModelMaterial: [...prepared.trackedSessionsByKey.values()][0]?.lentTeamModelMaterial,
        lentAccounts: [...prepared.trackedSessionsByKey.values()][0]?.lentConnectedAccounts,
        secretCustody: [...prepared.trackedSessionsByKey.values()][0]?.commandSecretCustody };
    } finally {
      runner?.emit('exit', 0, null);
      storage.runnerWrapperPid = 0;
      storage.runnerCommand = '';
      homeWrites.mockImplementation(writeHome);
      reads.mockImplementation(readHome);
      storage.runnerSpawn = null;
      storage.runnerBootstrapPath = '';
    }
  }

  it("launches another person's Session with the account they picked, never the Machine owner's", async () => {
    const { result, launched, homeCalls, ownerReads } = await launchWithPickedAccount({ grant: 'served' });
    expect(launched?.ANTHROPIC_API_KEY, JSON.stringify(result)).toBe(memberKey);
    await expectNeverStored(launched, memberKey);
    expect(Object.values(launched ?? {})).not.toContain('sk-ant-machine-owner');
    // One grant read carries the account; nothing reads the Machine owner's Account.
    expect({ homeCalls, ownerReads }).toEqual({ homeCalls: ['birth', 'grant read', 'attach', 'attach'], ownerReads: [] });
  });

  it("opens a new guest's first Session with the Off and Ask choices their start brought", async () => {
    const { createWithheldRequesterAccountSettings, readRequesterActionChoices } = await import('@/settings/accountSettings/withheldRequesterAccountSettings');
    const { requesterSessionCredentialPath } = await import('../sessionEncryption/requesterSessionCredentials');
    // Nothing of this person is known here before their first start.
    expect(readRequesterActionChoices('another-person')).toBeUndefined();
    const seen: unknown[] = [];
    await launchWithPickedAccount({ grant: 'served',
      actionChoices: { settingsVersion: 4, settings: normalizeActionsSettingsV1({ v: 1, actions: { 'session.archive': { disabledSurfaces: ['agent'] } } }) },
      resolveRequesterSessionRuntimeContext: async (sessionId, attribution) => {
        const kept = JSON.parse(await readFile(requesterSessionCredentialPath({ happyHomeDir: configuration.happyHomeDir, sessionId, attribution }), 'utf8'));
        const { settings } = createWithheldRequesterAccountSettings({ encryption: null,
          token: `e30.${Buffer.from(JSON.stringify({ sub: attribution.accountId })).toString('base64url')}.fixture` }, 0);
        const offered = (id: 'secrets.request' | 'session.archive') => isActionEnabledByActionsSettings(id, settings.actionsSettingsV1, { surface: 'agent' });
        seen.push({ secrets: offered('secrets.request'), archive: offered('session.archive'), kept: kept.actionChoices?.settingsVersion });
        return null;
      } });
    // What they left on works, what they switched off isn't there, and a restarted daemon still knows both.
    expect(seen).toEqual([{ secrets: true, archive: false, kept: 4 }]);
  });

  it('knows the Off and Ask choices of a guest with Restricted access from their start', async () => {
    const { readRequesterActionChoices } = await import('@/settings/accountSettings/withheldRequesterAccountSettings');
    await launchWithPickedAccount({ grant: 'served', restricted: true,
      actionChoices: { settingsVersion: 5, settings: normalizeActionsSettingsV1({ v: 1, actions: { 'session.title.set': { disabledSurfaces: ['agent'] } } }) } });
    expect(readRequesterActionChoices('another-person')).toMatchObject({ settingsVersion: 5, settings: { actions: { 'session.title.set': { disabledSurfaces: ['agent'] } } } });
  });

  it("starts with the account another person picked, not with their Preset's key for the same Agent", async () => {
    const { result, launched } = await launchWithPickedAccount({ grant: 'served', subscriptionEndsAtMs: Date.now() + 3_600_000,
      presetKeyName: 'ANTHROPIC_API_KEY' });
    expect(Object.values(launched ?? {}), JSON.stringify(result)).toContain(memberKey);
    expect(Object.values(launched ?? {})).not.toContain('the-preset-own-key');
    const other = await launchWithPickedAccount({ grant: 'served', presetKeyName: 'PROJECT_API_KEY' });
    expect(other.launched?.PROJECT_API_KEY, JSON.stringify(other.result)).toBe('the-preset-own-key');
    await expectNeverStored(other.launched, 'the-preset-own-key');
  });

  it("tells another person's Session when the sign-in it was lent ends", async () => {
    const subscriptionEndsAtMs = Date.now() + 3_600_000;
    const lent = await launchWithPickedAccount({ grant: 'served', subscriptionEndsAtMs });
    expect(lent.launched?.[HAPPIER_CONNECTED_SERVICE_ACCESS_ENDS_AT_MS_ENV_KEY], JSON.stringify(lent.result)).toBe(String(subscriptionEndsAtMs));
    const key = await launchWithPickedAccount({ grant: 'served' });
    expect(key.launched).toBeDefined();
    expect(key.launched).not.toHaveProperty(HAPPIER_CONNECTED_SERVICE_ACCESS_ENDS_AT_MS_ENV_KEY);
  });

  it("keeps another person's Session running when the Machine owner's Account has no account by that name", async () => {
    const { result, accountTargets, lentAccounts } = await launchWithPickedAccount({ grant: 'served', runs: true });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'success' });
    // The Session keeps what it was lent, so that its Runs work on the same account.
    expect(lentAccounts?.get('happier.agent.claude/anthropic')).toMatchObject({ account: { accountId: 'member-work' },
      content: { payload: { values: { token: memberKey } } } });
    const stopped: string[] = [];
    // The daemon compares its owner's connected accounts with the Sessions that use them after every start.
    await applyConnectedServiceProjectionCredentialUpdate({
      input: { serviceId: 'happier.agent.claude/anthropic', profileId: 'member-work',
        credentialPresence: { status: 'absent' }, executionAuthority: 'passive_projection' },
      listRuntimeTargets: () => accountTargets.listRefreshTargets(),
      stopSession: async id => { stopped.push(id); return { status: 'stopped' }; },
      getRefreshCoordinator: () => null,
    });
    expect(stopped).toEqual([]);
  });

  it("lets the person who started the Session receive its requested secrets, not the Machine owner", async () => {
    const { result, secretCustody } = await launchWithPickedAccount({ grant: 'served', runs: true });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'success' });
    expect(secretCustody).toMatchObject({ kind: 'local', accountId: 'another-person' });
  });

  it("refuses another person's start whose picked account has no grant, without falling back to the Machine owner's", async () => {
    const { result, launched, homeCalls, ownerReads, settledAs } = await launchWithPickedAccount({ grant: 'missing' });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorDetail: { code: 'credential_scope_denied' } });
    // The Session it made is theirs. The Home lets this computer say what failed and put it away only with the start they signed.
    expect(new Set(settledAs.map(({ path }) => path))).toEqual(new Set(['/v1/sessions/cmemberpickedaccount00001/turns/mutations',
      '/v2/sessions/cmemberpickedaccount00001/archive']));
    for (const { path, sent } of settledAs) expect(sent, path).toContain('home-signed-spawn');
    expect({ launched, homeCalls, ownerReads }).toEqual({ launched: undefined, homeCalls: ['birth', 'grant read'], ownerReads: [] });
  });

  it("refuses a start on the model of an account that came without that model, and never asks for the Machine owner's account", async () => {
    let asked = 0;
    const { result, launched, homeCalls, ownerReads } = await launchWithPickedAccount({ grant: 'served',
      modelSelection: { v: 2, updatedAt: 1, ref: { source: 'connected_account', endpointTemplateId: 'api', modelId: 'their-model',
        purpose: { consumer: { pluginId: 'acme.gateway', localId: 'gateway' }, purpose: 'upstream' },
        agentTargetKey: buildBackendTargetKeyV2({ kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }) } },
      resolveManagedPurposeBindingIntentSelection: async () => { asked += 1; return null; } });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error',
      errorDetail: { providerError: { code: 'provider_endpoint_unavailable' } } });
    expect({ asked, launched, homeCalls, ownerReads }).toEqual({ asked: 0, launched: undefined, homeCalls: [], ownerReads: [] });
  });

  it("launches a member's Session with their direct Team pick, never the Machine owner's account", async () => {
    const { result, launched, homeCalls, ownerReads } = await launchWithPickedAccount({ grant: 'served', pick: 'team direct' });
    expect(launched?.ANTHROPIC_API_KEY, JSON.stringify(result)).toBe(teamKey);
    await expectNeverStored(launched, teamKey);
    expect(Object.values(launched ?? {})).not.toContain('sk-ant-machine-owner');
    // The grant read carries the Team material; nothing reads the Machine owner's Account.
    expect({ homeCalls, ownerReads }).toEqual({ homeCalls: ['birth', 'grant read', 'attach', 'attach'], ownerReads: [] });
  });

  it.each(['direct', 'brokered'] as const)("launches a member's Session on their %s Team model, asked for with their own sign-in", async teamModel => {
    const { result, launched, ownerReads, teamReads, teamModelMaterial } = await launchWithPickedAccount({ grant: 'served', teamModel, runs: true });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'success' });
    // Never as the Machine's owner.
    expect(new Set(teamReads)).toEqual(new Set(['models Bearer synthetic-person-sign-in', 'pick Bearer synthetic-person-sign-in']));
    expect(ownerReads).toEqual([]);
    // A direct key stays in the daemon's memory until the Session's own Agent asks for it; a brokered one never comes here.
    expect(teamModelMaterial?.material).toEqual(teamModel === 'direct' ? expect.objectContaining({ kind: 'provider_api_key', value: teamKey }) : undefined);
    expect(Object.values(launched ?? {})).not.toContain(teamKey);
  });

  it("launches a member's Session on their direct Team model with Restricted access, on the start they signed", async () => {
    const { result, launched, ownerReads, teamReads, teamModelMaterial } = await launchWithPickedAccount({ grant: 'served', teamModel: 'direct', restricted: true, runs: true });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'success' });
    // Nobody's sign-in asked for the Team's models: not the member's, which isn't here, and not the Machine owner's.
    expect({ teamReads, ownerReads }).toEqual({ teamReads: [], ownerReads: [] });
    expect(teamModelMaterial?.material).toMatchObject({ kind: 'provider_api_key', value: teamKey });
    expect(Object.values(launched ?? {})).not.toContain(teamKey);
  });

  it("launches a member's brokered Team model with Restricted access without using the Machine owner's sign-in", async () => {
    const { result, launched, ownerReads, teamReads, teamModelMaterial } = await launchWithPickedAccount({ grant: 'served', teamModel: 'brokered', restricted: true, runs: true });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'success' });
    expect({ teamReads, ownerReads, teamModelMaterial }).toEqual({ teamReads: [], ownerReads: [], teamModelMaterial: undefined });
    expect(Object.values(launched ?? {})).not.toContain(teamKey);
  });

  it.each([{ teamModel: 'brokered' }, { teamModel: 'direct', restricted: true }, { teamModel: 'brokered', restricted: true }] as const)("starts no Agent on a Team model its member's Home has not recorded for the Session (%o)", async start => {
    const { result, launched } = await launchWithPickedAccount({ grant: 'served', recorded: false, ...start });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorDetail: { code: 'team_credential_provider_binding_unavailable' } });
    expect(launched).toBeUndefined();
  });

  it("refuses a member's direct Team pick with the Team's reason when the Home withholds it", async () => {
    const { result, launched, homeCalls, ownerReads } = await launchWithPickedAccount({ grant: 'withheld', pick: 'team direct' });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', errorDetail: { code: 'team_credential_access_removed' } });
    expect({ launched, homeCalls, ownerReads }).toEqual({ launched: undefined, homeCalls: ['birth', 'grant read'], ownerReads: [] });
  });

  it('refuses a brokered Team pick before birth', async () => {
    const { result, launched, homeCalls, ownerReads } = await launchWithPickedAccount({ grant: 'served', pick: 'team brokered' });
    expect(result, JSON.stringify(result)).toMatchObject({ type: 'error', ...unusableCredential });
    expect({ launched, homeCalls, ownerReads }).toEqual({ launched: undefined, homeCalls: [], ownerReads: [] });
  });

  // A plain member starting on this Full Machine hands the daemon their own sign-in (the
  // requester bootstrap). The daemon reads their picked account from their Home as them.
  // A post-quantum member's start uses the Session grant above; a classic encrypted member's
  // start is refused at the Home until their first-use upgrade makes them post-quantum.
  async function launchPlainMemberWithOwnSignIn(selection: 'profile' | 'group' = 'profile') {
    const member = 'df38-member';
    const sessionId = 'cmemberownsignin000000001';
    const attribution = { serverId: 'df38-home', accountId: member, machineId: 'df38-machine', installationId: 'member-installation' };
    const credentials: StoredCredentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: member })).toString('base64url')}.signature`,
      encryption: null };
    const service = { pluginId: 'happier.agent.claude', localId: 'anthropic' };
    const account = { service, accountId: 'member-work' };
    const payload = { v: 1, values: { token: memberKey } };
    const content = sealQualifiedConnectedAccountContentEnvelope({ kind: 'credential', accountMode: 'plain', payload, randomBytes });
    const revision = 'csr_abcdefghijklmnopqrstuv';
    const accountMode = 'plain';
    const claude = AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } });
    const executable = await writeExecutableShim({ dir: storage.home, fileName: 'claude', contents: '#!/bin/sh\necho 2.1.322\n' });
    const connectedServices = { v: 2 as const, bindingsByServiceId: {
      'happier.agent.claude/anthropic': selection === 'group'
        ? { source: 'connected' as const, selection, groupId: 'member-pool', profileId: account.accountId }
        : { source: 'connected' as const, selection, profileId: account.accountId } } };
    // Every Home read: path and whose sign-in made it.
    const homeReads: string[] = [];
    const bearer = (config: AxiosRequestConfig | undefined) => {
      const value = AxiosHeaders.from(config?.headers as never).get('Authorization');
      return value === `Bearer ${credentials.token}` ? 'member' : value === `Bearer ${storage.credentials.token}` ? 'owner' : 'other';
    };
    let row: V2SessionByIdResponse['session'] | undefined;
    const previousPost = vi.mocked(axios.post).getMockImplementation()!;
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      const path = new URL(String(url)).pathname;
      const availability = readBundledPluginAvailabilityHttpFixture(path, body);
      if (availability) return homeResponse(availability);
      if (path === '/v2/sessions/lookup-by-tags') return homeResponse({ sessions: [] });
      if (path === '/v1/sessions') {
        homeReads.push(`birth:${bearer(config)}`);
        row = createFixturePlainSession(body, sessionId);
        return fixturePlainSessionBirthResponse(row, config);
      }
      if (path === `/v1/access-keys/${sessionId}/${attribution.machineId}`) return homeResponse({ accessKey: 'placed-machine-control' });
      if (path === `/v1/sessions/${sessionId}/turns/mutations`) {
        const mutation = SessionTurnMutationV1Schema.parse(body);
        return homeResponse({ ok: true, receipt: { v: mutation.v, sessionId, mutationId: mutation.mutationId,
          action: mutation.action, ...('turnId' in mutation ? { turnId: mutation.turnId } : {}),
          observedAt: mutation.observedAt, appliedAt: mutation.observedAt, decision: 'applied' } });
      }
      homeReads.push(`POST ${path}:${bearer(config)}`);
      return previousPost(url, body, config);
    });
    const previousRead = vi.mocked(axios.get).getMockImplementation()!;
    vi.mocked(axios.get).mockImplementation(async (url, config) => {
      const path = new URL(String(url)).pathname;
      if (path === `/v2/sessions/${sessionId}` && row) return homeResponse({ session: row });
      if (path === '/v1/account/profile') return homeResponse({ id: member });
      // The member has saved no Account Settings.
      if (path === '/v2/account/settings') return homeResponse({ content: null, version: 0 });
      if (path === '/v1/account/encryption/currentness') return homeResponse(createAccountEncryptionCurrentnessFixture({ mode: accountMode }));
      if (path.startsWith('/v4/connect/')) {
        homeReads.push(`${path}:${bearer(config)}`);
        if (bearer(config) !== 'member') return homeResponse({ error: 'not_found' }, 404);
        if (path === '/v4/connect/qualified/configuration') return homeResponse(null, 404);
        const pool = () => QualifiedConnectedAccountGroupV4Schema.parse({ v: 1, ref: { service, groupId: 'member-pool' },
          incarnation: 'member-pool-1', displayName: 'Pool', policy: {}, activeConnectedAccountId: account.accountId, generation: 1,
          runtimeStateRevision: 0, state: {}, createdAt: 1, updatedAt: 1,
          members: [{ v: 1, connectedAccountId: account.accountId, state: {}, createdAt: 1, updatedAt: 1 }] });
        if (path === '/v4/connect/qualified/group') return homeResponse({ group: pool() });
        if (path === '/v4/connect/qualified/groups') return homeResponse({ service, groups: [pool()] });
        if (path === '/v4/connect/qualified/accounts') return homeResponse(QualifiedConnectedAccountListResponseV4Schema.parse({
          service, accounts: [{ ref: account, status: 'connected', authenticationModeId: 'api-key', revisionSemantics: 'revisioned',
            credentialRevision: revision, configurationReady: true, configurationRevision: null, scopes: [] }] }));
        if (path === '/v4/connect/qualified/credential') return homeResponse(QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
          ref: account, authenticationModeId: 'api-key', revisionSemantics: 'revisioned', credentialRevision: revision,
          configurationRevision: null, metadata: {}, content }));
      }
      return previousRead(url, config);
    });
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
      if (path === '/v1/account/profile') return Response.json({ id: member });
      if (path === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
        encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: accountMode },
      } }));
      throw new Error(`Unexpected member start Home fetch ${path}`);
    });
    let requester: RequesterSessionRuntimeContext | null = null;
    let launched: NodeJS.ProcessEnv | undefined;
    try {
      const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials, attribution,
        homeServerIdentityId: 'srv_df38_owner', boundary: { serverId: 'df38-home', serverHttpBaseUrl: configuration.serverUrl, happyHomeDir: storage.home },
        verifyMachineAdmissionCurrent: async () => true });
      if (!prepared) throw new Error('Requester bootstrap preparation failed');
      prepared.admitted.bindRuntimeMachineAdmissionCurrentness(async () => true);
      requester = await createRequesterSessionRuntimeContext({ providerAccountUsageStore: createProviderAccountUsageStore(), bootstrap: prepared.admitted,
        activeServerDir: configuration.activeServerDir, connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
        resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', coordinatorInput: {
          machineId: 'df38-machine', machineIdProvider: () => 'df38-machine', runtimeId: 'member-own-sign-in', happyHomeDir: storage.home,
          logger: { debug() {}, info() {}, warn() {} }, processEnv: { NODE_ENV: 'test',
            HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
          trackedSessionsByKey: new Map(), connectedServiceRuntimeRegistry: new ConnectedServiceRuntimeRegistry(),
        } });
      if (!requester) throw new Error('Requester runtime preparation failed');
      const launch = params('alpha', async () => {
        const bootstrapDirectory = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
        const [file] = await readdir(bootstrapDirectory);
        storage.runnerBootstrapPath = join(bootstrapDirectory, file!);
        storage.runnerSpawn = (_args, env) => {
          launched = env;
          throw new Error('Observed member start launch boundary');
        };
        return true;
      });
      const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'member-start', creationKey: 'plain' });
      const correspondence = SessionCreationCorrespondenceV1Schema.parse({ v: 1, sessionCreationTag, recipe: {
        execution: { machineId: 'df38-machine', directory: { kind: 'path', path: storage.home } },
        organization: { folderId: null, tagIds: [] }, agentTarget: claude, connectedServices,
        modelSelection: null, profileId: null, requestedPermissionMode: null, agentModeId: null,
        configuration: null, capabilitySelection: null, transcriptStorage: 'persisted', terminal: null,
        agentSessionStartupInstructionsMarkerV1: null, checkout: null } });
      // No warm Session host: the Agent's environment is decided before routing, so the runner spawn shows what lands.
      const result = await executeSpawnSessionRequest({ ...launch, requesterSessionRuntimeContext: requester,
        // The Machine owner's own Anthropic sign-in on this computer.
        processEnv: { ...process.env, HAPPIER_CLAUDE_PATH: executable, ANTHROPIC_API_KEY: 'sk-ant-machine-owner' },
        options: { ...launch.options, agentTarget: claude, terminal: { mode: 'plain' }, connectedServices,
          requesterSessionBootstrap: prepared.admitted, requesterWorkAttributionV1: attribution,
          sessionCreationTag, sessionCreationCorrespondence: correspondence } });
      return { result, launched, homeReads };
    } finally {
      if (requester) await releaseUnretainedRequesterSessionRuntimeContext(requester, []);
      vi.stubGlobal('fetch', originalFetch);
      vi.mocked(axios.post).mockImplementation(previousPost);
      vi.mocked(axios.get).mockImplementation(previousRead);
      storage.runnerSpawn = null;
      storage.runnerBootstrapPath = '';
    }
  }

  it.each(['profile', 'group'] as const)("starts a plain member's Session on this Full Machine with the %s they picked, read as them", async selection => {
    const { result, launched, homeReads } = await launchPlainMemberWithOwnSignIn(selection);
    // The member's own sign-in reads their account from their Home; the Agent gets their key, never the owner's.
    expect({ key: launched?.ANTHROPIC_API_KEY, homeReads }, JSON.stringify(result)).toEqual({ key: memberKey,
      homeReads: expect.arrayContaining(['birth:member', '/v4/connect/qualified/credential:member',
        ...(selection === 'group' ? ['/v4/connect/qualified/group:member'] : [])]) });
    expect(homeReads.filter(read => read.endsWith(':owner'))).toEqual([]);
    expect(Object.values(launched ?? {})).not.toContain('sk-ant-machine-owner');
    await expectNeverStored(launched, memberKey);
  }, 120_000);

  // A daemon prepares every launch under its own credentials. When the ambient
  // Account no longer matches them, a captured takeover is refused before
  // launch (visible, retryable) rather than prepared under another Account.
  it('refuses a captured-Account takeover before launch after an ambient Account switch while a new launch admits independently', async () => {
    const snapshot = getActiveAccountSettingsSnapshot();
    if (!snapshot) throw new Error('Expected the fixture Account Settings snapshot');
    const capturedCredentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: 'takeover-account-a' })).toString('base64url')}.signature`, encryption: null };
    const ambientCredentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: 'takeover-account-b' })).toString('base64url')}.signature`, encryption: null };
    const targetKey = buildBackendTargetKeyV2({ kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'alpha' });
    const waiter = createPersistedTakeoverAdmissionWaiter();
    const correlation = { mode: 'external_linked' as const, operationId: 'captured-takeover', attemptId: 'captured-attempt' };
    const accountScope = resolveExternalSessionOperationAccountScope(configuration.activeServerDir, capturedCredentials.token);
    if (!accountScope) throw new Error('Expected captured Account scope');
    waiter.register(correlation, { context: { credentials: capturedCredentials, accountScope } });
    setActiveAccountSettingsSnapshot({ ...snapshot, scopeKey: resolveAccountSettingsScopeKey(ambientCredentials),
      settings: accountSettingsParse({ backendEnabledByTargetKey: { [targetKey]: false } }) });
    const ambientSnapshot = getActiveAccountSettingsSnapshot();
    const originalPersistedToken = storage.persistedToken;
    storage.persistedToken = ambientCredentials.token;
    const originalGet = vi.mocked(axios.get).getMockImplementation();
    const settingsSubjects: string[] = [];
    const catalogSubjects: string[] = [];
    const reads = vi.spyOn(axios, 'get').mockImplementation(async (url, options) => {
      const path = new URL(String(url)).pathname;
      const authorization = AxiosHeaders.from(options?.headers).get('Authorization');
      if (path === '/v1/account/entity-rows/acp') {
        catalogSubjects.push(authorization === `Bearer ${capturedCredentials.token}` ? 'a' : 'other');
      }
      if (path === '/v2/account/settings') {
        settingsSubjects.push(authorization === `Bearer ${capturedCredentials.token}` ? 'a' : 'other');
        return homeResponse({ content: { t: 'plain', v: snapshot.settings }, version: snapshot.settingsVersion });
      }
      if (originalGet) return originalGet(url, options);
      throw new Error(`Unexpected takeover GET ${path}`);
    });
    let reachedCapturedLaunch = false;
    try {
      const ordinary = params('alpha', async () => { reachedCapturedLaunch = true; return false; });
      const input = { ...ordinary, persistedTakeoverAdmissionWaiter: waiter,
        options: { ...ordinary.options, persistedTakeoverAdmission: correlation } };
      const result = await executeSpawnSessionRequest(input);
      expect({ reachedCapturedLaunch, result }).toMatchObject({ reachedCapturedLaunch: false,
        result: { type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED',
          errorDetail: { kind: 'launch_error', code: 'ACP_CATALOG_UNAVAILABLE' } } });
      expect([...settingsSubjects, ...catalogSubjects]).not.toContain('a');
      expect(getActiveAccountSettingsSnapshot()).toBe(ambientSnapshot);
      const fresh = { ...params('alpha', async () => { throw new Error('A newly admitted launch must use the ambient Account policy'); }),
        credentials: ambientCredentials, api: await ApiClient.create(ambientCredentials) };
      expect(await executeSpawnSessionRequest(fresh)).toMatchObject({ type: 'error', errorCode: 'backend_disabled' });
    } finally { reads.mockRestore(); storage.persistedToken = originalPersistedToken; }
  });

  it('carries the safe diagnostic for an uncoded exception from process launch', async () => {
    installPlainLaunchHomeBoundary();
    const result = await executeSpawnSessionRequest(params('alpha', async () => { throw new TypeError('Unexpected launch failure'); }));
    expect(result).toMatchObject({ type: 'error', errorCode: 'SPAWN_FAILED',
      errorDetail: { kind: 'launch_error', code: 'SPAWN_FAILED', message: 'Unexpected launch failure' } });
    if (result.type !== 'error') throw new Error('Expected the daemon launch refusal');
    const action = settleActionOutput('session.spawn_new', completeSpawnActionResult(projectSessionSpawnFailure(result)));
    expect(action).toMatchObject({ ok: false, errorCode: 'spawn_failed', failureCause: {
      phase: 'session.launch.runner_launch', errorClass: 'TypeError', errorCode: null, httpStatus: null,
    } });
  });

  it.each(['retires', 'fails retirement'] as const)('carries a typed launch refusal when cleanup %s', async (cleanup) => {
    installPlainLaunchHomeBoundary();
    const refusal = new ConnectedServicesDefaultUnavailableError(
      'connected_account_purpose_catalog_unavailable', 'purpose_binding', 'scope-retired',
    );
    const cleanupWarning = vi.spyOn(logger, 'warn');
    const attachDirectory = resolveSessionAttachBaseDir(configuration.happyHomeDir, configuration.publicReleaseRing);
    const input = params('alpha', async () => {
      const entries = await readdir(attachDirectory);
      expect(entries).toHaveLength(1);
      if (cleanup === 'fails retirement') {
        // A directory in place of the private attach file makes its real unlink fail.
        const file = join(attachDirectory, entries[0]!);
        await rm(file);
        await mkdir(file);
      }
      throw refusal;
    });
    try {
      const result = await executeSpawnSessionRequest(input);

      expect(result).toMatchObject({ type: 'error', errorCode: 'SPAWN_FAILED', errorDetail: {
        kind: 'launch_error', code: refusal.code, failureCause: refusal.failureCause,
      } });
      if (result.type !== 'error') throw new Error('Expected the daemon launch refusal');
      const response = SpawnSessionControlErrorResponseSchema.parse(projectSpawnSessionControlErrorResponse(result));
      expect(projectSessionSpawnFailure({
        errorCode: response.errorCode!, errorMessage: response.error, errorDetail: response.errorDetail,
      })).toMatchObject({ type: 'error', code: 'spawn_failed', launchError: { failureCause: refusal.failureCause } });
      const observedCleanupWarning = cleanupWarning.mock.calls.some(
        ([label]) => label === '[DAEMON RUN] Session attach cleanup failed during startup retirement',
      );
      const leftover = await readdir(attachDirectory);
      expect([observedCleanupWarning, leftover.length]).toEqual(cleanup === 'fails retirement' ? [true, 1] : [false, 0]);
    } finally { cleanupWarning.mockRestore(); }
  });

  it.each([
    { boundary: 'admission', cleanupFails: true },
    { boundary: 'process start', cleanupFails: false },
    { boundary: 'process start', cleanupFails: true },
  ])('keeps the original $boundary refusal (retirement fails: $cleanupFails)', async ({ boundary, cleanupFails }) => {
    installPlainLaunchHomeBoundary();
    const cleanupWarning = vi.spyOn(logger, 'warn');
    const attachDirectory = resolveSessionAttachBaseDir(configuration.happyHomeDir, configuration.publicReleaseRing);
    const input = params('alpha', async () => {
      if (cleanupFails) {
        const [attach] = await readdir(attachDirectory);
        const file = join(attachDirectory, attach!);
        // Replace the real attach file so the retirement owner's unlink fails.
        await rm(file);
        await mkdir(file);
      }
      if (boundary === 'admission') return false;
      const bootstrapDirectory = join(storage.home, 'tmp', 'runner-agent-session-bootstraps');
      const [bootstrap] = await readdir(bootstrapDirectory);
      storage.runnerBootstrapPath = join(bootstrapDirectory, bootstrap!);
      // The OS spawn call is the boundary. The daemon still classifies the errno
      // and the actual retirement owner attempts cleanup.
      storage.runnerSpawn = () => {
        throw Object.assign(new Error('OS spawn refused'), { code: 'ENFILE', errno: -23 });
      };
      return true;
    });
    try {
      const result = await executeSpawnSessionRequest(input);
      if (result.type !== 'error') throw new Error('Expected the daemon launch refusal');
      expect(SpawnSessionControlErrorResponseSchema.parse(projectSpawnSessionControlErrorResponse(result))).toMatchObject(
        boundary === 'admission'
          ? { errorCode: 'DAEMON_RPC_UNAVAILABLE', errorDetail: { kind: 'launch_error', code: 'session_handoff_launch_custody_unavailable' } }
          : { errorCode: 'SPAWN_FAILED', errorDetail: { kind: 'spawn_failure', reason: 'too_many_open_files', errno: 'ENFILE' } },
      );
      expect(await readdir(attachDirectory)).toHaveLength(cleanupFails ? 1 : 0);
      expect(cleanupWarning.mock.calls.some(
        ([label]) => label === '[DAEMON RUN] Session attach cleanup failed during startup retirement',
      )).toBe(cleanupFails);
    } finally { cleanupWarning.mockRestore(); }
  });

  it('carries the managed Provider preparation Action cause into the launch refusal', async () => {
    installPlainLaunchHomeBoundary();
    const refusal = createManagedProviderAuthorityError('retained_hard_revocation');
    const result = await executeSpawnSessionRequest(params('alpha', async () => { throw refusal; }));

    expect(result).toMatchObject({ type: 'error', errorCode: 'SPAWN_FAILED', errorDetail: {
      kind: 'launch_error', code: refusal.code, failureCause: {
        code: refusal.code,
        phase: 'client_start',
        actionCause: {
          phase: 'plugin_services.retained_hard_revocation',
          errorClass: 'Error',
          errorCode: 'resource_unavailable',
          httpStatus: null,
        },
        providerErrorCode: 'resource_unavailable',
      },
    } });
  });

  it('preserves the first Account launch-custody refusal code', async () => {
    storage.persistedToken = 'foreign-account-token';
    const result = await executeSpawnSessionRequest(params('alpha', async () => {
      throw new Error('Unavailable Account launch custody must not reach runner admission');
    }));
    expect(result).toMatchObject({ type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED',
      errorDetail: { kind: 'launch_error', code: 'connected_account_purpose_catalog_unavailable' } });
  });

  it('validates the selected command on the supplied launch PATH', async () => {
    installPlainLaunchHomeBoundary();
    const bin = await mkdtemp(join(storage.home, 'bin-'));
    const command = 'df38-path-only-agent';
    await writeExecutableShim({ dir: bin, fileName: command,
      contents: process.platform === 'win32' ? '@echo off\r\nexit /b 0\r\n' : '#!/bin/sh\nexit 0\n' });
    const snapshot = getActiveAccountSettingsSnapshot()!;
    if (snapshot.acpCatalog?.status !== 'ready') throw new Error('Expected the ready launch catalog');
    commitActiveAcpCatalog({ scopeKey: snapshot.scopeKey!, lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken(),
      catalog: { ...snapshot.acpCatalog, revision: 5, record: AcpCatalogRecordV1Schema.parse({ v: 1,
        definitions: snapshot.acpCatalog.record.definitions.map(definition => definition.id === 'alpha'
          ? { ...definition, launch: { kind: 'command', command, args: [] } } : definition) }) } });
    fixtureCatalogRow = getActiveAccountSettingsSnapshot()?.acpCatalog;
    let reached = false;
    const input = params('alpha', async () => { reached = true; return false; });
    const result = await executeSpawnSessionRequest({ ...input,
      processEnv: { ...input.processEnv, PATH: `${bin}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH}` } });
    expect({ reached, result }, JSON.stringify(result)).toMatchObject({ reached: true,
      result: { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' } });
  });

  it('validates a relative configured command from the Session directory', async () => {
    installPlainLaunchHomeBoundary();
    const command = 'df38-relative-agent';
    await writeExecutableShim({ dir: storage.home, fileName: command,
      contents: process.platform === 'win32' ? '@echo off\r\nexit /b 0\r\n' : '#!/bin/sh\nexit 0\n' });
    const snapshot = getActiveAccountSettingsSnapshot()!;
    if (snapshot.acpCatalog?.status !== 'ready') throw new Error('Expected the ready launch catalog');
    commitActiveAcpCatalog({ scopeKey: snapshot.scopeKey!, lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken(),
      catalog: { ...snapshot.acpCatalog, revision: 5, record: AcpCatalogRecordV1Schema.parse({ v: 1,
        definitions: snapshot.acpCatalog.record.definitions.map(definition => definition.id === 'alpha'
          ? { ...definition, launch: { kind: 'command', command: `./${command}`, args: [] } } : definition) }) } });
    fixtureCatalogRow = getActiveAccountSettingsSnapshot()?.acpCatalog;
    let reached = false;
    const result = await executeSpawnSessionRequest(params('alpha', async () => { reached = true; return false; }));
    expect({ reached, result }, JSON.stringify(result)).toMatchObject({ reached: true,
      result: { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' } });
  });

  it('refuses a selected command whose required JavaScript runtime cannot resolve', async () => {
    const command = await writeExecutableShim({ dir: storage.home, fileName: 'df40-node-agent',
      contents: '#!/usr/bin/env node\nprocess.exit(0);\n' });
    const snapshot = getActiveAccountSettingsSnapshot()!;
    if (snapshot.acpCatalog?.status !== 'ready') throw new Error('Expected the ready launch catalog');
    commitActiveAcpCatalog({ scopeKey: snapshot.scopeKey!, lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken(),
      catalog: { ...snapshot.acpCatalog, revision: 5, record: AcpCatalogRecordV1Schema.parse({ v: 1,
        definitions: snapshot.acpCatalog.record.definitions.map(definition => definition.id === 'alpha'
          ? { ...definition, launch: { kind: 'command', command, args: [] } } : definition) }) } });
    fixtureCatalogRow = getActiveAccountSettingsSnapshot()?.acpCatalog;
    let reachedRunner = false;
    const input = params('alpha', async () => { reachedRunner = true; return false; });
    // An explicit invalid runtime override is exclusive at the real managed
    // JavaScript resolver. A present vendor script alone is not launchability.
    const result = await executeSpawnSessionRequest({ ...input,
      processEnv: { ...input.processEnv, HAPPIER_JS_RUNTIME_PATH: 'df40-unresolved-runtime' } });
    expect({ reachedRunner, result }, JSON.stringify(result)).toMatchObject({ reachedRunner: false,
      result: { type: 'error', errorCode: 'agent_cli_missing', agentId: 'custom-acp' } });
  });
});

describe('a clone onto a managed target', () => {
  let withGitHub: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>> | undefined;
  beforeAll(async () => {
    withGitHub = await createAdmittedPluginRuntimeFixture({ happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
      runtimeOptions: { pluginIds: ['happier.agent.codex', 'happier.scm.backend.git', GITHUB.id],
        connectedAccounts: gitAccountOwner('installed', () => installedGitAccount) } });
    await withGitHub.registry.activateContributionsOnDemand([
      { pluginId: 'happier.agent.codex', family: 'agents', localId: 'codex' },
      { pluginId: 'happier.scm.backend.git', family: 'scmBackends', localId: 'git' },
    ]);
  });
  afterAll(async () => { await withGitHub?.dispose(); });

  const sessionHolder = resolveSessionHolderExecutablePath();
  it.skipIf(process.platform !== 'linux' || !sessionHolder).each([
    { starter: 'the installed Account', guest: false, guestAccount: false, signsIn: ['Bearer installed-git'] },
    { starter: 'another person with a Git account', guest: true, guestAccount: true, signsIn: ['Bearer guest-git'] },
    { starter: 'another person without one', guest: true, guestAccount: false, signsIn: [null] },
  ])('clones onto a managed target with the default Git account of $starter', async ({ guest, guestAccount, signsIn }) => {
    const accountId = guest ? 'df38-guest' : 'df38-owner';
    const attribution = { serverId: 'df38-home', accountId, machineId: 'df38-machine', installationId: 'requester-installation' };
    const sessionId = 'cmanagedgitaccount00000001';
    installedGitAccount = true;
    onTestFinished(() => { installedGitAccount = false; });
    let row: V2SessionByIdResponse['session'] | undefined;
    const previousPost = vi.mocked(axios.post).getMockImplementation()!;
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/sessions') { row = createFixturePlainSession(body, sessionId); return fixturePlainSessionBirthResponse(row, config); }
      if (path === `/v1/access-keys/${sessionId}/${attribution.machineId}`) return homeResponse({ accessKey: 'placed-machine-control' });
      if (path === `/v1/sessions/${sessionId}/turns/mutations`) {
        const mutation = SessionTurnMutationV1Schema.parse(body);
        return homeResponse({ ok: true, receipt: { v: mutation.v, sessionId, mutationId: mutation.mutationId,
          action: mutation.action, ...('turnId' in mutation ? { turnId: mutation.turnId } : {}),
          observedAt: mutation.observedAt, appliedAt: mutation.observedAt, decision: 'applied' } });
      }
      if (path === `/v2/sessions/${sessionId}/archive` && row) { row = { ...row, archivedAt: 123 }; return homeResponse({ success: true, archivedAt: 123 }); }
      return previousPost(url, body, config);
    });
    const previousRead = vi.mocked(axios.get).getMockImplementation()!;
    vi.mocked(axios.get).mockImplementation(async (url, config) => {
      const path = new URL(String(url)).pathname;
      if (path === `/v2/sessions/${sessionId}` && row) return homeResponse({ session: row });
      if (path === '/v1/account/profile') return homeResponse({ id: accountId });
      if (path === '/v2/account/settings') return homeResponse({ content: { t: 'plain', v: {} }, version: 0 });
      return previousRead(url, config);
    });
    // The hosting service: a private repository nobody here may read. It only records who asked.
    const asked = new Set<string | null>();
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname === 'api.github.com' || url.hostname === 'github.com') {
        asked.add(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('authorization'));
        return Response.json({ message: 'Not Found' }, { status: 404 });
      }
      if (url.pathname === '/v1/account/profile') return Response.json({ id: accountId });
      if (url.pathname === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {}, capabilities: {
        encryption: { storagePolicy: 'plaintext_only', allowAccountOptOut: false, defaultAccountMode: 'plain' } } }));
      throw new Error(`Unexpected fixture fetch ${url.pathname}`);
    });
    let requester: RequesterSessionRuntimeContext | null = null;
    try {
      const credentials = { ...storage.credentials, token: `fixture.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature` };
      if (!guest) storage.persistedToken = credentials.token;
      const started = params('alpha', async () => { throw new Error('A refused clone must not reach the runner'); });
      // Any native program answers the version question and fits this target (OpenCode needs this computer itself); it never gets to run there.
      const launch = { ...started, credentials, processEnv: { ...started.processEnv, HAPPIER_CODEX_PATH: process.execPath }, options: { ...started.options,
        agentTarget: AgentExecutionTargetV1Schema.parse({ kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } }) } };
      let requesterOptions = {};
      if (guest) {
        const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials, attribution,
          homeServerIdentityId: 'srv_df38_owner', boundary: { serverId: 'df38-home', serverHttpBaseUrl: configuration.serverUrl, happyHomeDir: storage.home },
          verifyMachineAdmissionCurrent: async () => true });
        if (!prepared) throw new Error('Requester bootstrap preparation failed');
        prepared.admitted.bindRuntimeMachineAdmissionCurrentness(async () => true);
        requester = await createRequesterSessionRuntimeContext({ providerAccountUsageStore: createProviderAccountUsageStore(), bootstrap: prepared.admitted,
          activeServerDir: configuration.activeServerDir, connectedServicesMaterializationBaseDir: join(storage.home, 'connected-services'),
          resolveQualifiedConnectedAccountV4Support: () => 'indeterminate', coordinatorInput: {
            machineId: 'df38-machine', machineIdProvider: () => 'df38-machine', runtimeId: 'managed-git-account-test', happyHomeDir: storage.home,
            logger: { debug() {}, info() {}, warn() {} }, processEnv: { NODE_ENV: 'test',
              HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
            trackedSessionsByKey: new Map(), connectedServiceRuntimeRegistry: new ConnectedServiceRuntimeRegistry(),
          } });
        if (!requester) throw new Error('Requester runtime preparation failed');
        // The guest's own accounts come from their own sign-in at Home.
        requesterOptions = { requesterSessionBootstrap: prepared.admitted, requesterWorkAttributionV1: attribution };
        launch.requesterSessionRuntimeContext = { ...requester, connectedAccountsOwner: gitAccountOwner('guest', () => guestAccount) };
      }
      const projectFiles = { kind: 'git_clone' as const, branch: 'main', source: {
        provider: { id: GITHUB_SCM_HOSTING_PROVIDER_ID, kind: 'github' as const, displayName: 'GitHub', baseUrl: 'https://github.com' },
        repository: { nameWithOwner: 'octocat/selected', cloneUrl: 'https://github.com/octocat/selected.git' }, protocol: 'https' as const } };
      const managedId = 'git-account-target';
      const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'local-sandbox', creationKey: `git-account-${accountId}-${guestAccount}` });
      const correspondence = SessionCreationCorrespondenceV1Schema.parse({ v: 1, sessionCreationTag, recipe: {
        execution: { machineId: 'df38-machine', directory: { kind: 'path', path: storage.home } },
        organization: { folderId: null, tagIds: [] }, agentTarget: launch.options.agentTarget,
        modelSelection: null, profileId: null, requestedPermissionMode: null, agentModeId: null,
        configuration: null, connectedServices: null, capabilitySelection: null, transcriptStorage: 'persisted', terminal: null,
        agentSessionStartupInstructionsMarkerV1: null, checkout: null, projectFiles,
        managedCreation: { homeId: 'srv_df38_owner', managedId, controller: { machineId: 'df38-machine', installationId: 'requester-installation' } },
      } });
      const target = join(storage.home, 'target');
      await mkdir(target);
      const native = await vi.importActual<typeof import('node:child_process')>('node:child_process');
      launch.prepareAgentIsolationMember = async () => undefined;
      launch.openManagedSessionTarget = async ({ lifetime }) => ({ id: managedId, lifetime, home: target,
        holderPath: sessionHolder!, helperPath: resolveProcessCustodySupportExecutable('linux') ?? '/unavailable', socketDirectory: join(target, 'run'),
        platform: { os: 'linux', arch: 'x64', home: target },
        exec: async command => {
          const ran = native.spawnSync('sh', ['-c', command], { encoding: 'utf8' });
          return { status: ran.status ?? 1, stdout: ran.stdout, stderr: ran.stderr };
        },
        putFile: async () => undefined, ensureWorkspaceRuntime: async () => ({ binaryPath: '/unavailable' }),
        openChannel: (argv, signal) => {
          const child = native.spawn(argv[0]!, argv.slice(1), { signal, stdio: ['pipe', 'pipe', 'ignore'] });
          const channel = Duplex.from({ readable: child.stdout, writable: child.stdin });
          child.once('error', error => channel.destroy(error));
          return channel;
        } });
      const result = await executeSpawnSessionRequest({ ...launch, options: { ...launch.options, ...requesterOptions,
        spawnNonce: 'managed-git-account', sessionCreationTag, sessionCreationCorrespondence: correspondence,
        managedTargetPlacement: { managedId, workspaceRoot: '/workspace', projectFiles } } });
      expect(result).toMatchObject({ type: 'error' });
      expect([...asked], JSON.stringify(result)).toEqual(signsIn);
    } finally {
      if (requester) await releaseUnretainedRequesterSessionRuntimeContext(requester, []);
    }
  }, 120_000);
});
