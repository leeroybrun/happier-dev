import { bindRawSpawnStartCorrespondence } from '@/session/shared/sessionCreationCorrespondence';
import { commitDaemonLaunchSession, type CommittedDaemonLaunchSession } from '../spawn/commitDaemonLaunchSession';
import { createScopedSessionTeamModelReads, readScopedSessionHomeAuthority } from '../spawn/scopedSessionHomeCalls';
import { createSessionAttachFile } from '../sessionAttachFile';
import { archiveSessionOnceInactive } from '@/session/services/archiveSessionOnceInactive';
import type { HostExternalSessionActionHandler } from '@/session/actions/externalSessions/hostExternalSessionActionTransport';
import { mergeSessionTeamCredentialBindingIntents } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import { SESSION_DETAIL_RUNTIME_SNAPSHOT_PROJECTION } from '@happier-dev/protocol/sessions/control/contract';
import { rejectUnavailableSessionInputV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { stageObservedExit } from '@/daemon/sessions/stageObservedExit';
import { readNativeExecutionRunOfferedModel } from '@/agent/runtime/bridges/executionRun/structuredOutputAdmission';
import { resolveExecutionRunRuntimeBackendId } from '@/agent/runtime/bridges/executionRun/backendTargets';
import { isProtectedSessionContributorRun } from '@/agent/runtime/bridges/executionRun/requesterScope';
import { isInvalidExecutionRunRpcParams } from '@/rpc/handlers/executionRuns/actionRpcRegistration';
import { withAgentPreflightCatalog } from '@/capabilities/probes/withAgentPreflightCatalog';
import { createExternalActionHeaderRefusalError } from '@/api/externalActionHeaderRefusal';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { RpcError } from '@happier-dev/protocol/rpcErrors';
import { createSparedHeldAgentCustody, sessionAgentRunsInManagedTarget, usesBrokeredTeamModel, type HeldAgentOwner, type SessionTargetRelayRecovery } from '@/daemon/processSupervision/sparedHeldAgents';
import { reachHeldTargetAgent, restoreSessionTargetRelay, type OpenManagedSessionTarget } from '@/daemon/spawn/prepareSessionTargetPlacement';
import { exposeManagedTargetProviderConsumer } from '@/machines/managed/providerConsumer';
import { readMachineName } from '@happier-dev/protocol/machines/machineDisplayNames';
import { SessionCreationCorrespondenceV1ReadSchema } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import type { SessionHeldAgentV1 } from '@/subprocess/supervision/sessionHolder';
import { buildProviderAccountUsageIdentityFromQualifiedAccount, buildProviderAccountUsagePersistenceTargetFromQualifiedCredential } from '../connectedServices/accountUsage/qualifiedAccountIdentity';
import { resolveProviderAccountUsageAuthoritativeSource } from '../connectedServices/accountUsage/runtimeSource';
import { createRequesterPluginSettingsSource } from '@/daemon/sessionEncryption/requesterPluginSettings';
import { SESSION_CONNECTED_SERVICE_AUTH_SET_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { resolveLocalServiceActionCredentials } from '@/daemon/local/services/credentialAdmission';
import { createDaemonSessionAccountActionAuthorizationPreparer, readDaemonSessionAccountCatalogOperation } from './createDaemonSessionAccountActionAuthorizationPreparer';
import { resolveGroupRequiredModelIds } from '../connectedServices/runtimeRegistry/resolveGroupRequiredModelIds';
import { refreshTrackedSessionsRuntimeSnapshot, resolveRespawnSessionOptionsWithRuntimeSnapshot } from '@/daemon/sessions/runtimeSnapshot/respawn';
import { buildChildExitBeforeWebhookFailure } from '@/daemon/spawn/childStderrDiagnostic';
import { resolveDaemonProvidersFeatureEnabled } from '@/daemon/spawn/providerFeatureDecision';
import { snapshotTrackedSessionForTemporaryThrottleResume, buildTrackedExistingSessionResumeSeed } from '@/daemon/connectedServices/usageLimitRecovery/resumeSource';
import { projectSessionSpawnFailure } from '@/session/creation/projectSessionSpawnFailure';
import { cancelStoredSessionUsageLimitWait } from '@/daemon/connectedServices/usageLimitRecovery/explicitStop';
import { settleLostRuntimeAuthUsageLimitWait } from '@/daemon/connectedServices/usageLimitRecovery/settleLostRuntimeAuthUsageLimitWait';
import { tryReadSessionMetadataRecord, resolvePersistedConnectedServiceSwitchSessionState, resolveInactiveConnectedServiceSessionContext } from '@/daemon/connectedServices/sessionAuthSwitch/persistedState';
import { resolveConnectedServiceMaterializationIdentityFromTrackedSession, resolveSessionConnectedServiceSwitchContinuity } from '@/daemon/connectedServices/sessionAuthSwitch/continuity';
import type { SessionTrackingKey, TrackedSessionMap } from '@/daemon/sessions/sessionTrackingKey';
import { isCurrentTrackedSession, trackedSessionAfterExit, trackedSessionOnProcess, trackedSessionsForProcess } from '@/daemon/sessions/sessionTrackingKey';
export { resolveSessionConnectedServiceSwitchContinuity } from '@/daemon/connectedServices/sessionAuthSwitch/continuity';
import { resolveContinuationResumePromptMode, resolveConnectedServiceContinuationOriginId, readContinuationCustomResumePrompt, createConnectedServiceContinuationHandler, createSelectionPostSwitchRecoveryHandler, resolveConnectedServiceContinuationInterruptionForSwitch } from '@/daemon/connectedServices/continuation/switchRecovery';
export { resolveContinuationResumePromptMode, resolveConnectedServiceContinuationOriginId, resolveConnectedServiceContinuationInterruptionForSwitch } from '@/daemon/connectedServices/continuation/switchRecovery';

export { isRetainedManagedProviderInvocationCurrent } from '@/providers/broker/invocationCurrentness';
import { isSupersededRuntimeAuthFailure, settleSupersedingRuntimeAuthGenerationForSource } from '@/daemon/connectedServices/runtimeAuth/supersedingGeneration';
import { buildRuntimeAuthRecoveryKey } from '../connectedServices/runtimeAuth/runtimeAuthRecoveryKey';
export { isSupersededRuntimeAuthFailure, settleSupersedingRuntimeAuthGenerationForSource } from '@/daemon/connectedServices/runtimeAuth/supersedingGeneration';
import { persistSessionConnectedServiceBindings, selectConnectedServiceCredentialBindingIntentsForPersist, repairMissingConnectedServiceMaterializationIdentityForSpawn } from '@/daemon/connectedServices/sessionAuthSwitch/bindingPersistence';
import { buildManualSwitchRestartDiagnostic, toConnectedServiceAuthSwitchDiagnosticError, attachConnectedServiceAuthSwitchDiagnostics, logConnectedServiceAuthSwitchResult, connectedServiceAuthGroupGenerationApplyFailure } from '@/daemon/connectedServices/sessionAuthSwitch/diagnostics';
import { rehydrateConnectedServiceRuntimeIdentityForSessionReport, recordRuntimeAccountIdentityFromVerification } from '@/daemon/connectedServices/runtimeAuth/rehydration';
import { normalizeOptionalString, normalizeRuntimeAuthApplyReason, normalizeNullableGeneration, normalizeSwitchTarget } from '@/daemon/connectedServices/sessionAuthSwitch/targets';
import { matchesCurrentQuotaObservationCredential } from '@/daemon/connectedServices/quotas/proof/quotaProbeFreshProof';


import axios from '@/api/client/credentialAxios';
import { HttpStatusError, readHomeRefusalCode } from '@/api/client/httpStatusError';



import { SessionTeamCredentialLaunchUnavailableError } from '@/session/services/sessionTeamCredentialLaunch';
import { retireObservedSessionRunnerMetadata } from '../sessions/plainRunnerRetirement';
import { actionStartTargetUnavailableV1 } from '@happier-dev/protocol/actions/executor/agentStartAdmission';
import { materializeSessionConnectedAccountProcessEnvironment, type SessionConnectedAccountProcessEnvironmentInput, type SessionConnectedAccountProcessEnvironmentProducer } from '@/daemon/connectedServices/materialize/processConnectedAccountEnvironment';
import { resolveSystemToolLaunchPurposeDeclarations } from '@/daemon/connectedServices/requestAuth/agentPurposeDeclarations';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import type { PendingSessionResumeAdmission, PendingSessionResumePort } from '../sessions/activatePendingInactiveSession';
import { DiscussionAgentPublisherResponseV1Schema } from '@happier-dev/protocol/discussions/api';
import type { DiscussionAgentPublisherPrivateRequestV1 } from '@/discussions/discussionAgentPublisher';



import { readWebLatencyTracePoint, timeWebLatencyPhase, withWebLatencyTrace } from '../externalActions/webLatencyTrace';
import { resolveExistingSessionAttachContext } from '../sessionEncryption/resolveExistingSessionAttachContext';
import { createProcessOwnershipRuntime, resolveLinuxHappierAllowedUids } from '../processes/ownership/processOwnershipRuntime';
import { readLanguageServerProcessRoots } from '@/lsp/languageServerHost';
import { createEndOwnerRemainder } from '../processes/endOwnerRemainder';
import { createSessionProcessActionLifecycle, type SessionProcessActionLifecycle } from '../sessions/sessionProcessActionLifecycle';
import { clearSessionExplicitStopIntentAfterResume, recordSessionStopIntent, resolveSessionExplicitControlIntent, resolveSessionResumeControlIntent } from '@/session/services/sessionExplicitStopIntent';
import { resolveSessionRoleRpcOrigin } from '@/session/actions/sessionRoleRpcOrigin';
import { resolveSessionOwningMachineId } from '@/session/services/resolveSessionOwningMachine';
import { sessionStopRequestDiagnostics } from '@/daemon/sessions/stopSessionDiagnostics';
import { createRequesterSessionStopEffect } from '@/daemon/externalActions/requesterSessionStop';
import { resolveExternalActionServerRequestHeaders } from '@/api/externalActionExecutionAuthorization';
import { readSessionExplicitStopV1FromMetadata, resolveSessionAutoResumeAdmissionV1 } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';

import { createProcessActionOwnerAdapters } from '../processes/actions/processActionOwnerAdapters';
import { createLeftBehindPass } from '../processes/leftBehind/leftBehindPass';
import type { HappierProcessRoot } from '../processes/ownership/types';
import { listHappierProcessRoots, readProcessOwnershipBootTimeMs, readTrackedSessionProcessIdentity, type HappierProcessRootSource } from '../processes/roots/listHappierProcessRoots';
import { resolveProcessOwnerScopeKey } from '@/processes/ownerTag';

import { getSharedTerminalProcessRegistry } from '../local/services/inventory/terminalRegistry';
import { randomBytes, randomUUID } from 'node:crypto';
import { issueMcpRequestAuthCapability } from '@/mcp/runtime/issueMcpRequestAuthCapability';
import { createSessionBrokerApplicationEvidence, recordSessionBrokerApplicationEvidenceRead } from '@/providers/broker/sessionBrokerApplicationEvidence';
import { readMcpRequestAuthFailureCode, readMcpRequestAuthDiagnosticCode } from '@/mcp/runtime/mcpRequestAuth';
import { createDaemonRunnerPluginMcp } from '../agentRuntime/runnerPluginMcp';
import { createGuardLeftBehindActionExecutor } from '../guard/actions';
import { waitForSessionSpawnAdmission, type DaemonAdmissionDrain } from '../lifecycle/admissionDrain';
import { mayStartAgain, neededAccountKey } from '../identity/waitingForAccountKey';
import { createSessionLiveWorkProducer } from '../lifecycle/sessionLiveWorkProducer';
import type { SessionLaunchActivity } from '../spawn/spawnRequestCoalescer';
import { createRequesterSessionAccessLossEnd } from '../sessions/requesterSessionAccessLossEnd';
import { createSessionFollowOccurrenceDispatcher } from '@/agent/runtime/session/follow/sessionFollowOccurrenceDispatcher';
import { createObservedAccountRunFollowRoutes } from '@/agent/runtime/session/follow/accountRunFollowRoutes';
import { createCurrentMachineExecutionOriginContextResolver } from '@/api/machine/resolveCurrentMachineExecutionOriginContext';
import { reportPendingSessionActivationFailure } from '@/api/session/pendingActivationTransport';
import type { PendingActivationAuthorizationV1, PendingActivationFailureDetailsV1 } from '@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1';
import { readTrackedSessionInputLiveWorkRequired } from '../lifecycle/readTrackedSessionInputLiveWork';
import { endRunnerForItsPerson } from '../plannedRunnerRestart/endRunnerForItsPerson';
import { waitForChangeOrDeadline } from '../lifecycle/waitForChangeOrDeadline';
import { prepareSessionRunnerRestartAdmission, SessionRunnerRestartAdmissionUnsupportedError } from '@/agent/runtime/session/input/sessionProviderInputAdmissionRpc';
import { ExecutionRunListResponseSchema, isExecutionRunActive } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { readTrackedSessionMaterializedStateObservationBinding } from '../sessions/trackedSessionFromMarker';
import { rm } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { reportScopedSessionGivenUp } from '@/daemon/sessions/reopenScopedSession';
import { createRequesterSessionAccountContextCustody, findTrackedSessionByHappySessionId, isAnotherAccountsSession, readScopedRequesterSessionCustody, readTrackedRequester, keepsAccountContentClosed, startsOnlyByItsPerson, type RequesterSessionAccountContextCustody } from '../sessionEncryption/requesterSessionAccountContextCustody';
import { readGuestRuntimeActionAdmission } from '../sessionRuntimeActionAdmission';

import { createSessionStartupReadinessHandler } from './sessionStartupReadiness';
import { CALLER_MACHINE_DRIVE_REACH_PATH_V1, MachineReachV1Schema } from '@happier-dev/protocol/account/settings/sessionAgentSpawnPolicyV1';
import { projectRequesterAgentStartPolicyV1, readRequesterAgentStartPolicyV1 } from '../sessionEncryption/requesterAgentStartPolicy';
import { createActionSettingsProvider } from '@/settings/actionsSettingsProvider';



import type { ActionOperationRpcContext } from '../actionOperations/actionOperationRpcHandlers';
import type { ConnectedServicePoolSelectionRead } from '@/api/machine/rpcHandlers.connectedAccounts';
import { isOwnedQualifiedConnectedAccountGroupMemberV4 } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { ConnectedServicePoolSelectionGetResponseV1Schema } from '@happier-dev/protocol/connect/connectedServicePoolSelection';
import { createDaemonManagedMachineActionAdapter, type ManagedMachinePolicyRequest } from './managedMachineActionAdapter';
import { createManagedGuestLocalStop } from './createManagedGuestLocalStop';

import { executeManagedMachinePolicyAction } from './managedMachinePolicyAction';
import type { ActionExecuteResult, ExternalActionTargetV1 } from '@happier-dev/protocol';

import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';


import { resolveManagedControlControllerTarget } from '../externalActions/reconcileExternalActionTarget';
import { readManagedMachine } from '@/machines/managed/readManagedMachine';



import type {
  ApiMachineClient,
  ConnectedServicesProjectionNotification,
} from '@/api/apiMachine';
import type { Metadata, SessionCreationOutcome } from '@/api/types';
import { fetchAccountProfile } from '@/api/accountProfile';
import { fetchSessionById as fetchForegroundSessionById } from '@/session/transport/http/sessionsHttp';
import { readSessionAccessProjectionRoleV1 as readForegroundSessionAccessRole } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { resolveAccountSettingsScopeKey as resolveForegroundAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import {
  createSpawnConnectedServicesTeamResourceCatalogResolver as createForegroundTeamResourceCatalogResolver,
  resolvePurposeTeamCredentialBindingIntentsFromHome as resolveForegroundTeamCredentialBindingIntents,
} from '@/session/services/spawnConnectedServicesDefaults';
import { createProviderErrorV1 as createForegroundProviderError } from '@happier-dev/protocol/providers/errors';
import { serializeAxiosErrorForLog } from '@/api/client/serializeAxiosErrorForLog';
import { configuration } from '@/configuration';
import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type {
  AuthorizedRequesterSessionSnapshot,
  RequesterSessionRuntimeContext,
  RequesterSessionRuntimeContextPorts,
} from '../sessionEncryption/requesterSessionCredentials';
import { releaseUnretainedRequesterSessionRuntimeContext, resolveRequesterSessionExecutionIdentityForHost } from '../sessionEncryption/requesterSessionCredentials';
import { retainRequesterSessionRuntimeContext } from '../sessionEncryption/requesterSessionRuntimeContextLifetime';
import type { TargetHookSessionRequester } from '@/plugins/runtime/lifecycle/contributions/targetHooks';
import { selectHostRequesterExecutionIdentity } from '../agentIsolation/agentIsolationLaunchPolicy';
import { createSessionAgentIsolationMemberPreparation, guestAgentRunsAsAnotherUser, type SessionAgentIsolationAccountSource } from '../agentIsolation/sessionPreparation';
import { hasStoredSessionCredentialProvenance } from '@/persistence';
import { isOriginalOwnAccountActionCustody, prepareInstalledRequesterAccountActionContext } from "../sessionEncryption/requesterAccountActionProjection";
import { readRequesterAccountActionContext, readRequesterAccountActionTransportContext, type RequesterAccountActionContext } from "@/daemon/sessionEncryption/requesterAccountActionContext";





import {
  decodeJwtPayload,
  readAccountIdFromToken as readPreviewAccountIdFromToken,
} from '@/cloud/decodeJwtPayload';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';

import { resolveAvailableAccountSettings } from '@/settings/accountSettings/resolveAvailableAccountSettings';
import { buildApprovalExecutionOriginV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { getSessionNotificationTitle } from '@/agent/runtime/notifications/sessionNotificationContext';
import { createPersonalFollowOccurrenceDispatcher } from '@/notifications/activity/dispatchPersonalFollowOccurrence';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import type { SavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { PushNotificationClient } from '@/api/pushNotifications';
import { projectSessionFollowOccurrenceDiagnostic, type SessionActivityChangedResult } from '@/daemon/sessions/sessionActivityChangedContract';

import {
  getActiveAccountSettingsSnapshot,
  getActiveAccountSettingsSnapshotLifetimeToken,
  resolveActiveAccountSettingsSnapshotRevision,
} from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { normalizeServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createProviderManagedRuntimeBindingFingerprintV1 } from '@happier-dev/protocol/providers/contributions';
import { SessionExecutionRunBrokerAuthorityRequestV1Schema, SessionExecutionRunBrokerAuthorityResponseV1Schema } from '@happier-dev/protocol/daemon/executionRuns';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { startManagedProviderConsumerApplication } from '@/providers/broker/managedProviderConsumerApplication';
import type { AgentRuntimeDaemonServiceRequestV1, AgentRuntimeDaemonServiceResponseV1 } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { logger } from '@/ui/logger';
import { readSessionHeldAgents } from '@/daemon/local/services/sessionHeldAgents';
import { createDaemonQualifiedRequestAuthCallbacks } from '../connectedServices/requestAuth/createDaemonQualifiedRequestAuthCallbacks';
import { resolveBindingAccountRuntime } from '../connectedServices/requestAuth/bindingAccountRuntime';
import { resolveRequesterSessionRuntimeDirectories } from '../sessionEncryption/createRequesterSessionRuntimeContext';
import { assertRequesterSessionAccountContextCurrent, findRequesterSessionCredentialBinding, listRequesterSessionCredentialBindings } from "../sessionEncryption/requesterSessionCredentials";
import { captureOrdinaryAccountOperationContext, captureOrdinaryRequesterSessionAccountCustodyForHost, readOrdinaryRequesterSessionAccountCustodyForHost } from '../sessionEncryption/ordinaryRequesterSessionAccountCustody';
import { hasInstalledRuntimeAccountCustody, projectRpcRequesterWorkAttribution, resolveRequesterLaunchAdmissionFailure } from '../lifecycle/requesterWorkAttribution';
import { canTargetConnectedServiceQuotaResetV1 } from '@happier-dev/protocol/connect/configurationActionsV1';
import { projectRequesterHomeReadFailure, captureRequesterCurrentnessRefusal, readRequesterHomeActionFailure, readRequesterHomeWithinActionLifetime, readRequesterSessionCustodyRefusalCode,
  type RequesterSessionCustodyRefusalCode } from '@/daemon/sessionEncryption/requesterCurrentness';
import { buildRuntimeAuthUsageLimitRecoveryProjection } from '@/daemon/connectedServices/runtimeAuth/projection/connectedServiceRuntimeAuthRecoveryUsageLimitMetadata';
import { checkRuntimeAuthUsageLimitRecovery } from '@/daemon/connectedServices/runtimeAuth/checkRuntimeAuthUsageLimitRecovery';
import { isCurrentUsageLimitRecoveryAccount } from '@/daemon/connectedServices/runtimeAuth/isCurrentUsageLimitRecoveryAccount';
import { continueAccountQualifiedSessionAfterUsageLimitReset } from '@/daemon/connectedServices/continuation/continueSessionAfterUsageLimitReset';
import { readQualifiedConnectedAccountCredentialMaterial, readQualifiedConnectedAccountCredentialIdentity } from '@/daemon/connectedServices/qualifiedConnectedAccountEstablishedRuntimeOwner';
import { projectTemporaryThrottleRecoveryMetadata } from '@/daemon/connectedServices/runtimeAuth/projection/temporaryThrottleRecoveryMetadata';
import { resolveConnectedServiceCredentialResolutions } from '@/cloud/connectedServices/resolveConnectedServiceCredentials';
import { resolveConnectedServiceAccountMode } from '@/cloud/connectedServices/resolveConnectedServiceAccountMode';
import { validateConnectedServiceGroupMutationCurrentness as validateGroupMutationCurrentness } from '../connectedServices/accountGroups/generation/validateGroupMutationCurrentness';
import type { QualifiedConnectedAccountPeerOperationTransport } from '@/api/client/qualifiedConnectedAccountApi';
import {
  listQualifiedConnectedAccountsV4,
  readQualifiedConnectedAccountGroupV4,
} from '@/api/client/qualifiedConnectedAccountApi';
import { resolveConcreteBackendTargetRefV2 } from '@/session/backendTargets/resolveConcreteBackendTargetRefs';
import { ComposerRefV1Schema } from '@happier-dev/protocol/plugins/ui/composerRef';
import { buildQualifiedPluginContributionKey, parseQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import {
  ConnectedServiceBindingsV2IngressSchema,
  ConnectedAccountServiceKeySchema,
  ConnectedServiceIdSchema,
  readBuiltInLegacyConnectedAccountServiceKeyIngress,
} from '@happier-dev/protocol/connect/connected-service-bindings';
import { admitCliReportedAccountMode } from '@/api/client/accountModeAdmission';
import { projectInstalledAccountEncryption } from '@/daemon/externalActions/installedAccountEncryption';
import { parseBooleanEnv } from '@happier-dev/protocol/env/parseBooleanEnv';
import { projectProviderAccountUsageSnapshotToConnectedServiceQuotaSnapshotV1 } from '@happier-dev/protocol/connect/accountUsage';

import { resolveConnectedServicesProviderStateSharingPolicyV1 } from '@happier-dev/protocol/account/settings/connected-services';
import { writeProviderAccountUsageRecordIdToMetadata } from '@happier-dev/protocol/sessions/metadata/providerAccountUsageRefsV1';

import { ProviderErrorV1Schema } from '@happier-dev/protocol/providers/errors';
import { projectProviderRuntimeBindingBasis } from '@/providers/spawn/runtimeBindingBasis';
import { createAccountScopedProviderModelProjectionReader } from '@/providers/modelManagement/remoteProjection';
import { measureSessionLaunchPhase, startSessionLaunchPhase } from '@/session/creation/sessionLaunchTiming';

import { bindInactiveSessionControlLaunchScope } from '../spawn/inactiveSessionControlLaunchScope';
import { prepareInactiveSessionControlLaunchScope } from '../spawn/prepareInactiveSessionControlLaunchScope';
import type { ExecutionRunProviderLaunchRequest } from '@/agent/runtime/bridges/executionRun/runtime/providerLaunch';
import { reportRunProviderAuthorizationRefusal, type RunnerExecutionRunProviderPreparation, type RunProviderAuthorizationRefusal } from '@/daemon/agentRuntime/runnerExecutionRunProviderLaunch';
import { readMachineSignInForScopedSession } from '@/daemon/agentRuntime/readMachineSignIn';
import type { ExternalActionExecutionAuthorizationV1, ComposerRefV1, ConnectedAccountServiceKey, ConnectedServiceBindingsV2, ConnectedServiceCredentialRevisionV1, ConnectedServiceExecutionAuthorityV1, ConnectedServiceId, ConnectedServiceMaterializationIdentityV1, ConnectedServiceUsageSourceV1, ProviderAccountUsageSnapshotV1, MachineSessionTerminalAuthorityV1, QualifiedConnectedAccountServiceRef, ProviderAccountUsageRecordId, SessionContinuationResumePromptModeV1, SessionRunnerRestartDisabledReason, SessionRunnerRuntimeStateV1, SessionRunnerRuntimeStatusV2, SessionRunnerStatusGetRequestV1, SessionUsageLimitRecoveryV1 } from '@happier-dev/protocol';

import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';
import { TeamCredentialErrorCodeV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import type { TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol/teams';

import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { isRpcMethodNotAvailableError } from '@happier-dev/protocol/rpcErrors';
import { PluginUiArtifactDigestV1Schema } from '@happier-dev/protocol/plugins/ui/artifactIntegrity';
import { verifyPluginUiArtifactFileSetIntegrityV1 } from '@happier-dev/protocol/plugins/ui/artifactIntegrity';
import { COMPOSER_SOURCE_REF_PRIVATE_META_FIELD_V1 } from '@happier-dev/protocol/plugins/ui/composerRef';
import {
  type TerminalHostAdapter,
} from '@happier-dev/agents';
import { listQuotaUsablePoolMembers, readQuotaRecoveryProviderBindings, readQuotaRecoveryTrigger } from '../connectedServices/usageLimitRecovery/readQuotaRecoveryTrigger';
import { buildQualifiedConnectedAccountAuthGroupAccountUsageView } from '../connectedServices/accountGroups/switching/buildConnectedServiceAuthGroupSwitchStateFromAccountUsage';
import type { ResolvedContributionRegistry } from '@/plugins/projection/registry/types';
import { resolveAgentContributionQualifiedId } from '@/plugins/projection/registry/agentRoutingIdentity';
import {
  acquireAuthoritativePluginRuntimeRegistryLease,
  acquireExecutableAuthoritativePluginRuntimeRegistryLease,
} from '@/plugins/runtime/reload/runtimeLease';
import { authorizeDaemonSessionModelTransitionProviderTarget, authorizeSessionModelTransitionProviderTargetWithLease } from '@/providers/sessions/authorizeSessionModelTransitionTarget';



import { createCredentialedTargetActionCurrentIntent } from '@/session/actions/approvals/credentialedTargetActionCurrentIntent';

import { readCurrentCatalogHook } from '@/agent/catalog/runtimeEntry';
import {
  findCatalogEntry,
  isLegacyServiceKeyedCompatibilityCatalogAgent,
  readDeclaredCatalogConnectedServiceIds,
} from '@/agent/catalog/registry';
import {
  getConnectedServiceRuntimeAuthAdapter,
  classifyConnectedServiceRuntimeFailureForTarget,
  getConnectedServiceStateSharingDescriptor,
  resolveLegacyConnectedServiceRuntimeAuthFailureSourceRevisionThroughCatalog,
  resolveConnectedServiceGenerationApplicationScope,
  resolveConnectedServicePredictiveSoftSwitchCapability,
  resolveConnectedServiceMaterializedHomeRoot,
} from '@/daemon/connectedServices/catalogHooks';
import { projectMemberProviderNativeHome } from '@/daemon/connectedServices/materialize/materializeConnectedServicesForSpawn';
import { resolveConnectedServiceTargetMaterializedRoot } from '@/daemon/connectedServices/materialize/resolveConnectedServiceTargetMaterializedRoot';
import { HAPPIER_CONNECTED_SERVICE_TARGET_MATERIALIZED_ROOT_ENV_KEY } from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import { createConnectedServiceRuntimeAuthNativeHome } from '@/daemon/connectedServices/runtimeAuth/createRuntimeAuthNativeHome';
import type {
  CatalogAgentId,
} from '@/agent/catalog/types';
import { applyLocalSessionAccessTokenRenewal, createSessionConnectedServiceAuthTransport } from '@/session/runtime/control/transport';
import {
  DEFAULT_SESSION_TRANSCRIPT_FOLLOW_LEASE_IDLE_TTL_MS,
  createSessionTranscriptFollowLeaseRegistry,
} from '@/api/session/transcriptQueries';
import { executeLegacyDaemonPresetStart } from './executeLegacyDaemonPresetStart';
import { readRestrictedMachineCredentialScope } from '@/auth/restrictedMachineCredentialScope';
import { refuseAgentActionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { refuseByRequesterActionChoices } from '@/settings/accountSettings/withheldRequesterAccountSettings';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';

import { createLocalServicesDaemonRestartPreparation, createLocalServicesDaemonRuntimeActionExecutor } from '@/daemon/local/services/actions/runtimeActionExecutor';
import { createProjectServiceRelocationRoute } from '@/daemon/local/services/actions/projectServiceRelocationRoute';
import { createLocalServicesDaemonFeatureGate } from '@/daemon/local/services/featureGate';
import type { createManagedServicesOwner, ProjectManagedServiceHandle } from '@/plugins/runtime/invocation/services/managedServicesOwner';
import { createAccountServerActionDeps } from '@/api/accountServerActionDeps';
import { dispatchOriginalAccountAction, mintExternalActionExecutionAuthorization, verifyExternalActionExecutionAuthorizationCurrent } from '@/api/externalActionExecutionAuthorization';
import type { SessionSpawnDirectTargetTransport } from '@/session/actions/createCliActionDeps';
import type { ExternalSessionPluginAdmissionOwner } from '@/session/actions/externalSessions/pluginExternalSessionAdmissionOwner';
import type {
  ActionExecutorDeps,
  RuntimeActionExecute,
} from '@happier-dev/protocol/actions';
import { createAccountServerPatIntrospector } from '../auth/accountServerPatIntrospector';
import { createAccountServerPatCurrentnessReader, createAccountServerPatEncryptionAccessReader } from '../auth/accountServerPatEncryptionAccess';
import { createDaemonPatVerifier } from '../auth/daemonPatVerifier';
import {
  createDaemonExternalActionContributedApprovalReplay,
  createDaemonExternalActionContributedDefinitionLister,
  createDaemonExternalActionContributedInvoker,
} from '../externalActions/createDaemonExternalActionContributedInvoker';
import {
  createDaemonApprovalExecutionOriginCurrentnessFromCredentials,
  createDaemonExternalActionTargetResolver,
} from '../externalActions/daemonExternalActionTargetResolver';
import type { ExternalActionIngressOwner } from '@/rpc/handlers/externalAction';
import { createSignedRootActionApprovalAcknowledgement } from '@/daemon/externalActions/signedRootActionApproval';
import type { CurrentMachineExecutionOriginContext } from '@/api/machine/resolveCurrentMachineExecutionOriginContext';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { readSettings, readStoredCredentialsForServerId, sameStoredCredentials, type StoredCredentials } from '@/persistence';

import type { ConnectedServiceDaemonAuthBridgeRegistration } from '../connectedServices/daemonAuthBridgeTypes';
import type { DeviceLocalSecretStorage } from '../deviceLocalSecretStorage';

import {
  startDaemonControlServer,
  resolveTrackedAgentRuntimeDaemonServiceAuthority,
  type AgentRuntimeDaemonServiceRoutes,
} from '../controlServer';
import {
  createExtensionCdpControlTransport,
  type ExtensionCdpControlTransport,
} from '../browser/extensionBridge/extensionCdpControlTransport';
import { createDaemonSessionAccountActionExecutor } from '../agentRuntime/createDaemonSessionAccountActionExecutor';
import { createOnDaemonSessionStartupFailure } from '../sessions/onHappySessionWebhook';
import {
  AgentRuntimeDaemonModelTransitionAuthorizationResultV1Schema,
  AgentRuntimeDaemonTurnContributionsResultV1Schema,
  COMPOSER_STAGED_MEDIA_ADMISSION_SETTLEMENT_FIELD,
} from '@/agent/runtime/session/process/agentRuntimeRunnerProtocol';
import { AgentRuntimeDaemonServiceResponseV1Schema, EXECUTION_RUN_REQUESTER_REFUSED_CODE, REQUESTER_ADMITTED_FACTS_UNAVAILABLE } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { createRunnerExecutionRunSnapshots } from '../agentRuntime/runnerExecutionRunSnapshots';
import { RunnerDaemonPluginServiceOperationV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonPluginServicesProtocol';
import {
  RUNNER_MANAGED_SERVICES_CUSTODY_RPC_METHOD,
  RunnerManagedServicesCustodyResultV1Schema,
  createRunnerManagedServicesClient,
  type RunnerManagedServicesCustodyDispatchV1,
  type RunnerManagedProviderCustodyScopeV1,
} from '@/agent/runtime/session/process/runnerManagedServicesCustody';
import { deferSessionRpcEncryption, SessionRpcTransportUnavailableError } from '@/session/services/resolveSessionTransportContext';
import {
  preserveComposerAttachmentSelectionAcrossSessionInputTransformV1,
  validateSessionStructuredInputIngressV1,
} from '@/session/services/admitSessionStructuredInputV1';
import { finalizeComposerStagedMediaToSession } from '@/session/media/finalizeComposerStagedMediaToSession';
import { prepareComposerAttachmentDraftsForSendV1 } from '@/session/composer/prepareComposerAttachmentDraftsForSendV1';
import { garbageCollectUncommittedSessionMedia } from '@/session/media/garbageCollect';
import { settleComposerStagedMediaAdmissionV1 } from '@/session/media/settleComposerStagedMediaAdmission';
import { createActiveDaemonComposerMediaStageStore } from '@/transfers/staging/composerMediaStageStore';
import { callSessionRpc } from '@/session/transport/rpc/sessionRpc';
import { SESSION_AGENT_TERMINAL_OPS } from '@/daemon/sessionAgentTerminalRoute';
import type { MachineRpcHandlerDeps } from '@/api/machine/rpcHandlers';
import { createSessionConfigOptionEnvironmentOwner } from '@/api/machine/rpcHandlers.sessionConfigOptions';
import { withTrackedSessionRpcContext } from '../sessionEncryption/withTrackedSessionRpc';

import { createProviderLaunchResourceScope } from '@/providers/lifecycle/resourceScope';
import { traceRunPreparationPhase } from '@/providers/diagnostics';
import { createDaemonShutdownCancellationDomains } from './shutdownCancellationDomains';
import type { DaemonPluginChangeService } from '@/plugins/daemon/changeService';
import {
  resolveConnectedServiceAuthForSpawn,
  type ConnectedServiceQualifiedAuthGroupApi,
} from '../connectedServices/resolveConnectedServiceAuthForSpawn';
import { isValidConnectedServiceRunMaterializeToken } from '../connectedServices/runs/capabilityToken';
import { createExecutionRunConnectedServicesBridge, registerExecutionRunConnectedServicesTarget, type CreateExecutionRunConnectedServicesBridgeDeps } from '../connectedServices/runs/executionRunMaterialization';
import { createExecutionRunRequesterAccountAccess } from '../connectedServices/runs/requesterAccountContext';
import { assertLentProvider, assertLentProviderKey, withLentProvider } from '../providers/lentProvider';
import { createSessionLentConnectedAccountsReader, LentConnectedAccountsRefusedError, openLentConnectedAccounts } from '../connectedServices/sessionGrants/lentConnectedAccounts';
import { acknowledgeConnectedServiceLaunchGeneration, resolveConnectedServiceAuthForLaunch } from '../connectedServices/resolveConnectedServiceAuthForLaunch';
import { readExecutionRunConnectedServiceGenerationCurrent } from '../connectedServices/runs/executionRunGenerationAdmission';
import { createSpawnBindingAccountApi } from '../connectedServices/spawnBindingAccountApi';
import {
  reattestRunningExecutionRunConnectedServices,
  rehydrateLiveExecutionRunTargets,
} from '../connectedServices/runs/rehydrateExecutionRunTargets';
import { createExecutionRunRequesterHomePreparer } from '../connectedServices/runs/requesterHome';
import { createAdoptedExecutionRunRootCleanup } from '../connectedServices/runs/createAdoptedExecutionRunRootCleanup';
import { createExecutionRunConnectedServicesRunnerIdentityCapture } from '../connectedServices/runs/runnerIdentity';
import { resolveConnectedServiceMaterializedRootDir } from '../connectedServices/materialize/resolveConnectedServiceMaterializedRootDir';
import {
  createExecutionRunLiveWorkProducer,
  clearExecutionRunConnectedServicesCleanupReceipt,
  readRetainedExecutionRunRecord,
  listExecutionRunMarkersForRehydration,
} from '../executionRunRegistry';
import type { SimulatorInputLeaseManager } from '../devices/simulator/lease';
import type { SimulatorPreviewRoutes } from '../devices/simulator/previewRoutes.types';
import type { ComputerRequesterHost } from '../computer/requester';
import type { DevicesRoleActivation } from '../roles/devices/entry';
import { createMachineRoleActivationRuntime } from '../roles/machineRoleActivation';
import type { MachineRolesRuntime } from '../roles/machineRolesRuntime';

import { type BrowserDiagnosticsRoutes } from '../browser/diagnostics/routes';
import { type BrowserDiagnosticsActionRoutes } from '../browser/diagnostics/actionRoutes';



import { type BrowserDaemonControlRoutes } from '../browser/control/routes';
import { type BrowserContextRoutes } from '../browser/context/routes';
import type { ComputerRoutes } from '../computer/routes';
import type { ComputerRecordingOptions } from '../computer/recording';
import { type BrowserContextSource } from '../browser/context/source';






import type { ProvisionBrowserAutomationRuntime } from '../browser/actions/runtimeActionExecutor';
import { type BrowserAutomationRoutes } from '../browser/automation/routes';




import { type BrowserRecordingDaemonRuntime, type BrowserRecordingDaemonRuntimeOptions } from '../browser/recording/runtime';





import { type DesktopBrowserRecordingFrameCaptureInvoke } from '../browser/recording/adapters/nativeViewTransport';



import type { BrowserUiAutomationRouteOwner } from '../runtimeActionExecutor';
import type { BrowserRecordingRoutes } from '../browser/recording/routes';



export type { DaemonBrowserStoragePurgeOwner } from '@/daemon/browser/control/routePublication';
import type { createBrowserRoutePublication, DaemonBrowserStoragePurgeOwner } from '@/daemon/browser/control/routePublication';

import type { BrowserSidecarControlAdapterFactory } from '../browser/sidecar/controlAdapter';

import { type BrowserDaemonFeatureGate } from '../browser/featureGate';
import type { MachineLiveStreamCaptureRegistry } from '../peer/mediation/stream';
import {
  createLocalServicesDaemonRuntime,
  type LocalServicesDaemonRuntime,
} from '../local/services/runtime';
import { readLocalServiceWorkspaceFacts } from '../local/services/inventory/workspaces';
import { listSessionMarkers } from '../sessionRegistry';
import {
  fetchServerFeaturesSnapshot,
  readServerIdentityIdFromFeaturesSnapshot,
  type CliServerFeaturesSnapshot,
} from '@/features/serverFeaturesClient';
import { readServerFeaturesSnapshotForRead } from '@/features/serverFeaturesSnapshotStore';
import { resolveCliFeatureDecision } from '@/features/featureDecisionService';
import { createSessionHostPlacement } from '../sessionHost/daemonSessionHost';
import type { LocalServicesRuntimeActionRoutes } from '../local/services/actions/runtimeActionExecutor';
import type { DaemonLocalServicesMachineRpcRoutes } from '@/rpc/handlers/daemonLocalServices';
import type { LocalServicePreviewRoutes } from '../local/services/preview/routes';
import { createLocalServicePublicPreviewServerRoutes } from '../local/services/public/routes';
import { processIdentityMatches } from '@happier-dev/cli-common/processInstance';
import { getTemporaryRelayAccessOffer, inspectTemporaryRelayAccess, openTemporaryRelayAccess } from '@happier-dev/cli-common/relayAccess';
import { resolveHostedWebStaticAssetLifecycleSource } from '../local/services/plugins/staticAssets/source';
import { createOnChildExited, type ChildExit, type SessionNativeCredentialLifetimeAccount } from '../sessions/onChildExited';
import { collectEndedExecutionRunMarkers, type RetireRunnerOwnedState } from '../lifecycle/heartbeat';
import { isSessionTerminalPermanentlyUnavailable } from '../sessions/sessionTerminalSettlement';
import type { MachineSessionTerminalCaptureResponseV1 } from '@happier-dev/protocol/sessions/control/machineSessionTerminalV1';
import type { SkillStore } from '@/prompts/skills/store/skillStore';
import type { SkillUsageRecorder } from '@/prompts/skills/store/skillUsage';
import { resolveRecoveredSpawnNonceAdmission } from '../spawn/recoveredSpawnNonceAdmission';
import { applyTrackedSessionTurnLifecycle } from '../sessions/applyTrackedSessionTurnLifecycle';
import {
  isSessionRunnerActive as isSessionRunnerActiveInDaemon,
  probeSessionRunnerPresence,
  probeSessionRunnerServiceability,
  resolveSessionRunnerResumeDecision,
} from '../sessions/isSessionRunnerActive';
import {
  createStopSession,
  type StopSessionOptions,
} from '../sessions/stopSession';
import {
  registerSessionSpawnResourceCleanup,
  retireUpstreamAuthorityBeforeProcessStop,
  type SessionAttachCleanupByKey,
  type SpawnResourceCleanupByKey,
} from '../sessions/cleanupSessionResources';
import {
  isTerminalHostPhysicallyRetiredStopResult,
  type StopSessionResult,
} from '../sessions/stopSessionContract';
import { waitForExistingSessionExitIfStopRequested } from '../sessions/waitForExistingSessionExitIfStopRequested';
import { observePlannedRunnerRetirement, waitForTrackedRunnerProcessesExit } from '../sessions/waitForTrackedRunnerProcessesExit';
import { resolveTerminalHostRealizedMode } from '@/terminal/runtime/terminalMetadata';
import {
  resolveDisconnectedTerminalHostResumeGate,
  superviseDisconnectedTerminalHostCandidate,
  resolveTrackedSessionTerminalHostExitCandidate,
  shouldRetainTrackedTerminalHostExitMarker,
  superviseTrackedOptionalTerminalPresentation,
  type DisconnectedTerminalHostCandidate,
  type DisconnectedTerminalHostSupervisionResult,
} from '../sessions/disconnectedTerminalHostSupervision';
import { resolveTrackedSessionTerminalPresentation } from '../sessions/resolveTrackedSessionTerminalPresentation';
import { createDisconnectedTerminalHostResumeLifecycle } from './disconnectedTerminalHostResumeLifecycle';
import { resolveTrackedSessionCatalogAgentId, resolveTrackedSessionRuntimeAgentId } from '../sessions/resolveTrackedSessionCatalogAgentId';
import { findTrackedSessionByRunnerPid } from '../sessions/sessionReportCorrelation';
import { resolveTrackedSessionRunnerIdentity } from '../sessions/sessionReportCorrelation';
import {
  clearSessionMarkerConnectedServiceRestartIntent,
  keepScopedSessionStoppedByPerson,
  readSessionMarker,
  removeSessionMarker,
  removeSessionMarkerIfOwned,
  updateSessionMarkerActiveTurn,
  updateSessionMarkerHeldAgents,
} from '../sessionRegistry';
import { promoteForegroundDaemonServiceAuthority } from '../agentRuntime/promoteForegroundDaemonServiceAuthority';
import {
  readAgentRuntimeDaemonServiceAuthorityForVerifiedMarker,
  removeAgentRuntimeDaemonServiceAuthorityIfOwned,
  type AgentRuntimeDaemonServiceAuthorityRunnerIdentity,
} from '../agentRuntime/sessionBridgeAuthorization';
import { refreshTrackedRunnerAgentRuntimeDaemonServiceAuthority } from '../agentRuntime/refreshTrackedRunnerAgentRuntimeDaemonServiceAuthority';
import { createTrackedRunnerAgentRegistryAccess } from '../agentRuntime/trackedRunnerAgentRegistryAccess';

import {
  awaitTrackedRunnerAgentSessionOpen,
  recordTrackedRunnerAgentSessionOpenAttestation,
} from '../agentRuntime/runnerAgentSessionOpenAttestation';
import { persistProtectedRunnerOwnerMetadata } from '../agentRuntime/persistProtectedRunnerNativeSessionIdentity';
import { authorizeRunnerAgentNewTurn, authorizeRunnerAgentTurnAdmission, type RunnerSessionBrokeredTeamEndpoint } from '../agentRuntime/runnerAgentTurnAdmission';
import { attestRetainedAgentForVoice, createRunnerAgentDaemonFacetService } from '../agentRuntime/runnerAgentDaemonFacetService';
import { projectRunnerDaemonPluginServicesFailure, projectRunnerDaemonPluginServicesFailureDiagnostic } from '../agentRuntime/runnerDaemonPluginServicesHost';

import { authorizeTrackedRunnerAgentDaemonServiceOperation } from '../agentRuntime/authorizeTrackedRunnerAgentDaemonServiceOperation';
import { RunnerAgentDaemonFacetOperationV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonFacetProtocol';
import {
  resolveRetainedAgentSessionRealtimeVoiceAuthority,
  snapshotAgentSessionRealtimeVoiceProviders,
} from '@/agent/runtime/session/realtime/resolveAgentSessionRealtimeVoiceAuthority';
import {
  resolveAgentCompositionThroughRuntimeRegistry,
  resolvePluginToolPromptContributionsThroughRuntimeRegistry,
  transformAgentContextThroughPluginRuntimeRegistry,
  transformAgentRequestThroughRuntimeRegistry,
  transformSessionInputThroughRuntimeRegistry,
} from '@/plugins/runtime/hooks/execution/dispatchAgentTurnHooks';
import { loadRetainedAgentRuntimeLeaf, verifyRunnerAgentBindingAgainstGeneration, type RetainedRunnerAgentServiceBinding } from '@/plugins/runtime/runner/loadRetainedAgentRuntimeLeaf';
import { isActivatedExecutionRunFactoryBinding, type AgentExecutionRunRunnerBindingV1 } from '@/plugins/runtime/runner/agentSessionRunnerFactoryBinding';
import { projectManifestAgentContribution } from '@/plugins/projection/registry/projectManifestAgentContribution';

import { resolvePluginStorePaths } from '@/plugins/store/paths';

import { isPluginRunningSessionDispositionTarget } from '@/plugins/runtime/reload/controller';
import {
  createManagedServiceDurabilityOwner,
  observeManagedServiceProcessStartIdentity,
  type ManagedServiceDurabilityOwner,
} from '@/plugins/runtime/invocation/services/managedServiceDurability';
import {
  readManagedServiceEndpointProjectionCandidates,
  type ManagedServiceSessionBaseUrlResolver,
  type ManagedServiceSessionClientAccessResolver,
} from '@/plugins/runtime/invocation/services/managedServiceEndpointProjection';
import { executeRunnerManagedServiceEndpointProjectionBridgeOperation } from '@/plugins/runtime/invocation/services/runnerManagedServiceEndpointProjectionBridge';
import { createDaemonManagedServiceEndpointReadOwner } from '@/plugins/runtime/invocation/services/daemonManagedServiceEndpointReadOwner';
import { authorizeRunnerManagedProviderServerSupervision, authorizeRunnerManagedServiceSupervision } from '@/plugins/runtime/invocation/services/runnerManagedServiceSupervisionAuthorization';
import { resolveRunnerManagedServiceDeclaredSecret } from '@/plugins/runtime/invocation/services/runnerManagedServiceDeclaredSecretAuthority';
import { isPluginError, PluginError } from '@happier-dev/plugin-sdk';
import { TeamCredentialDirectMaterialOperationError } from '@happier-dev/protocol/teams/credentials/directMaterialOpenerV1';

import type { TrackedSession } from '../types';
import {
  ConnectedServiceRuntimeRegistry,
  type ConnectedServiceRuntimeTarget,
} from '../connectedServices/runtimeRegistry/registry';
import { applyConnectedServiceProjectionCredentialUpdate } from '../connectedServices/refresh/applyConnectedServiceProjectionCredentialUpdate';
import { computeConnectedServiceAccessTokenFingerprint } from '../connectedServices/refresh/credentialFreshness/tokenFingerprint';
import { createSessionConnectedServiceRuntimeAuthRefreshHandler } from '../connectedServices/sessionRuntimeAuthRefresh';
import type {
  SpawnSessionOptions,
  SpawnSessionResult,
} from '@/session/shared/spawnSessionContract';
import { SPAWN_SESSION_ERROR_CODES, projectSpawnValidationFailure, projectDaemonSpawnUnavailable, projectRequesterSessionCustodyLaunchError, projectSessionRunnerLaunchAdmissionFailure } from '@/session/shared/spawnSessionContract';
import { isOldLayoutKeptForWaitingMessage, updateSessionMetadataWithRetry } from '@/session/metadata/updateSessionMetadataWithRetry';
import { resolveSessionMachineWorkspacePath } from '@/session/machineControlLocality';
import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import { createManagedSessionDirectories } from '@/session/creation/managedSessionDirectories';
import { fetchSessionByIdCompat } from '@/session/transport/http/sessionsHttp';
import { observePublishedTerminalHostAttachments, readTerminalHostAttachmentInfo } from '@/terminal/attachment/terminalAttachmentInfo';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { fetchAccountEncryptionCurrentness } from '@/api/client/connectedServiceCredentialApi';
import { peekObservedAccountEncryptionCurrentness, readAccountEncryptionCurrentnessForRead } from '@/api/client/accountEncryptionCurrentnessObservation';

import {
  persistUsageLimitRecoveryFieldDurably,
} from '@/session/usageLimitRecoveryControls/persistUsageLimitRecoveryFieldDurably';
import { sendSessionContinuationMessage } from '@/daemon/connectedServices/continuation/sendSessionContinuationMessage';
import type { executeSpawnSessionRequest } from './executeSpawnSessionRequest';
import { refreshAccountSettingsForDaemonRequest } from './accountSettingsFreshness';
import { isScopedSessionLaunch, readScopedSessionRequester } from '../spawn/scopedSessionLaunch';
import { forgetStartRole } from '../sessions/scopedSessionRole';
import { prepareRunnerProviderTransition } from '../spawn/prepareRunnerProviderTransition';
import { normalizeDaemonBackendTargetV2Input } from '../backendTargetRouting';
import { createSpawnConcurrencyGate } from '../spawn/createSpawnConcurrencyGate';
import { createForegroundAgentRuntimeAdmissionOwner } from '../agentRuntime/foregroundAdmission';
import {
  createExternalSessionHostOperationOwner,
  type ExternalSessionHostOperationOwner,
  type ExternalSessionHostOperationSet,
} from '@/session/external/hostOperationOwner';
import {
  prepareForegroundAgentRuntimeAdmission,
  type PrepareForegroundAgentRuntimeAdmissionDependencies,
} from '../agentRuntime/prepareForegroundAdmission';
import { isPidSafeHappySessionProcess } from '../pidSafety';
import {
  computeDaemonSpawnRequestKey,
  createSpawnRequestCoalescer,
} from '../spawn/spawnRequestCoalescer';
import { resolveExistingRunnerWorkspaceConflict, resolveExistingSessionSpawnPreGate } from '../spawn/resolveExistingSessionSpawnPreGate';
import {
  createSessionRunnerRespawnManager,
  isCurrentDefiniteSessionStartupFailure,
  type SessionRunnerRespawnManager,
  type SessionRunnerRespawnTerminalReason,
} from '../processSupervision/sessionRunnerRespawn';
import type { ConnectedServiceRefreshCoordinator, ConnectedServiceSettledRenewal } from '../connectedServices/refresh/ConnectedServiceRefreshCoordinator';
import type { ConnectedServiceQuotaRecoveryCreditConsumeResult, ConnectedServiceQuotasCoordinator } from '../connectedServices/quotas/ConnectedServiceQuotasCoordinator';
import { ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore } from '../connectedServices/accountGroups/quotas/ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore';
import { ConnectedServiceAuthGroupGenerationConsumer } from '../connectedServices/accountGroups/generation/ConnectedServiceAuthGroupGenerationConsumer';
import { readConnectedServiceProviderAdoptedAuthGroupGenerationsFromMetadata } from '../connectedServices/accountGroups/generation/pendingGenerationMetadata';
import {
  hasConnectedServiceAuthGroupGenerationScope,
  reconcileConnectedServiceAuthGroupGenerationForRuntimeTarget,
  reconcileConnectedServiceDirectCredentialRevisions,
} from '../connectedServices/accountGroups/generation/reconcileConnectedServiceAuthGroupGenerations';
import {
  fetchConnectedServiceProjectionForSession,
  parseConnectedServiceProjectionSnapshot,
  publishObservedConnectedServiceProjectionThenApply,
  type ConnectedServiceProjectionSnapshot,
} from '../connectedServices/accountGroups/generation/connectedServiceProjectionSnapshot';
import {
  ConnectedAccountRequestAuthError,
  createConnectedAccountRequestAuthService,
  type ConnectedAccountRequestAuthBindingAuthority,
  type ConnectedAccountRequestAuthResolvedBinding,
  type RequestAuthQuotaFailureOutcome,
  type ConnectedAccountRequestAuthSubject,
} from '../connectedServices/requestAuth/ConnectedAccountRequestAuthService';
import {
  createConnectedAccountRequestAuthSubjectRegistry,
  type ConnectedAccountRequestAuthSubjectRegistry,
} from '../connectedServices/requestAuth/ConnectedAccountRequestAuthSubjectRegistry';
import {
  inspectConnectedAccountRequestAuthCapabilityFile,
  type ConnectedAccountRequestAuthCapabilityDescriptor,
} from '../connectedServices/requestAuth/capabilityFile';
import {
  resolveQualifiedPurposeBindingSnapshotForAgentSpawn,
  resolveQualifiedRequestAuthPurposeBindingsFromSnapshot,
} from '../connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import {
  scopeConnectedAccountSessionPurposeBindingLease,
  type ConnectedAccountPurposeBindingOwner,
} from '../connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { resolveConnectedAccountRequestAuthCapabilityPath } from '@happier-dev/agents/request-auth';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';


import { createAgentProviderCatalogObservationService } from '@/providers/probe/agentCatalogObservation';
import {
  applyConnectedAccountRequestAuthRecovery,
  refreshExpiredConnectedAccountRequestAuthReplacement,
  type ConnectedAccountRequestAuthRecoveryInput,
  type ConnectedAccountRequestAuthTemporaryRetry,
  type ConnectedAccountRequestAuthTemporaryRetryRecordResult,
} from '../connectedServices/requestAuth/ConnectedAccountRequestAuthRecovery';
import {
  materializeFirstPartyConnectedAccountHeaders,
  resolveFirstPartyConnectedAccountBinding,
  resolveFirstPartyConnectedAccountServiceId,
} from '../connectedServices/requestAuth/firstPartyConnectedAccountRequestAuthAdapter';
import {
  resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey,
  resolveFirstPartyQualifiedConnectedAccountServiceForLegacyServiceInput,
  resolveQualifiedConnectedAccountServiceForIngressServiceId,
} from '@/plugins/projection/registry/connectedAccountPurposeCompatibility';
import type { QualifiedConnectedAccountEstablishedRuntimeOwner } from '../connectedServices/qualifiedConnectedAccountEstablishedRuntimeOwner';
import { resolveSharedGenerationApplicationProof } from '../connectedServices/accountGroups/generation/resolveSharedGenerationApplicationProof';
import {
  buildConnectedServiceAuthGroupCommittedGenerationFact,
  buildConnectedServiceAuthGroupTargetEpochIdentity,
  type ConnectedServiceCommittedGenerationApplyResult,
  type ConnectedServiceGenerationExecutionAuthority,
} from '../connectedServices/sessionAuthSwitch/connectedServiceAuthSwitchOutcome';
import { buildProviderInputGenerationEpochId } from '@/agent/runtime/session/input/providerInputGenerationAdmission';
import {
  callSessionProviderInputAdmission,
  clearProviderInputAdmissionAfterDurableAdoption,
  continueProviderInputAdmissionReconciliationAfterLifecycleFence,
  createProviderInputAdmissionRecordTracker,
  requestProviderInputAdmissionWhenReady,
  type ProviderInputAdmissionRequest,
} from './providerInputAdmissionRuntime';
import {
  InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry,
  type ConnectedServiceAuthGroupGenerationApplyFailure,
  type ConnectedServiceAuthGroupGenerationApplyResult,
} from '../connectedServices/accountGroups/switching/ConnectedServiceAuthGroupSwitchCoordinator';
import {
  createProviderAccountUsagePersistenceScheduler,
  flushProviderAccountUsagePersistenceForTrackedSessions,
  ProviderAccountUsageSourceQualificationError,
} from '../connectedServices/accountUsage/persistence';
import {
  recordProviderAccountUsageAdoptionForSession,
  recordProviderAccountUsageSnapshotForSession,
} from '../connectedServices/accountUsage/recordProviderAccountUsageSnapshotForSession';
import { normalizeAcquiredProviderAccountUsageSnapshot } from '../connectedServices/accountUsage/acquiredSnapshot';
import type { QualifiedProviderAccountUsagePersistenceTarget } from '../connectedServices/accountUsage/persistence';
import {
  createProviderAccountUsageStore,
  isProviderAccountUsageStoreMutationAccepted,
  type ProviderAccountUsageStore,
} from '../connectedServices/accountUsage/store';
import { createProviderAccountUsageStores } from '../connectedServices/accountUsage/scope';
import { buildConnectedServiceRuntimeAuthSwitchAttemptLogContext } from '../connectedServices/runtimeAuth/buildConnectedServiceRuntimeAuthSwitchAttemptLogContext';
import { commitConnectedServiceAccountSwitchSessionEvent } from '../connectedServices/runtimeAuth/commitConnectedServiceAccountSwitchSessionEvent';
import type { DaemonSessionMutationCustody } from '../connectedServices/usageLimitRecovery/createDaemonUsageLimitRecoveryMutationCustody';
import { buildRuntimeAuthRecoveryAttemptTransitionLocalId, readRuntimeAuthRecoveryTranscriptLine } from '../connectedServices/runtimeAuth/projection/connectedServiceRuntimeAuthRecoveryProjection';
import { createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator } from '../connectedServices/runtimeAuth/createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator';
import type { QualifiedConnectedAccountV4Support } from '../connectedServices/qualifiedConnectedAccountV4Support';
import {
  authorizeConnectedServiceRuntimeAuthFailureSource,
  handleConnectedServiceRuntimeAuthFailureForSession,
  type RuntimeAuthFailureSourceAuthorization,
} from '../connectedServices/runtimeAuth/handleConnectedServiceRuntimeAuthFailureForSession';
import { resolveCurrentRuntimeAuthFailureSource } from '../connectedServices/runtimeAuth/resolveCurrentRuntimeAuthFailureSource';
import { resolveRuntimeAuthFailureSourceProfile } from '../connectedServices/runtimeAuth/resolveRuntimeAuthFailureSourceProfile';
import { resolveProviderAccountUsageSourceProfile } from '../connectedServices/accountUsage/resolveProviderAccountUsageSourceProfile';
import { createConnectedServiceSessionAuthSwitchCore } from '../connectedServices/runtimeAuth/connectedServiceSessionAuthSwitchCore';
import { shouldCommitAutomaticGroupApplySessionEvent } from '../connectedServices/runtimeAuth/automaticGroupApplySessionEvents';
import {
  type RuntimeAuthRecoveryScheduler,
  type RuntimeAuthRecoveryDiagnostic,
  type RuntimeAuthRecoveryVisibleEventDelivery,
} from '../connectedServices/runtimeAuth/RuntimeAuthRecoveryScheduler';
import { createRuntimeAuthRecoverySchedulerForDaemon } from '../connectedServices/runtimeAuth/createRuntimeAuthRecoverySchedulerForDaemon';
import { ConnectedServiceTemporaryThrottleRetryScheduler } from '../connectedServices/runtimeAuth/temporaryThrottleRetryScheduler';
import { readTemporaryThrottleUsageLimitReadiness } from '../connectedServices/runtimeAuth/readTemporaryThrottleUsageLimitReadiness';
import { recoverConnectedServiceRuntimeFailure, readConnectedServiceRuntimeAuthFailureSourceBinding } from '../connectedServices/runtimeAuth/handleConnectedServiceRuntimeAuthFailure';
import { connectedServiceRecoveryScopeKey } from '../connectedServices/runtimeRegistry/target';
import {
  resolveInactiveTemporaryThrottleResumeSource,
  type TemporaryThrottleResumeSource,
} from '../connectedServices/runtimeAuth/resolveInactiveTemporaryThrottleResumeSource';
import type {
  ConnectedServiceProviderOutcomeTarget,
  ConnectedServiceRuntimeFailureClassification,
} from '../connectedServices/runtimeAuth/types';
import { sanitizeConnectedServiceRuntimeFailureClassification } from '../connectedServices/runtimeAuth/sanitizeConnectedServiceRuntimeFailureClassification';
import { isConnectedServiceAuthGroupLimiterFailureKind } from '../connectedServices/accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { createConnectedServicePredictiveSwitchGuard } from '../connectedServices/accountGroups/switching/connectedServicePredictiveSwitchGuard';
import type { PredictiveSoftSwitchCapability } from '../connectedServices/accountGroups/switching/predictiveSoftSwitchPolicy';
import {
  isConnectedServiceRestartSignalStaleProcessError,
  requestConnectedServiceSessionRestartSignal,
  type ConnectedServiceDaemonRestartDiagnosticInput,
  type ConnectedServiceDaemonRestartDiagnosticRecord,
} from '../connectedServices/sessionAuthSwitch/requestConnectedServiceSessionRestartSignal';
import {
  createConnectedServiceSwitchDeferralQueue,
  type ConnectedServiceSwitchTarget,
} from '../connectedServices/sessionAuthSwitch/connectedServiceSwitchDeferralQueue';
import {
  CONNECTED_SERVICE_TURN_LIFECYCLE_SOURCE_CUTOVER_BLOCK,
  connectedServiceTurnLifecycleContinue,
} from '../connectedServices/connectedServiceTurnLifecycleContract';
import { requestPlannedRunnerRestart } from '../plannedRunnerRestart/requestPlannedRunnerRestart';
import { endRunnersWithoutTheirSignIn, restartStaleRunnersAfterDaemonStart } from '../plannedRunnerRestart/restartStaleRunnersAfterDaemonStart';
import { buildSessionRunnerProviderBindingRestartRequestV2 } from '@happier-dev/protocol/sessions/control/sessionRunnerRestartV2';
import { readSessionRunnerRuntimeStateForRestartV1 } from '@happier-dev/protocol/sessions/control/sessionRunnerRuntimeV1';
import { prepareProviderLaunch } from '@/providers/lifecycle/prepareLaunch';
import { createVersionRuntimeRefreshAttemptHandoff, type PreparedConnectedAccountModelRestart } from '../plannedRunnerRestart/versionRuntimeRefreshAttemptHandoff';
import { buildVersionRuntimeRefreshTerminalCompletion } from '../plannedRunnerRestart/buildVersionRuntimeRefreshTerminalCompletion';
import type {
  PlannedRunnerRestartNotSignaledReason,
  PlannedRunnerRestartSignalGateResult,
  RestartSessionRunnerRequest,
  RestartSessionRunnerResult,
} from '../plannedRunnerRestart/types';
import {
  captureRunnerRestartIdentityWitness,
  summarizeSessionRunnerEndpoint,
  restartAllSessionRunnersOnCurrentRuntime,
  restartSessionRunnerForRequestAuthSourceCutover,
  restartSessionRunnerOnCurrentRuntime,
  type RestartSessionRunnerCompletion,
} from '../plannedRunnerRestart/restartSessionRunnerOnCurrentRuntime';
import {
  resolveRequestAuthSourceCutoverRequirement,
  type RequestAuthSourceCutoverRequirement,
} from '../plannedRunnerRestart/requestAuthSourceCutover';
import {
  resolveCurrentSessionRunnerLaunchIdentity,
  resolveSessionRunnerEntrypointIdentityFromProcessCommand,
} from '../sessionRunnerRuntime/resolveRunnerEntrypointIdentity';
import { resolveTrackedProcessVersionState, resolveSessionRunnerRuntimeState, resolveTrackedSessionRunnerActivity } from '../sessionRunnerRuntime/resolveRuntimeState';
import { shouldRefreshSessionRunnerResumeIdentity } from '../sessionRunnerRuntime/resolveRestartEligibility';
import { resolveSessionRunnerRuntimeStatusV2 } from '../sessionRunnerRuntime/resolveRuntimeStatusV2';
import { resolveAuthoritativeTrackedRunnerAgentRuntimeCurrentness } from '../sessionRunnerRuntime/resolveAgentRuntimeCurrentness';
import { logConnectedServiceDaemonRestartDiagnostic } from './logConnectedServiceDaemonRestartDiagnostic';
import {
  nudgeAlreadyRunningExistingSessionPendingQueue as nudgeSessionPendingQueueWithCredentials,
  probeAlreadyRunningExistingSessionServiceability as probeSessionServiceabilityWithCredentials,
} from './pendingQueueNudge';
import {
  applyTerminalControlServiceabilityProjection,
  resolveRunnerTerminalControlServiceabilityEvidence,
} from './terminalControlServiceabilityProjection';
import { publishReportedTerminalControlServiceability } from './publishReportedTerminalControlServiceability';
import { retireExactTerminalControlServiceability, retireStoppedPlainRunnerControlServiceability, type TerminalControlServiceabilityRetirementTarget } from '../sessions/retireTerminalControlServiceability';
import { executeTerminalHostDisposition } from '@/terminal/attachment/terminalHostDisposition';
import { recoverStrandedTerminalControlServiceability } from '../sessions/recoverStrandedTerminalControlServiceability';


import { materializeSessionConnectedServiceRuntimeAuthSelection } from '../connectedServices/sessionAuthSwitch/materializeSessionConnectedServiceRuntimeAuthSelection';
import { createSessionConnectedServiceAuthHotApply } from '../connectedServices/sessionAuthSwitch/sessionConnectedServiceAuthHotApply';

import {
  createSessionConnectedServiceAccountAdoptionVerifier,
} from '../connectedServices/sessionAuthSwitch/sessionConnectedServiceAccountAdoptionVerification';
import { readConnectedServiceChildSelectionsFromEnv } from '../connectedServices/connectedServiceChildEnvironment';
import { SessionConnectedServiceAuthSwitchReceiptSchema } from '@happier-dev/protocol/connect/sessionConnectedServiceAuthSwitch';
import { createSessionConnectedServiceAuthOptionsReader } from '../connectedServices/sessionAuthSwitch/readSessionConnectedServiceAuthOptions';
import { parseConnectedServiceBindingSelections } from '../connectedServices/parseConnectedServicesBindings';
import {
  applyConnectedServiceAuthGenerationToTrackedSession,
  switchSessionConnectedServiceAuth,
  type SessionConnectedServiceAuthSwitchDiagnostics,
} from '../connectedServices/sessionAuthSwitch/switchSessionConnectedServiceAuth';
import {
  applyConnectedServiceCredentialUpdate,
  readConnectedServiceCredentialApplicationState,
} from '../connectedServices/sessionAuthSwitch/credentialApplicationState';
import { resolveTrackedConnectedServiceSwitchContinuityContext, resolveTrackedConnectedServiceVendorResumeId } from '../connectedServices/sessionAuthSwitch/resolveTrackedConnectedServiceSwitchContinuityContext';
import { handleProviderObservedSessionAccount } from '../connectedServices/sessionAuthSwitch/reconcileProviderObservedSessionAccount';
import { resolveCommittedGenerationFromRuntimeAuthRecovery } from '../connectedServices/sessionAuthSwitch/resolveCommittedGenerationFromRuntimeAuthRecovery';
import { dispatchConnectedServiceAccountSwitchNotificationAsync } from '../connectedServices/notifications/dispatchConnectedServiceAccountSwitchNotification';
import { resolveDaemonCatalogAgentIdFromBackendTarget } from '../backendTargetRouting';
import type { SshTunnelSupervisor } from '../ssh/tunnels';
import type { ConnectedServiceGroupHomeCleanupScheduler } from '../connectedServices/homes/ConnectedServiceGroupHomeCleanupScheduler';


import { disposeSessionHookArtifactsForSession } from '@/plugins/runtime/hooks/session/service';
import { dispatchPluginHookEvent } from '@/plugins/runtime/hooks/execution/dispatchPluginHookEvent';
import { disposeTerminalAttachmentInfoForSession } from '@/terminal/attachment/terminalAttachmentInfo';
import {
  createConnectedServiceContinuationMessageDispatcher,
} from '../connectedServices/continuation/createConnectedServiceContinuationMessageDispatcher';
import {
  createConnectedServiceProviderActivityProofRecorder,
  isProviderActivityTurnLifecycleEvent,
} from '../connectedServices/recovery/providerActivityProofRecorder';
import { verifyProviderActivityOutcome } from '../connectedServices/recovery/verifyProviderActivityOutcome';
import { namesNoConnectedAccounts, omitAccountsReplacedAtStart, resolveTrackedConnectedServiceBindingsRaw } from '../connectedServices/trackedSessionConnectedServiceBindings';

import { createDaemonRunnerInvocationServices, type OpenRunnerAccountConnectionProviderBrokerAccess } from '@/daemon/agentRuntime/invocationServices';
import { acquireWorkflowRequesterCredentials } from '@/daemon/workflows/requesterCustody';
import type { createDaemonExternalActionExecution, DaemonExternalActionExecutorFactory } from '@/daemon/externalActions/execution';
import { createRequesterAccountOperationContext, requiresPortableSessionSpawnServerIdentity } from '@/daemon/externalActions/executionAdmission';

type ShutdownSource = 'happier-app' | 'happier-cli' | 'os-signal' | 'exception';
type HostedWebStaticAssetSyncReason =
  | 'startup'
  | 'session_spawned'
  | 'session_webhook'
  | 'session_exit';
type ConnectedServicePreTurnSwitchCoordinator = NonNullable<
  Parameters<
    typeof resolveConnectedServiceAuthForSpawn
  >[0]['authGroupSwitchCoordinator']
>;
type ConnectedServicePreTurnSwitchInput = Parameters<
  ConnectedServicePreTurnSwitchCoordinator['switchBeforeTurn']
>[0];
type ConnectedServicePreTurnSwitchResult = Awaited<
  ReturnType<ConnectedServicePreTurnSwitchCoordinator['switchBeforeTurn']>
>;

function resolvePositiveIntEnv(
  raw: string | undefined,
  fallback: number,
  bounds: { min: number; max: number },
): number {
  const value = (raw ?? '').trim();
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(bounds.max, Math.max(bounds.min, parsed));
}

function resolveTrackedSessionNotificationTitle(
  tracked: TrackedSession | null | undefined,
): string | null {
  return getSessionNotificationTitle(
    () => tracked?.happySessionMetadataFromLocalWebhook ?? null,
  );
}

function verifyHostedWebStaticAssetArtifact(
  input: Readonly<{
    files: readonly Readonly<{
      relativePath: string;
      bytes: Uint8Array;
    }>[];
    digest: string;
  }>,
): Readonly<{ ok: true }> | Readonly<{ ok: false; reasonCode: string }> {
  const digest = PluginUiArtifactDigestV1Schema.safeParse(input.digest);
  if (!digest.success) {
    return { ok: false, reasonCode: 'digest_invalid' };
  }
  const result = verifyPluginUiArtifactFileSetIntegrityV1({
    files: input.files,
    integrity: {
      digest: digest.data,
      pluginId: 'hosted-web-static-assets',
      contributionId: 'static-asset-file-set',
      artifactKind: 'hostedWebAsset',
    },
  });
  if (result.ok) {
    return { ok: true };
  }
  return { ok: false, reasonCode: result.reasonCode };
}

async function resolveOwnedRetainedDevRequestAuthCapabilityPaths(
  input: Readonly<{
    tracked: TrackedSession;
    agentId: CatalogAgentId;
    bindings: ConnectedServiceBindingsV2;
  }>,
): Promise<readonly string[]> {
  const childSelections = readConnectedServiceChildSelectionsFromEnv(
    input.tracked.spawnOptions?.environmentVariables ?? {},
  );
  const paths = new Set<string>();
  for (const [serviceIdRaw, binding] of Object.entries(
    input.bindings.bindingsByServiceId,
  )) {
    if (binding.source !== 'connected') continue;
    const serviceId = serviceIdRaw as ConnectedServiceId;
    const childSelection = childSelections?.get(serviceId) ?? null;
    const selection =
      binding.selection === 'profile'
        ? {
            kind: 'profile' as const,
            serviceId,
            profileId: binding.profileId,
          }
        : childSelection?.kind === 'group' &&
            childSelection.groupId === binding.groupId
          ? childSelection
          : null;
    if (!selection) continue;
    const profileId =
      selection.kind === 'profile'
        ? selection.profileId
        : selection.activeProfileId;
    const materializedRoot = await readCurrentCatalogHook(input.agentId, entry => resolveConnectedServiceMaterializedHomeRoot(
      input.agentId,
      {
        activeServerDir: configuration.activeServerDir,
        serviceId,
        profileId,
        selection,
      },
      entry,
    ));
    if (!materializedRoot) continue;
    paths.add(
      resolveConnectedAccountRequestAuthCapabilityPath(materializedRoot),
    );
  }
  return [...paths];
}

let lastTerminalControlServiceabilityObservation = 0;

function nextTerminalControlServiceabilityObservation(): number {
  lastTerminalControlServiceabilityObservation = Math.max(
    Date.now(),
    lastTerminalControlServiceabilityObservation + 1,
  );
  return lastTerminalControlServiceabilityObservation;
}

async function publishTerminalControlServiceabilityWithCredentials(
  input: Readonly<{
    credentials: Parameters<
      typeof updateSessionMetadataWithRetry
    >[0]['credentials'];
    happyHomeDir: string;
    sessionId: string;
    currentness?: Parameters<
      typeof updateSessionMetadataWithRetry
    >[0]['currentness'];
    serviceability:
      | Awaited<ReturnType<typeof probeSessionServiceabilityWithCredentials>>
      | Readonly<{
          state: 'recoverable_unservable' | 'unknown';
          reason: string;
        }>;
  }>,
): Promise<boolean> {
  const observedAt = nextTerminalControlServiceabilityObservation();
  const attachment = await readTerminalHostAttachmentInfo({
    happyHomeDir: input.happyHomeDir,
    sessionId: input.sessionId,
  });
  if (!attachment || attachment.version === 1) return false;
  const evidence = resolveRunnerTerminalControlServiceabilityEvidence({
    serviceability: input.serviceability,
    attachmentId: attachment.attachmentId,
    observedAt,
  });
  const rawSession = await fetchSessionByIdCompat({ reason: 'session-control',
    token: input.credentials.token,
    sessionId: input.sessionId,
  });
  if (!rawSession) return false;
  if (isOldLayoutKeptForWaitingMessage(rawSession)) return false;
  const attachmentBeforeUpdate = await readTerminalHostAttachmentInfo({
    happyHomeDir: input.happyHomeDir,
    sessionId: input.sessionId,
  });
  if (
    !attachmentBeforeUpdate ||
    attachmentBeforeUpdate.version === 1 ||
    attachmentBeforeUpdate.attachmentId !== attachment.attachmentId
  )
    return false;
  await updateSessionMetadataWithRetry({
    token: input.credentials.token,
    credentials: input.credentials,
    sessionId: input.sessionId,
    rawSession,
    currentness: input.currentness,
    updater: (metadata) =>
      applyTerminalControlServiceabilityProjection({ metadata, evidence }),
  });
  return true;
}

function stripComposerSourceRefPrivateMetaField(
  meta: Record<string, unknown>,
): Record<string, unknown> {
  const {
    [COMPOSER_SOURCE_REF_PRIVATE_META_FIELD_V1]: _discardedSourceComposerRef,
    ...metaWithoutPrivateSourceRef
  } = meta;
  return metaWithoutPrivateSourceRef;
}

function readComposerSourceRefAndStripPrivateMetaField(
  meta: Record<string, unknown>,
): Readonly<{
  meta: Record<string, unknown>;
  sourceComposerRef?: ComposerRefV1;
}> {
  const rawSourceComposerRef = meta[COMPOSER_SOURCE_REF_PRIVATE_META_FIELD_V1];
  const metaWithoutPrivateSourceRef =
    stripComposerSourceRefPrivateMetaField(meta);
  if (rawSourceComposerRef === undefined) {
    return { meta: metaWithoutPrivateSourceRef };
  }
  const parsed = ComposerRefV1Schema.safeParse(rawSourceComposerRef);
  if (!parsed.success) {
    throw new PluginError({
      code: 'composer_attachment_source_ref_invalid',
      message:
        'Composer attachment finalization received an invalid source Composer reference',
    });
  }
  return {
    meta: metaWithoutPrivateSourceRef,
    sourceComposerRef: parsed.data,
  };
}

async function publishProviderAccountUsageRecordIdToSessionMetadata(
  input: Readonly<{
    token: string;
    credentials: Parameters<
      typeof updateSessionMetadataWithRetry
    >[0]['credentials'];
    sessionId: string;
    recordId: ProviderAccountUsageRecordId | string;
  }>,
): Promise<void> {
  const rawSession = await fetchSessionByIdCompat({ reason: 'session-control',
    token: input.token,
    sessionId: input.sessionId,
  });
  if (!rawSession) {
    throw new Error('session_not_found');
  }
  await updateSessionMetadataWithRetry({
    token: input.token,
    credentials: input.credentials,
    sessionId: input.sessionId,
    rawSession,
    updater: (metadata) =>
      writeProviderAccountUsageRecordIdToMetadata(metadata, {
        recordId: input.recordId,
        updatedAtMs: Date.now(),
      }),
  });
}

export async function commitConnectedServiceHotApplyRuntimeTarget(
  input: Readonly<{
    tracked: TrackedSession;
    groupApplicationTarget?: ConnectedServiceRuntimeTarget;
    agentId: CatalogAgentId;
    materializationIdentity: ConnectedServiceMaterializationIdentityV1;
    registry: ConnectedServiceRuntimeRegistry;
    acceptedConnectedServicesBindingsRaw: ConnectedServiceBindingsV2;
    acceptedConnectedServiceSelectionsEnv: Readonly<Record<string, string>>;
    afterRegister?: (
      registration: Readonly<{
        previousTarget: ConnectedServiceRuntimeTarget | null;
        registeredTarget: ConnectedServiceRuntimeTarget;
      }>,
    ) => void | Promise<void>;
  }>,
): Promise<void> {
  let previousTarget: ConnectedServiceRuntimeTarget | null = null;
  let registeredTarget: ConnectedServiceRuntimeTarget | null = null;
  try {
    previousTarget = input.registry.getSessionTarget(input.tracked.pid, input.tracked.happySessionId, input.tracked.trackingKey);
    input.registry.registerTarget({
      pid: input.tracked.pid,
      spawnTrackingKey: input.tracked.trackingKey,
      agentId: input.agentId,
      sessionId: input.tracked.happySessionId,
      sessionDirectory: input.tracked.spawnOptions?.directory,
      materializationKey: input.materializationIdentity.id,
      connectedServiceMaterializationIdentityV1: input.materializationIdentity,
      connectedServicesBindingsRaw: input.acceptedConnectedServicesBindingsRaw,
      connectedServiceSelectionsEnv:
        input.acceptedConnectedServiceSelectionsEnv,
    }, { groupApplicationTarget: input.groupApplicationTarget });
    registeredTarget = input.registry.getSessionTarget(input.tracked.pid, input.tracked.happySessionId, input.tracked.trackingKey);
    if (!registeredTarget) {
      throw new Error(
        'Connected-service runtime target registration was unavailable after hot apply',
      );
    }
    await input.afterRegister?.({ previousTarget, registeredTarget });
  } catch (error) {
    if (registeredTarget) input.registry.unregisterTarget(registeredTarget);
    throw error;
  }
}

export async function startDaemonSessionControlRuntime(
  params: Readonly<{
    agentIsolation?: import('@/daemon/agentIsolation/agentIsolationLaunchPolicy').HostAgentIsolationLaunchContext;
    observeSessionScopeExit?: (tracked: TrackedSession) => Promise<void>;
    subscribeSessionHostHomeFeatures?: import('@/daemon/sessionHost/daemonSessionHost').SessionHostHomeFeaturesSource['subscribe'];
    readMachineResourcesPolicy?: import('@/processes/toolIdleTimeouts').MachineResourcesPolicyReader;
    readSpawnFailureLimits?: import('@/processes/spawnFailure/classifySpawnFailure').SpawnFailureLimitsReader;
    readDoctorResourceVitals?: Parameters<typeof startDaemonControlServer>[0]['readDoctorResourceVitals'];
    extensionBridge?: ExtensionCdpControlTransport;
    readMachine?: (machineId: string, options?: Readonly<{ signal?: AbortSignal }>) => Promise<import('@/api/types').Machine | null>;
    listActionFormConnectedAccountOptions?: import('@/daemon/connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime').DaemonConnectedAccountPurposeBindingRuntime['listActionFormConnectedAccountOptions'];
    checkRegistryUpdates?: () => Promise<void>;
    machineId: string;
    /**
     * Account identity resolved from this daemon's authenticated lifecycle.
     * Without it the public Action route is deliberately not mounted.
     */
    externalActionAccountId?: string | null;
    openAccountConnectionProviderBrokerAccess?: OpenRunnerAccountConnectionProviderBrokerAccess;
    openAccountConnectionManagedConsumerSource?: (
      input: Parameters<import('@/agent/runtime/bridges/executionRun/runtime/managedProvider').ExecutionRunManagedProviderSourceOpener>[0],
      requester?: Pick<RequesterSessionRuntimeContext, 'bootstrap' | 'api' | 'createManagedProviderAccountAuthority'>,
    ) => ReturnType<import('@/agent/runtime/bridges/executionRun/runtime/managedProvider').ExecutionRunManagedProviderSourceOpener>;
    projectProviderModels?: import('@/providers/modelManagement/runtimeServices').RuntimeProviderModelManagementServices['projectModels'];
    projectProviderModelsForAccount?: import('@/providers/modelManagement/runtimeServices').RuntimeProviderModelManagementServices['projectModelsForAccount'];
    executeProviderForAccount?: import('@/providers/runtimeServices').RuntimeProviderAccountAction;
    describeProviderForRequester?: import('@/providers/runtimeServices').RuntimeRequesterProviderDescribe;
    /** Profile identity paired with `serverBaseUrl` for this daemon lifecycle. */
    serverId: string;
    onMemoryCommittedRows?: NonNullable<import('../memory/memoryWorker').MemoryWorkerHandle['noteCommittedRows']>;
    /** C52's single composed inventory; requester recovery must include sessionless native work. */
    readLiveWorkInventory?: () => Promise<import('../lifecycle/managedActivity').LiveWorkInventoryV1>;
    /** Existing service-owner group follows Plugin registry replacement without copying state. */
    projectManagedServiceActivity?: import('../lifecycle/managedActivity').LiveWorkProducerV1;
    /** Resolved Account server for this daemon lifecycle's PAT introspection. */
    serverBaseUrl: string;
    runtimeActionExecute?: RuntimeActionExecute;
    acquireServiceExportForward?: import('@/deployments/targets/ownServer/ownServerDeploymentHostRuntime').OwnServerDeploymentRuntimeHostInput['acquireServiceExportForward'];
    managedProviderOperationAuthority?: import('../connectedServices/purposeBindings/managedProviderOperationAuthority').ManagedProviderOperationAuthority;
    executeTeamCredentialBrokerAction?: import('../connectedServices/purposeBindings/teamDirectMaterialAdmission').ExecuteTeamCredentialBrokerAction;
    openTeamCredentialQuotaTunnel?: import('@/providers/broker/teamCredentialQuotaClient').TeamCredentialQuotaTunnelOpen;
    readRecipientTeamCredentialQuota?: import('@/providers/broker/teamCredentialQuotaClient').TeamCredentialQuotaReader;
    managedProviderAccountAuthority?: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority | null;
    readManagedMachinePolicyCurrent?: Parameters<
      typeof createDaemonManagedMachineActionAdapter
    >[0]['readPolicyCurrent'];
    readManagedMachineTargetCurrent?: Parameters<
      typeof createDaemonManagedMachineActionAdapter
    >[0]['readTargetCurrent'];
    prepareTeamCredentialNativeSource?: import('@/providers/modelManagement/runtimeServices').RuntimeProviderModelManagementServices['prepareTeamCredentialNativeSource'];
    restoreManagedWorkflowWorkspaceSource?: Parameters<
      typeof createCliActionExecutorFromCredentials
    >[0]['restoreManagedWorkflowWorkspaceSource'];
    resolveRequesterWorkFolder?: Parameters<typeof createDaemonExternalActionExecution>[0]['params']['resolveRequesterWorkFolder'];
    /** Process-lifetime Workflow admission authority reused at every work-releasing control. */
    workflowAcceptedAuthorizationCurrentness?: Parameters<
      typeof createCliActionExecutorFromCredentials
    >[0]['workflowAcceptedAuthorizationCurrentness'];
    currentMachineHost?: string | null;
    currentMachineHomeDir?: string | null;
    /** Fresh Account server + exact daemon identity for server-origin Session spawn binding. */
    resolveCurrentMachineExecutionOriginContext?: (
      signal?: AbortSignal,
    ) => Promise<CurrentMachineExecutionOriginContext | null>;
    /** Current exact external-session RPC executor; it may change after machine sync. */
    resolveExternalSessionHostAction?: () =>
      | HostExternalSessionActionHandler
      | undefined;
    /** Current registered finite installation, resolved at the same exact-target request boundary. */
    resolveProjectAction?: () => ActionExecutorDeps['projectAction'];
    resolveProjectWorkerAction?: () => ActionExecutorDeps['projectWorkerAction'];
    /** Current source-daemon Sync preparation owner for compound service relocation. */
    resolveWorkspaceSyncHandoffAdapter?: () => import('@/workspaces/sync/workspaceSyncHandoffAdapter').WorkspaceSyncHandoffAdapter | null;
    resolveManagedProjectFilesSync?: () => import('./createProductionDaemonWorkspaceSyncRuntime').ProductionDaemonWorkspaceSyncRuntime['prepareManagedProjectFilesSync'] | null;
    resolveManagedProjectFilesSeed?: () => import('./createProductionDaemonWorkspaceSyncRuntime').ProductionDaemonWorkspaceSyncRuntime['prepareManagedProjectFilesSeed'] | null;
    resolveManagedProjectFilesBaseline?: () => import('./createProductionDaemonWorkspaceSyncRuntime').ProductionDaemonWorkspaceSyncRuntime['readManagedProjectFilesBaseline'] | null;
    /** Existing helper lifetime owners expose generation-bound Stop, never raw signal callbacks. */
    readHelperProcessRoots?: () => readonly HappierProcessRootSource[];
    readTerminalRequesterAttribution?: (terminalId: string) => import('@/daemon/lifecycle/requesterWorkAttribution').RequesterWorkAttributionV1 | undefined;
    /** Canonical daemon owner for External Session hook installation mutations. */
    externalSessionPluginAdmissionOwner?: ExternalSessionPluginAdmissionOwner;
    /** Current exact daemon spawn transport; it may change after machine sync. */
    resolveSessionSpawnDirectTargetTransport?: () =>
      | SessionSpawnDirectTargetTransport
      | undefined;
    externalSessionHostOperationOwner?: ExternalSessionHostOperationOwner;
    runtimeId?: string;
    /** The daemon composition's canonical runtime controller; runner processes never adopt it. */
    pluginRuntimeController?: import('@/plugins/runtime/reload/controller').PluginReloadController;
    readPluginCatalogProjection?: () => import('@/plugins/daemon/catalogProjection').DaemonPluginCatalogProjection;
    hasObservedWork?: () => boolean | undefined;
    credentials: NonNullable<
      Parameters<typeof executeSpawnSessionRequest>[0]['credentials']
    >;
    createRequesterSessionRuntimeContext?: (
      bootstrap: import('../sessionEncryption/requesterSessionCredentials').AdmittedRequesterSessionBootstrap,
      options?: Readonly<{ bootstrapOwnership?: 'borrowed' }>,
    ) => Promise<
      | import('../sessionEncryption/requesterSessionCredentials').RequesterSessionRuntimeContext
      | null
    >;
    /** Captured local Home profile alias for protected exact-Session custody reads. */
    requesterSessionCustodyServerId?: string;
    daemonSessionMutationCustody: Pick<
      DaemonSessionMutationCustody,
      'stageTranscriptEvent' | 'stageTranscriptMessage'
    > &
      Partial<Pick<DaemonSessionMutationCustody, 'stage'>>;
    /** Starts this Session if a message waits for it. */
    recoverWaitingSessionStart?: (sessionId: string, startedFor?: Readonly<{ requestId: string; requestedAt: number }>) => Promise<void>;
    /** The Account key arrived while the previous daemon ran: every runner it left behind started without the key. */
    accountKeyReceived?: boolean;
    cancelInactiveSessionUsageLimitRecoveryAfterExplicitStop?: (
      input: Readonly<{
        sessionId: string;
      }>,
    ) => Promise<unknown>;
    deviceLocalSecretStorage?: DeviceLocalSecretStorage;
    api: Parameters<typeof executeSpawnSessionRequest>[0]['api'] & Partial<Pick<import('@/api/api').ApiClient, 'forCredentials' | 'getServerFeaturesSnapshot'>>;
    readInstalledTeamCredentialProviderModel?: (
      input: Parameters<import('@/providers/broker/sessionTeamCredentialNativeBinding').SessionTeamCredentialInstalledModelRead>[0]
        & Readonly<{ providerSettingsOperationContext?: SavedSecretOperationContextV1 }>,
    ) => ReturnType<import('@/providers/broker/sessionTeamCredentialNativeBinding').SessionTeamCredentialInstalledModelRead>;
    openTeamCredentialProviderBinding?: (
      input: Readonly<{
        sessionId?: string;
        teamId: string;
        resourceId: string;
        expectedResourceRevision: number;
        deliveryMode: TeamCredentialProviderModelSelectionV1['deliveryMode'];
        nativeDelivery?: TeamCredentialProviderModelSelectionV1['nativeDelivery'];
        agentId: string;
        agentTargetKey: string;
        modelId: string;
        consumer?: import('@happier-dev/protocol').ProviderBrokerRuntimeConsumerV1;
        providerSettingsOperationContext?: SavedSecretOperationContextV1;
        /** The key another person's device opened for this Session, or null when this computer holds it no longer. Nothing else is read for it. */
        lentDirectMaterial?: import('@happier-dev/protocol/teams').TeamCredentialDirectMaterialPayloadV1 | null;
        /** Reads the Team's offer for a Session whose person's sign-in isn't here. */
        homeDomainAction?: ActionExecutorDeps['homeDomainAction'];
        brokerAuthority?: ReturnType<typeof createScopedSessionTeamModelReads>['brokerAuthority'];
        exposeEndpoint?: import('@/providers/broker/managedProviderConsumerApplication').ExposeManagedProviderConsumerEndpoint;
        beginBrokerRequest?: () => import('@/providers/broker/providerBrokerApplicationFailure').SessionBrokerApplicationOutcomeRecorder | undefined;
        observeBrokerCarrierFailure?: (read: () => Promise<import('@/daemon/peer/iroh/machineCarrier').MachineCarrierFailureDiagnostic | undefined>) => void;
        signal: AbortSignal;
      }>,
    ) => Promise<
      import('@/providers/broker/sessionTeamCredentialProviderBinding').SessionTeamCredentialProviderBinding
    >;
    connectedServicesMaterializationBaseDir: string;
    releaseSessionOwnedNativeBindings?: Parameters<typeof createOnChildExited>[0]['releaseSessionOwnedNativeBindings'];
    prepareNativeTeamCredentialBinding?: Parameters<typeof executeSpawnSessionRequest>[0]['prepareNativeTeamCredentialBinding'];
    getConnectedServiceRefreshCoordinator: () => ConnectedServiceRefreshCoordinator | null;
    getConnectedServiceQuotasCoordinator: (purpose?: 'manual_recovery_credit' | 'hydrate_accepted_quota' | 'account_limit_check') => ConnectedServiceQuotasCoordinator | null;
    resolveQualifiedConnectedAccountV4Support?: () => QualifiedConnectedAccountV4Support;
    resolveQualifiedConnectedAccountRequestAuthTransport?: (
      service: QualifiedConnectedAccountServiceRef,
    ) => QualifiedConnectedAccountPeerOperationTransport;
    establishedConnectedAccountRuntimeOwner?: Pick<
      QualifiedConnectedAccountEstablishedRuntimeOwner,
      'invokeWithReceipt' | 'readMaterialSnapshot' | 'recordScopeChallenge'
    >;
    connectedAccountRequestAuthRegistry?: ConnectedAccountRequestAuthSubjectRegistry;
    onConnectedAccountRequestAuthHttpPortReady?: (port: number) => void;
    connectedServiceRuntimeRegistry?: ConnectedServiceRuntimeRegistry;
    ownedConnectedServiceRuntimeRegistry?: ConnectedServiceRuntimeRegistry;
    trackedSessionsByKey: TrackedSessionMap;
    skillStore?: SkillStore;
    skillUsageRecorder?: SkillUsageRecorder;
    endedProcessRoots?: () => readonly HappierProcessRootSource[];
    retainEndedProcessRoots?: (roots: readonly HappierProcessRoot[]) => void;
    spawnAwaiterByKey: Map<SessionTrackingKey, (session: TrackedSession) => void>;
    spawnResultResolverByKey: Map<SessionTrackingKey, (result: SpawnSessionResult) => void>;
    spawnWebhookTimeoutByKey: Map<SessionTrackingKey, NodeJS.Timeout>;
    persistedTakeoverAdmissionWaiter?: Parameters<
      typeof executeSpawnSessionRequest
    >[0]['persistedTakeoverAdmissionWaiter'];
    getApiMachineForSessions: () => ApiMachineClient | null;
    onMachineAccessLossReceiverReady?: (
      options: Parameters<ApiMachineClient['registerMachineAccessLossReceiver']>[0],
    ) => void;
    cleanupRequesterServiceForwards?: (accountId: string) => Promise<void>;
    readRequesterServiceForwardAccountIds?: () => readonly string[];
    onComputerRoutesReady?: (resolveComputer: () => ComputerRoutes | null) => void;
    readRecordingTransferLifecycle?: ComputerRecordingOptions['readTransferLifecycle'];
    onLocalServicesPreviewRoutesReady?: (
      routes: LocalServicePreviewRoutes,
    ) => void;
    onLocalServicesRoutesReady?: (
      routes: DaemonLocalServicesMachineRpcRoutes & Readonly<{
        localServicesInventory: LocalServicesDaemonRuntime['inventoryRoutes'];
      }>,
    ) => void;
    onLocalServicesSummaryReady?: (
      source: Pick<
        LocalServicesDaemonRuntime,
        'getSummary' | 'subscribeSummary' | 'refreshInventoryNow'
      > &
        Readonly<{
          isProjectServiceExecutionLive(): boolean;
        }>,
    ) => void;
    onManagedServiceEndpointReadHostReady?: (
      host: ReturnType<
        typeof createDaemonManagedServiceEndpointReadOwner
      >['bindHost'],
    ) => void;
    onManagedServiceSessionBaseUrlResolverReady?: (
      resolver: ManagedServiceSessionBaseUrlResolver,
    ) => void;
    onManagedServiceSessionClientAccessResolverReady?: (
      resolver: ManagedServiceSessionClientAccessResolver,
    ) => void;
    onBrowserDiagnosticsRoutesReady?: (
      routes: BrowserDiagnosticsRoutes,
    ) => void;
    onBrowserRecordingRoutesReady?: (routes: BrowserRecordingRoutes) => void;
    onBrowserRecordingRuntimeReady?: (runtime: BrowserRecordingDaemonRuntime | null) => void;
    onBrowserControlRoutesReady?: (routes: BrowserDaemonControlRoutes) => void;
    onBrowserContextRoutesReady?: (routes: BrowserContextRoutes) => void;
    onBrowserAutomationRoutesReady?: (routes: BrowserAutomationRoutes) => void;
    onSimulatorPreviewRoutesReady?: (routes: SimulatorPreviewRoutes) => void;
    onBrowserViewDiscoveryReady?: Parameters<typeof createBrowserRoutePublication>[0]['params']['onBrowserViewDiscoveryReady'];
    /** The `devices` role stopped: every route it published through the callbacks above is withdrawn. */
    onDevicesRoleStopped?: () => void;
    /** The Machine's role set (P03-ROLES-POLICY); the `devices` role follows it. Missing = every core role. */
    machineRoles?: Pick<MachineRolesRuntime, 'activeRoles' | 'subscribe'>;
    onConnectedServicePoolSelectionReadReady?: (read: ConnectedServicePoolSelectionRead) => void;
    spawnResourceCleanupByKey: SpawnResourceCleanupByKey;
    sessionAttachCleanupByKey: SessionAttachCleanupByKey;
    /** Sessions whose connected-service restart was requested and is not yet respawned. */
    connectedServicesRestartRequestedSessions: Set<SessionTrackingKey>;
    loadTerminalHostAdapters?: () => Promise<
      Readonly<
        Partial<Record<TerminalHostAdapter['kind'], TerminalHostAdapter>>
      >
    >;
    startupTerminalRecovery?: Readonly<{
      disconnectedTerminalHostCandidates: ReadonlyArray<DisconnectedTerminalHostCandidate>;
      unresolvedTerminalHostSessionIds: ReadonlyArray<string>;
      /** Dead runners whose primary Agent is still held (`reattachTrackedSessionsFromMarkers`). */
      heldAgentRespawnCandidates?: ReadonlyArray<TrackedSession>;
    }>;
    onAlreadyRunningSessionAdopted?: (sessionId: string) => Promise<void>;
    connectedServiceGroupHomeCleanupScheduler?: Pick<
      ConnectedServiceGroupHomeCleanupScheduler,
      'cleanupPendingDeletedGroupHomes'
    >;
    connectedServiceMaterializedHomeCleanupScheduler?: Readonly<{
      cleanupPendingMaterializedHomes: () => Promise<unknown>;
    }>;
    beforeShutdown: Parameters<
      typeof startDaemonControlServer
    >[0]['beforeShutdown'];
    admissionDrain?: DaemonAdmissionDrain;
    /** The Account's new key has not reached this daemon; the daemon that follows has it. */
    isWaitingForAccountKey?: () => Promise<boolean>;
    /** The key was saved here after this daemon started: a fresh daemon with it is on its way. */
    isAccountKeyReceived?: () => boolean;
    onHappySessionWebhook: ReturnType<typeof import('../sessions/onHappySessionWebhook').createOnHappySessionWebhook>;
    setOnTrackedSessionPidPromoted?: (
      handler: (
        input: Readonly<{
          fromPid: number;
          toPid: number;
          trackedSession: TrackedSession;
        }>,
      ) => void,
    ) => void;
    admitPersistedTakeover?: Parameters<
      typeof startDaemonControlServer
    >[0]['admitPersistedTakeover'];
    sshTunnelSupervisor?: Pick<
      SshTunnelSupervisor,
      | 'ensureTunnel'
      | 'listTunnels'
      | 'probeTunnel'
      | 'releaseTunnel'
      | 'stopTunnel'
    >;
    requestShutdown: (source: ShutdownSource, errorMessage?: string) => void;
    requestSelfRestart?: Parameters<
      typeof startDaemonControlServer
    >[0]['requestSelfRestart'];
    pluginChangeService?: DaemonPluginChangeService;
    hardRevokeRunningSessionsForGenerationIntegrityFailure?: (
      input: Readonly<{
        pluginId: string;
        immutableGenerationId: string;
      }>,
    ) => Promise<void>;
    resolveManagedPurposeBindingIntent?: Parameters<
      typeof executeSpawnSessionRequest
    >[0]['resolveManagedPurposeBindingIntent'];
    observeConnectedAccountSourceModels?: import('@/providers/lifecycle/managedPurposeLaunch').ManagedPurposeLaunchContext['observeConnectedAccountSourceModels'];
    resolveManagedPurposeBindingIntentSelection?: import('@/providers/modelManagement/connectedAccountCatalog').ResolveManagedProviderPurposeBindingIntentSelection;
    prepareConnectedAccountOperationSelection?: ConnectedAccountPurposeBindingOwner['prepareOperationSelection'];
    activateSessionPurposeBindings?: Parameters<
      typeof executeSpawnSessionRequest
    >[0]['activateSessionPurposeBindings'];
    sessionConnectedAccountProcessRuntime?: Parameters<typeof materializeSessionConnectedAccountProcessEnvironment>[0]['runtime'];
    resolveCurrentSessionPurposeBindingSnapshot?: ConnectedAccountPurposeBindingOwner['resolveCurrentSessionPurposeBindingSnapshot'];
    /** Home-backed Team slot bindings for a foreground Session's durable Team purpose targets. */
    resolveSessionTeamCredentialBindingIntents?: NonNullable<
      PrepareForegroundAgentRuntimeAdmissionDependencies['resolveSessionTeamCredentialBindingIntents']
    >;
    resolveCurrentRequestAuthBinding?: ConnectedAccountPurposeBindingOwner['resolveCurrentRequestAuthBinding'];
    materializeRequestAuthBearer?: ConnectedAccountPurposeBindingOwner['materializeRequestAuthBearer'];
    activatePurposeBindings?: ConnectedAccountPurposeBindingOwner['activatePurposeBindings'];
    readBindingObservation?: ConnectedAccountPurposeBindingOwner['readBindingObservation'];
    resolveHostedWebStaticAssetContributionRegistry?: () => Promise<ResolvedContributionRegistry>;
    liveStreamCaptureRegistry?: MachineLiveStreamCaptureRegistry;
    simulatorInputLeaseManager?: SimulatorInputLeaseManager;
    browserSidecarControlAdapterFactory?: BrowserSidecarControlAdapterFactory;
    resolveServerFeaturesSnapshot?: () =>
      | Promise<CliServerFeaturesSnapshot | undefined>
      | CliServerFeaturesSnapshot
      | undefined;
    // OWNER-GATE test seam: inject a browser daemon feature gate whose cached snapshot is
    // deterministic. Defaults to a real gate over the shared server-features snapshot source.
    browserDaemonFeatureGate?: BrowserDaemonFeatureGate;
    // Optional capture producer for the BRW-11 context routes. Defaults to a fail-closed
    // source (the chromiumSidecar control adapter exposes no CDP capture producer), so in
    // production the routes construct but capture stays unavailable until a managed source
    // lands (FP-BRW-SOURCE-1). The daemon QA seam injects a fake producer to prove the
    // wired context round-trip without a managed Chromium.
    browserContextSourceFactory?: (
      input: Readonly<{ machineId: string }>,
    ) => BrowserContextSource;
    resolveBrowserRecordingStartContext?: BrowserRecordingDaemonRuntimeOptions['resolveStartContext'];
    browserRecordingStreamFrameEncoderFactory?: BrowserRecordingDaemonRuntimeOptions['streamFrameEncoderFactory'];
    // BA-4: desktop Wry `nativeViewCapture` recording producer. Provided ONLY by a desktop daemon
    // entrypoint that can reach the native `desktop_browser_capture_recording_frame` Tauri command
    // (the daemon->native IPC boundary). Absent on headless/non-desktop hosts, so the desktop
    // recording cell stays fail-closed (`browser_recording_capture_adapter_missing`) — never a
    // PMS-stream producer mapped onto a desktop view.
    browserRecordingNativeViewCapture?: BrowserRecordingDaemonRuntimeOptions['nativeViewCapture'];
    // BA-4 desktop daemon entrypoint seam: the canonical desktop recording-frame invoke
    // (`desktop_browser_capture_recording_frame`, A2-registered) reachable on a Wry-capable host.
    // When supplied (and `browserRecordingNativeViewCapture` is not directly injected), the runtime
    // builds the `nativeViewCapture` producer from it via the canonical daemon→native transport —
    // no parallel native binding. Absent on headless hosts, so the desktop recording cell stays
    // fail-closed (`browser_recording_capture_adapter_missing`).
    desktopBrowserRecordingNativeViewCaptureInvoke?: DesktopBrowserRecordingFrameCaptureInvoke;
    // BRW-6: exposes the daemon profile/storage purge owner so the daemon's session-deleted
    // signal and logout transition can drive the on-disk purge. Mirrors the established
    // on*RoutesReady callback pattern; does not introduce a new lifecycle bus.
    onBrowserStoragePurgeOwnerReady?: (
      owner: DaemonBrowserStoragePurgeOwner,
    ) => void;
    // True once daemon shutdown has begun. Threaded into the control server + recovery schedulers
    // so recovery handlers/timers do not run switch/restart work into a tearing-down daemon.
    isShuttingDown?: () => boolean;
    reattachedAgentRequestAuthPidSafetyDependencies?: NonNullable<
      Parameters<typeof isPidSafeHappySessionProcess>[1]
    >;
    processEnv: NodeJS.ProcessEnv;
  }> & RequesterSessionRuntimeContextPorts,
): Promise<
  Readonly<{
    executeGuardLeftBehindAction: ReturnType<typeof createGuardLeftBehindActionExecutor>;
    readRequesterNativeOfferedModel: NonNullable<MachineRpcHandlerDeps['readRequesterNativeOfferedModel']>;
    multiProviderPoolLaunch: import('@/session/creation/admitMultiProviderPoolLaunchRoute').MultiProviderPoolLaunchPort;
    withSessionConfigOptionEnvironment: NonNullable<MachineRpcHandlerDeps['withSessionConfigOptionEnvironment']>;
    readSessionConnectedServiceAuthOptions: NonNullable<MachineRpcHandlerDeps['readSessionConnectedServiceAuthOptions']>;
    /** Machine core's requester custody, for Machine-level reads of a Session's own workspace. */
    withSessionAccountContext: RequesterSessionAccountContextCustody['withSessionAccountContext'];
    materializeSessionProcessEnvironment: SessionConnectedAccountProcessEnvironmentProducer;
    resolveExecutionRunLiveBrokerAuthority: NonNullable<MachineRpcHandlerDeps['resolveExecutionRunLiveBrokerAuthority']>;
    guardSources: Required<Pick<import('../guard/readGuardFacts').ReadGuardFactsDependencies, 'readBrowsers' | 'readServices' | 'readServiceTargets'>>
      & Required<Pick<import('../guard/createDaemonGuard').DaemonGuardInput, 'readIdleSessionHost'>>;
    sessionLiveWorkProducer: ReturnType<typeof createSessionLiveWorkProducer>;
    sessionLaunchActivity: SessionLaunchActivity;
    dispatchSessionFollowOccurrence: (request: import('@/agent/runtime/session/follow/sessionFollowOccurrenceDispatcher').SessionFollowOccurrenceDispatch) => Promise<import('@/agent/runtime/session/follow/sessionFollowOccurrenceDispatcher').SessionFollowReceiverRangeResult | SessionActivityChangedResult | void>;
    processOwnershipRuntime: ReturnType<typeof createProcessOwnershipRuntime>;
    processLeftBehindPass: ReturnType<typeof createLeftBehindPass>;
    ownerRemainder: ReturnType<typeof createEndOwnerRemainder>;
    processActionLifecycle: SessionProcessActionLifecycle;
    processActionOwnerAdapters: ReturnType<typeof createProcessActionOwnerAdapters>;
    readManagedServiceCurrentLogPaths: () => Promise<readonly string[]>;
    /** Serializes Run expiry with the startup and exit retirement passes. */
    retireEndedRunnerOwnedState: RetireRunnerOwnedState;
    retireSessionRunnerOwnedManagedServices: (sessionId: string) => Promise<void>;
    /** An owner ended: the next heartbeat's managed-service recovery re-reads native ownership. */
    requestManagedServiceRecovery: () => void;
    managedMachinePolicyAdapter: ReturnType<
      typeof createDaemonManagedMachineActionAdapter
    >;
    externalActionIngressOwner?: ExternalActionIngressOwner;
    spawnSession: (options: SpawnSessionOptions, admissionSignal?: AbortSignal) => Promise<SpawnSessionResult>;
    spawnSessionForInternalResume: PendingSessionResumePort;
    stopSession: (sessionId: string, options?: StopSessionOptions) => Promise<StopSessionResult>;
    stopRequesterSessionForHandoff: (sessionId: string, expectedSpawnNonce: string) => Promise<'stopped' | 'already_inactive' | 'failed'>;
    isSessionAlreadyRunning: (sessionId: string) => Promise<boolean>;
    isSessionRespawnPending: (sessionId: string) => boolean;
    isSessionAgentKept: (sessionId: string) => boolean;
    restartStaleSessionRunnersAfterDaemonStart: () => ReturnType<typeof restartStaleRunnersAfterDaemonStart>;
    endRunnersWithoutTheirSignIn: (readFullAccess: Parameters<typeof endRunnersWithoutTheirSignIn>[1]) => ReturnType<typeof endRunnersWithoutTheirSignIn>;
    hasPendingRunnerRestarts: () => boolean;
    sessionRunnerStatus: Readonly<{
      get: (
        request: SessionRunnerStatusGetRequestV1,
      ) => Promise<SessionRunnerRuntimeStateV1>;
      getV2: (
        request: SessionRunnerStatusGetRequestV1,
      ) => Promise<SessionRunnerRuntimeStatusV2>;
    }>;
    onChildExited: (pid: number, exit: ChildExit) => Promise<void>;
    onTrackedSessionHealthy: (tracked: TrackedSession) => Promise<void>;
    releaseExitedForegroundOwners: () => Promise<void>;
    controlPort: number;
    controlToken: string;
    daemonWorkSignal: AbortSignal;
    stopControlServer: () => Promise<void>;
    initializeReattachedSessions: () => Promise<void>;
    activateRuntimeAuthRecoveryAfterStatePublication: () => void;
    connectedServiceAuthGroupPreTurnSwitchCoordinator: Readonly<{
      credentialHealthSwitchLeases: InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry<QualifiedConnectedAccountServiceRef>;
      switchBeforeTurn: (
        input: ConnectedServicePreTurnSwitchInput,
      ) => Promise<ConnectedServicePreTurnSwitchResult>;
      applyCommittedGeneration: (
        input: Readonly<{
          sessionId: string;
          serviceId: ConnectedAccountServiceKey;
          groupId: string;
          activeProfileId: string;
          generation: number;
          credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
          reason: string;
          allowRestart?: boolean;
        }>,
      ) => Promise<ConnectedServiceCommittedGenerationApplyResult>;
      applyCredentialUpdate: (
        input: Readonly<{
          signal?: AbortSignal;
          sessionId: string;
          serviceId: Parameters<typeof readConnectedServiceCredentialApplicationState>[0]['serviceId'];
          profileId: string;
          reason: 'account_changed' | 'auth_expired';
          renewal?: ConnectedServiceSettledRenewal;
          executionAuthority: ConnectedServiceExecutionAuthorityV1;
        }>,
      ) => Promise<
        Readonly<{
          status: 'hot_applied' | 'restart_requested' | 'unchanged' | 'failed';
          errorCode?: string;
          diagnostics?: unknown;
        }>
      >;
    }>;
    connectedServicePredictiveSwitchGuard: ReturnType<
      typeof createConnectedServicePredictiveSwitchGuard
    >;
    consumeCommittedAuthGroupGeneration: (
      input: Parameters<
        ConnectedServiceAuthGroupGenerationConsumer['consume']
      >[0],
    ) => ReturnType<ConnectedServiceAuthGroupGenerationConsumer['consume']>;
    cancelConnectedServiceRuntimeAuthRecovery: (
      input: Readonly<{
        sessionId: string;
        attemptId: string;
      }>,
    ) => Promise<unknown>;
    checkRuntimeAuthUsageLimitRecovery: (
      input: Readonly<{ sessionId: string; attemptId: string; resumePromptMode?: SessionContinuationResumePromptModeV1 }>,
    ) => Promise<unknown>;
    settleLostRuntimeAuthUsageLimitWait: (sessionId: string) => Promise<void>;
    ownsProtectedSessionUsageLimitRecovery: (sessionId: string) => boolean;
    wakeRuntimeAuthRecoveryPresentation: (sessionId?: string) => void;
    retryTemporaryThrottleNow: (
      input: Readonly<{ sessionId: string }>,
    ) => Promise<unknown>;
    readTemporaryThrottleRecovery: (
      sessionId: string,
    ) => ReturnType<ConnectedServiceTemporaryThrottleRetryScheduler['read']>;
    cancelTemporaryThrottleRecovery: (
      input: Parameters<
        ConnectedServiceTemporaryThrottleRetryScheduler['cancelWaiting']
      >[0],
    ) => ReturnType<ConnectedServiceTemporaryThrottleRetryScheduler['cancelWaiting']>;
    restoreReattachedSessionTargetRelays: () => Promise<void>;
    reconcileReattachedConnectedServiceCredentialProjection: () => Promise<void>;
    reconcileConnectedServicesProjection: (
      notification: ConnectedServicesProjectionNotification,
    ) => Promise<void>;
    awaitAgentSessionOpen: (
      input: Omit<
        Parameters<typeof awaitTrackedRunnerAgentSessionOpen>[0],
        'getTrackedSessions' | 'subscribeChanges' | 'readStartupFailure'
      >,
    ) => ReturnType<typeof awaitTrackedRunnerAgentSessionOpen>;
    /** New Session intent: keep the session host ready until `signal` (or daemon shutdown) aborts. */
    prestartSessionHost: (signal: AbortSignal) => Promise<void>;
    setSessionHostIdleWarmth: (enabled: boolean, canAllocate: () => boolean) => Promise<void>;
    installExternalSessionHostOperations(
      operations: ExternalSessionHostOperationSet,
    ): ReturnType<
      ReturnType<typeof createExternalSessionHostOperationOwner>['install']
    >;
    readMaterializedStateObservationBinding(
      sessionId: string,
    ): ReturnType<typeof readTrackedSessionMaterializedStateObservationBinding>;
    providerAccountUsageStore: Pick<ProviderAccountUsageStore, 'recordSnapshot' | 'removeSource' | 'resolveRecordId' | 'resolveBySource'
      | 'retainSourcesForProfile' | 'subscribeToAdvancedSnapshots' | 'publishAdvancedSnapshot'>;
    resolveProviderAccountUsageStore(scope: Readonly<{ serverId: string; accountId: string }>): ProviderAccountUsageStore;
    /** Resubmits provider account-usage material the persistence scheduler paused. */
    flushProviderAccountUsagePersistence: (timeoutMs: number) => Promise<void>;
    connectedServiceRuntimeQuotaSnapshots: ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore;
    connectedAccountProviderRequestAuth: Pick<ReturnType<typeof createConnectedAccountRequestAuthService>,
      'lookupRequestAuth' | 'refreshAfterAuthFailure' | 'reportQuotaFailure'>;
    connectedAccountUsage?: import('@/daemon/connectedServices/accountUsage/connectedAccountUsageAuthority').ConnectedAccountUsageAuthority;
    createAgentCatalogObservation: (
      infrastructure: Pick<
        Parameters<typeof createAgentProviderCatalogObservationService>[0],
        'client' | 'scheduler'
      >,
    ) => ReturnType<typeof createAgentProviderCatalogObservationService>;
    refreshBrowserRouteOwners: () => Promise<void>;
    purgeBrowserStorageForSessionDeleted: (sessionId: string) => Promise<void>;
    purgeBrowserStorageForLogout: () => Promise<void>;
  }>
> {
  let notifySessionLiveWorkChanged: () => void = () => {};
  const pluginRuntimeController = params.pluginRuntimeController ?? pluginReloadController;
  // Every live acquisition in this daemon uses its same admitted controller;
  // retained Run snapshots keep their already captured lease below.
  const acquireDaemonPluginRuntimeRegistryLease = () => acquireAuthoritativePluginRuntimeRegistryLease({
    happyHomeDir: configuration.happyHomeDir, controller: pluginRuntimeController,
  });
  let controlRuntimeResourcesDisposed = false;
  const isRuntimePublicationQuiescing =
    params.admissionDrain?.isPublicationQuiescing ??
    params.isShuttingDown ??
    (() => false);
  const managedProviderAccountAuthorityFor = (context: RequesterSessionRuntimeContext | null) => context
    ? params.managedProviderOperationAuthority
      ? context.createManagedProviderAccountAuthority(params.managedProviderOperationAuthority) : null
    : params.managedProviderAccountAuthority;
  const createRequesterLaunchModelProjectionReader = (
    requester: RequesterSessionRuntimeContext,
    isCurrent: (signal?: AbortSignal) => Promise<boolean> = signal => requester.isCurrent(signal),
    savedSecretOperationContext = requester.bootstrap.savedSecretOperationContext,
  ) => {
    const { credentials, serverHttpBaseUrl, attribution } = requester.bootstrap;
    const accountReadScope = {
      serverUrl: serverHttpBaseUrl,
      readCredentials: async () => credentials,
      readAccountSettingsSnapshot: async () => savedSecretOperationContext.readSnapshot(),
      isCurrent,
    };
    return createAccountScopedProviderModelProjectionReader({
      ...accountReadScope,
      localAdmittedProjection: { machineId: attribution.machineId, read: async (request, signal, admittedPrimaryCredential) => {
        const { resolveManagedPurposeBindingIntent } = requester;
        if (!params.projectProviderModelsForAccount || !resolveManagedPurposeBindingIntent) {
          return { status: 'error', error: createForegroundProviderError('provider_catalog_unavailable', { machineId: request.machineId }) };
        }
        return params.projectProviderModelsForAccount(request, {
          getAccountSettingsSnapshot: savedSecretOperationContext.readSnapshot,
          resolveManagedPurposeBindingIntent,
          savedSecretOperationContext,
          admittedPrimaryCredential,
          signal,
          isCurrent: () => isCurrent(signal),
        });
      } },
    });
  };
  const requesterRuntimeAccess = params.resolveRequesterSessionRuntimeContext
    ? { resolve: params.resolveRequesterSessionRuntimeContext, release: params.releaseRequesterSessionRuntimeContext }
    : null;
  // Machine core owns requester custody (devices and the broker consume the same owner).
  const {
    resolveSessionAccountContext, withSessionAccountContext, withSessionProcessContext, assertSessionAccountCurrent, assertSessionProcessCurrent,
    withSessionAccountHome, releaseSessionAccountContext,
  } = createRequesterSessionAccountContextCustody({
    trackedSessions: params.trackedSessionsByKey,
    ...(params.resolveRequesterSessionRuntimeContext
      ? { resolveRequesterSessionRuntimeContext: params.resolveRequesterSessionRuntimeContext } : {}),
    ...(params.releaseRequesterSessionRuntimeContext
      ? { releaseRequesterSessionRuntimeContext: params.releaseRequesterSessionRuntimeContext } : {}),
    externalActionAccountId: params.externalActionAccountId ?? null,
    serverId: params.serverId,
    get machineId() { return params.machineId; },
    isRetired: () => controlRuntimeResourcesDisposed || isRuntimePublicationQuiescing(),
  });
  const publishConfirmedProviderAccountUsageRecord = (accountContext: RequesterSessionRuntimeContext | null) =>
    async ({ sessionId, recordId }: Readonly<{ sessionId: string; recordId: string }>) => {
      if (controlRuntimeResourcesDisposed) return;
      // The write outlives intake. Retain the selected Account only for publication.
      const release = accountContext ? retainRequesterSessionRuntimeContext(accountContext) : null;
      try {
        await assertSessionAccountCurrent(sessionId, accountContext);
        const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
        await withSessionAccountHome(accountContext, () => publishProviderAccountUsageRecordIdToSessionMetadata({
          token: credentials.token,
          credentials,
          sessionId,
          recordId,
        }));
      } finally {
        if (release) {
          release();
          await releaseSessionAccountContext(accountContext);
        }
      }
    };
  const withSessionConfigOptionEnvironment = createSessionConfigOptionEnvironmentOwner({
    get machineId() { return params.machineId; },
    serverId: params.requesterSessionCustodyServerId ?? params.serverId,
    credentials: params.credentials,
    withSessionAccountContext, withSessionAccountHome,
    projectModels: params.projectProviderModels,
    projectModelsForAccount: params.projectProviderModelsForAccount,
  });
  const readSessionConnectedServiceAuthOptions = createSessionConnectedServiceAuthOptionsReader({
    get machineId() { return params.machineId; },
    serverId: params.serverId,
    requesterCustodyServerId: params.requesterSessionCustodyServerId ?? params.serverId,
    serverHttpBaseUrl: params.serverBaseUrl,
    credentials: params.credentials,
    findTrackedSession: sessionId => findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId),
    withSessionAccountContext,
    readInstalledAccountUsageStore: () => providerAccountUsageStore,
    readInstalledQualifiedConnectedAccountApi: () => qualifiedConnectedAccountApi,
    isRetired: () => controlRuntimeResourcesDisposed || isRuntimePublicationQuiescing(),
  });
  const prepareSessionAgentIsolationMember = createSessionAgentIsolationMemberPreparation({
    get machineId() { return params.machineId; }, custodianAccountId: params.externalActionAccountId,
    agentIsolation: params.agentIsolation,
    resolveCurrentMachineExecutionOriginContext: params.resolveCurrentMachineExecutionOriginContext,
  });
  const captureFreshAgentIsolationAccountSource = async (signal: AbortSignal): Promise<
    Extract<SessionAgentIsolationAccountSource, { kind: 'freshAccount' }> | undefined
  > => {
    const origin = await params.resolveCurrentMachineExecutionOriginContext?.(signal);
    const installation = readInstallationIdentityIfExistsSync();
    const accountId = params.externalActionAccountId;
    if (!origin || origin.machineId !== params.machineId || !installation || !accountId || signal.aborted
      || 'requesterSessionCredentialScope' in params.credentials || !hasStoredSessionCredentialProvenance(params.credentials)
      || readPreviewAccountIdFromToken(params.credentials.token) !== accountId) return undefined;
    // The daemon lifecycle already authenticated this Account and physical
    // Machine. This is fresh Agent custody, never historical Session birth.
    return { kind: 'freshAccount', origin, hostAccountAgent: { accountId, custodianAccountId: accountId,
      machineId: params.machineId, installationId: installation.installationId } };
  };
  // Attached Run authority belongs to the same tracked Session/requester as
  // other Session control reads, never to the worker custodian's credentials.
  const resolveExecutionRunLiveBrokerAuthority: NonNullable<MachineRpcHandlerDeps['resolveExecutionRunLiveBrokerAuthority']> = async input => {
    const unavailable = { status: 'not_current', reason: 'runtime_unavailable' } as const;
    const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), input.sessionId);
    if (!tracked) return unavailable;
    const signal = shutdownCancellationDomains.daemonWorkSignal;
    return await withSessionAccountContext(input.sessionId, async requester => {
      const custodianAccountId = params.externalActionAccountId ?? readPreviewAccountIdFromToken(params.credentials.token);
      const accountId = requester?.bootstrap.attribution.accountId ?? custodianAccountId;
      if (accountId !== input.requestingAccountId) return { status: 'not_current', reason: 'identity_mismatch' } as const;
      return await withTrackedSessionRpcContext({
        tracked, credentials: params.credentials, custodianAccountId,
        serverId: params.serverId, machineId: params.machineId, serverHttpBaseUrl: params.serverBaseUrl,
        ...(requester ? { requesterBootstrap: requester.bootstrap } : {}), signal,
        isTrackedCurrent: () => !controlRuntimeResourcesDisposed && !isRuntimePublicationQuiescing()
          && isCurrentTrackedSession(params.trackedSessionsByKey, tracked) && tracked.reportMarkerCustody?.retiring !== true
          && (!requester || tracked.requesterSessionRuntimeContext === requester),
      }, async callRpc => SessionExecutionRunBrokerAuthorityResponseV1Schema.parse(await callRpc(
        `${input.sessionId}:${SESSION_RPC_METHODS.EXECUTION_RUN_BROKER_AUTHORITY_RESOLVE_V1}`,
        { v: 1, executionRunId: input.executionRunId,
          ...(input.expectedIntent !== undefined ? { expectedIntent: input.expectedIntent } : {}),
          expectedOccurrenceId: input.expectedOccurrenceId,
          ...(input.expectedDirectMaterialUse ? { expectedDirectMaterialUse: input.expectedDirectMaterialUse } : {}),
        },
      ))) ?? unavailable;
    }, undefined, signal);
  };
  const releaseInactiveSessionControlLaunchScope = bindInactiveSessionControlLaunchScope(async input => {
    const sessionId = input.adapterParams.sessionId;
    const context = await resolveSessionAccountContext(sessionId, undefined, input.signal);
    const lifetime = getActiveAccountSettingsSnapshotLifetimeToken();
    const readSnapshot = () => context ? context.readAccountSettingsSnapshot() : getActiveAccountSettingsSnapshot();
    const assertCurrent = async () => {
      input.signal.throwIfAborted();
      await assertSessionAccountCurrent(sessionId, context, undefined, input.signal);
      const accountId = context?.bootstrap.attribution.accountId ?? params.externalActionAccountId
        ?? readPreviewAccountIdFromToken(params.credentials.token);
      if (!input.adapterParams.credentials || !accountId
        || readPreviewAccountIdFromToken(input.adapterParams.credentials.token) !== accountId) {
        throw new Error('inactive_agent_launch_scope_unavailable');
      }
      if (!context && (lifetime !== getActiveAccountSettingsSnapshotLifetimeToken()
        || readSnapshot()?.scopeKey !== resolveForegroundAccountSettingsScopeKey(params.credentials))) {
        throw new Error('inactive_agent_launch_scope_unavailable');
      }
    };
    try {
      let accountSource: SessionAgentIsolationAccountSource | undefined;
      const isolation = params.agentIsolation?.read();
      if (!context && isolation?.enabled) {
        const host = await captureFreshAgentIsolationAccountSource(input.signal);
        const session = input.adapterParams.rawSession;
        if (host && 'id' in session) {
          const custody = await readOrdinaryRequesterSessionAccountCustodyForHost({
            happyHomeDir: configuration.happyHomeDir, serverId: params.requesterSessionCustodyServerId ?? params.serverId,
            serverHttpBaseUrl: params.serverBaseUrl, sessionId, machineId: params.machineId,
            hostHomeServerIdentityId: host.origin.serverIdentityId, sessionCustodianAccountId: params.externalActionAccountId,
            credentials: params.credentials, signal: input.signal,
            isCurrent: () => !input.signal.aborted && !controlRuntimeResourcesDisposed && !isRuntimePublicationQuiescing()
              && lifetime === getActiveAccountSettingsSnapshotLifetimeToken()
              && readSnapshot()?.scopeKey === resolveForegroundAccountSettingsScopeKey(params.credentials),
            captured: { session, homeServerIdentityId: host.origin.serverIdentityId, hostAccountAgent: host.hostAccountAgent },
          });
          if (custody) accountSource = { kind: 'ordinarySession', custody, origin: host.origin };
        }
      }
      const scope = await withSessionAccountHome(context, () => prepareInactiveSessionControlLaunchScope(input, {
        agentIsolation: params.agentIsolation,
        prepareAgentIsolationMember: prepareSessionAgentIsolationMember(context, input.signal, accountSource),
        credentials: context?.bootstrap.credentials ?? params.credentials,
        api: context?.api ?? params.api,
        processEnv: params.processEnv ?? process.env,
        activeServerDir: context?.activeServerDir ?? configuration.activeServerDir,
        providerRuntimeHomeDir: context?.activeServerDir,
        connectedServicesMaterializationBaseDir: context?.connectedServicesMaterializationBaseDir ?? params.connectedServicesMaterializationBaseDir,
        readAccountSettingsSnapshot: readSnapshot,
        ...(context ? { requesterSessionBootstrap: context.bootstrap,
          savedSecretOperationContext: context.bootstrap.savedSecretOperationContext,
          readAccountLaunchProfiles: () => context.readAccountLaunchProfiles() } : {}),
        connectedAccountsOwner: context?.connectedAccountsOwner,
        qualifiedConnectedAccountApi: context?.qualifiedConnectedAccountApi ?? qualifiedConnectedAccountApi,
        activatePurposeBindings: context?.activatePurposeBindings ?? params.activatePurposeBindings,
        connectedServiceRefreshCoordinator: context ? context.connectedServiceRefreshCoordinator : params.getConnectedServiceRefreshCoordinator(),
        providerAccountUsageStore: context?.providerAccountUsageStore ?? providerAccountUsageStore,
        createConnectedServiceLaunchAuthGroupCoordinator: selection => createSessionQualifiedAuthGroupSwitchCoordinator({
          ...selection, sessionId, accountContext: context, assertCurrent,
        }),
        predictiveSwitchGuard: context ? context.predictiveSwitchGuard : connectedServicePredictiveSwitchGuard,
        resolveManagedPurposeBindingIntent: context?.resolveManagedPurposeBindingIntent ?? params.resolveManagedPurposeBindingIntent,
        resolveManagedPurposeBindingIntentSelection: context ? context.resolveManagedPurposeBindingIntentSelection : params.resolveManagedPurposeBindingIntentSelection,
        managedProviderAccountAuthority: managedProviderAccountAuthorityFor(context),
        connectedAccountRequestAuthRegistry,
        connectedAccountRequestAuthHttpPort: connectedAccountRequestAuthHttpPort ?? undefined,
        resolveProvidersFeatureEnabled: () => resolveDaemonProvidersFeatureEnabled({
          api: context?.api ?? params.api, env: params.processEnv,
        }),
        readModelProjection: context ? createRequesterLaunchModelProjectionReader(context,
          async () => { await assertCurrent(); return true; }) : createAccountScopedProviderModelProjectionReader({
          serverUrl: params.serverBaseUrl,
          readCredentials: async () => params.credentials,
          readAccountSettingsSnapshot: async () => readSnapshot(),
          isCurrent: async () => { await assertCurrent(); return true; },
        }),
        assertCurrent,
      }));
      return { ...scope, async dispose() {
        try { await scope.dispose(); } finally { await releaseSessionAccountContext(context); }
      } };
    } catch (error) {
      await releaseSessionAccountContext(context);
      throw error;
    }
  });
  const probeAlreadyRunningExistingSessionServiceability = async (
    input: Parameters<typeof probeSessionServiceabilityWithCredentials>[0],
  ): ReturnType<typeof probeSessionServiceabilityWithCredentials> => {
    try {
      return await withSessionProcessContext(input.sessionId, async (context) =>
        await withSessionAccountHome(context, () =>
          probeSessionServiceabilityWithCredentials({
            ...input,
            credentials: context?.bootstrap.credentials ?? input.credentials,
            ...(context ? { requesterSessionBootstrap: context.bootstrap } : {}),
          }),
        ),
      );
    } catch {
      return { state: 'unknown', reason: 'transport_unavailable' };
    }
  };
  const publishCurrentTerminalControlServiceability = async (
    input: Parameters<
      typeof publishTerminalControlServiceabilityWithCredentials
    >[0],
  ): Promise<boolean> => {
    return await withSessionProcessContext(input.sessionId, async (context) => {
      await assertSessionProcessCurrent(input.sessionId, context);
      return await withSessionAccountHome(context, () =>
        publishTerminalControlServiceabilityWithCredentials({
          ...input,
          credentials: context?.bootstrap.credentials ?? input.credentials,
          ...(context
            ? {
                currentness: {
                  verifyCurrent: () => context.isCurrent(),
                },
              }
            : {}),
        }),
      );
    });
  };
  const nudgeAlreadyRunningExistingSessionPendingQueue = async (
    input: Parameters<typeof nudgeSessionPendingQueueWithCredentials>[0],
  ): ReturnType<typeof nudgeSessionPendingQueueWithCredentials> => {
    try {
      return await withSessionProcessContext(input.sessionId, async (context) =>
        await withSessionAccountHome(context, () =>
          nudgeSessionPendingQueueWithCredentials({
            ...input,
            credentials: context?.bootstrap.credentials ?? input.credentials,
            ...(context ? { requesterSessionBootstrap: context.bootstrap } : {}),
          }),
        ),
      );
    } catch {
      return { type: 'unavailable', reason: 'transport_unavailable' };
    }
  };
  const connectedServiceRuntimeRegistry =
    params.connectedServiceRuntimeRegistry ??
    new ConnectedServiceRuntimeRegistry();
  const ownedConnectedServiceRuntimeRegistry =
    params.ownedConnectedServiceRuntimeRegistry ??
    connectedServiceRuntimeRegistry;
  let advanceProviderInputAdmissionsAfterHotApplyRegistration: (
    input: Readonly<{
      previousTarget: ConnectedServiceRuntimeTarget | null;
      registeredTarget: ConnectedServiceRuntimeTarget;
    }>,
  ) => void = () => {};
  const resolveHotApplyRuntimeTargetContext = (tracked: TrackedSession) => {
    const agentId = resolveTrackedSessionCatalogAgentId(tracked);
    const materializationIdentity =
      resolveConnectedServiceMaterializationIdentityFromTrackedSession(tracked);
    return agentId && materializationIdentity
      ? { agentId, materializationIdentity }
      : null;
  };
  const registerHotApplyRuntimeTarget = async (
    input: Readonly<{
      tracked: TrackedSession;
      groupApplicationTarget?: ConnectedServiceRuntimeTarget;
      runtimeAuthSelectionsByServiceId: ReadonlyMap<
        ConnectedServiceId,
        unknown
      >;
      acceptedConnectedServicesBindingsRaw: ConnectedServiceBindingsV2;
      acceptedConnectedServiceSelectionsEnv: Readonly<Record<string, string>>;
    }>,
  ): Promise<void> => {
    const context = resolveHotApplyRuntimeTargetContext(input.tracked);
    if (!context) return;
    await commitConnectedServiceHotApplyRuntimeTarget({
      ...input,
      ...context,
      registry: connectedServiceRuntimeRegistry,
      afterRegister: (registration) => {
        advanceProviderInputAdmissionsAfterHotApplyRegistration(registration);
        params.getConnectedServiceRefreshCoordinator()?.registerSpawnTarget({
          pid: input.tracked.pid,
          agentId: context.agentId,
          sessionId: input.tracked.happySessionId,
          connectedServicesBindingsRaw:
            input.acceptedConnectedServicesBindingsRaw,
          materializationKey: context.materializationIdentity.id,
          connectedServiceSelectionsEnv:
            input.acceptedConnectedServiceSelectionsEnv,
        });
        params.getConnectedServiceQuotasCoordinator()?.registerSpawnTarget({
          pid: input.tracked.pid,
          agentId: context.agentId,
          sessionId: input.tracked.happySessionId,
          connectedServicesBindingsRaw:
            input.acceptedConnectedServicesBindingsRaw,
          connectedServiceSelectionsEnv:
            input.acceptedConnectedServiceSelectionsEnv,
        });
      },
    });
  };
  // Reattached children are restored as ongoing runtime targets only when their materialized
  // credential is revision-fenced. Server-observed credential revisions are the canonical
  // authority for that fact, so bootstrap must never resolve credential material to learn it:
  // the materialization owner is not ready yet, and a stale-but-fenced revision is precisely the
  // case reattach reconciliation exists to repair.
  const resolveBootstrapConnectedServiceRuntimeCandidate = (
    tracked: TrackedSession,
  ) => {
    // The accounts in another person's Session were lent for that start; this Account's updates never reach them.
    if (tracked.scopedSessionRequester) return null;
    const agentId = resolveTrackedSessionCatalogAgentId(tracked);
    const materializationIdentity =
      resolveConnectedServiceMaterializationIdentityFromTrackedSession(tracked);
    if (!agentId || !materializationIdentity) return null;
    const environment = tracked.spawnOptions?.environmentVariables ?? {};
    const configuredSelections = parseConnectedServiceBindingSelections(
      omitAccountsReplacedAtStart(tracked, resolveTrackedConnectedServiceBindingsRaw(tracked)),
    );
    const materializedSelections =
      readConnectedServiceChildSelectionsFromEnv(environment);
    const credentialBindings = configuredSelections.flatMap((selection) => {
      const materialized = materializedSelections?.get(selection.serviceId);
      if (!materialized) {
        return [];
      }
      if (selection.kind === 'profile') {
        return materialized.kind === 'profile' &&
          materialized.profileId === selection.profileId
          ? [
              {
                serviceId: selection.serviceId,
                profileId: materialized.profileId,
                group: false,
              },
            ]
          : [];
      }
      // A Team-resource selection carries no local credential binding.
      if (selection.kind !== 'group') return [];
      return materialized.kind === 'group' &&
        materialized.groupId === selection.groupId
        ? [
            {
              serviceId: selection.serviceId,
              profileId: materialized.activeProfileId,
              group: true,
            },
          ]
        : [];
    });
    if (
      configuredSelections.length === 0 ||
      credentialBindings.length !== configuredSelections.length
    )
      return null;
    return {
      tracked,
      agentId,
      materializationIdentity,
      environment,
      credentialBindings,
    };
  };
  const registerTrackedConnectedServiceRuntimeTargets = async (
    signal: AbortSignal,
    observedOwnedProjection?: ConnectedServiceProjectionSnapshot,
  ): Promise<void> => {
    if (signal.aborted) return;
    const candidates = Array.from(
      params.trackedSessionsByKey.values(),
    ).flatMap(
      (tracked) =>
        resolveBootstrapConnectedServiceRuntimeCandidate(tracked) ?? [],
    );
    if (candidates.length === 0) return;
    let ownedProjectionPromise: Promise<
      ConnectedServiceProjectionSnapshot | null
    > | null = null;
    const readOwnedProjection = (): Promise<
      ConnectedServiceProjectionSnapshot | null
    > =>
      (ownedProjectionPromise ??= observedOwnedProjection
        ? Promise.resolve(observedOwnedProjection)
        : fetchConnectedServiceProjectionSnapshot(signal).catch(() => null));
    const outcomes = await Promise.allSettled(
      candidates.map(async (candidate) => {
        if (signal.aborted) return null;
        const sessionId = normalizeOptionalString(
          candidate.tracked.happySessionId,
        );
        if (!sessionId || connectedServiceRuntimeRegistry.getBySessionId(sessionId)?.pid === candidate.tracked.pid) {
          return null;
        }
        let contextResolved = false;
        try {
          return await withSessionAccountContext(
            sessionId,
            async (accountContext) => {
              contextResolved = true;
              if (signal.aborted) return null;
              const projection = accountContext
                ? await fetchConnectedServiceProjectionSnapshot(
                    signal,
                    sessionId,
                  ).catch(() => null)
                : await readOwnedProjection();
              if (!projection || signal.aborted) return null;
              try {
                await assertSessionAccountCurrent(
                  sessionId,
                  accountContext,
                  undefined,
                  signal,
                );
              } catch {
                return null;
              }
              if (signal.aborted) return null;
              const revisionFences = await Promise.all(candidate.credentialBindings.map(async (binding) => {
                if (projection.resolveCredentialPresence(binding.serviceId, binding.profileId).status === 'present') return true;
                if (!binding.group || params.resolveQualifiedConnectedAccountV4Support?.() !== 'advertised') return false;
                const service = parseQualifiedPluginContributionKey(binding.serviceId);
                if (!service) return false;
                const api = accountContext?.qualifiedConnectedAccountApi ?? qualifiedConnectedAccountApi;
                const response = await api.listAccounts({ service, signal }).catch(() => null);
                return response?.accounts.some(account => account.ref.accountId === binding.profileId
                  && account.status === 'connected' && account.credentialRevision !== null) === true;
              }));
              const revisionFenced = revisionFences.every(Boolean);
              if (!revisionFenced) return null;
              if (
                !isCurrentTrackedSession(
                  params.trackedSessionsByKey,
                  candidate.tracked,
                ) ||
                candidate.tracked.reportMarkerCustody?.retiring === true
              ) {
                return null;
              }
              return {
                tracked: candidate.tracked,
                targetInput: {
                  pid: candidate.tracked.pid,
                  agentId: candidate.agentId,
                  sessionId: candidate.tracked.happySessionId,
                  sessionDirectory: candidate.tracked.spawnOptions?.directory,
                  materializationKey: candidate.materializationIdentity.id,
                  connectedServiceMaterializationIdentityV1:
                    candidate.materializationIdentity,
                  connectedServicesBindingsRaw:
                    omitAccountsReplacedAtStart(candidate.tracked, candidate.tracked.spawnOptions?.connectedServices),
                  connectedServiceSelectionsEnv: candidate.environment,
                },
              };
            },
            undefined,
            signal,
          );
        } catch (error) {
          if (contextResolved && !signal.aborted) throw error;
          return null;
        }
      }),
    );
    if (signal.aborted) return;
    let hasError = false;
    let firstError: unknown = null;
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') {
        if (!hasError) {
          hasError = true;
          firstError = outcome.reason;
        }
        continue;
      }
      if (!outcome.value) continue;
      if (
        !isCurrentTrackedSession(
          params.trackedSessionsByKey,
          outcome.value.tracked,
        ) ||
        outcome.value.tracked.reportMarkerCustody?.retiring === true
      ) {
        continue;
      }
      try {
        connectedServiceRuntimeRegistry.registerTarget(
          outcome.value.targetInput,
          { source: 'bootstrap' },
        );
      } catch (error) {
        if (!hasError) {
          hasError = true;
          firstError = error;
        }
      }
    }
    if (hasError) throw firstError;
  };
  const sessionHostPlacement = createSessionHostPlacement({
    processEnv: params.processEnv,
    ...(params.subscribeSessionHostHomeFeatures ? {
      homeFeaturesSource: { scope: params.serverId, subscribe: params.subscribeSessionHostHomeFeatures },
    } : {}),
    readAccountCurrentnessSource: account => params.getApiMachineForSessions()?.readSessionHostAccountCurrentnessSource(account),
    logDebug: (message, payload) => logger.debug(message, payload),
  });
  const spawnConcurrencyGate = createSpawnConcurrencyGate(
    resolvePositiveIntEnv(
      params.processEnv.HAPPIER_DAEMON_MAX_CONCURRENT_SPAWNS,
      0,
      { min: 0, max: 64 },
    ),
  );
  const spawnRequestCoalescer = createSpawnRequestCoalescer();
  const isSessionRunnerActive = async (
    sessionIdRaw: string,
  ): Promise<boolean> =>
    await isSessionRunnerActiveInDaemon({
      sessionId: sessionIdRaw,
      trackedSessions: params.trackedSessionsByKey.values(),
    });
  let latestConnectedServiceProjectionSnapshot: ConnectedServiceProjectionSnapshot | null =
    null;
  let unsubscribeConnectedServiceRuntimeTargetRegistrations = () => {};
  let unsubscribeRunnerAgentAuthorityCurrentness = () => {};
  const connectedServiceRuntimeQuotaSnapshots =
    new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
  const stopRuntimeAuthQuotaSubscriptions = new Set<() => void>();
  const subscribeRuntimeAuthQuota = (store: ProviderAccountUsageStore) => {
    stopRuntimeAuthQuotaSubscriptions.add(store.subscribeToAdvancedSnapshots((previous, snapshot) => {
      if (isRuntimePublicationQuiescing()) return;
      const matchesAllowance = readQuotaRecoveryTrigger(previous, snapshot, Date.now());
      if (!matchesAllowance) return;
      const bindings = readQuotaRecoveryProviderBindings(snapshot.providerId);
      const organization = snapshot.recordKey.quotaScope === 'organization' ? snapshot.recordKey.quotaScopeId ?? null : null;
      // Every matched Session uses this store's Account, so one read per pool serves them all.
      const usableMembersByPool = new Map<string, Promise<readonly string[]>>();
      const readUsablePoolMembers = (serviceId: ConnectedAccountServiceKey, groupId: string, sessionId: string) => {
        const poolKey = JSON.stringify([serviceId, groupId]);
        const members = usableMembersByPool.get(poolKey)
          ?? readQualifiedConnectedServiceAuthGroup({ serviceId, groupId, sessionId }).then(
            group => group ? listQuotaUsablePoolMembers({
              group: buildQualifiedConnectedAccountAuthGroupAccountUsageView(group), snapshot, accountUsageStore: store }) : [],
            error => {
              logger.warn('[DAEMON RUN] Pool read for an early usage-limit check failed', serializeAxiosErrorForLog(error));
              return [];
            });
        usableMembersByPool.set(poolKey, members);
        return members;
      };
      void runtimeAuthRecoveryScheduler.wakeMatchingQuotaRecoveries({
        fetchedAtMs: snapshot.fetchedAtMs,
        matches: async ({ classification: failure, sessionId }) => {
          if (!failure.profileId) return false;
          const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(failure.serviceId);
          if (!service) return false;
          const serviceId = buildQualifiedPluginContributionKey(service);
          if (failure.groupId && bindings.includesService(serviceId)) {
            // Another account of the pool can end the wait; the failed account must match exactly, below.
            const members = await readUsablePoolMembers(serviceId, failure.groupId, sessionId);
            if (members.length > 0 && !members.includes(failure.profileId)) return true;
          }
          if (!matchesAllowance(failure.providerLimitId ?? null)) return false;
          if (failure.groupId) {
            return failure.groupGeneration != null && Boolean(failure.sourceProviderAccountId)
              && snapshot.accountSubject.kind === 'providerSubject'
              && failure.sourceProviderAccountId === snapshot.recordKey.accountSubjectId
              && (failure.sourceProviderOrganizationId ?? null) === organization
              && (failure.quotaScope !== 'organization' || organization !== null)
              && store.resolveBySource({ serviceId, profileId: failure.profileId, bindingKind: 'group_member',
                groupId: failure.groupId, groupGeneration: failure.groupGeneration })?.recordId === snapshot.recordId;
          }
          if (failure.quotaScope !== 'account') return false;
          const linked = store.resolveBySource({ serviceId, profileId: failure.profileId, bindingKind: 'profile' });
          return linked ? linked.recordId === snapshot.recordId : bindings.includesService(serviceId);
        },
        owns: sessionId => withSessionAccountContext(sessionId, async context =>
          (context?.providerAccountUsageStore ?? providerAccountUsageStore) === store),
      }).catch(() => logger.warn('[DAEMON RUN] Early connected-service usage-limit check failed'));
    }));
  };
  const providerAccountUsageStores = createProviderAccountUsageStores(subscribeRuntimeAuthQuota);
  const providerAccountUsageStore = params.externalActionAccountId
    ? providerAccountUsageStores.forAccount({ serverId: params.serverId, accountId: params.externalActionAccountId })
    : createProviderAccountUsageStore();
  if (!params.externalActionAccountId) subscribeRuntimeAuthQuota(providerAccountUsageStore);
  const providerAccountUsagePersistence =
    createProviderAccountUsagePersistenceScheduler({
      credentials: params.credentials,
      randomBytes,
      serverScope: configuration.activeServerDir,
      accountScope: 'active-account',
      now: () => Date.now(),
      resolveDaySummaryMaintenance: () => params.getConnectedServiceQuotasCoordinator()?.usageDaySummaryAdmission?.maintain,
    });
  const qualifiedConnectedAccountAuthGroupSwitchLeases =
    new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry<QualifiedConnectedAccountServiceRef>();
  let connectedServicePredictiveSwitchGuard: ReturnType<
    typeof createConnectedServicePredictiveSwitchGuard
  > | null = null;
  const connectedServiceSessionAuthSwitchCore =
    createConnectedServiceSessionAuthSwitchCore();
  const recordConnectedServiceRestartDiagnostic = (
    record: ConnectedServiceDaemonRestartDiagnosticRecord,
  ) => {
    logConnectedServiceDaemonRestartDiagnostic(logger, record);
  };
  const commitConnectedServiceAccountSwitchSessionEventWithNotification =
    async (
      input: Readonly<{
        sessionId: string;
        event: unknown;
        logContext: string;
        reasonFallback?: string;
      }>,
    ): Promise<void> => {
      return await withSessionAccountContext(input.sessionId, async (accountContext) => {
        const accountApi = accountContext?.api ?? params.api;
        return await withSessionAccountHome(accountContext, async () => {
          await commitConnectedServiceAccountSwitchSessionEvent({
            mutationCustody:
              accountContext?.daemonSessionMutationCustody ??
              params.daemonSessionMutationCustody,
            sessionId: input.sessionId,
            event: input.event,
          });

          const record =
            input.event && typeof input.event === 'object'
              ? (input.event as Record<string, unknown>)
              : null;
          // Applied switches notify for BOTH event shapes: the raw account-switch record
          // and the rich automatic group-switch event — previously the group-apply path
          // committed the transcript event but silently skipped the notification.
          if (
            !record ||
            (record.type !== 'connected_service_account_switch' &&
              record.type !== 'connected_service_auth_group_switch')
          )
            return;
          const serviceIdParsed =
            readBuiltInLegacyConnectedAccountServiceKeyIngress(record.serviceId);
          if (!serviceIdParsed) return;
          const reason =
            normalizeOptionalString(record.reason) ||
            input.reasonFallback ||
            'unknown';
          const fromProfileId =
            normalizeOptionalString(record.fromProfileId) || null;
          const toProfileId = normalizeOptionalString(record.toProfileId) || null;
          // Reason-based suppression (background/manual) is owned by the dispatcher via
          // the ONE visibility policy — no per-reason branching here.
          if (fromProfileId && toProfileId && fromProfileId === toProfileId)
            return;
          const trackedForNotification =
            Array.from(params.trackedSessionsByKey.values()).find(
              (child) => child.happySessionId === input.sessionId,
            ) ?? null;
          await assertSessionAccountCurrent(input.sessionId, accountContext);
          const settingsSnapshot =
            accountContext?.readAccountSettingsSnapshot() ??
            getActiveAccountSettingsSnapshot();
          await dispatchConnectedServiceAccountSwitchNotificationAsync({
            settings: settingsSnapshot?.settings ?? null,
            operationContext: accountContext?.bootstrap.savedSecretOperationContext,
            settingsSecretsReadKeys:
              settingsSnapshot?.settingsSecretsReadKeys ?? [],
            expoPushSender: accountApi.push(),
            runtimeQuotaSnapshots:
              accountContext?.connectedServiceRuntimeQuotaSnapshots ??
              connectedServiceRuntimeQuotaSnapshots,
            listQualifiedConnectedAccounts: (selection) => listQualifiedConnectedAccountsV4({
              token: accountContext?.bootstrap.credentials.token ?? params.credentials.token,
              ...selection,
            }),
            source: {
              sessionId: input.sessionId,
              sessionTitle: resolveTrackedSessionNotificationTitle(
                trackedForNotification,
              ),
              serviceId: serviceIdParsed,
              groupId: normalizeOptionalString(record.groupId),
              fromProfileId,
              toProfileId,
              reason,
              limitCategory:
                normalizeOptionalString(record.limitCategory) || null,
              retryAfterMs:
                typeof record.retryAfterMs === 'number' &&
                Number.isFinite(record.retryAfterMs)
                  ? Math.max(0, Math.trunc(record.retryAfterMs))
                  : null,
              quotaScope: normalizeOptionalString(record.quotaScope) || null,
              providerLimitId:
                normalizeOptionalString(record.providerLimitId) || null,
              action: null,
            },
            nowMs: () => Date.now(),
            dedupeWindowMs: resolvePositiveIntEnv(
              params.processEnv
                .HAPPIER_CONNECTED_SERVICES_ACCOUNT_SWITCH_NOTIFICATION_DEDUPE_MS,
              60_000,
              { min: 0, max: 24 * 60 * 60_000 },
            ),
          }).catch((error) => {
            logger.debug(
              `[DAEMON RUN] ${input.logContext} connected-service account switch notification failed (non-fatal)`,
              error,
            );
          });
        });
      });
    };
  const prepareLegacyAuthGroupCandidateForSwitch = async (
    input: Readonly<{
      signal?: AbortSignal;
      serviceId: ConnectedServiceId;
      groupId: string;
      profileId: string;
      reason: string;
    }>,
  ) =>
    (await params
      .getConnectedServiceRefreshCoordinator()
      ?.prepareConnectedServiceAuthGroupCandidateForSwitch({
        serviceId: input.serviceId,
        profileId: input.profileId,
        reason: input.reason,
        signal: input.signal,
      })) ?? {
      status: 'ineligible' as const,
      memberState: {
        credentialHealthStatus: 'refresh_failed_retryable' as const,
      },
    };
  const readQualifiedConnectedServiceAuthGroup = async (
    input: Readonly<{
      serviceId: ConnectedAccountServiceKey;
      groupId: string;
      sessionId?: string;
      /** The person this work is for, when no Session names them. */
      accountContext?: RequesterSessionRuntimeContext | null;
      signal?: AbortSignal;
    }>,
  ) => {
    if (params.resolveQualifiedConnectedAccountV4Support?.() !== 'advertised') {
      return null;
    }
    const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(
      input.serviceId,
    );
    if (!service) return null;
    const readGroup = async (accountContext: RequesterSessionRuntimeContext | null) => {
      if (accountContext)
        return await accountContext.qualifiedConnectedAccountApi.readGroup({
          service,
          groupId: input.groupId,
          ...(input.signal ? { signal: input.signal } : {}),
        });
      return await readQualifiedConnectedAccountGroupV4({
        token: params.credentials.token,
        group: { service, groupId: input.groupId },
        ...(input.signal ? { signal: input.signal } : {}),
      });
    };
    return input.accountContext ? await readGroup(input.accountContext)
      : await withSessionAccountContext(input.sessionId ?? null, readGroup, undefined, input.signal);
  };
  const resolveQualifiedProviderAccountUsagePersistenceTargets = async (
    input: Readonly<{
      sessionId: string;
      snapshot: ProviderAccountUsageSnapshotV1;
      sources: readonly ConnectedServiceUsageSourceV1[];
    }>,
  ): Promise<readonly QualifiedProviderAccountUsagePersistenceTarget[]> => {
    return await withSessionAccountContext(input.sessionId, async (accountContext) => {
      await assertSessionAccountCurrent(input.sessionId, accountContext);
      return await withSessionAccountHome(accountContext, async () => {
        if (
          params.resolveQualifiedConnectedAccountV4Support?.() !== 'advertised' ||
          input.snapshot.accountSubject.kind !== 'providerSubject'
        ) {
          return [];
        }
        const runtimeTarget = connectedServiceRuntimeRegistry.getBySessionId(
          input.sessionId,
        );
        if (!runtimeTarget) return [];
        const sourceMatchesBinding = (
          source: ConnectedServiceUsageSourceV1,
          binding: (typeof runtimeTarget.activeBindings)[number],
        ): boolean => {
          if (
            source.serviceId !== binding.serviceId ||
            source.profileId !== binding.profileId
          )
            return false;
          return source.bindingKind === 'group_member'
            ? binding.groupId === source.groupId &&
                binding.groupGeneration === source.groupGeneration
            : binding.groupId === null;
        };
        const candidateBindings =
          input.sources.length > 0
            ? runtimeTarget.activeBindings.filter((binding) =>
                input.sources.some((source) =>
                  sourceMatchesBinding(source, binding),
                ),
              )
            : runtimeTarget.activeBindings;
        const providerAccountId = input.snapshot.accountSubject.id.trim();
        if (!providerAccountId) return [];
        const listedAccountsByService = new Map<
          string,
          Awaited<ReturnType<typeof listQualifiedConnectedAccountsV4>>
        >();
        const targets: QualifiedProviderAccountUsagePersistenceTarget[] = [];
        for (const binding of candidateBindings) {
          const service =
            resolveQualifiedConnectedAccountServiceForIngressServiceId(
              binding.serviceId,
            );
          if (!service) continue;
          const serviceKey = `${service.pluginId}\u0000${service.localId}`;
          let listed = listedAccountsByService.get(serviceKey);
          if (listed === undefined) {
            listed = await listQualifiedConnectedAccountsV4({
              requestPurpose: 'connected-accounts:usage-persistence',
              token:
                accountContext?.bootstrap.credentials.token ??
                params.credentials.token,
              service,
            }).catch((error: unknown) => {
              if (axios.isCancel(error) || (error instanceof Error && error.name === 'AbortError')) throw error;
              throw new ProviderAccountUsageSourceQualificationError('qualified_account_listing_failed', error);
            });
            listedAccountsByService.set(serviceKey, listed);
          }
          const profile = listed.accounts.find(
            (candidate) =>
              candidate.ref.accountId === binding.profileId &&
              candidate.providerIdentity?.accountId === providerAccountId,
          );
          if (!profile || profile.revisionSemantics !== 'revisioned') continue;
          const material = await readQualifiedConnectedAccountCredentialMaterial({
            credentials: accountContext?.bootstrap.credentials ?? params.credentials,
            account: profile.ref,
            requestPurpose: 'connected-accounts:usage-persistence',
            getAccountEncryptionMode: (signal) => resolveConnectedServiceAccountMode(accountContext?.api ?? params.api, { signal }),
          }).catch((error: unknown) => {
            if (axios.isCancel(error) || (error instanceof Error && error.name === 'AbortError')) throw error;
            throw new ProviderAccountUsageSourceQualificationError('credential_resolution_failed', error);
          });
          if (!material || material.snapshot.credentialRevision !== profile.credentialRevision
            || material.snapshot.metadata.providerIdentity?.accountId?.trim() !== providerAccountId
            || (input.snapshot.recordKey.quotaScope === 'organization'
              && material.snapshot.metadata.providerIdentity?.organizationId?.trim() !== input.snapshot.recordKey.quotaScopeId)) continue;
          targets.push(buildProviderAccountUsagePersistenceTargetFromQualifiedCredential({
            snapshot: material.snapshot,
            source: binding.groupId === null
              ? { serviceId: binding.serviceId, profileId: binding.profileId, bindingKind: 'profile' }
              : { serviceId: binding.serviceId, profileId: binding.profileId, bindingKind: 'group_member', groupId: binding.groupId,
                  ...(binding.groupGeneration === null ? {} : { groupGeneration: binding.groupGeneration }) },
          }));
        }
        await assertSessionAccountCurrent(input.sessionId, accountContext);
        return targets;
      });
    });
  };
  const validateConnectedServiceGroupMutationCurrentness = async (
    input: Readonly<{
      serviceId: ConnectedAccountServiceKey;
      groupId: string;
      profileId: string;
      generation: number;
      credentialRevision: ConnectedServiceCredentialRevisionV1 | null;
    }>,
    sessionId?: string,
  ) => {
    return await withSessionAccountContext(sessionId ?? null, async (accountContext) =>
      await withSessionAccountHome(accountContext, async () => {
        return await validateGroupMutationCurrentness({ input,
          credentials: accountContext?.bootstrap.credentials ?? params.credentials,
          api: accountContext?.api ?? params.api,
          readGroup: group => readQualifiedConnectedServiceAuthGroup({ ...group, ...(sessionId ? { sessionId } : {}) }),
        });
      }),
    );
  };
  const prepareQualifiedAuthGroupCandidateForSwitch = async (
    input: Readonly<{
      signal?: AbortSignal;
      serviceId: QualifiedConnectedAccountServiceRef;
      groupId: string;
      profileId: string;
      reason: string;
    }>,
  ) => {
    const serviceId = resolveFirstPartyConnectedAccountServiceId(
      input.serviceId,
    );
    if (!serviceId) return { status: 'ready' as const };
    return await prepareLegacyAuthGroupCandidateForSwitch({
      serviceId,
      groupId: input.groupId,
      profileId: input.profileId,
      reason: input.reason,
      signal: input.signal,
    });
  };
  const qualifiedAuthGroupQuotaDependencies = {
    resolveRequiredModelIds: (input: Readonly<{ serviceId: QualifiedConnectedAccountServiceRef; groupId: string }>) =>
      resolveGroupRequiredModelIds({ serviceId: buildQualifiedPluginContributionKey(input.serviceId), groupId: input.groupId,
        targets: connectedServiceRuntimeRegistry.listTargets(), trackedSessions: params.trackedSessionsByKey.values() }),
    accountUsageStore: providerAccountUsageStore,
    hydrateQuotaSnapshotsForGroup: async (
      input: Parameters<ConnectedServiceQuotasCoordinator['hydrateQualifiedGroupQuotaSnapshots']>[0],
    ) => {
      await params.getConnectedServiceQuotasCoordinator('hydrate_accepted_quota')?.hydrateQualifiedGroupQuotaSnapshots(input);
    },
    probeQuotaSnapshotsForGroup: async (
      input: Readonly<{
        signal?: AbortSignal;
        serviceId: QualifiedConnectedAccountServiceRef;
        groupId: string;
        profileIds: ReadonlyArray<string>;
        reason: string;
      }>,
    ) => {
      const coordinator = params.getConnectedServiceQuotasCoordinator();
      return coordinator
        ? await coordinator.probeGroupQuotaSnapshots({
            ...input,
            serviceId: buildQualifiedPluginContributionKey(input.serviceId),
          })
        : {
            status: 'incomplete' as const,
            requestedProfileCount: input.profileIds.length,
            completedProfileCount: 0,
            reason: 'probe_unavailable' as const,
          };
    },
    consumeAvailableRecoveryCreditForProfile: async (
      input: Readonly<{
        serviceId: QualifiedConnectedAccountServiceRef;
        groupId: string;
        profileId: string;
        automaticResetContext: Readonly<{
          groupId: string;
          sessionId?: string;
        }>;
      }>,
    ) => {
      const coordinator = params.getConnectedServiceQuotasCoordinator();
      return coordinator
        ? await coordinator.consumeAvailableRecoveryCreditForProfile({
            ...input,
            serviceId: buildQualifiedPluginContributionKey(input.serviceId),
          })
        : {
            ok: false as const,
            errorCode: 'connected_service_quota_recovery_credit_not_available',
            error: 'Quota recovery is unavailable',
          };
    },
  };
  const qualifiedRequestAuthGroupSwitchCoordinator =
    params.resolveQualifiedConnectedAccountV4Support
      ? createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
          ...qualifiedAuthGroupQuotaDependencies,
          readTeamCredentialQuota: params.readRecipientTeamCredentialQuota,
          accountScope: params.externalActionAccountId
            ? {
                serverId: params.serverId,
                accountId: params.externalActionAccountId,
              }
            : undefined,
          token: params.credentials.token,
          nowMs: () => Date.now(),
          leases: qualifiedConnectedAccountAuthGroupSwitchLeases,
          applyGeneration: async () => ({ ok: true }),
          prepareCandidateForSwitch:
            prepareQualifiedAuthGroupCandidateForSwitch,
        })
      : null;
  params.onConnectedServicePoolSelectionReadReady?.(async (request, context) => {
    if (params.resolveQualifiedConnectedAccountV4Support?.() !== 'advertised' || !qualifiedRequestAuthGroupSwitchCoordinator) {
      return { status: 'unavailable', code: 'unsupported' };
    }
    const result = await qualifiedRequestAuthGroupSwitchCoordinator.readSelection({
      signal: context?.signal,
      serviceId: request.group.service,
      groupId: request.group.groupId,
      modelId: request.modelId,
      providerLimitId: request.providerLimitId,
      includeBorrowedQuota: request.includeBorrowedQuota,
      ...(context?.contentMode !== 'e2ee' && !context?.verifiedLocalPeer ? { plainBorrowedQuotaOnly: true } : {}),
      hypothetical: request.hypothetical,
    });
    return ConnectedServicePoolSelectionGetResponseV1Schema.parse({ group: request.group, ...result });
  });
  // The latest refusal of a pool that pays for a Session's model. The Session's process can't name
  // the account behind the pool, so its failed-turn report is completed from here.
  const modelSourceRefusals = new WeakMap<TrackedSession, {
    readonly classification: ConnectedServiceRuntimeFailureClassification;
    reported: boolean;
    continuedOn: ConnectedServiceProviderOutcomeTarget | null;
    /** The accounts that already refused the message being worked on; each is tried once for it. */
    triedProfileIds: ReadonlySet<string>;
    /** The turn that worked on that message; null while its turn, or its repeat's, hasn't started. */
    turnId: string | null;
    resetsAtMs: number | null;
    /** No account was left to try for this message. */
    usedUp: boolean;
  }>();
  const readEarliestTimeMs = (...times: ReadonlyArray<number | null | undefined>): number | null => {
    const known = times.filter(time => typeof time === 'number' && time > Date.now()) as number[];
    return known.length > 0 ? Math.min(...known) : null;
  };
  const readModelSourceRefusal = (sessionId: string, serviceId?: string) => {
    const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
    const refusal = tracked ? modelSourceRefusals.get(tracked) ?? null : null;
    return serviceId === undefined || refusal?.classification.serviceId === serviceId ? refusal : null;
  };
  const readSessionApplicationScope = (tracked: TrackedSession | null, serviceId: ConnectedAccountServiceKey, ownerId: string | null = null) =>
    resolveConnectedServiceGenerationApplicationScope(serviceId, (resolveTrackedSessionCatalogAgentId(tracked) ?? ownerId) as CatalogAgentId | null,
      tracked?.spawnOptions?.runtimeDescriptorV1?.agent.source === 'cloud' ? 'cloud' : 'local');
  /** Other cloud Sessions keep the account they opened with, so for them a moved pool still has to be applied. */
  const readsPoolForEveryCloudRequest = async (tracked: TrackedSession | null, serviceId: ConnectedAccountServiceKey): Promise<boolean> => {
    if (tracked?.spawnOptions?.runtimeDescriptorV1?.agent.source !== 'cloud') return false;
    const application = await readSessionApplicationScope(tracked, serviceId);
    return application.status === 'supported' && application.scope === 'request_time_auth';
  };
  const switchAfterConnectedAccountRequestAuthFailure = async (
    input: Readonly<{
      accountContext: RequesterSessionRuntimeContext | null;
      parentSessionId: string | null;
      /** The Session whose own model request was refused; null for a Run or another request made for the Session. */
      refusedSessionId: string | null;
      service: QualifiedConnectedAccountServiceRef;
      failure: Parameters<
        ConnectedAccountRequestAuthRecoveryInput['switchAfterClassifiedFailure']
      >[0];
    }>,
  ): Promise<unknown> => {
    const support =
      params.resolveQualifiedConnectedAccountV4Support?.() ?? 'absent';
    if (support !== 'advertised') {
      return null;
    }
    const { accountContext, parentSessionId, refusedSessionId } = input;
    const serviceKey = buildQualifiedPluginContributionKey(input.service);
    // A Session that signs its Agent in with this service reports its failed turn itself,
    // and that recovery writes the notice. A pool used as its model source has no such report, and the report
    // of a cloud Session that reads its pool for every request ends here.
    const refusedInCloud = refusedSessionId !== null
      && await readsPoolForEveryCloudRequest(findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), refusedSessionId), serviceKey);
    const noticeSessionId = refusedSessionId && (refusedInCloud || !(accountContext?.connectedServiceRuntimeRegistry ?? connectedServiceRuntimeRegistry)
      .getBySessionId(refusedSessionId)?.connectedServiceSelections.some(selection => selection.serviceId === serviceKey))
      ? refusedSessionId : null;
    const refusedSession = noticeSessionId && !refusedInCloud
      ? findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), noticeSessionId) : null;
    const refusal = refusedSession && isConnectedServiceAuthGroupLimiterFailureKind(input.failure.reason)
      ? sanitizeConnectedServiceRuntimeFailureClassification({
          ...input.failure, kind: input.failure.reason, serviceId: serviceKey, profileId: input.failure.observedProfileId,
          groupGeneration: input.failure.expectedFailureSource?.groupGeneration,
          expectedCredentialRevision: input.failure.expectedFailureSource?.credentialRevision,
          source: 'structured_provider_error',
        }) : null;
    if (refusedSession && refusal) {
      const previous = modelSourceRefusals.get(refusedSession);
      const earlier = previous?.usedUp && previous.reported ? undefined : previous;
      modelSourceRefusals.set(refusedSession, { classification: refusal, reported: false, continuedOn: earlier?.continuedOn ?? null,
        triedProfileIds: new Set([...(earlier?.triedProfileIds ?? []), input.failure.observedProfileId].filter(id => typeof id === 'string')),
        turnId: refusedSession.activeTurnId ?? earlier?.turnId ?? null,
        resetsAtMs: readEarliestTimeMs(earlier?.resetsAtMs, refusal.resetsAtMs,
          refusal.retryAfterMs == null ? null : Date.now() + refusal.retryAfterMs), usedUp: false });
    }
    /** Says once per move of the pool that this Session goes on with another account; the notice's id is the pool's generation. */
    const noteNextAccount = (event: Readonly<{ toProfileId: string | null } & Record<string, unknown>>): void => {
      if (!noticeSessionId || !event.toProfileId || event.toProfileId === input.failure.observedProfileId) return;
      if (refusedSession && modelSourceRefusals.get(refusedSession)?.triedProfileIds.has(event.toProfileId)) return;
      void commitConnectedServiceAccountSwitchSessionEventWithNotification({
        sessionId: noticeSessionId, event: { ...event, serviceId: serviceKey }, logContext: 'request-auth',
      }).catch(() => logger.warn('[DAEMON RUN] Pool switch notice could not be written to the Session'));
    };
    const coordinator = parentSessionId || accountContext
      ? await createSessionQualifiedAuthGroupSwitchCoordinator({
          sessionId: parentSessionId,
          accountContext,
          serviceId: serviceKey,
          reason: 'request_auth_recovery',
          // The running process asks for the current account on its next request.
          applyGeneration: async () => ({ ok: true, mode: 'hot_apply' }),
          ...(noticeSessionId ? { emitEvent: (event) => {
            if (event.resultStatus === 'switched' || event.resultStatus === 'observed_generation') noteNextAccount(event);
          } } : {}),
          ...(!parentSessionId && accountContext ? { assertCurrent: async (signal?: AbortSignal) => {
            if (!await accountContext.isCurrent(signal)) throw new Error('requester_session_not_current');
          } } : {}),
        })
      : qualifiedRequestAuthGroupSwitchCoordinator;
    if (!coordinator) return null;
    const moved = await coordinator.switchAfterClassifiedFailure({
      ...input.failure,
      serviceId: input.service,
    });
    if (noticeSessionId && moved.status === 'stale_context') {
      // Another Session had moved the pool before this refusal arrived. This one goes on with the pool's current account.
      const current = await coordinator.readSelection({ serviceId: input.service, groupId: input.failure.groupId }).catch(() => null);
      noteNextAccount({ type: 'connected_service_auth_group_switch', groupId: input.failure.groupId, reason: input.failure.reason,
        fromProfileId: input.failure.observedProfileId, toProfileId: current?.activeAccountRef?.accountId ?? null,
        toGeneration: moved.generation, mode: 'hot_apply' });
    }
    const refused = refusedSession ? modelSourceRefusals.get(refusedSession) : undefined;
    if (refused && moved.status === 'no_eligible_member') {
      refused.resetsAtMs = readEarliestTimeMs(refused.resetsAtMs, moved.resetsAtMs);
      refused.usedUp = true;
    } else if (refused && 'activeProfileId' in moved && moved.activeProfileId && refused.triedProfileIds.has(moved.activeProfileId)) {
      refused.usedUp = true;
    }
    return moved;
  };
  let connectedAccountRequestAuthHttpPort: number | null = null;
  const requireConnectedAccountRequestAuthHttpPort = (): number => {
    const value = connectedAccountRequestAuthHttpPort;
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > 65535
    ) {
      throw new Error('connected_account_request_auth_http_port_unavailable');
    }
    return value;
  };
  const connectedAccountRequestAuthRegistry =
    params.connectedAccountRequestAuthRegistry ??
    createConnectedAccountRequestAuthSubjectRegistry();
  const resolveRequestAuthAccountFingerprint = (
    resolved: ConnectedAccountRequestAuthResolvedBinding,
    projection: ConnectedServiceProjectionSnapshot | null,
  ): string | null => {
    if (!projection) return null;
    const legacyServiceId = resolveFirstPartyConnectedAccountServiceId(
      resolved.account.service,
    );
    const serviceKey =
      legacyServiceId === null
        ? null
        : readBuiltInLegacyConnectedAccountServiceKeyIngress(legacyServiceId);
    if (serviceKey === null) return null;
    if (!resolved.group) {
      const revision = projection.resolveCredentialRevision(
        serviceKey,
        resolved.account.accountId,
      );
      return revision
        ? JSON.stringify([serviceKey, resolved.account.accountId, revision])
        : null;
    }
    const group = projection.groups.find(
      (candidate) =>
        candidate.serviceId === serviceKey &&
        candidate.groupId === resolved.group?.groupId,
    );
    if (!group?.activeProfileId) return null;
    const revision = projection.resolveCredentialRevision(
      serviceKey,
      group.activeProfileId,
    );
    return revision
      ? JSON.stringify([
          serviceKey,
          group.activeProfileId,
          revision,
          group.groupId,
          group.generation,
        ])
      : null;
  };
  const recordConnectedAccountRequestAuthTemporaryRetry = async (
    input: ConnectedAccountRequestAuthTemporaryRetry,
    bindingAccount: ReturnType<typeof resolveBindingAccountRuntime>,
    assertCurrent: () => Promise<void>,
  ): Promise<ConnectedAccountRequestAuthTemporaryRetryRecordResult> => {
    const serviceId = resolveFirstPartyConnectedAccountServiceId(input.service);
    const quotaCoordinator = bindingAccount && (bindingAccount.context
      ? bindingAccount.context.connectedServiceQuotasCoordinator
      : params.getConnectedServiceQuotasCoordinator());
    const unavailable = (
      reason: Extract<
        ConnectedAccountRequestAuthTemporaryRetryRecordResult,
        Readonly<{ status: 'unavailable' }>
      >['reason'],
    ): ConnectedAccountRequestAuthTemporaryRetryRecordResult => {
      logger.warn(
        '[DAEMON RUN] Connected-account request-auth backoff unavailable',
        {
          event: 'connected_account_request_auth_backoff_unavailable',
          reason,
          service: input.service,
          accountId: input.accountId,
          groupId: input.groupId,
          groupGeneration: input.groupGeneration,
          limitCategory: input.limitCategory,
          quotaScope: input.quotaScope,
        },
      );
      return { status: 'unavailable', reason };
    };
    if (!quotaCoordinator) {
      return unavailable('backoff_owner_unavailable');
    }
    try {
      await assertCurrent();
      if (serviceId) {
        quotaCoordinator.recordRequestAuthProviderBackoff({
          serviceId,
          profileId: input.accountId,
          groupId: input.groupId,
          groupGeneration: input.groupGeneration,
          limitCategory: input.limitCategory,
          quotaScope: input.quotaScope,
          retryAfterMs: input.retryAfterMs,
          resetAtMs: input.resetAtMs,
          providerCode: input.providerCode,
        });
      } else {
        quotaCoordinator.recordQualifiedRequestAuthProviderBackoff({
          account: {
            service: input.service,
            accountId: input.accountId,
          },
          groupId: input.groupId,
          groupGeneration: input.groupGeneration,
          limitCategory: input.limitCategory,
          quotaScope: input.quotaScope,
          retryAfterMs: input.retryAfterMs,
          resetAtMs: input.resetAtMs,
          providerCode: input.providerCode,
        });
      }
      return { status: 'recorded' };
    } catch {
      return unavailable('backoff_record_failed');
    }
  };
  const recoverConnectedAccountRequestAuthFailure = async (
    input: Readonly<{
      subject: Pick<ConnectedAccountRequestAuthSubject, 'parentSessionId' | 'modelSourceSessionId' | 'isCurrent'>
        & Readonly<{ bindingAuthority?: Pick<ConnectedAccountRequestAuthBindingAuthority, 'accountId' | 'readAccountRuntime'> }>;
      resolved: ConnectedAccountRequestAuthResolvedBinding;
      failure: ConnectedAccountRequestAuthRecoveryInput['failure'];
      signal: AbortSignal;
      allowCredentialRefresh: boolean;
    }>,
  ): Promise<RequestAuthQuotaFailureOutcome> => {
    input.signal.throwIfAborted();
    const parentSessionId = input.subject.parentSessionId;
    return await withSessionProcessContext(parentSessionId ?? null, async (accountContext) => {
      if (!input.subject.isCurrent()) return { status: 'stale_context' };
      if (parentSessionId)
        await assertSessionProcessCurrent(parentSessionId, accountContext);
      const bindingAccount = resolveBindingAccountRuntime({ bindingAuthority: input.subject.bindingAuthority,
        installedAccountId: params.externalActionAccountId, sessionContext: accountContext });
      return await withSessionAccountHome(bindingAccount?.context ?? null, async () => {
        const legacyServiceId =
          input.resolved.legacyServiceKeyedCompatibility === true
            ? resolveFirstPartyConnectedAccountServiceId(
                input.resolved.account.service,
              )
            : null;
        if (
          input.resolved.legacyServiceKeyedCompatibility === true &&
          !legacyServiceId
        ) {
          return { status: 'denied' };
        }
        const before = legacyServiceId
          ? resolveRequestAuthAccountFingerprint(
              input.resolved,
              latestConnectedServiceProjectionSnapshot,
            )
          : null;
        const recovery = await applyConnectedAccountRequestAuthRecovery({
          resolved: input.resolved,
          failure: input.failure,
          signal: input.signal,
          refreshCredential: async (refreshInput) => {
            input.signal.throwIfAborted();
            if (!input.allowCredentialRefresh) return false;
            if (!input.subject.isCurrent()) return false;
            if (parentSessionId)
              await assertSessionProcessCurrent(parentSessionId, accountContext);
            const refreshCoordinator = bindingAccount && (bindingAccount.context
              ? bindingAccount.context.connectedServiceRefreshCoordinator
              : params.getConnectedServiceRefreshCoordinator());
            if (!refreshCoordinator) return false;
            const refreshed = legacyServiceId
              ? await refreshCoordinator
                  .refreshConnectedServiceCredentialForQuota({
                    serviceId: legacyServiceId,
                    profileId: refreshInput.account.accountId,
                    force: true,
                    expectedCredentialRevision:
                      refreshInput.expectedCredentialRevision,
                  })
                  .catch(() => null)
              : await refreshCoordinator
                  .refreshQualifiedConnectedAccountCredentialForRequestAuth({
                    account: refreshInput.account,
                    expectedCredentialRevision:
                      refreshInput.expectedCredentialRevision,
                  })
                  .catch(() => false);
            input.signal.throwIfAborted();
            if (parentSessionId)
              await assertSessionProcessCurrent(parentSessionId, accountContext);
            return Boolean(refreshed);
          },
          switchAfterClassifiedFailure: async (failure) => {
            input.signal.throwIfAborted();
            if (!input.subject.isCurrent()) return null;
            if (parentSessionId)
              await assertSessionProcessCurrent(parentSessionId, accountContext);
            if (!bindingAccount) return null;
            const { modelSourceSessionId, bindingAuthority } = input.subject;
            // Another Account's pool is switched as that Account, not as this Session's.
            const ownPoolSessionId = parentSessionId
              ? bindingAccount.context === accountContext ? parentSessionId : null
              : modelSourceSessionId && await withSessionProcessContext(modelSourceSessionId, async sessionContext =>
                  resolveBindingAccountRuntime({ bindingAuthority, installedAccountId: params.externalActionAccountId,
                    sessionContext })?.context === sessionContext, undefined, input.signal).catch(() => false)
                ? modelSourceSessionId : null;
            const result = await switchAfterConnectedAccountRequestAuthFailure({
              accountContext: bindingAccount.context,
              parentSessionId: ownPoolSessionId,
              refusedSessionId: ownPoolSessionId === modelSourceSessionId ? ownPoolSessionId : null,
              service: input.resolved.account.service,
              failure,
            }).catch(() => null);
            input.signal.throwIfAborted();
            return result;
          },
          recordTemporaryRetry: async (retry) =>
            await recordConnectedAccountRequestAuthTemporaryRetry(
              retry,
              bindingAccount,
              async () => {
                if (parentSessionId) await assertSessionProcessCurrent(parentSessionId, accountContext);
              },
            ),
        });
        input.signal.throwIfAborted();
        if (!input.subject.isCurrent()) return { status: 'stale_context' };
        if (parentSessionId)
          await assertSessionProcessCurrent(parentSessionId, accountContext);
        if (recovery.effect === 'stale_context') {
          return { status: 'stale_context' };
        }
        if (recovery.effect === 'temporary_retry_unavailable') {
          return { status: 'denied' };
        }
        if (!legacyServiceId) {
          return { status: 'current_unchanged',
            ...('accountExhausted' in recovery && recovery.accountExhausted ? { accountExhausted: true } : {}),
          };
        }
        const projection = await fetchConnectedServiceProjectionSnapshot(
          input.signal,
        ).catch(() => {
          input.signal.throwIfAborted();
          return latestConnectedServiceProjectionSnapshot;
        });
        input.signal.throwIfAborted();
        const after = resolveRequestAuthAccountFingerprint(
          input.resolved,
          projection,
        );
        return {
          status:
            !after || after !== before ? 'current_changed' : 'current_unchanged',
        };
      });
    }, undefined, input.signal);
  };
  /**
   * The vendor's cloud runs this Session and refused the pool's account. The Session's process reads the pool again
   * for every request, so the pool moves on as after any refused request: nothing restarts and nothing is sent again.
   */
  const leaveRefusedCloudAccount = async ({ sessionId, classification }: Readonly<{
    sessionId: string; classification: ConnectedServiceRuntimeFailureClassification }>): Promise<boolean> => {
    const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
    const service = parseQualifiedPluginContributionKey(classification.serviceId);
    const { kind, profileId, groupId, groupGeneration, expectedCredentialRevision } = classification;
    if (!tracked || tracked.scopedSessionRequester || !service || !profileId || !groupId
      || typeof groupGeneration !== 'number' || !expectedCredentialRevision || (kind !== 'usage_limit' && kind !== 'auth_expired')
      || !await readsPoolForEveryCloudRequest(tracked, buildQualifiedPluginContributionKey(service))) return false;
    await recoverConnectedAccountRequestAuthFailure({
      subject: { parentSessionId: sessionId, modelSourceSessionId: sessionId,
        bindingAuthority: { accountId: params.externalActionAccountId ?? undefined },
        isCurrent: () => findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId) === tracked },
      resolved: { account: { service, accountId: profileId }, credentialRevision: expectedCredentialRevision, group: { groupId, generation: groupGeneration } },
      failure: kind === 'auth_expired'
        ? { class: 'authentication', evidence: { limitCategory: 'auth_invalid', quotaScope: 'unknown', evidenceSource: { kind: 'structured' } } }
        : { class: 'quota', evidence: { limitCategory: 'usage_limit', quotaScope: classification.quotaScope ?? 'unknown', evidenceSource: { kind: 'structured' },
            ...(classification.resetsAtMs == null ? {} : { resetAtMs: classification.resetsAtMs }),
            ...(classification.retryAfterMs == null ? {} : { retryAfterMs: classification.retryAfterMs }) } },
      signal: new AbortController().signal,
      allowCredentialRefresh: kind === 'auth_expired',
    }).catch(() => logger.warn('[DAEMON RUN] The pool of a cloud Session could not leave its refused account', { sessionId }));
    return true;
  };
  const qualifiedRequestAuthCallbacks =
    createDaemonQualifiedRequestAuthCallbacks({
      recordScopeChallenge: params.establishedConnectedAccountRuntimeOwner?.recordScopeChallenge,
      // A binding reads the accounts it was made with; the Session only says who may still use it.
      withSessionAccountContext: withSessionProcessContext,
      assertSessionAccountCurrent: assertSessionProcessCurrent,
      resolveBindingAccount: (bindingAuthority, sessionContext) => resolveBindingAccountRuntime({
        bindingAuthority, installedAccountId: params.externalActionAccountId, sessionContext }),
    });
  const connectedAccountRequestAuthService =
    createConnectedAccountRequestAuthService({
      resolveCurrentBinding: async ({ subject, binding, signal }) => {
        signal.throwIfAborted();
        return await withSessionAccountContext(
          subject.legacyServiceKeyedCompatibility === true
            ? (subject.parentSessionId ?? null)
            : null,
          async (accountContext) => {
            // The host-issued parent selects requester custody before a released
            // scalar adapter can consult the Machine custodian's projection.
            if (
              subject.legacyServiceKeyedCompatibility !== true ||
              accountContext
            ) {
              return await qualifiedRequestAuthCallbacks.resolveCurrentBinding({
                subject,
                binding,
                signal,
              });
            }
            const service =
              binding.target.kind === 'account'
                ? binding.target.account.service
                : binding.target.service;
            const legacyServiceId =
              subject.legacyServiceKeyedCompatibility === true
                ? resolveFirstPartyConnectedAccountServiceId(service)
                : null;
            if (legacyServiceId) {
              const projection =
                latestConnectedServiceProjectionSnapshot ??
                (await fetchConnectedServiceProjectionSnapshot(signal));
              signal.throwIfAborted();
              const resolved = projection
                ? resolveFirstPartyConnectedAccountBinding(binding, projection)
                : null;
              return resolved
                ? Object.freeze({
                    ...resolved,
                    legacyServiceKeyedCompatibility: true as const,
                  })
                : null;
            }
            return await qualifiedRequestAuthCallbacks.resolveCurrentBinding({
              subject,
              binding,
              signal,
            });
          },
          undefined,
          signal,
        );
      },
      materializeHeaders: async ({
        subject,
        binding,
        resolved,
        materialization,
        signal,
      }) => {
        signal.throwIfAborted();
        const service =
          binding.target.kind === 'account'
            ? binding.target.account.service
            : binding.target.service;
        const legacyServiceId =
          subject.legacyServiceKeyedCompatibility === true &&
          resolved.legacyServiceKeyedCompatibility === true
            ? resolveFirstPartyConnectedAccountServiceId(service)
            : null;
        if (!legacyServiceId) {
          return await qualifiedRequestAuthCallbacks.materializeHeaders({
            subject,
            binding,
            resolved,
            materialization,
            signal,
          });
        }
        return await materializeFirstPartyConnectedAccountHeaders({
          resolved,
          materialization,
          signal,
          transport: params.resolveQualifiedConnectedAccountRequestAuthTransport
            ? params.resolveQualifiedConnectedAccountRequestAuthTransport(
                resolved.account.service,
              )
            : params.resolveQualifiedConnectedAccountV4Support?.() ===
                'advertised'
              ? Object.freeze({ kind: 'v4' as const })
              : (() => {
                  throw new Error('request_auth_capability_indeterminate');
                })(),
          ...(params.establishedConnectedAccountRuntimeOwner
            ? {
                establishedRuntimeOwner:
                  params.establishedConnectedAccountRuntimeOwner,
              }
            : {}),
          resolveCredential: async ({
            serviceId,
            profileId,
            signal: credentialSignal,
          }) => {
            credentialSignal?.throwIfAborted();
            const resolutions =
              await resolveConnectedServiceCredentialResolutions({
                credentials: params.credentials,
                api: params.api,
                bindings: [{ serviceId, profileId }],
                ...(credentialSignal ? { signal: credentialSignal } : {}),
              });
            credentialSignal?.throwIfAborted();
            const resolution = resolutions.get(serviceId) ?? null;
            // Exact v0.2.1 credentials remain readable for passive compatibility, but
            // authority-bearing consumers must have a server revision fence.
            return resolution?.revisionSemantics === 'revisioned'
              ? resolution
              : null;
          },
        });
      },
      refreshExpiredReplacement: async ({ subject, resolved, signal }) => {
        if (resolved.legacyServiceKeyedCompatibility === true) return;
        const parentSessionId = subject.parentSessionId;
        await withSessionProcessContext(parentSessionId ?? null, async (accountContext) => {
          const bindingAccount = resolveBindingAccountRuntime({ bindingAuthority: subject.bindingAuthority,
            installedAccountId: params.externalActionAccountId, sessionContext: accountContext });
          const refreshCoordinator = bindingAccount && (bindingAccount.context
            ? bindingAccount.context.connectedServiceRefreshCoordinator
            : params.getConnectedServiceRefreshCoordinator());
          if (!bindingAccount || !refreshCoordinator) return;
          const assertCurrent = async () => {
            signal.throwIfAborted();
            if (!subject.isCurrent()) throw new Error('request_auth_not_active');
            if (parentSessionId) await assertSessionProcessCurrent(parentSessionId, accountContext);
          };
          await withSessionAccountHome(bindingAccount.context, () => refreshExpiredConnectedAccountRequestAuthReplacement({
            resolved, signal, refreshCoordinator, assertCurrent,
            readAccounts: async (service, signal) => (await listQualifiedConnectedAccountsV4({
              token: (bindingAccount.context?.bootstrap.credentials ?? params.credentials).token,
              service, signal,
              requestPurpose: 'connected-accounts:request-auth-replacement',
            })).accounts,
          }));
        }, undefined, signal);
      },
      refreshAfterAuthFailure: async ({
        subject,
        resolved,
        failure,
        signal,
      }) => {
        return await recoverConnectedAccountRequestAuthFailure({
          subject,
          resolved,
          failure,
          signal,
          allowCredentialRefresh: true,
        });
      },
      reportQuotaFailure: async ({ subject, resolved, failure, signal }) => {
        return await recoverConnectedAccountRequestAuthFailure({
          subject,
          resolved,
          failure,
          signal,
          allowCredentialRefresh: false,
        });
      },
      reportScopeFailure: qualifiedRequestAuthCallbacks.reportScopeFailure,
      // Request-auth route errors are strict safe codes and the control server never logs
      // request/response bodies. Access material is therefore kept out of every diagnostic
      // sink instead of retaining a daemon-global unbounded set of decrypted secrets.
    });
  const replaceConnectedServiceProjectionSnapshot = (
    snapshot: ConnectedServiceProjectionSnapshot | null,
  ): ConnectedServiceProjectionSnapshot | null => {
    const previous = latestConnectedServiceProjectionSnapshot;
    latestConnectedServiceProjectionSnapshot = snapshot;
    connectedAccountRequestAuthService.reconcileCredentialLeases({
      isCurrent: (
        account,
        credentialRevision,
        legacyServiceKeyedCompatibility,
      ) => {
        if (legacyServiceKeyedCompatibility !== true) {
          // Qualified bindings are re-resolved through their own canonical
          // owner on every lookup; this projection has no authority over them.
          return true;
        }
        if (!snapshot) return false;
        const legacyServiceId = resolveFirstPartyConnectedAccountServiceId(
          account.service,
        );
        const serviceKey =
          legacyServiceId === null
            ? null
            : readBuiltInLegacyConnectedAccountServiceKeyIngress(
                legacyServiceId,
              );
        return (
          serviceKey !== null &&
          snapshot.resolveCredentialRevision(serviceKey, account.accountId) ===
            credentialRevision
        );
      },
    });
    return previous;
  };
  const fetchConnectedServiceProjectionSnapshot = async (
    signal?: AbortSignal,
    sessionId?: string,
  ): Promise<ConnectedServiceProjectionSnapshot> => {
    const { snapshot, requester } =
      await fetchConnectedServiceProjectionForSession({
        token: params.credentials.token,
        ...(sessionId
          ? {
              sessionId,
              withSessionAccountContext: <T>(
                targetSessionId: string | null,
                operation: (
                  context: RequesterSessionRuntimeContext | null,
                ) => Promise<T>,
              ) =>
                withSessionAccountContext(
                  targetSessionId,
                  operation,
                  undefined,
                  signal,
                ),
              assertSessionAccountCurrent: (
                targetSessionId: string,
                context: RequesterSessionRuntimeContext | null,
              ) =>
                assertSessionAccountCurrent(
                  targetSessionId,
                  context,
                  undefined,
                  signal,
                ),
            }
          : {}),
        ...(signal ? { signal } : {}),
      });
    if (!requester) replaceConnectedServiceProjectionSnapshot(snapshot);
    return snapshot;
  };
  const resolveCanonicalTrackedSessionId = (trackingKey: SessionTrackingKey): string => {
    const session = params.trackedSessionsByKey.get(trackingKey);
    const sessionId =
      typeof session?.happySessionId === 'string'
        ? session.happySessionId.trim()
        : '';
    if (!sessionId || /^PID-\d+$/.test(sessionId)) {
      return '';
    }
    return sessionId;
  };

  // The `devices` role (simulator preview, computer use, browser runtime) loads by import() only while
  // active; every consumer below reads its activation and gets nothing when the role is off.
  let devicesRole: () => DevicesRoleActivation | null = () => null;
  const devicesBrowserResources = () => devicesRole()?.browser.resourceOwner() ?? null;
  let processActionOwnerAdapters: ReturnType<typeof createProcessActionOwnerAdapters> | null = null;
  const processOwnershipRuntime = createProcessOwnershipRuntime({
    daemonScopeKey: resolveProcessOwnerScopeKey(configuration.happyHomeDir),
    resolveAllowedUids: process.platform === 'linux' ? async () => {
      const isolation = params.agentIsolation?.read();
      return resolveLinuxHappierAllowedUids({
        selfUid: process.getuid?.(),
        isolationStatusKind: params.agentIsolation ? (isolation?.status.kind ?? 'unavailable') : undefined,
        expectSharedAgentUid: isolation?.status.kind === 'effective' && 'agentUser' in isolation.status,
        sharedAgentUid: isolation?.localTransport?.agentUid,
        activeServerDir: configuration.activeServerDir,
        readMemberBindings: async () => {
          const [origin, installation] = await Promise.all([
            params.resolveCurrentMachineExecutionOriginContext?.(),
            Promise.resolve(readInstallationIdentityIfExistsSync()),
          ]);
          if (!origin || origin.machineId !== params.machineId || !installation) return undefined;
          const { readAgentIsolationMemberBindings } = await import('../agentIsolation/memberBindings');
          return readAgentIsolationMemberBindings({
            activeServerDir: configuration.activeServerDir,
            homeServerIdentityId: origin.serverIdentityId,
            machineId: params.machineId,
            installationId: installation.installationId,
          });
        },
      });
    } : undefined,
    listRoots: async (snapshot, readOptions) => {
      const observeRootSource = async <T>(phase: string, operation: () => Promise<T>, sessionId?: string) => {
        const startedAtMs = Date.now();
        logger.debug('[process-ownership] Root source started', { phase, capturedAtMs: snapshot.capturedAtMs, sessionId });
        try { return await operation(); }
        finally { logger.debug('[process-ownership] Root source settled', {
          phase, capturedAtMs: snapshot.capturedAtMs, sessionId, elapsedMs: Date.now() - startedAtMs,
        }); }
      };
      const [markers, runs, bootTimeMs, processOrigin] = await Promise.all([
        observeRootSource('session_markers', () => listSessionMarkers()),
        observeRootSource('execution_run_markers', () => listExecutionRunMarkersForRehydration()),
        observeRootSource('boot_time', () => readProcessOwnershipBootTimeMs()),
        params.resolveCurrentMachineExecutionOriginContext?.(),
      ]);
      const managedServices = (pluginRuntimeController.getState().activeRegistry?.projectManagedServices.readResourceTargets() ?? [])
        .map(target => processActionOwnerAdapters?.captureServiceRoot(target) ?? target.root);
      const markerBySession = new Map(markers.map(marker => [marker.happySessionId, marker]));
      // Physical cleanup consumes native ownership and existing lifecycle facts.
      // Recovering unrelated Account contexts here would couple Stop/exit and
      // Left-behind observation to Home storage and requester admission latency.
      if (readOptions.requesterAttribution !== 'retained') await Promise.all([...params.trackedSessionsByKey.entries()].map(async ([trackingKey, session]) => {
        const sessionId = resolveCanonicalTrackedSessionId(trackingKey);
        if (!sessionId || session.requesterWorkAttributionV1 || session.spawnOptions?.requesterWorkAttributionV1
          || markerBySession.get(sessionId)?.requesterWorkAttributionV1) return;
        // The canonical requester lifecycle verifies Account ownership and current
        // Machine admission before retaining attribution on this exact TrackedSession.
        await observeRootSource('requester_recovery', async () => {
          const context = await requesterRuntimeAccess?.resolve(sessionId) ?? null;
          await releaseSessionAccountContext(context);
        }, sessionId);
      }));
      const roots = listHappierProcessRoots({ snapshot, bootTimeMs,
        sessionServices: readManagedServiceEndpointProjectionCandidates(
          join(resolvePluginStorePaths({ happyHomeDir: configuration.happyHomeDir }).stateDir, 'managed-servers')),
        nativeContainers: pluginRuntimeController.getState().activeRegistry?.projectManagedServices.readNativeContainerSources() ?? [],
        trackedSessions: [...params.trackedSessionsByKey.values()].map(session => ({ ...session,
          requesterWorkAttributionV1: session.requesterWorkAttributionV1 ?? session.spawnOptions?.requesterWorkAttributionV1
            ?? (session.happySessionId ? markerBySession.get(session.happySessionId)?.requesterWorkAttributionV1 : undefined),
          ownerCreatedAtMs: session.happySessionId ? markerBySession.get(session.happySessionId)?.createdAt : undefined })),
        terminalRegistry: getSharedTerminalProcessRegistry(), managedServices: [...managedServices, ...readLanguageServerProcessRoots()],
        terminalRequesterAttribution: params.readTerminalRequesterAttribution,
        helperProcesses: [...(devicesBrowserResources()?.readResourceTargets
          ? devicesBrowserResources()!.readResourceTargets!().map(target => processActionOwnerAdapters?.captureBrowserRoot(target) ?? target.root)
          : devicesBrowserResources()?.readProcessRoots?.() ?? []),
          ...params.readHelperProcessRoots?.() ?? [], ...devicesRole()?.readHelperProcessRoots() ?? []],
        executionRuns: runs.map(run => ({ owner: { kind: 'run', runId: run.runId, ...(run.happySessionId ? { sessionId: run.happySessionId } : {}) },
          pid: run.pid, ownerCreatedAtMs: run.startedAtMs, live: run.status === 'running',
          ...(run.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: run.requesterWorkAttributionV1 } : {}) })),
        endedRoots: params.endedProcessRoots?.(),
      }).map(root => {
        const attribution = root.requesterWorkAttributionV1;
        // Credential routing retains its profile alias. Every Process snapshot
        // stamp exposes the same authenticated Home binding instead.
        return processOrigin && attribution?.serverId === params.serverId
          ? { ...root, requesterWorkAttributionV1: { ...attribution, serverId: processOrigin.serverIdentityId } }
          : root;
      });
      return { roots, bootTimeMs };
    },
  });
  const processLeftBehindPass = createLeftBehindPass({
    processOwnershipRuntime,
    onUnavailable: (reason) => logger.debug('[DAEMON RUN] Process left-behind observation unavailable', { reason }),
  });
  const ownerRemainder = createEndOwnerRemainder({
    processOwnershipRuntime,
    daemonScopeKey: resolveProcessOwnerScopeKey(configuration.happyHomeDir),
    firstPass: processLeftBehindPass.firstPass,
    retainEndedRoots: params.retainEndedProcessRoots,
  });
  // A crashed runner's held primary Agent, spared for its respawn (one custody owner).
  const sparedHeldAgents = createSparedHeldAgentCustody({ ownerRemainder,
    // The unexpected exit deferred Turn settlement while the held Agent could be adopted.
    endTurn: async tracked => {
      await stageObservedExit({ trackedSession: tracked, hostLost: true, observedAt: Date.now(),
        enqueueExactTurnEnd: async (mutation) => {
          const machine = params.getApiMachineForSessions();
          if (!machine?.enqueueDaemonTerminalExactTurnEnd) throw new Error('Daemon terminal mutation custody is unavailable');
          await machine.enqueueDaemonTerminalExactTurnEnd(mutation);
        },
        // The runner's marker was already released by its exit observation.
        releaseMarkerEvidence: async () => undefined,
      });
    },
    persistHeldAgents: runner => {
      if (!runner.happySessionId) return;
      void updateSessionMarkerHeldAgents({ trackingKey: runner.trackingKey, sessionId: runner.happySessionId,
        heldAgentsV1: runner.heldAgentsV1 ?? [] }).catch(error => {
        logger.warn('[DAEMON RUN] Handed-over Agent not recorded in the runner marker', { sessionId: runner.happySessionId, error });
      });
    },
    // A placed Session's held Agent lives in its target: reached under a short Session authority of its own.
    target: (() => {
      const authority = (tracked: HeldAgentOwner, sessionKey: string) => {
        const placement = tracked.spawnOptions?.managedTargetPlacement;
        if (!placement || !tracked.happySessionId) return null;
        return { request: placement, sessionKey,
          requesterAccountId: tracked.spawnOptions?.requesterWorkAttributionV1?.accountId ?? readPreviewAccountIdFromToken(params.credentials.token) ?? null,
          holderVersion: configuration.currentCliVersion, openManagedSessionTarget: (request: Parameters<OpenManagedSessionTarget>[0]) => managedMachinePolicyAdapter.openSessionTarget(request) };
      };
      const reach = (tracked: HeldAgentOwner, held: SessionHeldAgentV1, action: 'probe' | 'end') => {
        const request = authority(tracked, `respawn-${tracked.happySessionId}`);
        return request ? reachHeldTargetAgent({ ...request, held, action }) : Promise.resolve(false);
      };
      return { probe: (owner: HeldAgentOwner, held: SessionHeldAgentV1) => reach(owner, held, 'probe'),
        end: async (tracked: TrackedSession, held: SessionHeldAgentV1) => { await reach(tracked, held, 'end'); },
        serveRelay: async (tracked: TrackedSession, recovery: SessionTargetRelayRecovery) => {
          const request = authority(tracked, `reattach-${tracked.happySessionId}`);
          const sessionId = tracked.happySessionId;
          if (!request || !sessionId) return null;
          return await withSessionProcessContext(sessionId, async accountContext =>
            await withSessionAccountHome(accountContext, async () => {
              const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
              const attached = await resolveExistingSessionAttachContext({ sessionId, token: credentials.token, credentials });
              const parsed = SessionCreationCorrespondenceV1ReadSchema.safeParse(attached.ok
                ? attached.ownerMetadata?.system?.sessionCreationCorrespondenceV1
                  ?? attached.metadata?.sessionCreationCorrespondenceV1 : undefined);
              const recipe = parsed.success ? parsed.data.recipe : undefined;
              const origin = recipe?.projectFilesOrigin;
              const inPlaceWorkspace = recipe?.inPlaceWorkspace;
              // The marker witnesses the runner and socket. Home still owns the admitted address.
              if (recovery.kind === 'controller') {
                if (inPlaceWorkspace?.agent !== 'controller' || inPlaceWorkspace.managedId !== request.request.managedId
                  || inPlaceWorkspace.rootPath !== request.request.workspaceRoot) return null;
                const { agent: _agent, ...controllerWorkspace } = inPlaceWorkspace;
                return await restoreSessionTargetRelay({ ...request, committedSessionId: sessionId,
                  socketPath: recovery.socketPath, controllerWorkspace,
                  readTrustedCallerPid: () => tracked.sessionRunnerPid ?? tracked.pid });
              }
              if (inPlaceWorkspace?.agent === 'controller') return null;
              const roots = inPlaceWorkspace
                ? { hostRoot: inPlaceWorkspace.rootPath, targetRoot: inPlaceWorkspace.rootPath }
                : origin ? { hostRoot: origin.sourceWorkspace.rootPath, targetRoot: origin.targetWorkspace.rootPath } : null;
              return await restoreSessionTargetRelay({ ...request, committedSessionId: sessionId, socketPath: recovery.socketPath,
                onRestored: target => {
                  tracked.sessionProviderTarget = target;
                },
                ...(roots ? { workspace: { sessionId, primarySocketPath: recovery.held.socketPath, roots,
                  ...(origin ? { readBaseline: async signal => origin.targetWorkspace.kind === 'managed' && origin.contentPolicyDigest
                    ? await params.resolveManagedProjectFilesBaseline?.()?.({ sessionId, targetWorkspace: origin.targetWorkspace, credentials,
                      signal, contentPolicyDigest: origin.contentPolicyDigest }) ?? null
                    : origin.baseline ?? null } : {}) } } : {}),
                // The runner (or its session host) this daemon reattached, read live.
                readTrustedCallerPid: () => tracked.sessionRunnerPid ?? tracked.pid });
            }));
        } };
    })(),
  });
  let onChildExited: (pid: number, exit: ChildExit) => Promise<void> = async () => {};
  // Assigned once the managed-service durability owner exists; exits before that retire at startup.
  let retireEndedRunnerOwnedState: RetireRunnerOwnedState = async () => {};
  let endedRunnerStateRetirement: Promise<void> = Promise.resolve();
  const retireSessionRunnerOwnedManagedServices = async (sessionId: string): Promise<void> => {
    const retiredPids =
      await managedServiceDurabilityOwner?.retireSessionRunnerOwnedProjections(
        { sessionId },
      );
    if (retiredPids?.length) {
      logger.debug(
        '[DAEMON RUN] Retired managed services orphaned by an ended Session runner',
        {
          sessionId,
          retiredPids,
        },
      );
    }
  };
  let releaseExecutionRunAuthorityForRunnerExit: (
    input: Readonly<{
      runnerPid: number;
      runnerIdentity: object;
    }>,
  ) => Promise<void> = async () => {};
  const runnerExecutionRunSnapshots = createRunnerExecutionRunSnapshots({
    controller: pluginRuntimeController,
    custodianAccountId: params.externalActionAccountId ?? readPreviewAccountIdFromToken(params.credentials.token),
    withNativeModelAccount: async (context, read) => {
      // The native model of a Session whose Account stays closed is read with no Account's settings or credentials.
      if (keepsAccountContentClosed(context.trackedSession, params.externalActionAccountId)) return await read({ accountSettings: {} });
      return await withSessionAccountContext(context.sessionId, async (requester) => {
        await assertSessionAccountCurrent(context.sessionId, requester);
        const credentials = requester ? requester.bootstrap.credentials : params.credentials;
        const snapshot = requester ? requester.readAccountSettingsSnapshot() : getActiveAccountSettingsSnapshot();
        const lifetime = getActiveAccountSettingsSnapshotLifetimeToken();
        const isCurrent = async () => await context.isCurrent()
          && (requester !== null || lifetime === getActiveAccountSettingsSnapshotLifetimeToken());
        if (!snapshot || snapshot.scopeKey !== resolveForegroundAccountSettingsScopeKey(credentials) || !await isCurrent()) {
          throw new Error('execution_run_contribution_snapshot_unavailable');
        }
        const result = await withSessionAccountHome(requester, () => read({ accountSettings: snapshot.settings, promptCredentials: credentials,
          preflightDependencies: { createApiClient: async () => requester ? requester.api : params.api,
            ...(requester ? { savedSecretOperationContext: requester.bootstrap.savedSecretOperationContext } : {}),
            activatePurposeBindings: requester ? requester.activatePurposeBindings : params.activatePurposeBindings,
            connectedAccountsOwner: requester?.connectedAccountsOwner } }));
        await assertSessionAccountCurrent(context.sessionId, requester);
        if (!await isCurrent()) throw new Error('execution_run_contribution_snapshot_unavailable');
        return result;
      });
    },
    resolveProviderPreparation: (request, context) => resolveRunnerProviderPreparation(request, context) });
  let observeConnectedServiceRestartProcessMissing:
    | ((tracked: TrackedSession) => void)
    | null = null;
  type PendingRequestAuthSourceCutover = {
    sessionId: string;
    agentId: string;
    tracked: TrackedSession;
    requirement: RequestAuthSourceCutoverRequirement;
    resolveCurrentCapabilityPath: (tracked: TrackedSession) => string | null;
    attempt: Promise<RestartSessionRunnerResult> | null;
    boundaryAttempt: Promise<RestartSessionRunnerResult> | null;
  };
  const pendingRequestAuthSourceCutoverBySessionId = new Map<
    string,
    PendingRequestAuthSourceCutover
  >();
  const retirePendingRequestAuthSourceCutoverForCurrentSuccessor = (
    pending: PendingRequestAuthSourceCutover,
  ): boolean => {
    const matches = Array.from(params.trackedSessionsByKey.values()).filter(
      (tracked) =>
        normalizeOptionalString(tracked.happySessionId) === pending.sessionId,
    );
    if (matches.length !== 1 || matches[0] === pending.tracked) {
      return false;
    }
    const successor = matches[0]!;
    const currentCapabilityPath =
      pending.resolveCurrentCapabilityPath(successor);
    if (!currentCapabilityPath) return false;
    const successorSource = resolveRequestAuthSourceCutoverRequirement({
      tracked: successor,
      currentCapabilityPath,
    });
    if (successorSource.status !== 'current') {
      return false;
    }
    if (
      pendingRequestAuthSourceCutoverBySessionId.get(pending.sessionId) ===
      pending
    ) {
      pendingRequestAuthSourceCutoverBySessionId.delete(pending.sessionId);
    }
    return true;
  };
  const requestPendingRequestAuthSourceCutover = (
    pending: PendingRequestAuthSourceCutover,
  ): Promise<RestartSessionRunnerResult> => {
    if (pending.attempt) return pending.attempt;
    const attempt = (async (): Promise<RestartSessionRunnerResult> => {
      try {
        const result = await restartSessionRunnerForRequestAuthSourceCutover({
          tracked: pending.tracked,
          currentIdentity: resolveCurrentSessionRunnerLaunchIdentity(),
          requestRestart: requestSessionRunnerVersionRuntimeRefresh,
          requirement: pending.requirement,
          resolveCurrentCapabilityPath: () =>
            pending.resolveCurrentCapabilityPath(pending.tracked),
          resolveActivityDisabledReason:
            resolveSessionRunnerActivityDisabledReason,
        });
        logger.debug(
          '[DAEMON RUN] Reattached Agent request-auth source cutover attempt settled',
          {
            sessionId: pending.sessionId,
            agentId: pending.agentId,
            status: result.status,
            reasonCode: result.reasonCode ?? null,
          },
        );
        if (
          result.status === 'restarted' &&
          retirePendingRequestAuthSourceCutoverForCurrentSuccessor(pending)
        ) {
          return result;
        }
        return result;
      } catch (error) {
        logger.debug(
          '[DAEMON RUN] Reattached Agent request-auth source cutover attempt failed closed',
          {
            sessionId: pending.sessionId,
            agentId: pending.agentId,
            error: serializeAxiosErrorForLog(error),
          },
        );
        return {
          ok: false,
          status: 'ineligible',
          sessionId: pending.sessionId,
          reasonCode: 'runner_generation_unattested',
        };
      }
    })();
    pending.attempt = attempt;
    void attempt.finally(() => {
      if (pending.attempt === attempt) {
        pending.attempt = null;
      }
    });
    return attempt;
  };
  const requestPendingRequestAuthSourceCutoverAtBoundary = (
    pending: PendingRequestAuthSourceCutover,
  ): Promise<RestartSessionRunnerResult> => {
    if (pending.boundaryAttempt) return pending.boundaryAttempt;
    const attempt = requestPendingRequestAuthSourceCutover(pending);
    pending.boundaryAttempt = attempt;
    void attempt.then((result) => {
      if (
        pending.boundaryAttempt === attempt &&
        result.status === 'busy' &&
        result.reasonCode === 'turn_in_progress'
      ) {
        pending.boundaryAttempt = null;
      }
    });
    return attempt;
  };
  const shutdownCancellationDomains = createDaemonShutdownCancellationDomains();
  const recoverReattachedAgentRequestAuth = async (
    signal: AbortSignal = shutdownCancellationDomains.daemonWorkSignal,
  ): Promise<void> => {
    if (signal.aborted) return;
    const reattached = [...params.trackedSessionsByKey.values()].filter(
      (tracked) => tracked.reattachedFromDiskMarker === true,
    );
    if (reattached.length === 0) return;
    if (
      !params.activateSessionPurposeBindings &&
      !params.resolveRequesterSessionRuntimeContext
    ) {
      logger.debug(
        '[DAEMON RUN] Reattached Agent request-auth recovery left authority unavailable',
        {
          candidateCount: reattached.length,
          reason: 'session_purpose_binding_owner_unavailable',
        },
      );
      return;
    }

    let runtimeRegistryLease: Awaited<
      ReturnType<typeof acquireAuthoritativePluginRuntimeRegistryLease>
    > | null = null;
    try {
      runtimeRegistryLease =
        await acquireDaemonPluginRuntimeRegistryLease();
      if (signal.aborted) return;
      const activeRuntimeRegistryLease = runtimeRegistryLease;
      const outcomes = await Promise.allSettled(
        reattached.map(async (tracked) => {
          if (signal.aborted) return;
          const trackedMapPid = tracked.pid;
          const expectedPid = tracked.sessionRunnerPid ?? tracked.pid;
          const sessionId = normalizeOptionalString(tracked.happySessionId);
          const agentId = resolveTrackedSessionCatalogAgentId(tracked);
          const materializationIdentity =
            resolveConnectedServiceMaterializationIdentityFromTrackedSession(
              tracked,
            );
          const expectedRunnerIdentity =
            resolveTrackedSessionRunnerIdentity(tracked);
          const expectedProcessCommandHash = normalizeOptionalString(
            expectedRunnerIdentity?.processCommandHash,
          );
          const expectedProcessStartTimeMs =
            expectedRunnerIdentity?.processStartTimeMs;
          const authorityPath =
            tracked.agentRuntimeDaemonServiceAuthorityFilePath;
          const parsedBindings =
            ConnectedServiceBindingsV2IngressSchema.safeParse(
              tracked.spawnOptions?.connectedServices,
            );
          const unavailable = (reason: string): void => {
            logger.debug(
              '[DAEMON RUN] Reattached Agent request-auth recovery left authority unavailable',
              {
                sessionId,
                agentId,
                reason,
              },
            );
          };
          if (
            !sessionId ||
            /^PID-\d+$/u.test(sessionId) ||
            !agentId ||
            !materializationIdentity ||
            !parsedBindings.success ||
            !expectedProcessCommandHash ||
            !authorityPath ||
            typeof expectedProcessStartTimeMs !== 'number' ||
            !Number.isFinite(expectedProcessStartTimeMs)
          ) {
            unavailable('reattached_agent_identity_or_bindings_unavailable');
            return;
          }

          const isTrackedPidCurrent = () =>
            !signal.aborted &&
            tracked.pid === trackedMapPid &&
            tracked.reportMarkerCustody?.retiring !== true &&
            isCurrentTrackedSession(params.trackedSessionsByKey, tracked);
          if (!isTrackedPidCurrent()) {
            unavailable('reattached_agent_lifecycle_changed');
            return;
          }
          let accountContext: RequesterSessionRuntimeContext | null;
          let lentAccounts: Awaited<ReturnType<typeof openLentConnectedAccounts>> | null;
          try {
            lentAccounts = keepsAccountContentClosed(tracked, params.externalActionAccountId)
              ? await openLentConnectedAccounts({ read: createSessionLentConnectedAccountsReader(tracked),
                connectedServices: parsedBindings.data, reloadController: pluginRuntimeController })
              : null;
            accountContext = lentAccounts ? null : await resolveSessionAccountContext(
              sessionId,
              undefined,
              signal,
            );
          } catch (error) {
            if (!signal.aborted) {
              unavailable(error instanceof LentConnectedAccountsRefusedError ? error.code : 'requester_session_not_current');
            }
            return;
          }
          let accountContextRetained = false;
          const isBorrowedAccountCurrent = () =>
            isTrackedPidCurrent() &&
            (!accountContext ||
              tracked.requesterSessionRuntimeContext === accountContext);
          try {
            if (!isBorrowedAccountCurrent()) {
              unavailable('reattached_agent_lifecycle_changed');
              return;
            }
            const activateSessionPurposeBindings = accountContext
              ? accountContext.activateSessionPurposeBindings
              : lentAccounts ? lentAccounts.owner.activateSessionPurposeBindings : params.activateSessionPurposeBindings;
            if (!activateSessionPurposeBindings) {
              unavailable('session_purpose_binding_owner_unavailable');
              return;
            }
            const materializationBaseDir =
              accountContext?.connectedServicesMaterializationBaseDir ??
              params.connectedServicesMaterializationBaseDir;

            const retainedAuthority =
              await readAgentRuntimeDaemonServiceAuthorityForVerifiedMarker({
                happyHomeDir: configuration.happyHomeDir,
                publicReleaseRing: configuration.publicReleaseRing,
                path: authorityPath,
                sessionId,
                runner: {
                  pid: expectedPid,
                  processStartTimeMs: expectedProcessStartTimeMs,
                  processCommandHash: expectedProcessCommandHash,
                },
              });
            if (signal.aborted) return;
            const acquireRetainedPurposeContributions =
              activeRuntimeRegistryLease.registry
                .acquireRetainedRunnerAgentPurposeContributions;
            if (
              !retainedAuthority ||
              retainedAuthority.retainedAgent.agentId !== agentId ||
              !tracked.runnerAgentSourceCustodyV1 ||
              !pluginSourceCustodyV1Equal(
                tracked.runnerAgentSourceCustodyV1,
                retainedAuthority.retainedAgent.sourceCustody,
              ) ||
              !acquireRetainedPurposeContributions
            ) {
              unavailable('retained_agent_request_auth_declaration_unavailable');
              return;
            }
            const retainedPurposeContributions = await (async () => {
              try {
                return await acquireRetainedPurposeContributions({
                  binding: retainedAuthority.retainedAgent,
                  pluginHardRevocationRevision:
                    retainedAuthority.pluginHardRevocationRevision,
                  runnerSnapshotIdentity:
                    retainedAuthority.runner.snapshotIdentity,
                });
              } catch {
                return null;
              }
            })();
            if (!retainedPurposeContributions) {
              unavailable('retained_agent_request_auth_declaration_unavailable');
              return;
            }
            if (signal.aborted) {
              await retainedPurposeContributions.release();
              return;
            }
            const contributions = retainedPurposeContributions.contributes;

            const purposeSnapshot =
              resolveQualifiedPurposeBindingSnapshotForAgentSpawn({
                agentId,
                bindings: parsedBindings.data,
                contributions,
                sessionSource: tracked.spawnOptions?.runtimeDescriptorV1?.agent.source === 'cloud' ? 'cloud' : 'local',
              });
            if (!purposeSnapshot?.purposes.length) {
              await retainedPurposeContributions.release();
              return;
            }
            const activateSessionSelection = async () => {
              await assertSessionProcessCurrent(
                sessionId,
                accountContext,
                undefined,
                signal,
              );
              if (!isBorrowedAccountCurrent()) {
                throw new Error('reattached_agent_lifecycle_changed');
              }
              return activateSessionPurposeBindings({
                sessionId,
                purposes: purposeSnapshot.purposes,
                bindings: purposeSnapshot.bindings,
                ...(purposeSnapshot.directMaterialOrigins
                  ? {
                      directMaterialOrigins:
                        purposeSnapshot.directMaterialOrigins,
                    }
                  : {}),
              });
            };
            const requestAuthUses = purposeSnapshot.requestAuthUses;
            if (
              !requestAuthUses?.length ||
              resolveQualifiedRequestAuthPurposeBindingsFromSnapshot(
                purposeSnapshot,
              ).length === 0
            ) {
              // No request-auth file to renew, but the Session still keeps the accounts it
              // started with; without them its Agent would be given the saved defaults.
              await retainedPurposeContributions.release();
              try {
                const lease = await activateSessionSelection();
                const previousCleanup =
                  params.sessionAttachCleanupByKey.get(tracked.trackingKey);
                params.sessionAttachCleanupByKey.set(
                  tracked.trackingKey,
                  async () => {
                    lease.dispose();
                    await previousCleanup?.();
                    await releaseSessionAccountContext(accountContext);
                  },
                );
                accountContextRetained = true;
              } catch {
                if (!signal.aborted) {
                  unavailable('session_purpose_binding_activation_failed');
                }
              }
              return;
            }

            const materializedRootDir =
              resolveConnectedServiceMaterializedRootDir({
                baseDir: materializationBaseDir,
                agentId,
                materializationKey: materializationIdentity.id,
              });
            const capabilityPath =
              resolveConnectedAccountRequestAuthCapabilityPath(
                materializedRootDir,
              );
            const ownedRetainedDevCapabilityPaths =
              await resolveOwnedRetainedDevRequestAuthCapabilityPaths({
                tracked,
                agentId,
                bindings: parsedBindings.data,
              });
            if (signal.aborted) {
              await retainedPurposeContributions.release();
              return;
            }
            const sourceCutover = resolveRequestAuthSourceCutoverRequirement({
              tracked,
              currentCapabilityPath: capabilityPath,
              ownedRetainedDevCapabilityPaths,
            });
            if (sourceCutover.status === 'unavailable') {
              await retainedPurposeContributions.release();
              unavailable(sourceCutover.reason);
              return;
            }
            if (sourceCutover.status === 'required') {
              await retainedPurposeContributions.release();
              const resolveCurrentCapabilityPath = (
                candidate: TrackedSession,
              ): string | null => {
                const currentMaterializationIdentity =
                  resolveConnectedServiceMaterializationIdentityFromTrackedSession(
                    candidate,
                  );
                if (!currentMaterializationIdentity) return null;
                return resolveConnectedAccountRequestAuthCapabilityPath(
                  resolveConnectedServiceMaterializedRootDir({
                    baseDir: materializationBaseDir,
                    agentId,
                    materializationKey: currentMaterializationIdentity.id,
                  }),
                );
              };
              const pending: PendingRequestAuthSourceCutover = {
                sessionId,
                agentId,
                tracked,
                requirement: sourceCutover.requirement,
                resolveCurrentCapabilityPath,
                attempt: null,
                boundaryAttempt: null,
              };
              pendingRequestAuthSourceCutoverBySessionId.set(
                sessionId,
                pending,
              );
              return;
            }
            const previousCapability =
              await inspectConnectedAccountRequestAuthCapabilityFile({
                path: capabilityPath,
                materializedRootDir,
              });
            if (signal.aborted) {
              await retainedPurposeContributions.release();
              return;
            }
            if (
              !previousCapability ||
              previousCapability.materializationId !==
                materializationIdentity.id
            ) {
              await retainedPurposeContributions.release();
              unavailable('request_auth_capability_recovery_facts_unavailable');
              return;
            }

            let sessionPurposeBindingLease: ReturnType<
              typeof activateSessionPurposeBindings
            >;
            try {
              sessionPurposeBindingLease = await activateSessionSelection();
            } catch {
              await retainedPurposeContributions.release();
              if (!signal.aborted) {
                unavailable('session_purpose_binding_activation_failed');
              }
              return;
            }

            const redactionLease = createProviderRedactionLease({ values: [] });
            const subject = scopeConnectedAccountSessionPurposeBindingLease({
              lease: sessionPurposeBindingLease,
              subjectId: sessionPurposeBindingLease.subjectId,
              parentSessionId: sessionId,
              modelSourceSessionId: sessionId,
              uses: requestAuthUses,
              ...(isLegacyServiceKeyedCompatibilityCatalogAgent(
                contributions.catalogEntriesById[agentId],
              )
                ? { legacyServiceKeyedCompatibility: true as const }
                : {}),
              registerRedaction: redactionLease.add,
              transcriptSessionId: sessionId,
            });
            const previousAttachCleanup =
              params.sessionAttachCleanupByKey.get(tracked.trackingKey) ?? null;
            let capability: ConnectedAccountRequestAuthCapabilityDescriptor | null =
              null;
            let capabilityRetired = false;
            let leaseDisposed = false;
            let redactionClosed = false;
            const retireRecoveredAuthority = async (): Promise<void> => {
              if (!leaseDisposed) {
                leaseDisposed = true;
                sessionPurposeBindingLease.dispose();
              }
              const currentCapability = capability;
              if (currentCapability && !capabilityRetired) {
                capabilityRetired = true;
                await connectedAccountRequestAuthRegistry.retire(
                  currentCapability,
                );
              }
              if (!redactionClosed) {
                redactionClosed = true;
                redactionLease.close();
              }
            };
            let lifecycleCleanupStarted = false;
            let lifecycleCleanupPromise: Promise<void> | null = null;
            const lifecycleCleanup = async (): Promise<void> => {
              accountContextRetained = true;
              lifecycleCleanupStarted = true;
              lifecycleCleanupPromise ??= (async () => {
                await retireRecoveredAuthority();
                await retainedPurposeContributions.release();
                await previousAttachCleanup?.();
                await releaseSessionAccountContext(accountContext);
              })();
              await lifecycleCleanupPromise;
            };

            // The existing reattach lifecycle owns retirement before the
            // replacement capability is published. The entry is keyed by the
            // tracked Session, so a PID promotion keeps it.
            params.sessionAttachCleanupByKey.set(
              tracked.trackingKey,
              lifecycleCleanup,
            );
            try {
              capability = await connectedAccountRequestAuthRegistry.activate({
                subject,
                materializedRootDir,
                materializationId: materializationIdentity.id,
                httpPort: requireConnectedAccountRequestAuthHttpPort(),
                finalizeStagedAuthorityCommit: async (descriptor, commit) => {
                  if (signal.aborted) {
                    throw new Error('reattached_agent_process_identity_changed');
                  }
                  await assertSessionProcessCurrent(
                    sessionId,
                    accountContext,
                    undefined,
                    signal,
                  );
                  const isExactProcessCurrent =
                    await isPidSafeHappySessionProcess(
                      {
                        pid: expectedPid,
                        expectedProcessCommandHash,
                        expectedProcessStartTimeMs,
                      },
                      params.reattachedAgentRequestAuthPidSafetyDependencies,
                    );
                  if (
                    // The running child was launched under the
                    // predecessor capability's exact subject
                    // scope. Recovering a differently scoped
                    // authority onto that same process would
                    // commit credentials across a changed
                    // subject scope, so the replacement scope
                    // must equal the recovered one.
                    signal.aborted ||
                    descriptor.subjectScopeDigest !==
                      previousCapability.subjectScopeDigest ||
                    !isExactProcessCurrent ||
                    !isBorrowedAccountCurrent() ||
                    lifecycleCleanupStarted ||
                    tracked.pid !== trackedMapPid ||
                    (tracked.sessionRunnerPid ?? tracked.pid) !== expectedPid ||
                    !isCurrentTrackedSession(
                      params.trackedSessionsByKey,
                      tracked,
                    ) ||
                    params.sessionAttachCleanupByKey.get(
                      tracked.trackingKey,
                    ) !== lifecycleCleanup ||
                    resolveTrackedSessionRunnerIdentity(tracked)
                      ?.processCommandHash !== expectedProcessCommandHash ||
                    resolveTrackedSessionRunnerIdentity(tracked)
                      ?.processStartTimeMs !== expectedProcessStartTimeMs ||
                    !subject.isCurrent()
                  ) {
                    throw new Error('reattached_agent_process_identity_changed');
                  }
                  commit();
                },
              });
              const currentPid = tracked.pid;
              if (
                signal.aborted ||
                !isBorrowedAccountCurrent() ||
                lifecycleCleanupStarted ||
                currentPid !== trackedMapPid ||
                (tracked.sessionRunnerPid ?? tracked.pid) !== expectedPid ||
                !isCurrentTrackedSession(
                  params.trackedSessionsByKey,
                  tracked,
                ) ||
                params.sessionAttachCleanupByKey.get(tracked.trackingKey) !==
                  lifecycleCleanup
              ) {
                await retireRecoveredAuthority();
                await retainedPurposeContributions.release();
                if (
                  !lifecycleCleanupStarted &&
                  params.sessionAttachCleanupByKey.get(tracked.trackingKey) ===
                    lifecycleCleanup
                ) {
                  if (previousAttachCleanup) {
                    params.sessionAttachCleanupByKey.set(
                      tracked.trackingKey,
                      previousAttachCleanup,
                    );
                  } else {
                    params.sessionAttachCleanupByKey.delete(
                      tracked.trackingKey,
                    );
                  }
                }
                unavailable('reattached_agent_lifecycle_changed');
              } else {
                accountContextRetained = true;
              }
            } catch {
              await retireRecoveredAuthority().catch(() => undefined);
              await retainedPurposeContributions
                .release()
                .catch(() => undefined);
              if (
                !lifecycleCleanupStarted &&
                params.sessionAttachCleanupByKey.get(tracked.trackingKey) ===
                  lifecycleCleanup
              ) {
                if (previousAttachCleanup) {
                  params.sessionAttachCleanupByKey.set(
                    tracked.trackingKey,
                    previousAttachCleanup,
                  );
                } else {
                  params.sessionAttachCleanupByKey.delete(tracked.trackingKey);
                }
              }
              if (!signal.aborted) {
                unavailable('request_auth_capability_activation_failed');
              }
            }
          } finally {
            if (!accountContextRetained) {
              await releaseSessionAccountContext(accountContext);
            }
          }
        }),
      );
      for (const outcome of outcomes) {
        if (outcome.status === 'rejected' && !signal.aborted) {
          logger.debug(
            '[DAEMON RUN] Reattached Agent request-auth recovery failed for tracked session',
            {
              error: serializeAxiosErrorForLog(outcome.reason),
            },
          );
        }
      }
    } catch {
      if (!signal.aborted) {
        logger.debug(
          '[DAEMON RUN] Reattached Agent request-auth recovery left authority unavailable',
          {
            candidateCount: reattached.length,
            reason: 'plugin_contribution_registry_unavailable',
          },
        );
      }
    } finally {
      await runtimeRegistryLease?.release().catch(() => undefined);
    }
  };
  let queueHostedWebStaticAssetSync: (
    reason: HostedWebStaticAssetSyncReason,
  ) => Promise<void> = async () => {};
  const disconnectedTerminalHostCandidates = [
    ...(params.startupTerminalRecovery?.disconnectedTerminalHostCandidates ??
      []),
  ];
  const unresolvedTerminalHostSessionIds = new Set(
    params.startupTerminalRecovery?.unresolvedTerminalHostSessionIds ?? [],
  );
  const disconnectedTerminalHostResultsBySessionId = new Map<
    string,
    DisconnectedTerminalHostSupervisionResult
  >();
  const registerDisconnectedTerminalHostCandidate = (
    candidate: DisconnectedTerminalHostCandidate,
  ): void => {
    disconnectedTerminalHostResultsBySessionId.delete(candidate.sessionId);
    unresolvedTerminalHostSessionIds.delete(candidate.sessionId);
    for (
      let index = disconnectedTerminalHostCandidates.length - 1;
      index >= 0;
      index -= 1
    ) {
      if (
        disconnectedTerminalHostCandidates[index]?.sessionId ===
        candidate.sessionId
      ) {
        disconnectedTerminalHostCandidates.splice(index, 1);
      }
    }
    disconnectedTerminalHostCandidates.push(candidate);
  };
  const retireTerminalControlServiceabilityForCurrentAccount = async (
    input: Omit<
      Parameters<typeof retireExactTerminalControlServiceability>[0],
      'credentials' | 'attachmentId' | 'expectedRunner' | 'terminalMode'
    > & TerminalControlServiceabilityRetirementTarget & Readonly<{ metadataContext?: StopSessionOptions['metadataContext'] }>,
    retainedAttribution?: TrackedSession['requesterWorkAttributionV1'],
  ) => {
    if (input.metadataContext) {
      const { metadataContext, ...target } = input;
      return await retireExactTerminalControlServiceability({ ...target, ...metadataContext });
    }
    return await withSessionStopMetadataContext(input.sessionId, context =>
      retireExactTerminalControlServiceability({ ...input, ...context,
        currentness: { ...input.currentness, ...context.currentness, assertCurrent: () => {
          input.currentness?.assertCurrent?.();
          context.currentness?.assertCurrent?.();
        } },
      }), retainedAttribution);
  };
  const withSessionStopMetadataContext = async <T>(
    sessionId: string,
    operation: (context: NonNullable<StopSessionOptions['metadataContext']>) => Promise<T>,
    retainedAttribution?: TrackedSession['requesterWorkAttributionV1'],
    signal?: AbortSignal,
  ): Promise<T> => {
    const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
    const attribution = retainedAttribution ?? tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1;
    // Stop writes Account metadata; it must not construct Settings, secrets or
    // Connected Accounts just to stop this daemon Account's admitted runner.
    // Attribution selects credentials, while Home and the tuple writer still
    // authorize the mutation and verify encryption currentness.
    if (attribution && attribution.accountId === params.externalActionAccountId
      && attribution.serverId === params.serverId && attribution.machineId === params.machineId) {
      return await runWithServerHttpBaseUrl(params.serverBaseUrl, () => operation({
        credentials: params.credentials,
        currentness: { ...(signal ? { signal } : {}), assertCurrent: () => {
          signal?.throwIfAborted();
          if (controlRuntimeResourcesDisposed || isRuntimePublicationQuiescing()
            || configuration.activeServerId !== params.serverId) throw new Error('requester_session_not_current');
        } },
      }));
    }
    return await withSessionProcessContext(sessionId, async (context) => {
      await assertSessionProcessCurrent(sessionId, context);
      return await withSessionAccountHome(context, () => operation({
        credentials: context?.bootstrap.credentials ?? params.credentials,
        currentness: { ...(signal ? { signal } : {}), ...(context ? { verifyCurrent: () => context.isCurrent(signal) } : {}) },
      }));
    }, retainedAttribution, signal);
  };
  const forgetDisconnectedTerminalHostCandidates = (
    input: Readonly<{
      sessionId: string;
      attachmentId?: string;
    }>,
  ): DisconnectedTerminalHostCandidate[] => {
    const removed: DisconnectedTerminalHostCandidate[] = [];
    for (
      let index = disconnectedTerminalHostCandidates.length - 1;
      index >= 0;
      index -= 1
    ) {
      const candidate = disconnectedTerminalHostCandidates[index];
      if (!candidate || candidate.sessionId !== input.sessionId) continue;
      if (input.attachmentId && candidate.attachmentId !== input.attachmentId)
        continue;
      removed.push(candidate);
      disconnectedTerminalHostCandidates.splice(index, 1);
    }
    if (removed.length > 0) disconnectedTerminalHostResultsBySessionId.delete(input.sessionId);
    return removed;
  };
  const retireDisconnectedTerminalHostCandidate = async (
    input: Readonly<{ sessionId: string; attachmentId?: string }>,
  ): Promise<void> => {
    await Promise.all(
      forgetDisconnectedTerminalHostCandidates(input).map(async ({ trackingKey, pid }) => {
        await removeSessionMarker(trackingKey).catch((error) => {
          logger.debug(
            '[DAEMON RUN] Retired terminal host but failed to remove its disconnected marker',
            {
              sessionId: input.sessionId,
              pid,
              error,
            },
          );
        });
      }),
    );
  };
  const disconnectedTerminalHostResumeLifecycle =
    createDisconnectedTerminalHostResumeLifecycle({
      unresolvedTerminalHostSessionIds,
      clearUnresolvedTerminalHostSession: (sessionId) => {
        unresolvedTerminalHostSessionIds.delete(sessionId);
      },
      findDisconnectedCandidate: (sessionId) =>
        disconnectedTerminalHostCandidates.find(
          (candidate) => candidate.sessionId === sessionId,
        ) ?? null,
      resolveResumeGateForCandidate: async (candidate) => {
        const result = await superviseDisconnectedTerminalHost(candidate);
        if (
          result.state !== 'recoverable_unservable' ||
          result.reason !== 'runner_absent' ||
          candidate.controlDescriptorAvailable !== true
        ) {
          return resolveDisconnectedTerminalHostResumeGate(result);
        }
        // Selection reads the captured runtime, not today's Account default.
        // The retained host and native identity are still admitted by the
        // selected runtime's existing endpoint/terminal recovery owners.
        const selected = await resolveTrackedSessionTerminalPresentation(
          {
            trackingKey: candidate.trackingKey,
            pid: candidate.pid,
            startedBy: 'daemon',
            happySessionId: candidate.sessionId,
            spawnOptions: candidate.spawnOptions,
            happySessionMetadataFromLocalWebhook: candidate.metadata,
          },
          candidate.handle.kind,
        );
        return resolveDisconnectedTerminalHostResumeGate(result, {
          ...selected,
          controlDescriptorAvailable: candidate.controlDescriptorAvailable,
        });
      },
      retireCandidate: retireDisconnectedTerminalHostCandidate,
    });
  // One supervision per exact attachment at a time: startup recovery runs beside the resume
  // gate and Stop, which share it instead of retiring the same host twice.
  const disconnectedTerminalHostSupervisionsInFlight = new Map<string, Promise<DisconnectedTerminalHostSupervisionResult>>();
  const superviseDisconnectedTerminalHost = async (
    candidate: DisconnectedTerminalHostCandidate,
  ): Promise<DisconnectedTerminalHostSupervisionResult> => {
    const existing = disconnectedTerminalHostResultsBySessionId.get(
      candidate.sessionId,
    );
    if (existing) return existing;
    const flightKey = `${candidate.sessionId}\0${candidate.attachmentId}`;
    const inFlight = disconnectedTerminalHostSupervisionsInFlight.get(flightKey);
    if (inFlight) return await inFlight;
    const supervision = superviseDisconnectedTerminalHostOnce(candidate)
      .finally(() => disconnectedTerminalHostSupervisionsInFlight.delete(flightKey));
    disconnectedTerminalHostSupervisionsInFlight.set(flightKey, supervision);
    return await supervision;
  };
  const superviseDisconnectedTerminalHostOnce = async (
    candidate: DisconnectedTerminalHostCandidate,
  ): Promise<DisconnectedTerminalHostSupervisionResult> => {
    const adapters = (await params.loadTerminalHostAdapters?.()) ?? {};
    const result = await superviseDisconnectedTerminalHostCandidate({
      candidate,
      terminalHostAdapters: adapters,
      isHeldAgentAlive: sparedHeldAgents.isHeldAgentAlive,
      probeSessionServiceability: async (sessionId) =>
        await probeSessionRunnerServiceability({
          sessionId,
          trackedSessions: params.trackedSessionsByKey.values(),
          probeCapability: async () =>
            await probeAlreadyRunningExistingSessionServiceability({
              sessionId,
              credentials: params.credentials,
              abortSignal: shutdownCancellationDomains.daemonWorkSignal,
              isShuttingDown: isRuntimePublicationQuiescing,
            }),
        }),
      retireExactTerminalControlServiceability: async ({
        sessionId,
        attachmentInfo,
        terminalMode,
      }) => {
        return await retireTerminalControlServiceabilityForCurrentAccount({
          sessionId,
          attachmentId: attachmentInfo.attachmentId,
          terminalMode,
        });
      },
    });
    if (!disconnectedTerminalHostCandidates.includes(candidate)) return result;
    if (result.state === 'stopped') {
      // Supervision has already removed the exact attachment and its marker.
      forgetDisconnectedTerminalHostCandidates(candidate);
      return result;
    }
    disconnectedTerminalHostResultsBySessionId.set(candidate.sessionId, result);
    if (
      result.state === 'recoverable_unservable' ||
      result.state === 'unknown'
    ) {
      await publishCurrentTerminalControlServiceability({
        credentials: params.credentials,
        happyHomeDir: configuration.happyHomeDir,
        sessionId: candidate.sessionId,
        serviceability: result,
      }).catch((error) => {
        logger.debug(
          '[DAEMON RUN] Failed to publish disconnected terminal control serviceability',
          {
            sessionId: candidate.sessionId,
            error: serializeAxiosErrorForLog(error),
          },
        );
      });
    }
    return result;
  };
  // Recovery of hosts left by ended runners runs beside startup, never ahead of it: retiring a
  // dead host writes Account metadata through owners this startup has not finished preparing
  // (a restarted daemon waited on it forever, 2026-11-18 windows2). Each consumer that needs a
  // verdict awaits the same memoized supervision.
  void Promise.all(
    disconnectedTerminalHostCandidates.map(superviseDisconnectedTerminalHost),
  ).catch((error) => {
    logger.warn('[DAEMON RUN] Startup terminal-host recovery failed; the next supervision pass retries it', {
      error: serializeAxiosErrorForLog(error),
    });
  });
  const physicallyRetiredTerminalAttachmentIdBySessionId = new Map<
    string,
    string
  >();
  const stopSessionCore = createStopSession({
    ownerRemainder,
    trackedSessionsByKey: params.trackedSessionsByKey,
    onChildExited: (pid, exit) => onChildExited(pid, exit),
    retireAbsentTerminalControlServiceability: async ({ sessionId, trackedSession, metadataContext, stoppedAt, lifecycleStateReason }) =>
      await retireStoppedPlainRunnerControlServiceability({ sessionId, trackedSession,
        publishRetirement: expectedRunner => retireTerminalControlServiceabilityForCurrentAccount({
        sessionId,
        ...(metadataContext ? { metadataContext } : {}),
        terminalMode: 'plain',
        stoppedAt,
        lifecycleStateReason,
        expectedRunner,
      }, trackedSession.requesterWorkAttributionV1 ?? trackedSession.spawnOptions?.requesterWorkAttributionV1) }),
    retireUpstreamAuthorityBeforeProcessStop: async (trackingKey) =>
      await retireUpstreamAuthorityBeforeProcessStop({
        trackingKey,
        spawnResourceCleanupByKey: params.spawnResourceCleanupByKey,
      }),
    loadTerminalHostAdapters: params.loadTerminalHostAdapters,
    recoverStrandedTerminalControlServiceability: async ({
      sessionId,
      expectedAttachmentId,
      borrowedAttachment,
      metadataContext,
      stoppedAt,
      lifecycleStateReason,
    }) =>
      await recoverStrandedTerminalControlServiceability({
        credentials: metadataContext?.credentials ?? params.credentials,
        ...(metadataContext?.currentness ? { currentness: metadataContext.currentness } : {}),
        ...(metadataContext?.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: metadataContext.resolveAuthorizationHeaders } : {}),
        currentMachineId: params.machineId,
        sessionId,
        expectedAttachmentId,
        borrowedAttachment,
        stoppedAt,
        lifecycleStateReason,
        loadTerminalHostAdapters: async () =>
          (await params.loadTerminalHostAdapters?.()) ?? {},
        retireExactTerminalControlServiceability: async (input) =>
          await retireTerminalControlServiceabilityForCurrentAccount({ ...input, ...(metadataContext ? { metadataContext } : {}) }),
      }),
    areTrackedRunnersExited: async ({ runners }) =>
      await waitForTrackedRunnerProcessesExit({
        runners,
        timeoutMs: 0,
        pollIntervalMs: 0,
      }),
    waitForTrackedRunnersExit: async ({ sessionId, runners }) => {
      await waitForExistingSessionExitIfStopRequested({
        sessionId,
        expectedRunners: runners,
        trackedSessionsByKey: params.trackedSessionsByKey,
        timeoutMs: configuration.daemonStopSessionWaitForExitMs,
        pollIntervalMs:
          configuration.daemonStopSessionWaitForExitPollIntervalMs,
        onExitObserved: (pid, exit) => onChildExited(pid, exit),
      });
      return runners.every(({ trackingKey }) => !params.trackedSessionsByKey.has(trackingKey));
    },
    onExactTerminalAttachmentRetired: async (input) => {
      physicallyRetiredTerminalAttachmentIdBySessionId.set(
        input.sessionId,
        input.attachmentInfo.attachmentId,
      );
    },
    retireExactTerminalControlServiceability: async ({
      sessionId,
      attachmentInfo,
      terminalMode,
      metadataContext,
      stoppedAt,
      lifecycleStateReason,
    }) => {
      return await retireTerminalControlServiceabilityForCurrentAccount({
        sessionId,
        attachmentId: attachmentInfo.attachmentId,
        terminalMode,
        stoppedAt,
        lifecycleStateReason,
        ...(metadataContext ? { metadataContext } : {}),
      });
    },
  });
  const readPersistedConnectedServiceSwitchSessionMetadata = async (
    sessionIdRaw: string,
  ): Promise<Record<string, unknown> | null> => {
    const sessionId = normalizeOptionalString(sessionIdRaw);
    if (!sessionId) return null;
    return await withSessionAccountContext(sessionId, async (accountContext) => {
      if (accountContext)
        return await withSessionAccountHome(accountContext, async () => {
          const metadata =
            await resolvePersistedConnectedServiceSwitchSessionState({
              token: accountContext.bootstrap.credentials.token,
              credentials: accountContext.bootstrap.credentials,
              sessionId,
            }).then(state => state.metadata);
          await assertSessionAccountCurrent(sessionId, accountContext);
          return metadata;
        });
      return await resolvePersistedConnectedServiceSwitchSessionState({
        token: params.credentials.token,
        credentials: params.credentials,
        sessionId,
      }).then(state => state.metadata);
    });
  };

  const resumeIntentChanged = { kind: 'launch_error', code: 'intent_changed', message: 'Session resume admission unavailable' } as const;
  const runSpawnSession = async (
    options: SpawnSessionOptions,
    behavior: Readonly<{
      nudgeAlreadyRunningPendingQueue: boolean;
      automaticExistingSessionResume: boolean;
      pendingActivation?: PendingSessionResumeAdmission;
      preparedProviderRestart?: PreparedConnectedAccountModelRestart;
      isLaunchAdmissionCurrent: () => boolean;
      callerSignal?: AbortSignal;
      currentResumeAdmission?: ReturnType<SessionRunnerRespawnManager['prepareFreshExplicitResumeAdmission']>;
      freshExplicitResumeAdmission?: ReturnType<SessionRunnerRespawnManager['prepareFreshExplicitResumeAdmission']>;
      managerResume?: Readonly<{ clear: () => Promise<void> }>;
    }>,
    onInFlightHostLaunchCancellation: (result: SpawnSessionResult) => void,
  ): Promise<SpawnSessionResult> => {
    let acquiredRequesterRuntime: RequesterSessionRuntimeContext | null = null;
    const launchAccountSettingsLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
    const requesterRuntimeUnavailable = (reason?: RequesterSessionCustodyRefusalCode): Extract<SpawnSessionResult, { type: 'error' }> => ({
      type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE,
      errorMessage: 'Requester Account runtime unavailable',
      errorDetail: projectRequesterSessionCustodyLaunchError('Requester Session access could not be restored', reason),
    });
    try {
      const existingSessionId = normalizeOptionalString(options.existingSessionId);
      let ordinaryAgentIsolationAccountSource: SessionAgentIsolationAccountSource | undefined;
      const suppliedRequesterRuntime = options.requesterSessionRuntimeContext;
      if (suppliedRequesterRuntime) {
        if (suppliedRequesterRuntime.bootstrap !== options.requesterSessionBootstrap) {
          return requesterRuntimeUnavailable('requester_session_custody_bootstrap_mismatch');
        }
        if (existingSessionId && suppliedRequesterRuntime.bootstrap.getBoundSessionId() !== existingSessionId) {
          return requesterRuntimeUnavailable('requester_session_custody_session_mismatch');
        }
        if (!await suppliedRequesterRuntime.isCurrent()) {
          return requesterRuntimeUnavailable('requester_session_custody_runtime_unavailable');
        }
      }
      const recovered = !options.requesterSessionBootstrap && existingSessionId && requesterRuntimeAccess
        ? await captureRequesterCurrentnessRefusal(() => resolveSessionAccountContext(existingSessionId,
            options.requesterWorkAttributionV1, shutdownCancellationDomains.daemonWorkSignal))
        : null;
      const requesterRuntime = options.requesterSessionBootstrap
        ? suppliedRequesterRuntime ?? await params.createRequesterSessionRuntimeContext?.(options.requesterSessionBootstrap) ?? null
        : recovered?.value ?? null;
      acquiredRequesterRuntime = requesterRuntime;
      if (options.requesterSessionBootstrap && !requesterRuntime)
        return requesterRuntimeUnavailable('requester_session_custody_runtime_unavailable');
      if (!options.requesterSessionBootstrap && existingSessionId && requesterRuntimeAccess) {
        if (requesterRuntime) {
          if (requesterRuntime.bootstrap.getBoundSessionId() !== existingSessionId) {
            return requesterRuntimeUnavailable('requester_session_custody_session_mismatch');
          }
          if (!await requesterRuntime.isCurrent(shutdownCancellationDomains.daemonWorkSignal)) {
            return requesterRuntimeUnavailable('requester_session_custody_runtime_unavailable');
          }
          // Recover birth before Account/Provider preparation and child birth,
          // not later when the runner first requests a native service.
          options = { ...options, requesterSessionBootstrap: requesterRuntime.bootstrap,
            requesterSessionRuntimeContext: requesterRuntime,
            requesterWorkAttributionV1: requesterRuntime.bootstrap.attribution };
        } else {
          const signal = shutdownCancellationDomains.daemonWorkSignal;
          const origin = await params.resolveCurrentMachineExecutionOriginContext?.(signal);
          const custodyServerId = params.requesterSessionCustodyServerId ?? params.serverId;
          const isCurrent = async () => !signal.aborted && !controlRuntimeResourcesDisposed
            && !isRuntimePublicationQuiescing() && behavior.isLaunchAdmissionCurrent()
            && !!origin && origin.machineId === params.machineId
            && !await resolveRequesterLaunchAdmissionFailure(options)
            && isDeepStrictEqual(origin, await params.resolveCurrentMachineExecutionOriginContext?.(signal));
          const ordinary = await captureRequesterCurrentnessRefusal(() => captureOrdinaryRequesterSessionAccountCustodyForHost({
            happyHomeDir: configuration.happyHomeDir, serverId: custodyServerId,
            serverHttpBaseUrl: params.serverBaseUrl, sessionId: existingSessionId, machineId: params.machineId,
            hostHomeServerIdentityId: origin?.machineId === params.machineId ? origin.serverIdentityId : null,
            sessionCustodianAccountId: params.externalActionAccountId, credentials: params.credentials,
            attribution: options.requesterWorkAttributionV1, isCurrent, signal,
          }));
          if (!ordinary.value) {
            if (!behavior.isLaunchAdmissionCurrent()) {
              return projectDaemonSpawnUnavailable('intent_changed', 'Session resume admission unavailable');
            }
            return requesterRuntimeUnavailable(readRequesterSessionCustodyRefusalCode(recovered?.branch)
              ?? readRequesterSessionCustodyRefusalCode(ordinary.branch));
          }
          if (origin) ordinaryAgentIsolationAccountSource = { kind: 'ordinarySession', custody: ordinary.value, origin };
        }
      }
      const spawnParams = requesterRuntime
        ? {
            ...params,
            credentials: requesterRuntime.bootstrap.credentials,
            api: requesterRuntime.api,
            connectedServicesMaterializationBaseDir:
              requesterRuntime.connectedServicesMaterializationBaseDir,
            getConnectedServiceRefreshCoordinator: () =>
              requesterRuntime.connectedServiceRefreshCoordinator,
            getConnectedServiceQuotasCoordinator: () =>
              requesterRuntime.connectedServiceQuotasCoordinator,
            resolveManagedPurposeBindingIntent:
              requesterRuntime.resolveManagedPurposeBindingIntent,
            resolveManagedPurposeBindingIntentSelection: requesterRuntime.resolveManagedPurposeBindingIntentSelection,
            managedProviderAccountAuthority: managedProviderAccountAuthorityFor(requesterRuntime),
            activateSessionPurposeBindings:
              requesterRuntime.activateSessionPurposeBindings,
            activatePurposeBindings: requesterRuntime.activatePurposeBindings,
          }
        : ordinaryAgentIsolationAccountSource?.kind === 'ordinarySession'
          ? { ...params, credentials: ordinaryAgentIsolationAccountSource.custody.credentials }
          : params;
      // Automatic launch admission precedes all native preparation, including
      // a never-opened template's admitted software setup. The later physical
      // launch boundary still observes local Stop/cancellation and requester custody.
      let personMessageStopMetadata: Record<string, unknown> | null = null;
      if (behavior.automaticExistingSessionResume && existingSessionId) {
        const state = await resolvePersistedConnectedServiceSwitchSessionState({
          token: spawnParams.credentials.token, credentials: spawnParams.credentials, sessionId: existingSessionId,
        }).catch(() => null);
        const signal = shutdownCancellationDomains.daemonWorkSignal;
        if (requesterRuntime && !await requesterRuntime.isCurrent(signal)) return requesterRuntimeUnavailable('requester_session_custody_runtime_unavailable');
        const admission = state ? resolveSessionAutoResumeAdmissionV1({ metadata: state.metadata,
          archivedAt: state.archivedAt, machineAvailable: true, authorityAvailable: state.metadata != null,
          personMessageAt: behavior.pendingActivation?.personMessageAt }) : null;
        if (!admission) return projectDaemonSpawnUnavailable('authority_unavailable', 'Automatic Session resume authority unavailable');
        const refusal = projectSessionRunnerLaunchAdmissionFailure(admission === 'eligible' ? true
          : { kind: 'launch_error', code: admission, message: 'Automatic Session resume refused' });
        if (refusal) return refusal;
        if (behavior.pendingActivation?.personMessageAt !== undefined) personMessageStopMetadata = state?.metadata ?? null;
      }
      if (requesterRuntime || behavior.automaticExistingSessionResume && existingSessionId) {
        const beforeSessionRunnerLaunch = options.beforeSessionRunnerLaunch;
        options = { ...options, beforeSessionRunnerLaunch: async () => {
          if (!behavior.isLaunchAdmissionCurrent()) return resumeIntentChanged;
          const unavailable = projectRequesterSessionCustodyLaunchError('Requester Session access could not be restored',
            'requester_session_custody_runtime_unavailable');
          const signal = shutdownCancellationDomains.daemonWorkSignal;
          if (requesterRuntime && !await requesterRuntime.isCurrent(signal)) return unavailable;
          const admission = beforeSessionRunnerLaunch ? await beforeSessionRunnerLaunch() : true;
          if (admission !== true) return admission;
          return requesterRuntime && !await requesterRuntime.isCurrent(signal) ? unavailable : true;
        } };
      }
      const requiredWorkspaceDirectory = !behavior.managerResume && behavior.freshExplicitResumeAdmission
        && options.executionAuthorization?.provenance === 'user_request'
        && options.attachMetadataIdentityPolicy === 'replace_with_runtime_identity'
        && options.approvedNewDirectoryCreation === false ? options.directory : undefined;
      // Pending input may request Resume while its canonical planned
      // replacement is preparing. Retain requester admission above, then
      // rejoin that launcher without probing the retiring runner's controls.
      if ((behavior.freshExplicitResumeAdmission || behavior.currentResumeAdmission) && existingSessionId && (
        sessionRunnerRespawnManager.hasPendingIntendedRestarts(existingSessionId)
        || [...params.trackedSessionsByKey.values()].some(tracked =>
          tracked.happySessionId === existingSessionId
          && params.connectedServicesRestartRequestedSessions.has(tracked.trackingKey))
      )) {
        if (!behavior.isLaunchAdmissionCurrent()) {
          return projectDaemonSpawnUnavailable('intent_changed', 'Session resume admission unavailable');
        }
        const refusal = projectSessionRunnerLaunchAdmissionFailure(options.beforeSessionRunnerLaunch
          ? await options.beforeSessionRunnerLaunch() : true);
        if (refusal) return refusal;
        return resolveExistingRunnerWorkspaceConflict({
          requiredWorkspaceDirectory,
          sessionId: existingSessionId,
          trackedSessions: spawnParams.trackedSessionsByKey.values(),
        }) ?? { type: 'success', sessionId: existingSessionId };
      }
      const explicitRequestedAt = options.executionAuthorization?.provenance === 'user_request'
        ? options.executionAuthorization.requestedAt : undefined;
      const key = computeDaemonSpawnRequestKey(options, { pendingActivation: behavior.pendingActivation !== undefined });
      const run = async () =>
        await spawnRequestCoalescer.run(key, async freshCallerDemand => {
          // The Stop barrier has settled. Reject a dated explicit wake before the
          // terminal pre-gate can change custody, then clear only this observed Stop on success.
          const resumeStopMetadata = !behavior.managerResume && behavior.freshExplicitResumeAdmission && existingSessionId
            ? await resolvePersistedConnectedServiceSwitchSessionState({
                token: spawnParams.credentials.token, credentials: spawnParams.credentials, sessionId: existingSessionId,
              }).then(state => state.metadata) : personMessageStopMetadata;
          const observedStop = resumeStopMetadata ? readSessionExplicitStopV1FromMetadata(resumeStopMetadata) : null;
          if (behavior.freshExplicitResumeAdmission && !behavior.managerResume && explicitRequestedAt !== undefined) {
            if (!resumeStopMetadata || observedStop && 'status' in observedStop) {
              return projectDaemonSpawnUnavailable('authority_unavailable', 'Session Stop authority is unreadable');
            }
            if (observedStop && observedStop.requestedAtMs > explicitRequestedAt) {
              return projectSpawnValidationFailure('held_by_person', 'Session is held after explicit Stop');
            }
          }
          let retainedTerminalRecovery: 'adopt' | undefined;
          if (options.existingSessionId) {
            const preGateResult =
              await disconnectedTerminalHostResumeLifecycle.resolveResumePreGate(
                options.existingSessionId,
                async (sessionId) => await stopSession(sessionId, undefined, behavior.freshExplicitResumeAdmission ?? behavior.currentResumeAdmission),
              );
            if (preGateResult?.type === 'error') {
              return {
                type: 'error',
                errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED,
                errorMessage: preGateResult.errorMessage,
              };
            }
            if (preGateResult?.type === 'resume') {
              retainedTerminalRecovery = preGateResult.retainedTerminalRecovery;
            }
          }
          const completeResume = async (result: SpawnSessionResult): Promise<SpawnSessionResult> => {
            if (result.type === 'success' && result.sessionId === existingSessionId
              && behavior.managerResume && behavior.isLaunchAdmissionCurrent()) {
              await behavior.managerResume.clear();
            }
            if (result.type === 'success' && result.sessionId === existingSessionId
              && existingSessionId && resumeStopMetadata && behavior.isLaunchAdmissionCurrent()
              && observedStop) {
              await clearSessionExplicitStopIntentAfterResume({ credentials: spawnParams.credentials,
                sessionId: existingSessionId, metadata: resumeStopMetadata });
            }
            return result;
          };
          if (options.existingSessionId) {
            const sessionId = normalizeOptionalString(
              options.existingSessionId,
            );
            const tracked = [...spawnParams.trackedSessionsByKey.values()].find(
              (candidate) => candidate.happySessionId === sessionId,
            );
            if (sessionId && tracked) {
              const metadata =
                (await resolvePersistedConnectedServiceSwitchSessionState({
                  token: spawnParams.credentials.token,
                  credentials: spawnParams.credentials,
                  sessionId,
                }).then(state => state.metadata).catch(() => null)) ??
                tracked.happySessionMetadataFromLocalWebhook ??
                null;
              const managed =
                readSessionDirectoryKind(metadata) === 'managed' ||
                tracked.spawnOptions?.directoryKind === 'managed' ||
                options.directoryKind === 'managed';
              if (managed) {
                const directory =
                  resolveSessionMachineWorkspacePath({
                    metadata: metadata ?? {},
                    currentMachineId: spawnParams.machineId,
                    candidatePath:
                      metadata?.path ?? tracked.spawnOptions?.directory,
                  }) ?? '';
                const proof =
                  await createManagedSessionDirectories().resolveForSession({
                    sessionId,
                    path: directory,
                    sessionCreationTag:
                      tracked.spawnOptions?.sessionCreationTag,
                  });
                if (!proof.ok) {
                  const missingDirectoryResult = {
                    type: 'error' as const,
                    errorCode:
                      SPAWN_SESSION_ERROR_CODES.SESSION_DIRECTORY_MISSING,
                    errorMessage:
                      'The session folder is no longer available on this machine.',
                  };
                  if (options.approvedNewDirectoryCreation !== true)
                    return missingDirectoryResult;
                  // Consent admits a new launch, not the old process whose cwd is missing.
                  // Preserve exact-process custody until the normal Stop owner retires it.
                  const stopped = await stopSession(sessionId, {
                    expectedTrackedRunner: {
                      tracked,
                      sessionRunnerPid: tracked.sessionRunnerPid,
                      processStartTimeMs: tracked.processStartTimeMs,
                      processCommandHash: tracked.processCommandHash,
                    },
                  });
                  if (
                    !isTerminalHostPhysicallyRetiredStopResult(stopped) &&
                    stopped.status !== 'not_found'
                  ) {
                    return missingDirectoryResult;
                  }
                  if (
                    [...spawnParams.trackedSessionsByKey.values()].some(
                      (candidate) => candidate.happySessionId === sessionId,
                    )
                  ) {
                    return missingDirectoryResult;
                  }
                }
              }
            }
          }
          const existingSessionPreGate =
            await resolveExistingSessionSpawnPreGate({
              existingSessionId: options.existingSessionId,
              scopedSessionReopen: options.scopedSessionReopen,
              requiredWorkspaceDirectory,
              trackedSessionsByKey: spawnParams.trackedSessionsByKey,
              probeSessionRunnerPresence: async (sessionId) => await probeSessionRunnerPresence({
                sessionId, trackedSessions: spawnParams.trackedSessionsByKey.values(),
              }),
              pendingSessionStartup: {
                spawnAwaiterByKey: spawnParams.spawnAwaiterByKey,
                machineId: spawnParams.machineId,
                happyHomeDir: configuration.happyHomeDir,
                readSessionMetadata: async (sessionId) => {
                  const context = await resolveExistingSessionAttachContext({
                    sessionId, token: spawnParams.credentials.token, credentials: spawnParams.credentials,
                  });
                  if (!context.ok) throw new Error(context.reason);
                  return context.metadata;
                },
              },
              waitForExitTimeoutMs:
                configuration.daemonSpawnExistingSessionWaitForExitMs,
              waitForExitPollIntervalMs:
                configuration.daemonSpawnExistingSessionWaitForExitPollIntervalMs,
              logDebug: (message, payload) => logger.debug(message, payload),
              logWarn: (message, payload) => logger.infoFile(message, payload),
              onRunnerAbsent: retireSessionRunnerOwnedManagedServices,
              onAlreadyRunning: async (sessionId) => {
                const serviceability =
                  await probeAlreadyRunningExistingSessionServiceability({
                    sessionId,
                    credentials: spawnParams.credentials,
                    abortSignal: shutdownCancellationDomains.daemonWorkSignal,
                    isShuttingDown: isRuntimePublicationQuiescing,
                  });
                // This daemon is leaving; the Session's host is fine and the next daemon asks it.
                if (serviceability.state === 'unknown' && serviceability.reason === 'shutdown') {
                  return { action: 'error', result: projectDaemonSpawnUnavailable('daemon_draining', 'Daemon is draining') };
                }
                try {
                  await publishCurrentTerminalControlServiceability({
                    credentials: spawnParams.credentials,
                    happyHomeDir: configuration.happyHomeDir,
                    sessionId,
                    serviceability,
                  });
                } catch {
                  logger.debug(
                    '[DAEMON RUN] Failed to publish resume target terminal control serviceability',
                  );
                }
                const resumeDecision = resolveSessionRunnerResumeDecision({
                  state: 'runner_present',
                  control: serviceability,
                });
                if (resumeDecision.action === 'wait_for_exit') {
                  return {
                    action: 'wait_for_exit',
                    timeoutResult: {
                      type: 'error',
                      errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED,
                      runtimeFailureReason: resumeDecision.reason,
                      errorMessage:
                        serviceability.state === 'unknown'
                          ? 'The existing session runtime could not be verified. Retry resume after connectivity recovers.'
                          : 'The existing session process is alive but its controls are unavailable. Stop it explicitly before retrying resume.',
                    },
                  };
                }
                if (resumeDecision.action === 'fence') {
                  return {
                    action: 'error',
                    result: {
                      type: 'error',
                      errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED,
                      runtimeFailureReason: serviceability.state === 'servable' ? undefined : serviceability.reason,
                      errorMessage:
                        serviceability.state === 'unknown'
                          ? 'The existing session runtime could not be verified. Retry resume after connectivity recovers.'
                          : 'The existing session process is alive but its controls are unavailable. Stop it explicitly before retrying resume.',
                    },
                  };
                }
                await refreshTrackedSessionsRuntimeSnapshot({
                  sessionId,
                  incomingOptions: options,
                  trackedSessions: spawnParams.trackedSessionsByKey.values(),
                  readPersistedSessionMetadata:
                    readPersistedConnectedServiceSwitchSessionMetadata,
                });
                await spawnParams.onAlreadyRunningSessionAdopted?.(sessionId);
                if (behavior.nudgeAlreadyRunningPendingQueue) {
                  const nudgeResult =
                    await nudgeAlreadyRunningExistingSessionPendingQueue({
                      sessionId,
                      credentials: spawnParams.credentials,
                      abortSignal: shutdownCancellationDomains.daemonWorkSignal,
                      isShuttingDown: isRuntimePublicationQuiescing,
                    });
                  if (
                    'type' in nudgeResult &&
                    nudgeResult.type === 'unavailable'
                  ) {
                    logger.warn(
                      '[DAEMON RUN] Resume target is alive but pending queue materialization probe failed; adopting existing runner and leaving nudge failure advisory',
                    );
                  }
                }
                return { action: 'use_existing' };
              },
            });
          if (existingSessionPreGate.shortCircuitResult) {
            return await completeResume(existingSessionPreGate.shortCircuitResult);
          }

          // Another person's scoped start is prepared for them, never as the installed Account.
          const scopedLaunch = !requesterRuntime && isScopedSessionLaunch({ token: spawnParams.credentials.token, options });
          const scopedRequester = scopedLaunch ? readScopedSessionRequester({ token: spawnParams.credentials.token, options }) : undefined;
          const spawnResult = await spawnConcurrencyGate.run(
            async () =>
              await (await import('./executeSpawnSessionRequest')).executeSpawnSessionRequest({
                requiredWorkspaceDirectory,
                ...(params.resolveRequesterSessionRuntimeContext
                  ? { resolveRequesterSessionRuntimeContext: params.resolveRequesterSessionRuntimeContext } : {}),
                sessionHost: sessionHostPlacement.place(),
                onInFlightHostLaunchCancellation,
                readAccountChangesCheckpoint: () => spawnParams.getApiMachineForSessions()?.readAccountChangesCheckpoint(),
                onRestrictedBirthReadiness: (sessionId, listener) =>
                  spawnParams.getApiMachineForSessions()?.onRestrictedSessionBirthReadiness(sessionId, listener) ?? (() => {}),
                machineId: spawnParams.machineId,
                freshCallerDemand,
                ...(behavior.preparedProviderRestart ? { preparedProviderRestart: behavior.preparedProviderRestart } : {}),
                prepareAgentIsolationMember: prepareSessionAgentIsolationMember(requesterRuntime
                    ?? (scopedRequester && { bootstrap: { ...scopedRequester, savedSecretOperationContext: {} } }),
                  shutdownCancellationDomains.daemonWorkSignal, ordinaryAgentIsolationAccountSource
                    ?? (!requesterRuntime && !scopedLaunch && !existingSessionId
                      && params.agentIsolation?.read()?.enabled === true
                      ? await captureFreshAgentIsolationAccountSource(shutdownCancellationDomains.daemonWorkSignal) : undefined)),
                prepareNativeFilesystemEffect: input => {
                  const machine = spawnParams.getApiMachineForSessions();
                  if (!machine) throw new Error('Session native operation owner is unavailable');
                  return machine.prepareNativeSessionFilesystemEffect(input);
                },
                prepareNativeTeamCredentialBinding: spawnParams.prepareNativeTeamCredentialBinding,
                agentIsolation: params.agentIsolation,
                readMachineMetadataSnapshot: () => spawnParams.getApiMachineForSessions()?.getMachineMetadataSnapshot() ?? { status: 'unavailable' },
                signal: shutdownCancellationDomains.daemonWorkSignal,
                readMachineResourcesPolicy: params.readMachineResourcesPolicy,
                readSpawnFailureLimits: params.readSpawnFailureLimits,
                checkRegistryUpdates: params.checkRegistryUpdates,
                options,
                ...(requesterRuntime
                  ? { requesterSessionRuntimeContext: requesterRuntime,
                      readRequesterModelProjection: createRequesterLaunchModelProjectionReader(requesterRuntime) }
                  : { projectProviderModelsForAccount: params.projectProviderModelsForAccount }),
                retainedTerminalRecovery,
                credentials: spawnParams.credentials,
                // Called at spawn time only: the managed adapter is built later in this runtime.
                openManagedSessionTarget: request => managedMachinePolicyAdapter.openSessionTarget(request),
                resolveManagedProjectFilesSync: params.resolveManagedProjectFilesSync,
                resolveManagedProjectFilesSeed: params.resolveManagedProjectFilesSeed,
                resolveManagedProjectFilesBaseline: params.resolveManagedProjectFilesBaseline,
                deviceLocalSecretStorage: spawnParams.deviceLocalSecretStorage,
                api: spawnParams.api,
                ...(spawnParams.readInstalledTeamCredentialProviderModel ? {
                  readInstalledTeamCredentialProviderModel: input => spawnParams.readInstalledTeamCredentialProviderModel!({
                    ...input,
                    ...(requesterRuntime ? { providerSettingsOperationContext: requesterRuntime.bootstrap.savedSecretOperationContext } : {}),
                  }),
                } : {}),
                connectedServicesMaterializationBaseDir:
                  spawnParams.connectedServicesMaterializationBaseDir,
                connectedServiceRefreshCoordinator:
                  spawnParams.getConnectedServiceRefreshCoordinator(),
                connectedServiceQuotasCoordinator:
                  spawnParams.getConnectedServiceQuotasCoordinator(),
                connectedServiceRuntimeRegistry:
                  requesterRuntime?.connectedServiceRuntimeRegistry ??
                  connectedServiceRuntimeRegistry,
                connectedAccountRequestAuthRegistry,
                connectedAccountRequestAuthHttpPort:
                  requireConnectedAccountRequestAuthHttpPort(),
                resolveSessionSyncPendingInputServerContractResult: () =>
                  spawnParams
                    .getApiMachineForSessions()
                    ?.getSessionSyncPendingInputServerContractResult() ?? null,
                ...(spawnParams.pluginChangeService?.controlPluginDevelopment
                  ? {
                      controlPluginDevelopment:
                        spawnParams.pluginChangeService
                          .controlPluginDevelopment,
                    }
                  : {}),
                providerAccountUsageStore:
                  requesterRuntime?.providerAccountUsageStore ??
                  providerAccountUsageStore,
                createConnectedServiceLaunchAuthGroupCoordinator: selection =>
                  createSessionQualifiedAuthGroupSwitchCoordinator({
                    ...selection, sessionId: existingSessionId, accountContext: requesterRuntime,
                    // Launch owns an admitted requester, not a tracked runner yet.
                    assertCurrent: async signal => {
                      signal?.throwIfAborted();
                      if (controlRuntimeResourcesDisposed || isRuntimePublicationQuiescing()
                        || !behavior.isLaunchAdmissionCurrent()
                        || (requesterRuntime ? !await requesterRuntime.isCurrent(signal)
                          : launchAccountSettingsLifetime !== getActiveAccountSettingsSnapshotLifetimeToken())) {
                        throw new Error('requester_session_not_current');
                      }
                    },
                  }),
                predictiveSwitchGuard:
                  requesterRuntime?.predictiveSwitchGuard ??
                  connectedServicePredictiveSwitchGuard ??
                  undefined,
                repairMissingConnectedServiceMaterializationIdentityForSpawn:
                  (input) =>
                    repairMissingConnectedServiceMaterializationIdentityForSpawn({
                      token: spawnParams.credentials.token,
                      credentials: spawnParams.credentials,
                      sessionId: input.sessionId,
                      agentId: input.agentId,
                      connectedServices: input.connectedServices,
                    }),
                trackedSessionsByKey: spawnParams.trackedSessionsByKey,
                spawnAwaiterByKey: spawnParams.spawnAwaiterByKey,
                spawnResultResolverByKey: spawnParams.spawnResultResolverByKey,
                spawnWebhookTimeoutByKey: spawnParams.spawnWebhookTimeoutByKey,
                persistedTakeoverAdmissionWaiter:
                  spawnParams.persistedTakeoverAdmissionWaiter,
                resolveCanonicalTrackedSessionId,
                onChildExited,
                onTrackedSessionRegistered: () =>
                  notifySessionLiveWorkChanged(),
                spawnResourceCleanupByKey:
                  spawnParams.spawnResourceCleanupByKey,
                sessionAttachCleanupByKey:
                  spawnParams.sessionAttachCleanupByKey,
                processEnv: spawnParams.processEnv,
                resolveProvidersFeatureEnabled: () => resolveDaemonProvidersFeatureEnabled({
                  api: spawnParams.api, env: spawnParams.processEnv,
                  resolveServerFeaturesSnapshot: spawnParams.resolveServerFeaturesSnapshot,
                }),
                ...(spawnParams.resolveManagedPurposeBindingIntent
                  ? {
                      resolveManagedPurposeBindingIntent:
                        spawnParams.resolveManagedPurposeBindingIntent,
                    }
                  : {}),
                ...(spawnParams.resolveManagedPurposeBindingIntentSelection ? { resolveManagedPurposeBindingIntentSelection: spawnParams.resolveManagedPurposeBindingIntentSelection } : {}),
                prepareConnectedAccountOperationSelection: spawnParams.prepareConnectedAccountOperationSelection,
                managedProviderAccountAuthority: spawnParams.managedProviderAccountAuthority,
                managedProviderOperationAuthority: params.managedProviderOperationAuthority,
                connectedAccountRequestAuth: connectedAccountRequestAuthService,
                observeConnectedAccountSourceModels: params.observeConnectedAccountSourceModels,
                ...(spawnParams.activateSessionPurposeBindings
                  ? {
                      activateSessionPurposeBindings:
                        spawnParams.activateSessionPurposeBindings,
                    }
                  : {}),
                ...(spawnParams.activatePurposeBindings
                  ? {
                      activatePurposeBindings:
                        spawnParams.activatePurposeBindings,
                    }
                  : {}),
              }),
            shutdownCancellationDomains.daemonWorkSignal,
          );
          // A newly started runner refreshes and drains Pending itself. Its
          // canonical startup acknowledgement is sufficient; a redundant RPC
          // capability lookup must not turn accepted startup into a failure.
          if (spawnResult.type === 'success' && options.existingSessionId) {
            behavior.freshExplicitResumeAdmission?.complete();
          }
          return await completeResume(spawnResult);
        }, behavior.isLaunchAdmissionCurrent, behavior.callerSignal);
      return requesterRuntime
        ? await runWithServerHttpBaseUrl(
            requesterRuntime.bootstrap.serverHttpBaseUrl,
            run,
          )
        : await run();
    } catch (error) {
      if (shutdownCancellationDomains.daemonWorkSignal.aborted
        && error === shutdownCancellationDomains.daemonWorkSignal.reason) {
        return projectDaemonSpawnUnavailable('daemon_shutting_down', 'Daemon is shutting down');
      }
      logger.warn('[DAEMON RUN] Failed before spawn session work started', {
        hasExistingSessionId:
          typeof options.existingSessionId === 'string' &&
          options.existingSessionId.trim().length > 0,
        hasResume:
          typeof options.resume === 'string' &&
          options.resume.trim().length > 0,
        backendTargetKind:
          resolveConcreteBackendTargetRefV2(options.backendTarget)?.kind ??
          null,
      });
      throw error;
    } finally {
      // The existing tracked Session owns accepted runtime resources. A
      // refused/coalesced/already-running invocation has no such owner.
      if (acquiredRequesterRuntime) await releaseUnretainedRequesterSessionRuntimeContext(acquiredRequesterRuntime,
        [...params.trackedSessionsByKey.values()].map(tracked => tracked.requesterSessionRuntimeContext));
    }
  };
  const spawnSessionWithAdmission = async (
    options: SpawnSessionOptions,
    behavior: Readonly<{ freshExplicitResume: boolean; freshLaunchRequest?: boolean; completingPlannedRestart?: boolean;
      pendingActivation?: PendingSessionResumeAdmission; admissionSignal?: AbortSignal;
      preparedProviderRestart?: PreparedConnectedAccountModelRestart }>,
  ): Promise<SpawnSessionResult> => {
    const canCompletePlannedRestart = () => behavior.completingPlannedRestart === true
      && !controlRuntimeResourcesDisposed
      && !shutdownCancellationDomains.daemonWorkSignal.aborted;
    const mayCompletePlannedRestart = canCompletePlannedRestart();
    const signal = behavior.admissionSignal ?? options.resumeActionContext?.signal ?? options.spawnActionContext?.signal;
    // Only this Account's own work waits for its key.
    const requesterAccountId = options.requesterSessionBootstrap?.attribution.accountId ?? options.requesterWorkAttributionV1?.accountId;
    const ownAccountWork = requesterAccountId === undefined || requesterAccountId === externalActionAccountId;
    if (!mayCompletePlannedRestart) {
      if (ownAccountWork && params.isAccountKeyReceived?.()) {
        return projectDaemonSpawnUnavailable('daemon_draining', 'A daemon with the Account key is replacing this one');
      }
      if (signal?.aborted) return { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.CANCELLED, errorMessage: 'cancelled' };
      const drain = params.admissionDrain;
      if (drain?.isQuiescing()) {
        try {
          const refusal = await waitForSessionSpawnAdmission(drain, signal);
          if (signal?.aborted) return { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.CANCELLED, errorMessage: 'cancelled' };
          if (refusal) return projectDaemonSpawnUnavailable(refusal,
            refusal === 'daemon_shutting_down' ? 'Daemon is shutting down' : 'Daemon is draining');
        } catch (error) {
          if (signal?.aborted) return { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.CANCELLED, errorMessage: 'cancelled' };
          throw error;
        }
      } else if (!drain && params.isShuttingDown?.() === true) {
        return projectDaemonSpawnUnavailable('daemon_shutting_down', 'Daemon is shutting down');
      }
    }
    // The one sessions-role refusal for every Session start (Machine RPC, control route, workflow
    // start, host Action ingress, CLI). Completing a running Session's planned restart is not a
    // new Session: running Sessions finish while the role is off.
    if (params.machineRoles && !params.machineRoles.activeRoles().has('sessions') && !mayCompletePlannedRestart) {
      return {
        type: 'error',
        errorCode: SPAWN_SESSION_ERROR_CODES.MACHINE_ROLE_INACTIVE,
        errorMessage: 'The sessions role is off on this Machine',
      };
    }
    const existingSessionId = normalizeOptionalString(
      options.existingSessionId,
    );
    const automaticExistingSessionResume = !behavior.freshExplicitResume && Boolean(existingSessionId);
    const pendingActivation = behavior.pendingActivation;
    const execution = options.executionAuthorization;
    if (pendingActivation && (!automaticExistingSessionResume || execution?.provenance !== 'user_request'
      || execution.requestId !== pendingActivation.requestId || execution.requestedAt !== pendingActivation.requestedAt)) {
      return projectDaemonSpawnUnavailable('pending_resume_admission_mismatch', 'Pending resume admission does not match the original input');
    }
    // A Stop can still be persisting its hold. Capture explicit Resume intent
    // only after that same owner has completed, rather than fencing it as stale.
    if (behavior.freshExplicitResume && existingSessionId) {
      await disconnectedTerminalHostResumeLifecycle.waitForStop(existingSessionId);
    }
    const resumeContext = options.resumeActionContext;
    const managerContext = resumeContext?.actionCaller?.kind === 'session' ? resumeContext : undefined;
    let managerResume: Readonly<{ clear: () => Promise<void> }> | undefined;
    if (managerContext && existingSessionId) {
      const requester = readRequesterAccountActionTransportContext(managerContext.externalActionExecutionAuthorization);
      const binding = requester?.authorization.binding;
      const installation = readInstallationIdentityIfExistsSync();
      const refuseManager = () => projectSpawnValidationFailure('manager_resume_authority_unavailable', 'Current manager Resume authority unavailable; Stop hold retained');
      let origin: ReturnType<typeof resolveSessionRoleRpcOrigin>;
      try { origin = resolveSessionRoleRpcOrigin(managerContext); } catch { return refuseManager(); }
      if (!requester || !binding || !installation || binding.actionId !== 'session.open'
        || binding.requestId !== managerContext.actionRequestId || binding.machineId !== params.machineId
        || binding.installationId !== installation.installationId
        || binding.accountId !== (options.requesterSessionBootstrap?.attribution.accountId
          ?? options.requesterWorkAttributionV1?.accountId ?? externalActionAccountId)
        || !isDeepStrictEqual(binding.sessionActionOrigin, origin)) return refuseManager();
      const resolveAuthorizationHeaders = (request: Parameters<NonNullable<Parameters<typeof updateSessionMetadataWithRetry>[0]['resolveAuthorizationHeaders']>>[0]) => {
        const result = resolveExternalActionServerRequestHeaders({ context: managerContext, effectActionId: 'session.open',
          ...request, daemonToken: requester.credentials.token, serverIdentityId: binding.serverIdentityId,
          privateKey: installation.privateKey, installationId: installation.installationId });
        if (!result.ok) throw createExternalActionHeaderRefusalError(result);
        return result.headers;
      };
      const readAdmission = async () => await runWithServerHttpBaseUrl(requester.serverHttpBaseUrl, async () => {
        if (managerContext.signal?.aborted || !await requester.isCurrent()) return null;
        const machineOrigin = await params.resolveCurrentMachineExecutionOriginContext?.(managerContext.signal);
        if (machineOrigin?.machineId !== params.machineId || machineOrigin.serverIdentityId !== binding.serverIdentityId) return null;
        const [rawSession, encryption] = await Promise.all([
          fetchSessionByIdCompat({ reason: 'session-control', token: requester.credentials.token, sessionId: existingSessionId, resolveAuthorizationHeaders,
            ...(managerContext.signal ? { signal: managerContext.signal } : {}) }),
          fetchAccountEncryptionCurrentness({ credentials: requester.credentials, token: requester.credentials.token,
            authorizationHeaders: resolveAuthorizationHeaders({ method: 'GET', path: '/v1/account/encryption/currentness' }) }),
        ]);
        if (!rawSession || rawSession.id !== existingSessionId || rawSession.effectiveAccess?.level !== 'owner') return null;
        const metadata = tryReadSessionMetadataRecord({ rawSession, credentials: requester.credentials, accountEncryptionMode: encryption.mode });
        const owner = resolveSessionOwningMachineId({ rawSession, credentials: requester.credentials, accountEncryptionMode: encryption.mode });
        if (!metadata || !owner.ok || owner.machineId !== params.machineId
          || resolveSessionResumeControlIntent({ rawSession, metadata, actionContext: managerContext }) !== 'manager'
          || !await requester.isCurrent()) return null;
        return metadata;
      });
      // Checked once, here. A person's later Stop on this Machine still ends the start (isLaunchAdmissionCurrent),
      // and the clear below removes only the Stop read here.
      let metadata: Awaited<ReturnType<typeof readAdmission>> = null;
      try { metadata = await readAdmission(); } catch (error) {
        const failure = projectRequesterHomeReadFailure(error);
        if (isPluginError(failure) && failure.code === 'project_requester_home_unavailable') {
          return projectSpawnValidationFailure('project_requester_home_unavailable', failure.message);
        }
      }
      if (!metadata) return refuseManager();
      // The hold clear spends the requester custody that admitted this launch, as its own
      // Account. The session.open root is purpose-bound at Home to the caller's own Session,
      // so it must not sign the managed child's owner metadata write (#1060 QA10 row 3).
      managerResume = { clear: async () => await runWithServerHttpBaseUrl(requester.serverHttpBaseUrl,
        async () => await clearSessionExplicitStopIntentAfterResume({ credentials: requester.credentials,
          sessionId: existingSessionId, metadata,
          ...(managerContext.signal ? { currentness: { signal: managerContext.signal } } : {}) })) };
    }
    // Public spawn is a newly admitted launch request, including online-only
    // input wake (which has no unattended Pending authorization). Observe the
    // prior physical Stop without promoting it to person Resume: persisted
    // holds, requester custody and any later Stop still reject launch below.
    // Retained internal recovery must instead supply the Pending owner's
    // freshly verified demand before it may cross an earlier physical Stop.
    const currentResumeAdmission = automaticExistingSessionResume && (pendingActivation || behavior.freshLaunchRequest)
      ? sessionRunnerRespawnManager.prepareFreshExplicitResumeAdmission(existingSessionId!) : undefined;
    const automaticResumeAdmission = automaticExistingSessionResume && !currentResumeAdmission
      ? sessionRunnerRespawnManager.prepareAutomaticResumeAdmission(existingSessionId!)
      : undefined;
    const freshExplicitResumeAdmission =
      behavior.freshExplicitResume && existingSessionId
        ? sessionRunnerRespawnManager.prepareFreshExplicitResumeAdmission(
            existingSessionId,
          )
        : undefined;
    // The key can be saved while a start is prepared: its process would run without it.
    const mayLaunchHere = () => mayCompletePlannedRestart || !ownAccountWork || !params.isAccountKeyReceived?.();
    const isLaunchAdmissionCurrent = () => mayLaunchHere() && (!mayCompletePlannedRestart || canCompletePlannedRestart())
      && (automaticResumeAdmission?.() ?? true)
      && (currentResumeAdmission?.isCurrent() ?? true)
      && (freshExplicitResumeAdmission?.isCurrent() ?? true);
    // Caller cancellation can return before host admission. The spawn slot,
    // coalesced work, and requester runtime stay with the real settlement.
    const cancellation = Promise.withResolvers<SpawnSessionResult>();
    const settlement = runSpawnSession(
      {
        ...options,
        machineId: params.machineId,
        ...(mayCompletePlannedRestart || automaticExistingSessionResume || freshExplicitResumeAdmission || params.isAccountKeyReceived
          ? {
              beforeSessionRunnerLaunch: async () => {
                if (!isLaunchAdmissionCurrent()) return resumeIntentChanged;
                if (options.beforeSessionRunnerLaunch) {
                  const admission = await options.beforeSessionRunnerLaunch();
                  if (admission !== true) return admission;
                }
                return isLaunchAdmissionCurrent() || resumeIntentChanged;
              },
            }
          : {}),
      },
      {
        nudgeAlreadyRunningPendingQueue: true,
        automaticExistingSessionResume,
        ...(pendingActivation ? { pendingActivation } : {}),
        ...(behavior.preparedProviderRestart ? { preparedProviderRestart: behavior.preparedProviderRestart } : {}),
        isLaunchAdmissionCurrent,
        callerSignal: signal,
        ...(currentResumeAdmission ? { currentResumeAdmission } : {}),
        ...(freshExplicitResumeAdmission
          ? { freshExplicitResumeAdmission }
          : {}),
        ...(managerResume ? { managerResume } : {}),
      },
      cancellation.resolve,
    );
    const result = await Promise.race([settlement, cancellation.promise]);
    if (result.type === 'success') {
      currentResumeAdmission?.complete();
      void queueHostedWebStaticAssetSync('session_spawned');
    }
    // Nothing was refused for good: the daemon that has the key can do this start.
    if (mayStartAgain(result) && (!mayLaunchHere() || ownAccountWork && neededAccountKey(result) && await params.isWaitingForAccountKey?.())) {
      return projectDaemonSpawnUnavailable('daemon_draining', 'This computer is waiting for the Account key');
    }
    return result;
  };
  const spawnSession = async (
    options: SpawnSessionOptions,
    admissionSignal?: AbortSignal,
  ): Promise<SpawnSessionResult> =>
    await spawnSessionWithAdmission(options, {
      freshLaunchRequest: true,
      admissionSignal,
      freshExplicitResume: options.resumeActionContext?.actionCaller?.kind === 'session'
        || options.executionAuthorization?.provenance === 'user_request',
    });
  const spawnSessionFromLocalControl: typeof spawnSession = async (options, signal) => {
    if (!options.profileId || options.existingSessionId || options.resume || options.sessionCreationCorrespondence) {
      return await spawnSession(options, signal);
    }
    // Local control authenticates the installing Account. Restricted Machines
    // need the requester Action transport and never borrow the installed bearer.
    if (readRestrictedMachineCredentialScope(params.credentials.token)) {
      return projectSpawnValidationFailure('credential_scope_denied');
    }
    const transport = params.resolveSessionSpawnDirectTargetTransport?.();
    if (!transport || options.machineId && options.machineId !== transport.machineId) {
      return projectSpawnValidationFailure('target_unavailable');
    }
    const { spawnNonce } = options;
    const spawnTransport: SessionSpawnDirectTargetTransport = spawnNonce ? {
      ...transport,
      spawnedSession: {
        ...transport.spawnedSession,
        spawn: (request, launchOptions) => transport.spawnedSession.spawn({ ...request, spawnNonce }, launchOptions),
        resolveSpawnSessionByNonce: (_nonce, resolveOptions) =>
          transport.spawnedSession.resolveSpawnSessionByNonce(spawnNonce, resolveOptions),
      },
    } : transport;
    const executor = createCliActionExecutorFromCredentials({
      credentials: params.credentials, serverId: params.serverId, serverApiUrl: params.serverBaseUrl,
      machineId: transport.machineId, sessionSpawnDirectTargetTransport: spawnTransport,
    });
    return executeLegacyDaemonPresetStart({ options, signal,
      executionTarget: { serverId: params.serverId, machineId: transport.machineId }, execute: executor.execute });
  };
  const spawnSessionForInternalResume = async (
    options: SpawnSessionOptions,
    pendingActivation?: PendingSessionResumeAdmission,
    admissionSignal?: AbortSignal,
  ): Promise<SpawnSessionResult> =>
    await spawnSessionWithAdmission(options, { freshExplicitResume: false, admissionSignal, ...(pendingActivation ? { pendingActivation } : {}) });

  const temporaryThrottleResumeSnapshotsBySessionId = new Map<
    string,
    TrackedSession
  >();
  const findTemporaryThrottleTrackedSession = (
    sessionId: string,
  ): TrackedSession | null => {
    const normalizedSessionId = normalizeOptionalString(sessionId);
    if (!normalizedSessionId) return null;
    return (
      findTrackedSessionByHappySessionId(
        params.trackedSessionsByKey.values(),
        normalizedSessionId,
      ) ??
      temporaryThrottleResumeSnapshotsBySessionId.get(normalizedSessionId) ??
      null
    );
  };
  // RD-REC-16 port: the throttle intent is durable but the in-memory resume snapshot is
  // not (and must not be persisted: spawn options can carry secret environment values).
  // After a daemon restart, rebuild the resume source from persisted session metadata
  // instead of dead-lettering the hydrated intent.
  const resolveTemporaryThrottleResumeSource = async (
    sessionId: string,
  ): Promise<TemporaryThrottleResumeSource | null> => {
    return await withSessionAccountContext(sessionId, async (accountContext) =>
      await withSessionAccountHome(accountContext, async () => {
        const tracked = findTemporaryThrottleTrackedSession(sessionId);
        if (tracked) return tracked;
        const credentials =
          accountContext?.bootstrap.credentials ?? params.credentials;
        const token = normalizeOptionalString(credentials.token);
        if (!token) return null;
        const accountEncryptionCurrentness =
          await fetchAccountEncryptionCurrentness({ token });
        return await resolveInactiveTemporaryThrottleResumeSource({
          sessionId,
          fallbackMachineId: params.machineId,
          fetchSession: async (id) =>
            await fetchSessionByIdCompat({ reason: 'session-control', token, sessionId: id }),
          decryptSessionMetadata: (rawSession) =>
            tryReadSessionMetadataRecord({
              rawSession,
              credentials,
              accountEncryptionMode: accountEncryptionCurrentness.mode,
            }),
        });
      }),
    );
  };
  const temporaryThrottleContinuationMessageDispatcher =
    createConnectedServiceContinuationMessageDispatcher({
      credentials: params.credentials,
      sendMessage: async (input) => {
        return await withSessionAccountContext(input.idOrPrefix, async (accountContext) =>
          await withSessionAccountHome(accountContext, async () => {
            await assertSessionAccountCurrent(input.idOrPrefix, accountContext);
            return await sendSessionContinuationMessage({
              ...input,
              credentials:
                accountContext?.bootstrap.credentials ?? params.credentials,
            });
          }),
        );
      },
    });
  const temporaryThrottleScheduler =
    new ConnectedServiceTemporaryThrottleRetryScheduler({
      nowMs: () => Date.now(),
      readUsageLimitReadiness: intent => withSessionAccountContext(intent.sessionId, accountContext =>
        withSessionAccountHome(accountContext, async () => {
          const input = { sessionId: intent.sessionId, credentials: accountContext?.bootstrap.credentials ?? params.credentials,
            currentMachineId: params.machineId };
          // During the wait the Session may have been archived or moved to another computer, also while no daemon ran.
          const ended = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), intent.sessionId)
            ? null : await resolveInactiveConnectedServiceSessionContext({ ...input, token: input.credentials.token });
          if (ended?.continuesHere === false) return { status: 'superseded' };
          if (ended?.continuesHere === null) return { status: 'unavailable', errorCode: 'usage_limit_recovery_session_unavailable' };
          const readiness = await readTemporaryThrottleUsageLimitReadiness(input);
          return readiness.status === 'unavailable' && readiness.errorCode === 'session_not_found' ? { status: 'superseded' } : readiness;
        })),
      onStateChange: async (sessionId, intent, previous) => {
        if (intent?.scope?.kind === 'run' || previous?.scope?.kind === 'run') return;
        try {
          await withSessionAccountContext(sessionId, async (accountContext) =>
            await withSessionAccountHome(accountContext, async () => {
              const credentials =
                accountContext?.bootstrap.credentials ?? params.credentials;
              const stage = (
                accountContext?.daemonSessionMutationCustody ??
                params.daemonSessionMutationCustody
              ).stage;
              if (!stage)
                throw new Error(
                  'temporary_throttle_projection_custody_unavailable',
                );
              const [rawSession, currentness] = await Promise.all([
                fetchSessionByIdCompat({ reason: 'session-control', token: credentials.token, sessionId }),
                fetchAccountEncryptionCurrentness({ credentials: credentials, token: credentials.token }),
              ]);
              if (!rawSession || rawSession.id !== sessionId) return;
              const fetchedMetadata = tryReadSessionMetadataRecord({
                rawSession,
                credentials,
                accountEncryptionMode: currentness.mode,
              });
              if (!fetchedMetadata) return;
              // Custody may still be delivering the prior state. Clear that exact
              // staged value, not an older value returned by the Session fetch.
              const currentMetadata =
                !intent && previous
                  ? projectTemporaryThrottleRecoveryMetadata({}, previous, null)
                  : fetchedMetadata;
              const nextMetadata = projectTemporaryThrottleRecoveryMetadata(
                currentMetadata,
                intent,
                previous,
              );
              if (nextMetadata === currentMetadata) return;
              await persistUsageLimitRecoveryFieldDurably({
                sessionId,
                currentMetadata,
                nextMetadata,
                stageUsageLimitRecoveryMutation: async (mutation) => {
                  await assertSessionAccountCurrent(sessionId, accountContext);
                  await stage({ mutation, rawSession });
                },
              });
            }),
          );
        } catch {
          logger.debug(
            '[DAEMON RUN] Temporary throttle recovery presentation could not be staged',
          );
        }
      },
      baseBackoffMs: resolvePositiveIntEnv(
        params.processEnv
          .HAPPIER_CONNECTED_SERVICES_TEMPORARY_THROTTLE_BASE_BACKOFF_MS,
        1_000,
        { min: 100, max: 60_000 },
      ),
      maxBackoffMs: resolvePositiveIntEnv(
        params.processEnv
          .HAPPIER_CONNECTED_SERVICES_TEMPORARY_THROTTLE_MAX_BACKOFF_MS,
        60_000,
        { min: 1_000, max: 10 * 60_000 },
      ),
      resume: async (intent, { sessionId }) => {
        return await withSessionAccountContext(sessionId, async (accountContext) =>
          await withSessionAccountHome(accountContext, async () => {
            const tracked = await resolveTemporaryThrottleResumeSource(sessionId);
            if (!tracked) {
              temporaryThrottleResumeSnapshotsBySessionId.delete(sessionId);
              throw new Error('temporary_throttle_session_not_found');
            }
            if (!intent.continuation) {
              return {
                status: 'terminal' as const,
                lastError: 'temporary_throttle_continuation_identity_missing',
              };
            }
            const seed = buildTrackedExistingSessionResumeSeed({
              tracked,
              sessionId,
            });
            if (!seed) {
              throw new Error('temporary_throttle_resume_options_missing');
            }
            const respawnOptions =
              await resolveRespawnSessionOptionsWithRuntimeSnapshot({
                sessionId,
                spawnOptions: seed.spawnOptions,
                vendorResumeId: seed.vendorResumeId,
                defaultOptions: seed.defaultOptions,
                readPersistedSessionMetadata:
                  readPersistedConnectedServiceSwitchSessionMetadata,
              });
            await assertSessionAccountCurrent(sessionId, accountContext);
            // The person may have turned continuing off since, or the pool could not be read when the turn failed.
            const serviceKey = readBuiltInLegacyConnectedAccountServiceKeyIngress(intent.serviceId);
            const { groupId } = intent;
            const resumePromptMode = !serviceKey || intent.continuation.resumePromptMode === 'off'
              ? intent.continuation.resumePromptMode
              : await resolveContinuationResumePromptMode({
                  serviceId: serviceKey,
                  groupId,
                  readAccountSettings: accountContext ? () => accountContext.readAccountSettingsSnapshot().settings : undefined,
                  loadGroupPolicy: groupId ? async () => (await readQualifiedConnectedServiceAuthGroup({
                    sessionId, serviceId: serviceKey, groupId }))?.policy ?? null : undefined,
                });
            const result = await spawnSessionForInternalResume(respawnOptions);
            if (result.type === 'success') {
              const continuationResult =
                await temporaryThrottleContinuationMessageDispatcher.enqueueInterruptedOriginContinuation(
                  {
                    sessionId,
                    attemptId: intent.issueFingerprint,
                    interruptedOriginId: intent.continuation.interruptedOriginId,
                    interruption: 'provider_failed_turn',
                    resumePromptMode,
                    customResumePrompt: intent.continuation.customResumePrompt,
                    recoveryKind: intent.continuation.recoveryKind,
                    // The person may have gone on during a long wait, also while no daemon ran.
                    ...(intent.continuation.recoveryKind === 'usage_limit' ? { runtimeAuthRecovery: {
                      armedAtMs: intent.armedAtMs,
                      isCurrent: () => {
                        const current = temporaryThrottleScheduler.read(sessionId);
                        return current?.status === 'checking' && current.issueFingerprint === intent.issueFingerprint && current.armedAtMs === intent.armedAtMs;
                      },
                      readActiveTurnId: () => findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId)?.activeTurnId ?? null,
                    } } : {}),
                  },
                );
              if (continuationResult.status === 'enqueued') {
                temporaryThrottleResumeSnapshotsBySessionId.delete(sessionId);
                logger.debug(
                  '[DAEMON RUN] Temporary throttle recovery handed continuation to Pending',
                  {
                    sessionId,
                  },
                );
                return { status: 'continued' as const };
              }
              if (continuationResult.status === 'suppressed_newer_user_input') {
                temporaryThrottleResumeSnapshotsBySessionId.delete(sessionId);
                return {
                  status: 'superseded' as const,
                  reason: 'newer_user_input',
                };
              }
              temporaryThrottleResumeSnapshotsBySessionId.delete(sessionId);
              return {
                status: 'terminal' as const,
                lastError:
                  continuationResult.status === 'disabled'
                    ? 'temporary_throttle_continuation_disabled'
                    : 'temporary_throttle_continuation_not_interrupted',
              };
            }
            if (result.type === 'error') {
              const failure = projectSessionSpawnFailure(result);
              const lastError = failure.code === 'spawn_failed' ? failure.launchError?.code ?? result.errorCode : failure.code;
              if (failure.retryable) return { status: 'retry' as const, lastError };
              temporaryThrottleResumeSnapshotsBySessionId.delete(sessionId);
              return { status: 'terminal' as const, lastError };
            }
            throw new Error(`temporary_throttle_resume_failed:${result.type}`);
          }),
        );
      },
    });
  const temporaryThrottleRecovery = {
    enable: async (
      input: Parameters<typeof temporaryThrottleScheduler.enable>[0],
    ) => {
      const tracked = findTrackedSessionByHappySessionId(
        params.trackedSessionsByKey.values(),
        input.sessionId,
      );
      if (tracked) {
        temporaryThrottleResumeSnapshotsBySessionId.set(
          input.sessionId,
          snapshotTrackedSessionForTemporaryThrottleResume(tracked),
        );
      }
      return await temporaryThrottleScheduler.enable(input);
    },
    wake: async (
      input: Parameters<typeof temporaryThrottleScheduler.wake>[0],
    ) => await temporaryThrottleScheduler.wake(input),
  };
  // Load the intents so a fresh manual retry can use them, but do not arm timers here: a retry
  // after an overload must not recreate a runner or provider process after a daemon/computer
  // restart. Waits for a limit's reset go on in activateRuntimeAuthRecoveryAfterStatePublication.
  temporaryThrottleScheduler.hydrate({ schedule: false });
  /** The Session goes on with another account; a wait for the old account's reset would make it go on a second time. */
  const endUsageLimitWaitOfReplacedAccount = async (sessionId: string, runtimeAuthRecoveryAttemptId?: string): Promise<void> => {
    try {
      if (runtimeAuthRecoveryAttemptId) await runtimeAuthRecoveryScheduler.cancelExact({ sessionId, attemptId: runtimeAuthRecoveryAttemptId });
      else await temporaryThrottleScheduler.cancel({ sessionId });
    } catch (error) {
      logger.warn('[DAEMON RUN] The wait for a limit reset could not be ended after an account switch', {
        sessionId, error: serializeAxiosErrorForLog(error),
      });
    }
  };

  const connectedServiceContinuationProviderActivityTimeoutMs =
    resolvePositiveIntEnv(
      params.processEnv
        .HAPPIER_CONNECTED_SERVICES_CONTINUATION_PROVIDER_ACTIVITY_TIMEOUT_MS,
      5 * 60_000,
      { min: 1_000, max: 24 * 60 * 60_000 },
    );
  const versionRuntimeRefreshCompletionTimeoutMs = resolvePositiveIntEnv(
    params.processEnv
      .HAPPIER_DAEMON_SESSION_RUNNER_RESTART_COMPLETION_TIMEOUT_MS,
    60_000,
    { min: 1_000, max: 10 * 60_000 },
  );
  const versionRuntimeRefreshAttemptHandoff =
    createVersionRuntimeRefreshAttemptHandoff<RestartSessionRunnerCompletion, PreparedConnectedAccountModelRestart>({
      // The respawn owner settles success/failure under its existing spawn
      // lifecycle. A second handoff deadline cannot expire healthy retirement
      // or replacement preparation before that owner has finished.
      timeoutMs: null,
      lifetime: {
        signal: shutdownCancellationDomains.daemonWorkSignal,
        completion: { ok: false, status: 'partial_failure', diagnostics: { respawnTerminalReason: 'daemon_shutdown' } },
      },
      timeoutCompletion: {
        ok: false,
        status: 'partial_failure',
        diagnostics: {
          respawnTerminalReason: 'timeout',
          timeoutMs: versionRuntimeRefreshCompletionTimeoutMs,
        },
      },
      supersededCompletion: {
        ok: false,
        status: 'partial_failure',
        diagnostics: { respawnTerminalReason: 'superseded_waiter' },
      },
      cancelledCompletion: {
        ok: false,
        status: 'partial_failure',
        diagnostics: { respawnTerminalReason: 'cancelled_before_signal' },
      },
    });
  const settleVersionRuntimeRefreshCompletion =
    versionRuntimeRefreshAttemptHandoff.settle;
  const takeVersionRuntimeRefreshTransientSpawnOptions =
    versionRuntimeRefreshAttemptHandoff.takeTransientSpawnOptions;
  const transferVersionRuntimeRefreshCompletionWaiter =
    versionRuntimeRefreshAttemptHandoff.transferPid;
  const onTrackedSessionPidPromoted = ({
    fromPid,
    toPid,
    trackedSession,
  }: Readonly<{
    fromPid: number;
    toPid: number;
    trackedSession: TrackedSession;
  }>): void => {
    connectedServiceRuntimeRegistry.transferPid(fromPid, toPid);
    const promoted = isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession) ? trackedSession : undefined;
    if (promoted?.happySessionId) {
      transferVersionRuntimeRefreshCompletionWaiter(
        promoted.happySessionId,
        fromPid,
        toPid,
      );
    }
  };
  params.setOnTrackedSessionPidPromoted?.(onTrackedSessionPidPromoted);
  const runnerRespawnScheduledSessions = new Set<SessionTrackingKey>();
  type CapturedRunnerTerminal =
    | Readonly<{
        status: 'captured';
        sessionId: string;
        authority: MachineSessionTerminalAuthorityV1;
      }>
    | Readonly<{ status: 'already_inactive'; sessionId: string }>
    | Readonly<{ status: 'unavailable'; sessionId: string;
        reason?: Extract<MachineSessionTerminalCaptureResponseV1, { status: 'rejected' }>['reason'] }>;
  type RunnerTerminalCycle = {
    entriesByKey: Map<
      SessionTrackingKey,
      {
        tracked: TrackedSession;
        admission: CapturedRunnerTerminal;
        lifetimeAccount?: SessionNativeCredentialLifetimeAccount;
        nativeBindingsReleased?: boolean;
      }
    >;
  };
  const runnerTerminalCycleBySessionId = new Map<string, RunnerTerminalCycle>();
  const removeExitedRunnerMarker = async (
    sessionId: string,
    tracked: TrackedSession,
  ): Promise<void> => {
    const removed = await removeSessionMarkerIfOwned({
      trackingKey: tracked.trackingKey,
      happySessionId: sessionId,
      ...(tracked.processCommandHash
        ? { processCommandHash: tracked.processCommandHash }
        : {}),
      ...(tracked.processStartTimeMs !== undefined
        ? { processStartTimeMs: tracked.processStartTimeMs }
        : {}),
      isStillOwned: () => {
        const current = params.trackedSessionsByKey.get(tracked.trackingKey);
        return current === undefined || current === tracked;
      },
    });
    if (!removed) {
      logger.debug(
        '[DAEMON RUN] Exited runner marker ownership changed before release',
        {
          sessionId,
          previousPid: tracked.pid,
        },
      );
    }
  };
  const removeRunnerTerminalEntries = async (
    sessionId: string,
    entries: ReadonlyArray<
      readonly [
        SessionTrackingKey,
        {
          tracked: TrackedSession;
          admission: CapturedRunnerTerminal;
        },
      ]
    >,
  ): Promise<void> => {
    await Promise.all(
      entries.map(async ([, entry]) => {
        await removeExitedRunnerMarker(sessionId, entry.tracked);
      }),
    );
  };
  const settleCapturedRunnerTerminal = async (
    input: Readonly<{
      sessionId: string;
      previousTrackingKey: SessionTrackingKey;
      reason: SessionRunnerRespawnTerminalReason;
    }>,
  ): Promise<void> => {
    const cycle = runnerTerminalCycleBySessionId.get(input.sessionId);
    const entries = cycle ? Array.from(cycle.entriesByKey.entries()) : [];
    const captured = cycle?.entriesByKey.get(input.previousTrackingKey)?.admission;
    if (input.reason === 'already_running') {
      await removeRunnerTerminalEntries(input.sessionId, entries);
      if (runnerTerminalCycleBySessionId.get(input.sessionId) === cycle) runnerTerminalCycleBySessionId.delete(input.sessionId);
      return;
    }
    const entry = cycle?.entriesByKey.get(input.previousTrackingKey);
    if (entry && !entry.nativeBindingsReleased) {
      const released = await params.releaseSessionOwnedNativeBindings?.(input.sessionId, entry.tracked, entry.lifetimeAccount);
      entry.nativeBindingsReleased = typeof released === 'boolean' ? released : undefined;
    }
    const retainNativePublicationCustody = () => {
      // A native lifetime's boolean result also retains its captured Account
      // across publication retry. Ordinary exits still use durable markers.
      if (entry?.nativeBindingsReleased !== undefined) throw new Error('native_session_terminal_publication_pending');
    };
    if (!cycle || !captured || (captured.status === 'unavailable'
      && (captured.reason === undefined || !isSessionTerminalPermanentlyUnavailable(captured.reason)))) {
      logger.debug(
        '[DAEMON RUN] Terminal respawn has no captured Session publisher authority; retaining marker for startup recovery',
        input,
      );
      retainNativePublicationCustody();
      return;
    }
    if (captured.status !== 'captured') {
      await removeRunnerTerminalEntries(input.sessionId, entries);
      if (runnerTerminalCycleBySessionId.get(input.sessionId) === cycle) runnerTerminalCycleBySessionId.delete(input.sessionId);
      return;
    }
    const apiMachine = params.getApiMachineForSessions();
    if (!apiMachine) {
      logger.debug(
        '[DAEMON RUN] Machine Session terminal transport unavailable; retaining marker for startup recovery',
        input,
      );
      retainNativePublicationCustody();
      return;
    }
    try {
      const finalized = await apiMachine.finalizeMachineSessionTerminal({
        sessionId: captured.sessionId,
        authority: captured.authority,
      });
      if (finalized.status === 'rejected' && !isSessionTerminalPermanentlyUnavailable(finalized.reason)) {
        logger.debug(
          '[DAEMON RUN] Machine Session terminal finalize was rejected; retaining marker for startup recovery',
          {
            ...input,
            status: finalized.status,
            reason: finalized.reason,
          },
        );
        retainNativePublicationCustody();
        return;
      }
      await removeRunnerTerminalEntries(input.sessionId, entries);
      if (runnerTerminalCycleBySessionId.get(input.sessionId) === cycle) runnerTerminalCycleBySessionId.delete(input.sessionId);
    } catch (error) {
      logger.debug(
        '[DAEMON RUN] Machine Session terminal finalize failed; retaining marker for startup recovery',
        {
          ...input,
          error: error instanceof Error ? error.message : String(error),
        },
      );
      throw error;
    }
  };
  /** Puts the reason on the message this computer was asked to start the Session for. */
  const reportWaitingStartFailure = async (input: Readonly<{
    sessionId: string;
    context: Parameters<Parameters<typeof withSessionProcessContext>[1]>[0];
    attribution: Parameters<typeof assertSessionProcessCurrent>[2];
    pending: PendingActivationAuthorizationV1 | null | undefined;
    failureDetails: PendingActivationFailureDetailsV1;
  }>): Promise<void> => {
    const { sessionId, context, pending } = input;
    const log = (outcome: string) => logger.infoFile('[DAEMON RUN] Report about a waiting start', { sessionId, requestId: pending?.requestId, outcome });
    const target = pending?.admittedTarget;
    if (pending?.status !== 'waiting') return log('not_waiting');
    if (target?.sessionId !== sessionId
      || target.accountId !== (context?.bootstrap.attribution.accountId ?? params.externalActionAccountId)
      || target.machineId !== params.machineId
      || target.installationId !== readInstallationIdentityIfExistsSync()?.installationId) return log(target ? 'other_target' : 'no_target');
    const origin = await params.resolveCurrentMachineExecutionOriginContext?.();
    if (origin?.serverIdentityId !== target.homeId || origin.machineId !== target.machineId) return log('other_home');
    await assertSessionProcessCurrent(sessionId, context, input.attribution);
    // Home keeps the managed-compute running guard and request CAS.
    const { didFail } = await withSessionAccountHome(context, () => reportPendingSessionActivationFailure({
      token: context?.bootstrap.credentials.token ?? params.credentials.token,
      sessionId, requestId: pending.requestId, requestedAt: pending.requestedAt,
      failureCode: 'runtime_start_failed', failureDetails: input.failureDetails,
    }));
    log(didFail ? 'ended' : 'home_kept_it');
  };
  /** The daemon starts this runner no more: a message no runner took says so, and can be sent again. */
  const reportGivenUpStart = async (sessionId: string, tracked: TrackedSession | null | undefined,
    onlyRequest?: Readonly<{ requestId: string; requestedAt?: number }>): Promise<void> => await (async () => {
    // Without the person's sign-in only the start their Home signed can read and answer the message.
    if (startsOnlyByItsPerson(tracked)) return await reportScopedSessionGivenUp({ token: params.credentials.token, serverId: params.serverId,
      machineId: params.machineId, serverHttpBaseUrl: params.serverBaseUrl }, sessionId, onlyRequest);
    const attribution = tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1;
    await withSessionProcessContext(sessionId, async context => {
      const rawSession = await withSessionAccountHome(context, () => fetchSessionByIdCompat({ reason: 'session-control',
        token: context?.bootstrap.credentials.token ?? params.credentials.token, sessionId }));
      const pending = rawSession?.pendingActivationAuthorization;
      if (onlyRequest && (pending?.requestId !== onlyRequest.requestId || pending.requestedAt !== onlyRequest.requestedAt)) {
        logger.infoFile('[DAEMON RUN] The ended runner\'s message waits no more', { sessionId, requestId: onlyRequest.requestId, waitingRequestId: pending?.requestId });
        return;
      }
      // Not `spawn-rejected`: Home shows that as a setting to change, and nothing was refused here.
      await reportWaitingStartFailure({ sessionId, context, attribution, pending,
        failureDetails: { reason: 'ineligible' } });
    }, attribution);
  })().catch(error => logger.warn('[DAEMON RUN] The waiting message could not be told that its Session is not started again', {
    sessionId, error: serializeAxiosErrorForLog(error) }));
  const readStartupFailure: NonNullable<Parameters<typeof createSessionRunnerRespawnManager>[0]['readStartupFailure']> =
    async ({ sessionId, trackedSession: tracked, runnerExitCode }) => {
      if (typeof tracked.processStartTimeMs !== 'number'
        || !Number.isFinite(tracked.processStartTimeMs)) return null;
      const attribution = tracked.requesterWorkAttributionV1 ?? tracked.spawnOptions?.requesterWorkAttributionV1;
      return await withSessionProcessContext(sessionId, async (context) => {
        const rawSession = await withSessionAccountHome(context, () => fetchSessionByIdCompat({ reason: 'session-control',
          token: context?.bootstrap.credentials.token ?? params.credentials.token,
          sessionId,
        }));
        await assertSessionProcessCurrent(sessionId, context, attribution);
        const issue = rawSession?.id === sessionId && rawSession.latestTurnStatus === 'failed'
          ? rawSession.lastRuntimeIssue ?? null : null;
        if (issue?.failureCause?.phase === 'client_start') {
          logger.infoFile('[DAEMON RUN] Session construction failure', {
            sessionId, failureCode: issue.code,
            phase: issue.failureCause.phase,
            providerErrorCode: issue.failureCause.providerErrorCode,
            requestId: issue.failureCause.requestId,
          });
        }
        const execution = tracked.spawnOptions?.executionAuthorization;
        const pending = rawSession?.pendingActivationAuthorization;
        if (isCurrentDefiniteSessionStartupFailure(issue, tracked.processStartTimeMs, runnerExitCode)
          && execution?.provenance === 'user_request' && typeof execution.requestedAt === 'number'
          && pending?.requestId === execution.requestId && pending.requestedAt === execution.requestedAt) {
          // The webhook admitted process custody before Agent construction. Its
          // later definite refusal still owns this exact retained activation.
          await reportWaitingStartFailure({ sessionId, context, attribution, pending,
            failureDetails: { reason: 'spawn-rejected', spawnErrorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED } });
        }
        return issue;
      }, attribution);
    };
  const sessionRunnerRespawnManager = createSessionRunnerRespawnManager({
    onTerminalSettlementChanged: notifySessionLiveWorkChanged,
    // Runner death is non-fatal: the respawn owner is adopt-first (reattaches the durable
    // terminal host / claude session, never blind-relaunches a healthy one) and storm-bounded
    // via `decideRestartForCycle` independent of this flag. The historical `false` default traces
    // to commit 0d5d93f3b7 ("harden runner termination and daemon respawn"), which predates the
    // adopt-first landing; no test/comment ties it to a safety invariant. Default ON, with an
    // explicit opt-out env (HAPPIER_DAEMON_SESSION_RESPAWN_ENABLED=false).
    enabled: parseBooleanEnv(
      params.processEnv.HAPPIER_DAEMON_SESSION_RESPAWN_ENABLED,
      true,
    ),
    maxRestarts: (() => {
      const maxAttempts = resolvePositiveIntEnv(
        params.processEnv.HAPPIER_DAEMON_SESSION_RESPAWN_MAX_ATTEMPTS,
        10,
        { min: 0, max: 100 },
      );
      return maxAttempts === 0 ? null : maxAttempts;
    })(),
    // RR-2: intended (connected-service) restarts run on their OWN rolling-window budget so a
    // storm of SUCCESSFUL intended restarts stays bounded across cycles and never consumes the
    // genuine crash budget.
    maxIntendedRestarts: resolvePositiveIntEnv(
      params.processEnv.HAPPIER_DAEMON_SESSION_INTENDED_RESTART_MAX_ATTEMPTS,
      20,
      { min: 0, max: 200 },
    ),
    intendedRestartWindowMs: resolvePositiveIntEnv(
      params.processEnv.HAPPIER_DAEMON_SESSION_INTENDED_RESTART_WINDOW_MS,
      30 * 60_000,
      { min: 60_000, max: 24 * 60 * 60_000 },
    ),
    baseDelayMs: resolvePositiveIntEnv(
      params.processEnv.HAPPIER_DAEMON_SESSION_RESPAWN_BASE_DELAY_MS,
      1_000,
      { min: 50, max: 5 * 60_000 },
    ),
    maxDelayMs: resolvePositiveIntEnv(
      params.processEnv.HAPPIER_DAEMON_SESSION_RESPAWN_MAX_DELAY_MS,
      60_000,
      { min: 50, max: 30 * 60_000 },
    ),
    jitterMs: resolvePositiveIntEnv(
      params.processEnv.HAPPIER_DAEMON_SESSION_RESPAWN_JITTER_MS,
      250,
      { min: 0, max: 10_000 },
    ),
    isSessionAlreadyRunning: async (sessionId) =>
      await isSessionRunnerActive(sessionId),
    readStartupFailure,
    // Only the current intended respawn cycle may finish during shutdown drain.
    // An existing version handoff must also retain this exact predecessor.
    spawnSession: (options, predecessor) => spawnSessionWithAdmission(options, {
      freshExplicitResume: false,
      preparedProviderRestart: predecessor.intended ? versionRuntimeRefreshAttemptHandoff.readPreparedProviderRestart(
        predecessor.sessionId, predecessor.previousPid, predecessor.trackedSession,
      ) : undefined,
      completingPlannedRestart: predecessor.intended && (
        versionRuntimeRefreshAttemptHandoff.has(
          predecessor.sessionId, predecessor.previousPid, predecessor.trackedSession,
        ) || !versionRuntimeRefreshAttemptHandoff.has(predecessor.sessionId, predecessor.previousPid)
      ),
    }),
    resolveRespawnOptions: async (input) =>
      await resolveRespawnSessionOptionsWithRuntimeSnapshot({
        ...input,
        readPersistedSessionMetadata:
          readPersistedConnectedServiceSwitchSessionMetadata,
      }),
    onRespawnSuccess: ({ sessionId, previousPid, previousTrackingKey }) => {
      const next = findTrackedSessionByHappySessionId(
        params.trackedSessionsByKey.values(),
        sessionId,
      );
      // The accepted runner owns the spared Agent now, and takes it over with its turn, which the
      // dead runner's record gives up: a later connection would end it there as cut off.
      const turnRecord = sparedHeldAgents.handOver(sessionId, next);
      if (turnRecord) {
        void updateSessionMarkerActiveTurn({ trackingKey: turnRecord, sessionId, activeTurnId: null }).catch((error) => {
          logger.debug('[DAEMON RUN] Failed to clear the handed-over turn from the dead runner marker', error);
        });
      }
      runnerRespawnScheduledSessions.delete(previousTrackingKey);
      params.connectedServicesRestartRequestedSessions.delete(previousTrackingKey);
      const cycle = runnerTerminalCycleBySessionId.get(sessionId);
      if (cycle) runnerTerminalCycleBySessionId.delete(sessionId);
      const entries = cycle ? Array.from(cycle.entriesByKey.entries()) : [];
      void (
        entries.length > 0
          ? removeRunnerTerminalEntries(sessionId, entries)
          : Promise.resolve()
      ).catch((error) => {
        logger.debug(
          '[DAEMON RUN] Failed to release exited runner marker after respawn success',
          error,
        );
      });
      void clearSessionMarkerConnectedServiceRestartIntent(previousTrackingKey).catch(
        (error) => {
          logger.debug(
            '[DAEMON RUN] Failed to clear connected-service restart intent after respawn success',
            error,
          );
        },
      );
      settleVersionRuntimeRefreshCompletion(sessionId, previousPid, {
        ok: true,
        ...(next ? { next: summarizeSessionRunnerEndpoint(next) } : {}),
      });
    },
    onRespawnTerminal: async ({ sessionId, previousPid, previousTrackingKey, reason, detail }) => {
      await sparedHeldAgents.end(sessionId);
      runnerRespawnScheduledSessions.delete(previousTrackingKey);
      params.connectedServicesRestartRequestedSessions.delete(previousTrackingKey);
      if (reason === 'no_restart' && detail?.startsWith('max_')) {
        await reportGivenUpStart(sessionId, runnerTerminalCycleBySessionId.get(sessionId)?.entriesByKey.get(previousTrackingKey)?.tracked);
      }
      await settleCapturedRunnerTerminal({ sessionId, previousTrackingKey, reason });
      await clearSessionMarkerConnectedServiceRestartIntent(previousTrackingKey);
      settleVersionRuntimeRefreshCompletion(
        sessionId,
        previousPid,
        buildVersionRuntimeRefreshTerminalCompletion(reason, detail),
      );
    },
    onRespawnWaiting: ({ sessionId, previousPid, reason }) => settleVersionRuntimeRefreshCompletion(
      sessionId, previousPid, buildVersionRuntimeRefreshTerminalCompletion(reason, reason),
    ),
    onStopRequested: sessionId => versionRuntimeRefreshAttemptHandoff.settleSession(
      sessionId, buildVersionRuntimeRefreshTerminalCompletion('stop_requested'),
    ),
    random: () => Math.random(),
    logDebug: (message, payload) => logger.debug(message, payload),
    logWarn: (message) => logger.warn(message),
  });
  const clearConnectedServiceRestartIntent = (
    trackingKey: SessionTrackingKey,
    logMessage: string,
  ): void => {
    void clearSessionMarkerConnectedServiceRestartIntent(trackingKey).catch((error) => {
      logger.debug(logMessage, error);
    });
  };
  const connectedServiceTurnDeferralQueue =
    createConnectedServiceSwitchDeferralQueue({
      disableDeferral:
        String(
          params.processEnv.HAPPIER_CONNECTED_SERVICES_DISABLE_TURN_DEFERRAL ??
            '',
        ).trim() === '1',
      emitSessionEvent: async (sessionId, event) => {
        await commitConnectedServiceAccountSwitchSessionEventWithNotification({
          sessionId,
          event,
          logContext: 'connected-service switch deferral',
        });
      },
    });
  // A begin marker write may await disk before exact custody is accepted. Inhibit restarts
  // during that observation without giving rejected lifecycle input authority in the queue.
  // Separate entries keep overlapping begins protected until each observation settles.
  const pendingTurnBegins = new Set<Readonly<{ sessionId: string }>>();
  const readSessionRunnerLiveWork = async (tracked: TrackedSession, signal: AbortSignal) => {
    const sessionId = resolveCanonicalTrackedSessionId(tracked.trackingKey);
    return await readTrackedSessionInputLiveWorkRequired({
      tracked, credentials: params.credentials, custodianAccountId: params.externalActionAccountId ?? null,
      serverId: params.serverId, machineId: params.machineId, serverHttpBaseUrl: params.serverBaseUrl,
      isTrackedCurrent: () => isCurrentTrackedSession(params.trackedSessionsByKey, tracked), signal,
    }, read => withSessionProcessContext(sessionId || null, requester => read(requester?.bootstrap), undefined, signal));
  };
  const readSessionRunnerNativeRuntimeActivity = async (sessionId: string): Promise<'active' | 'settled' | 'unknown'> => {
    const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
    if (!tracked) return 'unknown';
    return (await readSessionRunnerLiveWork(tracked, shutdownCancellationDomains.daemonWorkSignal)).nativeRuntimeActivity ?? 'unknown';
  };
  const resolveSessionRunnerActivity = (
    sessionId: string,
    childRuns?: readonly Parameters<typeof isExecutionRunActive>[0][],
    observingActionId?: string,
  ) => {
    const busy = (busySource: string, details: Record<string, unknown> = {}) => ({
      reasonCode: 'turn_in_progress' as const, diagnostics: { busySource, ...details },
    });
    if (childRuns?.some(isExecutionRunActive)) return busy('child_turn');
    for (const begin of pendingTurnBegins) {
      if (begin.sessionId === sessionId) return busy('pending_foreground_begin');
    }
    const tracked = findTrackedSessionByHappySessionId(
      params.trackedSessionsByKey.values(),
      sessionId,
    );
    const trackedActivity = resolveTrackedSessionRunnerActivity(tracked,
      params.getApiMachineForSessions()?.getActiveRpcHandlerExecutions() ?? [], observingActionId);
    if (trackedActivity) return trackedActivity;
    return connectedServiceTurnDeferralQueue.isTurnInFlight(sessionId)
      ? busy('foreground_turn_queue')
      : null;
  };
  const resolveSessionRunnerActivityDisabledReason = (
    sessionId: string,
    childRuns?: readonly Parameters<typeof isExecutionRunActive>[0][],
    observingActionId?: string,
  ): SessionRunnerRestartDisabledReason | null => resolveSessionRunnerActivity(sessionId, childRuns, observingActionId)?.reasonCode ?? null;
  const waitForSessionRunnerChildTurns = async (
    sessionId: string,
    signal: AbortSignal,
    observingActionId?: string,
  ): Promise<PlannedRunnerRestartSignalGateResult> => {
    const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
    if (!tracked) return 'activity_observation_unavailable';
    try {
      // The live Run manager, not visibility markers or retained status,
      // decides whether a child turn is active.
      return await withSessionProcessContext(sessionId, async (accountContext) =>
        await withSessionAccountHome(accountContext, async () => {
          const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
          const encryption = deferSessionRpcEncryption({ reason: 'session-control', credentials, idOrPrefix: sessionId, signal,
            unavailable: () => new Error('activity_observation_unavailable') });
          const executionRunActivityChanges = createExecutionRunLiveWorkProducer();
          while (!signal.aborted) {
            const observation = new AbortController();
            const changed = waitForChangeOrDeadline({ signal: AbortSignal.any([signal, observation.signal]),
              waitForChange: waiting => new Promise<void>(resolve => {
                const unsubscribe = executionRunActivityChanges.subscribe(() => resolve());
                waiting.addEventListener('abort', () => { unsubscribe(); resolve(); }, { once: true });
                if (waiting.aborted) { unsubscribe(); resolve(); }
              }),
            });
            try {
              const request = { token: credentials.token, sessionId,
                method: `${sessionId}:${SESSION_RPC_METHODS.EXECUTION_RUN_LIST}`, request: {}, timeoutMs: null, signal };
              const raw = await callSessionRpc({ ...request, ...encryption });
              const { runs } = ExecutionRunListResponseSchema.parse(raw);
              await assertSessionProcessCurrent(sessionId, accountContext);
              const reason = resolveSessionRunnerActivityDisabledReason(sessionId, runs, observingActionId);
              if (!reason) return true;
              // Foreground activity retains its existing busy/retry semantics.
              if (resolveSessionRunnerActivityDisabledReason(sessionId, undefined, observingActionId)) return reason;
              if (await changed === 'aborted') return 'activity_observation_unavailable';
            } finally { observation.abort(); }
          }
          return 'activity_observation_unavailable';
        }), undefined, signal);
    } catch {
      if (!signal.aborted) logger.debug('[DAEMON RUN] Planned restart child activity unavailable', {
        sessionId, code: 'child_run_activity_unavailable',
      });
      return 'activity_observation_unavailable';
    }
  };
  const prepareSessionRunnerSignal = async (sessionId: string, expectedPid: number, signal: AbortSignal) => {
    try {
      return await withSessionProcessContext(sessionId, async (accountContext) =>
        await withSessionAccountHome(accountContext, async () => {
          const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
          const encryption = deferSessionRpcEncryption({ reason: 'session-control', credentials, idOrPrefix: sessionId, signal,
            unavailable: () => new Error('session_runner_restart_transport_unavailable') });
          await assertSessionProcessCurrent(sessionId, accountContext);
          const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
          if (!tracked || (tracked.sessionRunnerPid ?? tracked.pid) !== expectedPid) return null;
          return await prepareSessionRunnerRestartAdmission({ expectedPid, signal,
            onHold: attempt => {
              tracked.plannedRestartAdmission = attempt;
              attempt.signal.addEventListener('abort', () => {
                if (tracked.plannedRestartAdmission === attempt) delete tracked.plannedRestartAdmission;
              }, { once: true });
            }, callRpc: async (request, requestSignal) =>
            await withSessionAccountHome(accountContext, async () => {
              const input = { token: credentials.token, sessionId,
                method: `${sessionId}:${SESSION_RPC_METHODS.SESSION_PROVIDER_INPUT_ADMISSION}`, request, timeoutMs: null,
                signal: requestSignal ?? shutdownCancellationDomains.daemonWorkSignal };
              return await callSessionRpc({ ...input, ...encryption });
            }) });
        }), undefined, signal);
    } catch (error) {
      if (error instanceof SessionRunnerRestartAdmissionUnsupportedError) throw error;
      return null;
    }
  };
  const resolvePredictiveSoftSwitchModeForInput = async (
    input: Readonly<{
      signal?: AbortSignal;
      sessionId: string;
      serviceId: ConnectedAccountServiceKey;
      groupId: string;
      activeProfileId: string;
      agentId?: string | null;
      reason:
        | 'soft_threshold'
        | 'same_provider_account_exhausted'
        | 'usage_limit'
        | 'auth_expired';
    }>,
  ): Promise<PredictiveSoftSwitchCapability> => {
    input.signal?.throwIfAborted();
    const tracked = findTrackedSessionByHappySessionId(
      params.trackedSessionsByKey.values(),
      input.sessionId,
    );
    const resolvedAgentId =
      typeof input.agentId === 'string' && input.agentId.trim()
        ? input.agentId.trim()
        : resolveTrackedSessionCatalogAgentId(tracked);
    if (!resolvedAgentId) return 'unsupported';
    return await resolveConnectedServicePredictiveSoftSwitchCapability(
      resolvedAgentId as CatalogAgentId,
      {
        serviceId: input.serviceId,
        groupId: input.groupId,
        activeProfileId: input.activeProfileId,
        profileId: input.activeProfileId,
      },
    );
  };
  const observeSessionRunnerRetirement = async (
    tracked: TrackedSession,
    _sessionId: string,
    timeoutMs = versionRuntimeRefreshCompletionTimeoutMs,
  ): Promise<boolean | undefined> => {
    return await observePlannedRunnerRetirement({
      tracked,
      timeoutMs,
      pollIntervalMs: configuration.daemonSpawnExistingSessionWaitForExitPollIntervalMs,
      onExitObserved: async (pid, exit) => {
        if (tracked.pid === pid && isCurrentTrackedSession(params.trackedSessionsByKey, tracked)) await onChildExited(pid, exit);
      },
    });
  };
  const captureSessionRunnerRemainder = async (tracked: TrackedSession, sessionId: string) => {
    // A hosted Session's process is the shared host: its tree holds every hosted Session's work.
    // Retain this Session's logical owner capture, as its Stop does.
    if (tracked.hostedSession) return await ownerRemainder.capture({ kind: 'session', sessionId });
    // This exact native tree includes Session-owned Runs, even though their
    // process tags deliberately identify the more specific logical Run owner.
    // Anchor it to the same witnessed wrapper/runner that receives the signal.
    return await ownerRemainder.captureTree({ kind: 'session', sessionId }, {
      pid: tracked.pid,
      ...(tracked.processStartTimeMs === undefined ? {} : { start: { startTimeMs: tracked.processStartTimeMs } }),
    });
  };

  const requestConnectedServiceRestartWithDeferral = async (
    input: Readonly<{
      sessionId: string;
      tracked: TrackedSession;
      source: 'manual' | 'automatic';
      policy: 'defer_until_turn_boundary' | 'defer_until_idle';
      target: ConnectedServiceSwitchTarget;
      signal?: AbortSignal;
      restartSignalDelayMs: number;
      restartDiagnostic: ConnectedServiceDaemonRestartDiagnosticInput;
      onSignalFailureLogMessage: string;
    }>,
  ): ReturnType<typeof requestPlannedRunnerRestart> => {
    const completionTarget = {
      sessionId: input.sessionId,
      previousPid: input.tracked.pid,
      tracked: input.tracked,
      transientSpawnOptions: input.tracked.spawnOptions,
    };
    return await withSessionAccountContext(input.sessionId, async (accountContext) =>
      await requestPlannedRunnerRestart({
        reason: input.restartDiagnostic.reason ?? input.restartDiagnostic.trigger,
        prepareSignal: signal => prepareSessionRunnerSignal(input.sessionId, input.tracked.sessionRunnerPid ?? input.tracked.pid,
          AbortSignal.any([signal, shutdownCancellationDomains.daemonWorkSignal])),
        sessionId: input.sessionId,
        tracked: input.tracked,
        // Keep transition custody through the existing exact-predecessor
        // handoff. A signal is not yet a registered replacement runner.
        completion: {
          hasPending: () => versionRuntimeRefreshAttemptHandoff.has(input.sessionId, input.tracked.pid),
          join: () => versionRuntimeRefreshAttemptHandoff.join(completionTarget),
          create: () => {
            const attempt = versionRuntimeRefreshAttemptHandoff.create(completionTarget);
            return { ...attempt, retire: () => attempt.settle({ ok: false, status: 'partial_failure',
              diagnostics: { respawnTerminalReason: 'runner_retirement_unobserved' } }) };
          },
        },
        deferral: {
          kind: 'connected_service_switch',
          source: input.source,
          policy: input.policy,
          target: input.target,
          signal: input.signal,
          turnDeferralQueue: connectedServiceTurnDeferralQueue,
        },
        restartRequestedSessions: params.connectedServicesRestartRequestedSessions,
        trackedSessionsByKey: params.trackedSessionsByKey,
        isShuttingDown: isRuntimePublicationQuiescing,
        observeRunnerRetirement: observeSessionRunnerRetirement,
        captureRunnerRemainder: captureSessionRunnerRemainder,
        canSignal: async signal => {
          await assertSessionAccountCurrent(input.sessionId, accountContext);
          const observingActionId = input.source === 'manual' ? SESSION_CONNECTED_SERVICE_AUTH_SET_ACTION_ID_V1 : undefined;
          return resolveSessionRunnerActivityDisabledReason(input.sessionId, undefined, observingActionId)
            ?? await waitForSessionRunnerChildTurns(input.sessionId,
              AbortSignal.any([signal, shutdownCancellationDomains.daemonWorkSignal]), observingActionId);
        },
        requestSignal: async (signalInput) => {
          // This raw SIGTERM is the gated restart primitive's signal. It
          // only fires inside the planned restart helper after the deferral policy allows it,
          // and the respawn re-verifies resume reachability.
          return await requestConnectedServiceSessionRestartSignal({
            pid: signalInput.tracked.pid,
            delayMs: input.restartSignalDelayMs,
            preferProcessGroup: signalInput.tracked.startedBy === 'daemon',
            hostedSession: signalInput.tracked.hostedSession,
            shouldSignal: signalInput.shouldSignal,
            restartDiagnostic: input.restartDiagnostic,
            recordRestartDiagnostic: recordConnectedServiceRestartDiagnostic,
            onSignalFailure: signalInput.onSignalFailure,
            onProcessAlreadyMissing: signalInput.onProcessAlreadyMissing,
          });
        },
        observeProcessMissing:
          observeConnectedServiceRestartProcessMissing ?? undefined,
        clearRestartIntent: clearConnectedServiceRestartIntent,
        onSignalFailureLogMessage: input.onSignalFailureLogMessage,
        logDebug: (message, payload) => logger.debug(message, payload),
        logWarn: (message, payload) => logger.warn(message, payload),
      }),
    );
  };

  const requestSessionRunnerVersionRuntimeRefresh = async (
    input: Readonly<{
      sessionId: string;
      tracked: TrackedSession;
      reason: 'version_runtime_refresh';
      requesterReason?: Parameters<typeof restartSessionRunnerOnCurrentRuntime>[0]['request']['reason'] | 'request_auth_source_cutover';
      preparedProviderRestart?: PreparedConnectedAccountModelRestart;
      completionTimeoutMs?: number | null;
      canSignal?: () =>
        | PlannedRunnerRestartSignalGateResult
        | Promise<PlannedRunnerRestartSignalGateResult>;
    }>,
  ): Promise<
    Readonly<{
      signaled: boolean;
      notSignaledReason?: PlannedRunnerRestartNotSignaledReason;
      completion?: RestartSessionRunnerCompletion;
    }>
  > => {
    logger.debug(
      '[DAEMON RUN] Session-runner runtime refresh restart attempt',
      {
        sessionId: input.sessionId,
        pid: input.tracked.pid,
        reason: input.requesterReason ?? input.reason,
        restartKind: input.reason,
        routedThroughGatedPrimitive: true,
      },
    );
    if (startsOnlyByItsPerson(input.tracked) && !input.preparedProviderRestart) return await endRunnerForItsPerson({ ...input, stopSession,
      readLiveWork: () => readSessionRunnerLiveWork(input.tracked, shutdownCancellationDomains.daemonWorkSignal) });
    const completionTarget = {
      sessionId: input.sessionId,
      previousPid: input.tracked.pid,
      tracked: input.tracked,
      ...(input.completionTimeoutMs !== undefined ? { timeoutMs: input.completionTimeoutMs } : {}),
      ...(input.preparedProviderRestart ? { preparedProviderRestart: input.preparedProviderRestart } : {}),
    };
    return await requestPlannedRunnerRestart({
      reason: input.requesterReason ?? input.reason,
      ...(input.requesterReason === 'request_auth_source_cutover' ? {} : {
        prepareSignal: (signal: AbortSignal) => prepareSessionRunnerSignal(input.sessionId, input.tracked.sessionRunnerPid ?? input.tracked.pid,
          AbortSignal.any([signal, shutdownCancellationDomains.daemonWorkSignal])),
      }),
      sessionId: input.sessionId,
      tracked: input.tracked,
      completion: {
        hasPending: () => versionRuntimeRefreshAttemptHandoff.has(input.sessionId, input.tracked.pid),
        join: () => versionRuntimeRefreshAttemptHandoff.join(completionTarget),
        create: () => {
          const attempt = versionRuntimeRefreshAttemptHandoff.create(completionTarget);
          return { ...attempt, retire: () => attempt.settle({
            ok: false, status: 'partial_failure', diagnostics: { respawnTerminalReason: 'runner_retirement_unobserved' },
          }) };
        },
      },
      captureRunnerRemainder: captureSessionRunnerRemainder,
      ...(input.completionTimeoutMs !== null
        ? { observeRunnerRetirement: (tracked: TrackedSession, sessionId: string) =>
            observeSessionRunnerRetirement(tracked, sessionId, input.completionTimeoutMs ?? versionRuntimeRefreshCompletionTimeoutMs) }
        : {}),
      deferral: { kind: 'none' },
      restartRequestedSessions: params.connectedServicesRestartRequestedSessions,
      trackedSessionsByKey: params.trackedSessionsByKey,
      isShuttingDown: isRuntimePublicationQuiescing,
      canSignal: async signal => {
        const allowed = input.canSignal ? await input.canSignal()
          : resolveSessionRunnerActivityDisabledReason(input.sessionId) ?? true;
        if (allowed !== true || input.requesterReason === 'request_auth_source_cutover') return allowed;
        const childGate = await waitForSessionRunnerChildTurns(input.sessionId,
          AbortSignal.any([signal, shutdownCancellationDomains.daemonWorkSignal]));
        if (childGate !== true) return childGate;
        // Native work and the exact restart context may change while child turns drain.
        return input.canSignal ? await input.canSignal()
          : resolveSessionRunnerActivityDisabledReason(input.sessionId) ?? true;
      },
      requestSignal: async (signalInput) => {
        // Session-runner version refresh uses the shared forced-respawn
        // signal primitive without a durable connected-service intent or startup re-drive.
        return await requestConnectedServiceSessionRestartSignal({
          pid: signalInput.tracked.pid,
          delayMs: 0,
          preferProcessGroup: signalInput.tracked.startedBy === 'daemon',
          hostedSession: signalInput.tracked.hostedSession,
          shouldSignal: signalInput.shouldSignal,
          onSignalFailure: signalInput.onSignalFailure,
          onProcessAlreadyMissing: signalInput.onProcessAlreadyMissing,
        });
      },
      observeProcessMissing:
        observeConnectedServiceRestartProcessMissing ?? undefined,
      onSignalFailureLogMessage:
        '[DAEMON RUN] Failed to restart session-runner for runtime refresh',
      logDebug: (message, payload) => logger.debug(message, payload),
      logWarn: (message, payload) => logger.warn(message, payload),
    });
  };

  type ProviderInputAdmissionTargetWitness = Readonly<{
    targetReference: ConnectedServiceRuntimeTarget;
    sessionId: string;
    runtimeIdentityKey: string;
    revision: number;
  }>;
  const captureProviderInputAdmissionTargetWitness = (
    target: ConnectedServiceRuntimeTarget,
  ): ProviderInputAdmissionTargetWitness | null =>
    target.sessionId
      ? Object.freeze({
          targetReference: target,
          sessionId: target.sessionId,
          runtimeIdentityKey: target.runtimeIdentityKey,
          revision: target.revision,
        })
      : null;
  const isCurrentProviderInputAdmissionTarget = (
    witness: ProviderInputAdmissionTargetWitness,
  ): boolean => {
    const current = connectedServiceRuntimeRegistry.getBySessionId(
      witness.sessionId,
    );
    return (
      current === witness.targetReference &&
      current.runtimeIdentityKey === witness.runtimeIdentityKey &&
      current.revision === witness.revision
    );
  };
  const requestProviderInputAdmissionForTarget = async (
    target: ConnectedServiceRuntimeTarget,
    request: ProviderInputAdmissionRequest,
    expectedWitness?: ProviderInputAdmissionTargetWitness,
  ): Promise<
    | Readonly<{
        status: 'admitted';
        value: Readonly<{ status: 'enforced' | 'cleared' | 'not_matched' }>;
      }>
    | Readonly<{ status: 'cancelled' }>
  > => {
    const targetWitness =
      expectedWitness ?? captureProviderInputAdmissionTargetWitness(target);
    const sessionId = targetWitness?.sessionId ?? null;
    if (
      !targetWitness ||
      !sessionId ||
      !isCurrentProviderInputAdmissionTarget(targetWitness)
    ) {
      throw new Error('provider_input_admission_target_released');
    }
    const outcome = await requestProviderInputAdmissionWhenReady({
      targetFence: {
        expected: targetWitness,
        resolveCurrentTarget: () =>
          connectedServiceRuntimeRegistry.getBySessionId(sessionId),
        createSupersededError: () =>
          new Error('provider_input_admission_target_released'),
      },
      isCancelled: () =>
        shutdownCancellationDomains.daemonWorkSignal.aborted ||
        isRuntimePublicationQuiescing(),
      requestAdmission: async () => {
        return await withSessionProcessContext(sessionId, async (accountContext) =>
          await withSessionAccountHome(accountContext, () =>
            callSessionProviderInputAdmission({
              credentials:
                accountContext?.bootstrap.credentials ?? params.credentials,
              sessionId,
              ...request,
            }),
          ),
        );
      },
      readiness: {
        signal: shutdownCancellationDomains.daemonWorkSignal,
        read: () => {
          const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
          if (tracked?.reportMarkerCustody?.retiring === true) {
            throw new Error('provider_input_admission_target_released');
          }
          return tracked?.providerInputAdmissionReady;
        },
        subscribeChanges: listener => {
          const unsubscribeSession = sessionLiveWorkProducer.subscribe(listener, sessionId);
          const unsubscribeDrain = params.admissionDrain?.subscribe(listener);
          const unsubscribeTarget = connectedServiceRuntimeRegistry.subscribeTargetRegistrations(target => {
            if (target.sessionId === sessionId) listener();
          });
          return () => { unsubscribeSession(); unsubscribeDrain?.(); unsubscribeTarget(); };
        },
      },
      isMethodUnavailable: isRpcMethodNotAvailableError,
    });
    return outcome;
  };

  /**
   * K2: shared FSM auth-generation apply used by BOTH the reactive runtime-auth
   * failure coordinator AND the proactive quota coordinator. Routing the proactive
   * quota switch through this (instead of a bare respawn) gives it:
   *  - the same fail-closed reachability gate at respawn (K1) via the FSM's restart path,
   *  - Codex appServer hot-apply IN PLACE when eligible (no respawn, no
   *    ConnectedServiceRestartRequested) + X4 transport invalidation (carried by the
   *    materializer into the hot-apply selection),
   * Runtime-auth continuation belongs to the failure handler after coordinator
   * settlement, using its persisted identity and current-work admission to Pending.
   */
  const verifySessionConnectedServiceAccountAdoption =
    createSessionConnectedServiceAccountAdoptionVerifier();
  const qualifiedConnectedAccountApi: ConnectedServiceQualifiedAuthGroupApi = {
    readGroup: ({ service, groupId, signal }) =>
      readQualifiedConnectedAccountGroupV4({
        token: params.credentials.token,
        group: { service, groupId },
        ...(signal ? { signal } : {}),
      }),
    listAccounts: ({ service, signal }) =>
      listQualifiedConnectedAccountsV4({
        token: params.credentials.token,
        service,
        requestPurpose: 'connected-accounts:auth-group',
        ...(signal ? { signal } : {}),
      }),
  };

  const buildConnectedServiceAuthApplicationSession =
    (
      builderInput: Readonly<{
        sessionId: string;
        restartReason: string | null;
        commitAccountSwitchEvents: boolean;
        allowRestart?: boolean;
        executionAuthority?: ConnectedServiceGenerationExecutionAuthority;
        dryRun?: boolean;
      }>,
    ) =>
    async (
      restartInput: Readonly<{
        sessionId?: string;
        serviceId: ConnectedAccountServiceKey;
        groupId: string | null;
        activeProfileId: string | null;
        generation: number | null;
        credentialRevision?: ConnectedServiceProviderOutcomeTarget['credentialRevision'] | null;
        reason?: string;
      }>,
    ): Promise<ConnectedServiceAuthGroupGenerationApplyResult> => {
      const apply = async (): Promise<ConnectedServiceAuthGroupGenerationApplyResult> => await withSessionAccountContext(builderInput.sessionId, async (accountContext) => {
        const sessionCredentials =
          accountContext?.bootstrap.credentials ?? params.credentials;
        const sessionApi = accountContext?.api ?? params.api;
        const readSessionSettings = () =>
          accountContext
            ? accountContext.readAccountSettingsSnapshot().settings
            : (getActiveAccountSettingsSnapshot()?.settings ?? null);
        return await withSessionAccountHome(accountContext, async () => {
          const tracked =
            Array.from(params.trackedSessionsByKey.values()).find(
              (child) => child.happySessionId === builderInput.sessionId,
            ) ?? null;
          const inactiveContext = tracked
            ? null
            : await resolveInactiveConnectedServiceSessionContext({
                token: sessionCredentials.token,
                credentials: sessionCredentials,
                sessionId: builderInput.sessionId,
                currentMachineId: params.machineId,
              });
          if (!tracked && !inactiveContext) {
            return connectedServiceAuthGroupGenerationApplyFailure({
              errorCode: 'session_not_found',
              serviceId: restartInput.serviceId,
              failurePhase: 'session_lookup',
            });
          }
          // The pool pays for the model: the next request asks for the current account by itself.
          if (readModelSourceRefusal(builderInput.sessionId, restartInput.serviceId)) {
            const { serviceId, groupId, activeProfileId: profileId, generation, credentialRevision } = restartInput;
            return { ok: true, mode: 'hot_apply',
              ...(groupId && profileId && generation !== null && credentialRevision
                ? { materializedTargetByServiceId: { [serviceId]: { serviceId, groupId, profileId, generation, credentialRevision } } } : {}) };
          }
          const sameProviderAccountFanout =
            builderInput.restartReason === 'same_provider_account_exhausted';
          const hotApplyOnlyFailure =
            (): ConnectedServiceAuthGroupGenerationApplyFailure =>
              connectedServiceAuthGroupGenerationApplyFailure({
                errorCode: 'same_provider_account_exhaustion_hot_apply_required',
                serviceId: restartInput.serviceId,
                failurePhase: 'hot_apply',
              });
          const signalRestart = async () => {
            await assertSessionAccountCurrent(
              builderInput.sessionId,
              accountContext,
            );
            if (builderInput.allowRestart === false) {
              throw new Error('restart_disallowed_by_execution_policy');
            }
            if (sameProviderAccountFanout) {
              throw new Error(
                'same_provider_account_exhaustion_hot_apply_required',
              );
            }
            if (!tracked) throw new Error('session_not_found');
            const restartSignalDelayMs = resolvePositiveIntEnv(
              params.processEnv
                .HAPPIER_CONNECTED_SERVICES_AUTH_GROUP_RESTART_SIGNAL_DELAY_MS,
              250,
              { min: 0, max: 5_000 },
            );
            // The FSM's restart-resume fallback when hot-apply is ineligible is
            // gated through deferral and spawn-time reachability.
            return await requestConnectedServiceRestartWithDeferral({
              sessionId: builderInput.sessionId,
              tracked,
              source: 'automatic',
              policy: 'defer_until_turn_boundary',
              target: normalizeSwitchTarget({
                serviceId: restartInput.serviceId,
                profileId: restartInput.activeProfileId,
                groupId: restartInput.groupId,
                generation: restartInput.generation,
              }),
              restartSignalDelayMs,
              restartDiagnostic: {
                trigger: 'automatic_group_switch',
                sessionId: builderInput.sessionId,
                agentId: resolveTrackedSessionCatalogAgentId(tracked),
                serviceId: restartInput.serviceId,
                profileId: restartInput.activeProfileId,
                groupId: restartInput.groupId,
                generation: restartInput.generation,
                reason: builderInput.restartReason,
              },
              onSignalFailureLogMessage:
                '[DAEMON RUN] Failed to restart connected-service auth group session',
            });
          };
          const missingApplicationTarget = () =>
            connectedServiceAuthGroupGenerationApplyFailure({
              errorCode: 'generation_apply_not_confirmed',
              serviceId: restartInput.serviceId,
              failurePhase: 'session_lookup',
            });
          const agentId = tracked
            ? resolveTrackedSessionCatalogAgentId(tracked)
            : inactiveContext?.agentId;
          if (!agentId) {
            return sameProviderAccountFanout ? hotApplyOnlyFailure() : missingApplicationTarget();
          }
          const applicationState = readConnectedServiceCredentialApplicationState(
            {
              serviceId: restartInput.serviceId,
              connectedServicesBindingsRaw: tracked
                ? resolveTrackedConnectedServiceBindingsRaw(tracked)
                : inactiveContext?.connectedServices,
              connectedServiceSelectionsEnv:
                tracked?.spawnOptions?.environmentVariables,
            },
          );
          if (!applicationState)
            return sameProviderAccountFanout ? hotApplyOnlyFailure() : missingApplicationTarget();
          restartInput = {
            ...restartInput,
            serviceId: applicationState.serviceId,
          };
          const previousBindings = applicationState.bindings;
          const previousBinding = applicationState.binding;
          const nextProfileId =
            normalizeOptionalString(restartInput.activeProfileId) ||
            (previousBinding?.source === 'connected'
              ? previousBinding.profileId
              : '');
          const nextGroupId = normalizeOptionalString(restartInput.groupId);
          const nextGeneration = normalizeNullableGeneration(
            restartInput.generation,
          );
          if (
            !previousBinding ||
            previousBinding.source !== 'connected' ||
            !nextProfileId ||
            (previousBinding.selection === 'group' &&
              (!nextGroupId || nextGeneration === null))
          ) {
            return sameProviderAccountFanout ? hotApplyOnlyFailure() : missingApplicationTarget();
          }
          const runtimeAuthApplyReason = normalizeRuntimeAuthApplyReason(
            builderInput.restartReason,
          );
          // Reactive and proactive-quota auth-generation apply routes through
          // the FSM (hot-apply-in-place when eligible, else gated restart-resume with
          // reachability + deferral + mid-turn re-continue exactly once).
          const result =
            await applyConnectedServiceAuthGenerationToTrackedSession({
              getChildren: () => Array.from(params.trackedSessionsByKey.values()),
              sessionLaunchActivity: spawnRequestCoalescer,
              resolveInactiveSession: async ({ sessionId }) => {
                await assertSessionAccountCurrent(sessionId, accountContext);
                return await resolveInactiveConnectedServiceSessionContext({
                  token: sessionCredentials.token,
                  credentials: sessionCredentials,
                  sessionId,
                  currentMachineId: params.machineId,
                });
              },
              api: sessionApi,
              qualifiedConnectedAccountApi:
                accountContext?.qualifiedConnectedAccountApi ??
                qualifiedConnectedAccountApi,
              ...(runtimeAuthApplyReason ? { runtimeAuthApplyReason } : {}),
              resolveContinuity: async ({
                tracked: continuityTracked,
                sessionId,
                agentId: continuityAgentId,
                serviceId,
                previous,
                next,
                previousBindings: continuityPreviousBindings,
                normalizedBindings,
                connectedServiceMaterializationIdentityV1,
                vendorResumeId,
                runtimeAuthSelection,
                persistedSessionMetadata: inactivePersistedSessionMetadata,
                cwd: inactiveCwd,
                candidatePersistedSessionFile:
                  inactiveCandidatePersistedSessionFile,
              }) => {
                const persistedSessionMetadata = continuityTracked
                  ? await readPersistedConnectedServiceSwitchSessionMetadata(
                      sessionId,
                    )
                  : inactivePersistedSessionMetadata ?? null;
                const continuityContext =
                  resolveTrackedConnectedServiceSwitchContinuityContext({
                    agentId: continuityAgentId,
                    baseDir:
                      accountContext?.connectedServicesMaterializationBaseDir ??
                      params.connectedServicesMaterializationBaseDir,
                    tracked: continuityTracked,
                    persistedSessionMetadata,
                    connectedServiceMaterializationIdentityV1,
                    vendorResumeId,
                    runtimeAuthSelection,
                    cwd: inactiveCwd,
                    candidatePersistedSessionFile:
                      inactiveCandidatePersistedSessionFile ?? null,
                  });
                return await resolveSessionConnectedServiceSwitchContinuity({
                  sessionId,
                  agentId: continuityAgentId,
                  serviceId,
                  previousBinding: previous,
                  nextBinding: next,
                  tracked: continuityTracked,
                  connectedServiceMaterializationIdentityV1:
                    continuityContext.connectedServiceMaterializationIdentityV1,
                  vendorResumeId: continuityContext.vendorResumeId,
                  fromBindingsRaw: continuityTracked
                    ? (resolveTrackedConnectedServiceBindingsRaw(
                        continuityTracked,
                      ) ?? continuityPreviousBindings)
                    : continuityPreviousBindings,
                  toBindings: normalizedBindings,
                  accountSettings: readSessionSettings(),
                  targetMaterializedRoot:
                    continuityContext.targetMaterializedRoot,
                  targetMaterializedEnv: continuityContext.targetMaterializedEnv,
                  cwd: continuityContext.cwd,
                  runtimeDescriptorV1: continuityContext.runtimeDescriptorV1,
                  candidatePersistedSessionFile:
                    continuityContext.candidatePersistedSessionFile,
                  ...(runtimeAuthSelection === undefined
                    ? {}
                    : { runtimeAuthSelection }),
                });
              },
              materializeRuntimeAuthSelection: async (materializerInput) => {
                return await materializeSessionConnectedServiceRuntimeAuthSelection(
                  {
                    credentials: sessionCredentials,
                    api: sessionApi,
                    activeServerDir:
                      accountContext?.activeServerDir ??
                      configuration.activeServerDir,
                    baseDir: accountContext?.connectedServicesMaterializationBaseDir ?? params.connectedServicesMaterializationBaseDir,
                    connectedAccountsOwner: accountContext?.connectedAccountsOwner,
                    activatePurposeBindings: accountContext?.activatePurposeBindings ?? params.activatePurposeBindings,
                    validateGroupMutationCurrentness: group => validateConnectedServiceGroupMutationCurrentness(group, materializerInput.sessionId),
                    input: materializerInput,
                    accountSettings: readSessionSettings(),
                    processEnv: params.processEnv,
                    allowNativeAccountState: accountContext === null,
                    ...(accountContext ? { accountPluginSettingsSource: createRequesterPluginSettingsSource({
                      bootstrap: accountContext.bootstrap,
                      isCurrent: async () => { await assertSessionAccountCurrent(materializerInput.sessionId, accountContext); return true; },
                    }) } : {}),
                  },
                );
              },
              restartSession: async () => {
                return await signalRestart();
              },
              persistSessionBindings: async ({
                sessionId,
                normalizedBindings,
                connectedServiceMaterializationIdentityV1,
              }) => {
                await assertSessionAccountCurrent(sessionId, accountContext);
                const trackedForSession = findTrackedSessionByHappySessionId(
                  params.trackedSessionsByKey.values(),
                  sessionId,
                );
                await persistSessionConnectedServiceBindings({
                  token: sessionCredentials.token,
                  credentials: sessionCredentials,
                  sessionId,
                  normalizedBindings,
                  connectedServiceMaterializationIdentityV1:
                    connectedServiceMaterializationIdentityV1 === undefined
                      ? resolveConnectedServiceMaterializationIdentityFromTrackedSession(
                          trackedForSession,
                        )
                      : connectedServiceMaterializationIdentityV1,
                });
              },
              recoverAfterRuntimeAuthSwitch:
                createSelectionPostSwitchRecoveryHandler(),
              verifyProviderAccountAdoption: async (verificationInput) => {
                const result =
                  await verifySessionConnectedServiceAccountAdoption(
                    verificationInput,
                  );
                recordRuntimeAccountIdentityFromVerification({
                  quotaCoordinator: accountContext
                    ? (accountContext.connectedServiceQuotasCoordinator ?? null)
                    : params.getConnectedServiceQuotasCoordinator(),
                  verificationInput,
                  result,
                  observedAtMs: Date.now(),
                });
                return result;
              },
              hotApply: createSessionConnectedServiceAuthHotApply({
                runtimeRegistry: connectedServiceRuntimeRegistry,
                validateGroupMutationCurrentness: (currentness) =>
                  validateConnectedServiceGroupMutationCurrentness(
                    currentness,
                    builderInput.sessionId,
                  ),
              }),
              registerHotApplyTargets: registerHotApplyRuntimeTarget,
              emitSessionEvent: async (sessionId, event) => {
                if (
                  !shouldCommitAutomaticGroupApplySessionEvent(event, {
                    commitAccountSwitchEvents:
                      builderInput.commitAccountSwitchEvents,
                    ...(builderInput.executionAuthority
                      ? { executionAuthority: builderInput.executionAuthority }
                      : {}),
                  })
                )
                  return;
                await commitConnectedServiceAccountSwitchSessionEventWithNotification(
                  {
                    sessionId,
                    event,
                    logContext: 'automatic',
                  },
                );
              },
              dryRun: builderInput.dryRun === true,
              request: {
                sessionId: builderInput.sessionId,
                agentId,
                bindings: {
                  v: 2,
                  bindingsByServiceId: {
                    ...previousBindings.bindingsByServiceId,
                    [restartInput.serviceId]:
                      previousBinding.selection === 'group'
                        ? {
                            ...previousBinding,
                            groupId: nextGroupId,
                            profileId: nextProfileId,
                          }
                        : {
                            ...previousBinding,
                            profileId: nextProfileId,
                          },
                  },
                },
                ...(previousBinding.selection === 'profile'
                  ? { rematerializeServiceId: restartInput.serviceId }
                  : {}),
                ...(previousBinding.selection === 'group' &&
                nextGeneration !== null
                  ? {
                      expectedGroupGenerationByServiceId: {
                        [restartInput.serviceId]: nextGeneration,
                      },
                    }
                  : {}),
              },
              reason: 'automatic_runtime_failure',
            });
          return result;
        });
      });
      // Generation application and notification admission mutate the same runner
      // selection. Keep every application writer under the same Session owner.
      return await connectedServiceSessionAuthSwitchCore.run({
        sessionId: builderInput.sessionId,
        reason: 'automatic_runtime_failure',
        execute: apply,
      });
    };

  /**
   * Accepts canonical qualified service keys; released scalar ids normalize through the
   * sole legacy ingress normalizer at the edge. Every group decision routes through the
   * qualified V4 coordinator; an unmapped identity has no group authority.
   */
  const createSessionQualifiedAuthGroupSwitchCoordinator = async (
    input: Readonly<{
      sessionId: string | null;
      accountContext: RequesterSessionRuntimeContext | null;
      serviceId: ConnectedAccountServiceKey;
      reason: string;
      allowRestart?: boolean;
      executionAuthority?: ConnectedServiceGenerationExecutionAuthority;
      applyGeneration?: Parameters<
        typeof createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator
      >[0]['applyGeneration'];
      prepareCandidateForSwitch?: Parameters<
        typeof createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator
      >[0]['prepareCandidateForSwitch'];
      emitEvent?: Parameters<
        typeof createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator
      >[0]['emitEvent'];
      assertCurrent?: (signal?: AbortSignal) => Promise<void>;
    }>,
  ) => {
    const { accountContext } = input;
    const assertCoordinatorCurrent = input.assertCurrent ?? (async (signal?: AbortSignal) => {
      await assertSessionAccountCurrent(input.sessionId, accountContext, undefined, signal);
    });
    if (params.resolveQualifiedConnectedAccountV4Support?.() !== 'advertised') {
      return null;
    }
    const qualifiedService =
      resolveQualifiedConnectedAccountServiceForIngressServiceId(
        input.serviceId,
      );
    if (!qualifiedService) return null;
    return createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
      ...qualifiedAuthGroupQuotaDependencies,
      accountScope: accountContext
        ? accountContext.bootstrap.attribution
        : params.externalActionAccountId
          ? {
              serverId: params.serverId,
              accountId: params.externalActionAccountId,
            }
          : undefined,
      isCurrent: async (signal) => {
        await assertCoordinatorCurrent(signal);
        return true;
      },
      ...(accountContext
        ? {
            accountUsageStore: accountContext.providerAccountUsageStore,
            resolveRequiredModelIds: request => resolveGroupRequiredModelIds({
              serviceId: buildQualifiedPluginContributionKey(request.serviceId), groupId: request.groupId,
              targets: accountContext.connectedServiceRuntimeRegistry.listTargets(), trackedSessions: params.trackedSessionsByKey.values(),
            }),
            hydrateQuotaSnapshotsForGroup: async (
              request: Parameters<ConnectedServiceQuotasCoordinator['hydrateQualifiedGroupQuotaSnapshots']>[0],
            ) => {
              await accountContext.connectedServiceQuotasCoordinator?.hydrateQualifiedGroupQuotaSnapshots(request);
            },
            probeQuotaSnapshotsForGroup: async (
              request: Parameters<
                typeof qualifiedAuthGroupQuotaDependencies.probeQuotaSnapshotsForGroup
              >[0],
            ) => {
              await assertCoordinatorCurrent(request.signal);
              return (
                (await accountContext.connectedServiceQuotasCoordinator?.probeGroupQuotaSnapshots(
                  {
                    ...request,
                    serviceId: buildQualifiedPluginContributionKey(
                      request.serviceId,
                    ),
                  },
                )) ?? {
                  status: 'incomplete' as const,
                  requestedProfileCount: request.profileIds.length,
                  completedProfileCount: 0,
                  reason: 'probe_unavailable' as const,
                }
              );
            },
            consumeAvailableRecoveryCreditForProfile: async (
              request: Parameters<
                typeof qualifiedAuthGroupQuotaDependencies.consumeAvailableRecoveryCreditForProfile
              >[0],
            ) => {
              await assertCoordinatorCurrent();
              return (
                (await accountContext.connectedServiceQuotasCoordinator?.consumeAvailableRecoveryCreditForProfile(
                  {
                    ...request,
                    serviceId: buildQualifiedPluginContributionKey(
                      request.serviceId,
                    ),
                  },
                )) ?? {
                  ok: false as const,
                  errorCode:
                    'connected_service_quota_recovery_credit_not_available',
                  error: 'Quota recovery is unavailable',
                }
              );
            },
          }
        : {}),
      token:
        accountContext?.bootstrap.credentials.token ?? params.credentials.token,
      nowMs: () => Date.now(),
      leases: qualifiedConnectedAccountAuthGroupSwitchLeases,
      ...(input.emitEvent ? { emitEvent: input.emitEvent } : {}),
      prepareCandidateForSwitch: async (candidate) => {
        await assertCoordinatorCurrent(candidate.signal);
        if (input.prepareCandidateForSwitch) return await input.prepareCandidateForSwitch(candidate);
        if (!accountContext)
          return await prepareQualifiedAuthGroupCandidateForSwitch(candidate);
        const serviceId = resolveFirstPartyConnectedAccountServiceId(
          candidate.serviceId,
        );
        if (!serviceId) return { status: 'ready' as const };
        return (
          (await accountContext.connectedServiceRefreshCoordinator?.prepareConnectedServiceAuthGroupCandidateForSwitch(
            {
              serviceId,
              profileId: candidate.profileId,
              reason: candidate.reason,
              signal: candidate.signal,
            },
          )) ?? {
            status: 'ineligible' as const,
            memberState: {
              credentialHealthStatus: 'refresh_failed_retryable' as const,
            },
          }
        );
      },
      // Session application carries the canonical qualified service key; first-party
      // scalars persist only inside the bounded V2/V3 compatibility seams.
      applyGeneration: async (generation) => {
        if (input.applyGeneration) return await input.applyGeneration(generation);
        if (input.sessionId === null) throw new Error('execution_run_generation_application_unavailable');
        return await buildConnectedServiceAuthApplicationSession({
              sessionId: input.sessionId,
              restartReason: input.reason,
              commitAccountSwitchEvents: false,
              allowRestart: input.allowRestart,
              ...(input.executionAuthority
                ? { executionAuthority: input.executionAuthority }
                : {}),
            })({
              ...generation,
              serviceId: input.serviceId,
            });
      },
      // The same capability the predictive guard read decides whether a restart is accepted.
      resolvePredictiveSoftSwitchMode: async (generation) => generation.sessionId && generation.activeProfileId
        ? await resolvePredictiveSoftSwitchModeForInput({
            sessionId: generation.sessionId,
            serviceId: input.serviceId,
            groupId: generation.groupId,
            activeProfileId: generation.activeProfileId,
            reason: 'soft_threshold',
          })
        : 'unsupported',
    });
  };

  const connectedServiceAuthGroupPreTurnSwitchCoordinator = {
    credentialHealthSwitchLeases: qualifiedConnectedAccountAuthGroupSwitchLeases,
    switchBeforeTurn: async (
      input: ConnectedServicePreTurnSwitchInput,
    ): Promise<ConnectedServicePreTurnSwitchResult> => {
      const sessionId =
        typeof input.sessionId === 'string' ? input.sessionId.trim() : '';
      if (!sessionId) return { status: 'session_not_found' };
      const tracked =
        Array.from(params.trackedSessionsByKey.values()).find(
          (child) => child.happySessionId === sessionId,
        ) ?? null;
      if (!tracked) return { status: 'session_not_found' };
      const parsedServiceId =
        readBuiltInLegacyConnectedAccountServiceKeyIngress(input.serviceId);
      if (!parsedServiceId) {
        return {
          status: 'qualified_connected_account_v4_unavailable',
          generation: 0,
        };
      }
      return await withSessionAccountContext(sessionId, async (accountContext) => {
        const proactiveCoordinator = await createSessionQualifiedAuthGroupSwitchCoordinator({
          sessionId,
          accountContext,
          serviceId: parsedServiceId,
          reason: input.reason,
        });
        if (!proactiveCoordinator) {
          return {
            status: 'qualified_connected_account_v4_unavailable',
            generation: 0,
          };
        }
        const qualifiedService =
          resolveQualifiedConnectedAccountServiceForIngressServiceId(
            parsedServiceId,
          );
        if (!qualifiedService) {
          return {
            status: 'qualified_connected_account_v4_unavailable',
            generation: 0,
          };
        }
        const proactiveSwitchResult = await withSessionAccountHome(
          accountContext,
          () =>
            proactiveCoordinator.switchBeforeTurn({
              ...input,
              serviceId: qualifiedService,
            }),
        );
        return proactiveSwitchResult;
      }, undefined, input.signal);
    },
    applyCommittedGeneration: async (
      input: Readonly<{
        sessionId: string;
        serviceId: ConnectedAccountServiceKey;
        groupId: string;
        activeProfileId: string;
        generation: number;
        credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
        reason: string;
        allowRestart?: boolean;
        executionAuthority?: ConnectedServiceGenerationExecutionAuthority;
      }>,
    ): Promise<ConnectedServiceCommittedGenerationApplyResult> => {
      const sessionId = input.sessionId.trim();
      const tracked =
        Array.from(params.trackedSessionsByKey.values()).find(
          (child) => child.happySessionId === sessionId,
        ) ?? null;
      if (!sessionId || !tracked) {
        return {
          reconciliationDisposition: 'failed',
          errorCode: 'session_not_found',
        };
      }
      const parsedServiceId =
        readBuiltInLegacyConnectedAccountServiceKeyIngress(input.serviceId);
      if (!parsedServiceId) {
        return {
          reconciliationDisposition: 'failed',
          errorCode: 'qualified_connected_account_v4_unavailable',
        };
      }
      return await withSessionAccountContext(sessionId, async (accountContext) => {
        const recipientCoordinator = await createSessionQualifiedAuthGroupSwitchCoordinator({
          sessionId,
          accountContext,
          serviceId: parsedServiceId,
          reason: input.reason,
          allowRestart: input.allowRestart,
          ...(input.executionAuthority
            ? { executionAuthority: input.executionAuthority }
            : {}),
        });
        if (!recipientCoordinator) {
          return {
            reconciliationDisposition: 'failed',
            errorCode: 'qualified_connected_account_v4_unavailable',
          };
        }
        const qualifiedService =
          resolveQualifiedConnectedAccountServiceForIngressServiceId(
            parsedServiceId,
          );
        if (!qualifiedService) {
          return {
            reconciliationDisposition: 'failed',
            errorCode: 'qualified_connected_account_v4_unavailable',
          };
        }
        // Recipients consume the source session's immutable committed generation. They must
        // never re-enter selection/CAS and independently advance the group generation.
        const result = await withSessionAccountHome(accountContext, () =>
          recipientCoordinator.applyCommittedGeneration({
            ...input,
            serviceId: qualifiedService,
          }),
        );
        if (
          input.allowRestart === false &&
          result.status === 'generation_apply_failed' &&
          result.errorCode === 'restart_failed'
        ) {
          return {
            ...result,
            errorCode: 'restart_disallowed_by_execution_policy',
            reconciliationDisposition: 'deferred_restart',
            restartRequested: false,
          };
        }
        return result;
      });
    },
    applyCredentialUpdate: async (
      input: Readonly<{
        signal?: AbortSignal;
        sessionId: string;
        serviceId: Parameters<typeof readConnectedServiceCredentialApplicationState>[0]['serviceId'];
        profileId: string;
        reason: 'account_changed' | 'auth_expired';
        renewal?: ConnectedServiceSettledRenewal;
        executionAuthority: ConnectedServiceExecutionAuthorityV1;
      }>,
    ) => {
      const renewal = input.renewal;
      return await applyConnectedServiceCredentialUpdate({ ...input,
        core: connectedServiceSessionAuthSwitchCore,
        getTrackedSession: sessionId => findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId),
        runtimeOwnsRefreshedCredential: renewal && input.executionAuthority !== 'passive_projection' ? async (_, serviceId) => {
          const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(serviceId);
          if (!service) return 'restart';
          try {
            return await withSessionAccountContext(input.sessionId, accountContext =>
              withSessionAccountHome(accountContext, async () => {
                const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
                const material = await readQualifiedConnectedAccountCredentialMaterial({ credentials,
                  account: { service, accountId: input.profileId },
                  getAccountEncryptionMode: signal => resolveConnectedServiceAccountMode(accountContext?.api ?? params.api, { signal }),
                  signal: input.signal });
                if (material?.snapshot.credentialRevision !== renewal.credentialRevision
                  || material.snapshot.configurationRevision !== renewal.configurationRevision) return 'restart' as const;
                const { credentialKind, accessToken, expiresAtMs } = material.credential.values;
                if (credentialKind !== 'oauth' || !accessToken || !expiresAtMs) return 'restart' as const;
                await assertSessionAccountCurrent(input.sessionId, accountContext);
                return await applyLocalSessionAccessTokenRenewal({ sessionId: input.sessionId, token: credentials.token,
                  signal: input.signal, serviceId, profileId: input.profileId, accessToken, expiresAtMs });
              }), undefined, input.signal);
          } catch {
            input.signal?.throwIfAborted();
            return 'restart';
          }
        } : undefined,
        applyGeneration: request => buildConnectedServiceAuthApplicationSession({
          sessionId: request.sessionId, restartReason: input.reason, commitAccountSwitchEvents: false,
          allowRestart: input.executionAuthority !== 'passive_projection', executionAuthority: input.executionAuthority,
        })({ ...request, reason: input.reason }),
      });
    },
  };

  let foregroundAgentRuntimeHttpPort: number | null = null;
  const foregroundAgentRuntimeAdmission =
    createForegroundAgentRuntimeAdmissionOwner({
      connectedServiceRuntimeRegistry,
      prepare: async (request, signal) => {
        let context: RequesterSessionRuntimeContext | null = null;
        const releaseUnadoptedContext = async () => {
          await releaseSessionAccountContext(context);
        };
        let committedBirth: Pick<CommittedDaemonLaunchSession, 'sessionId' | 'created' | 'starting'> | undefined;
        let releaseUnlaunchedBirth: (() => Promise<void>) | undefined;
        let attachFile: Awaited<ReturnType<typeof createSessionAttachFile>> | undefined;
        let sessionCreation: Readonly<{ sessionId: string; attachFilePath: string }> | undefined;
        let releasePreparation: (() => void | Promise<void>) | undefined;
        let runnerClaimStarted = false;
        let cleanupPromise: Promise<void> | undefined;
        const cleanup = (outcome?: Readonly<{ processExited: true }>) => cleanupPromise ??= (async () => {
          const birth = committedBirth;
          const cleanupResults = await Promise.allSettled([
            Promise.resolve().then(() => attachFile?.cleanup()),
            Promise.resolve().then(() => releasePreparation?.()),
            runnerClaimStarted && outcome?.processExited && birth ? birth.starting?.settle(birth.sessionId) : undefined,
            !runnerClaimStarted && birth?.created
              ? withSessionAccountHome(context, async () => {
                try {
                  await birth.starting?.settle(birth.sessionId);
                  await releaseUnlaunchedBirth?.();
                } finally {
                  await archiveSessionOnceInactive({
                    token: context?.bootstrap.credentials.token ?? params.credentials.token,
                    sessionId: birth.sessionId,
                  });
                }
              })
              : undefined,
          ]);
          await releaseUnadoptedContext();
          for (const result of cleanupResults) {
            if (result.status === 'rejected') {
              logger.warn('[DAEMON RUN] Foreground admission cleanup incomplete', { error: serializeAxiosErrorForLog(result.reason) });
            }
          }
        })().catch(error => {
          logger.warn('[DAEMON RUN] Foreground Account admission cleanup incomplete', { error: serializeAxiosErrorForLog(error) });
        });
        try {
          const accountSessionId =
            request.existingSessionId ?? request.sessionId;
          const capturedRequesterSession: { snapshot?: AuthorizedRequesterSessionSnapshot } = {};
          context = await resolveSessionAccountContext(accountSessionId, undefined, undefined, undefined,
            request.existingSessionId ? snapshot => { capturedRequesterSession.snapshot = snapshot; } : undefined);
          const requester = context;
          let capturedOrdinarySession: Awaited<ReturnType<typeof fetchForegroundSessionById>> = null;
          const isForegroundAccountCurrent = async (
            canonicalSessionId?: string,
          ): Promise<boolean> => {
            try {
              if (requester)
                return (
                  Boolean(requester.readAccountSettingsSnapshot()) &&
                  requester.bootstrap.getBoundSessionId() ===
                    accountSessionId &&
                  requester.bootstrap.attribution.serverId ===
                    params.serverId &&
                  requester.bootstrap.attribution.machineId ===
                    params.machineId &&
                  (await requester.isCurrent())
                );
              return await runWithServerHttpBaseUrl(
                params.serverBaseUrl,
                async () => {
                  const profile = await fetchAccountProfile({
                    token: params.credentials.token,
                    projection: 'self',
                  });
                  if (
                    params.externalActionAccountId &&
                    profile.id !== params.externalActionAccountId
                  )
                    return false;
                  const snapshot = getActiveAccountSettingsSnapshot();
                  if (
                    (snapshot &&
                      snapshot.scopeKey !==
                        resolveForegroundAccountSettingsScopeKey(
                          params.credentials,
                        )) ||
                    (request.accountSettingsScopeKey &&
                      snapshot?.scopeKey !== request.accountSettingsScopeKey)
                  )
                    return false;
                  const publishedSessionId = canonicalSessionId ?? request.existingSessionId;
                  if (!publishedSessionId || (committedBirth?.created && publishedSessionId === committedBirth.sessionId)) return true;
                  const session = await fetchForegroundSessionById({ reason: 'session-control',
                    token: params.credentials.token,
                    serverUrl: params.serverBaseUrl,
                    sessionId: publishedSessionId,
                  });
                  if (session?.id === publishedSessionId && readForegroundSessionAccessRole(session) === 'owner') {
                    capturedOrdinarySession = session;
                  }
                  return (
                    session?.id === publishedSessionId &&
                    readForegroundSessionAccessRole(session) === 'owner'
                  );
                },
              );
            } catch {
              return false;
            }
          };
          if (!(await isForegroundAccountCurrent())) {
            await releaseUnadoptedContext();
            return {
              ok: false as const,
              error: createForegroundProviderError(
                'provider_authorization_changed',
                { machineId: request.machineId },
              ),
            };
          }
          const resolveAccountSource = async (signal: AbortSignal): Promise<SessionAgentIsolationAccountSource | undefined> => {
            const accountLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
            const host = await captureFreshAgentIsolationAccountSource(signal);
            if (host && !request.existingSessionId) return host;
            if (host && request.existingSessionId && capturedOrdinarySession) {
              const custody = await readOrdinaryRequesterSessionAccountCustodyForHost({
                happyHomeDir: configuration.happyHomeDir, serverId: params.requesterSessionCustodyServerId ?? params.serverId,
                serverHttpBaseUrl: params.serverBaseUrl, sessionId: request.existingSessionId, machineId: params.machineId,
                hostHomeServerIdentityId: host.origin.serverIdentityId, sessionCustodianAccountId: params.externalActionAccountId,
                credentials: params.credentials, signal,
                isCurrent: () => {
                  const snapshot = getActiveAccountSettingsSnapshot();
                  return !signal.aborted && !controlRuntimeResourcesDisposed && !isRuntimePublicationQuiescing()
                    && accountLifetime === getActiveAccountSettingsSnapshotLifetimeToken()
                    && (!snapshot || snapshot.scopeKey === resolveForegroundAccountSettingsScopeKey(params.credentials))
                    && (!request.accountSettingsScopeKey || snapshot?.scopeKey === request.accountSettingsScopeKey);
                },
                captured: { session: capturedOrdinarySession, homeServerIdentityId: host.origin.serverIdentityId,
                  hostAccountAgent: host.hostAccountAgent },
              });
              if (custody) return { kind: 'ordinarySession', custody, origin: host.origin };
            }
            return undefined;
          };
          const activateSessionPurposeBindings = requester
            ? requester.activateSessionPurposeBindings
            : params.activateSessionPurposeBindings;
          const activatePurposeBindings = requester
            ? requester.activatePurposeBindings
            : params.activatePurposeBindings;
          const resolvePurposeSnapshot = requester
            ? requester.resolveCurrentSessionPurposeBindingSnapshot
            : params.resolveCurrentSessionPurposeBindingSnapshot;
          const requesterHomeActions = requester
            ? createAccountServerActionDeps({
                token: requester.bootstrap.credentials.token,
                serverId: requester.bootstrap.attribution.serverId,
                serverHttpBaseUrl: requester.bootstrap.serverHttpBaseUrl,
              }).homeDomainAction
            : undefined;
          const prepared = await withSessionAccountHome(requester, () =>
            prepareForegroundAgentRuntimeAdmission(request, {
              readMachineMetadataSnapshot: () => params.getApiMachineForSessions()?.getMachineMetadataSnapshot() ?? { status: 'unavailable' },
              agentIsolation: params.agentIsolation,
              prepareAgentIsolationMember: prepareSessionAgentIsolationMember(requester,
                AbortSignal.any([signal, shutdownCancellationDomains.daemonWorkSignal]), resolveAccountSource),
              signal: AbortSignal.any([signal, shutdownCancellationDomains.daemonWorkSignal]),
              isSessionAccountCurrent: isForegroundAccountCurrent,
              readExistingSessionMetadata: () => {
                if (requester) {
                  const snapshot = capturedRequesterSession.snapshot;
                  return snapshot && snapshot.session.id === request.existingSessionId ? tryReadSessionMetadataRecord({
                    rawSession: snapshot.session, credentials: requester.bootstrap.credentials,
                    accountEncryptionMode: snapshot.accountEncryptionMode,
                  }) : null;
                }
                if (!capturedOrdinarySession || capturedOrdinarySession.id !== request.existingSessionId) return null;
                const observed = peekObservedAccountEncryptionCurrentness({
                  token: params.credentials.token, serverBaseUrl: params.serverBaseUrl,
                });
                return observed ? tryReadSessionMetadataRecord({
                  rawSession: capturedOrdinarySession, credentials: params.credentials, accountEncryptionMode: observed.mode,
                }) : null;
              },
              daemonAccountId: externalActionAccountId,
              connectedAccountRequestAuth: connectedAccountRequestAuthService,
              observeConnectedAccountSourceModels: params.observeConnectedAccountSourceModels,
              resolveManagedPurposeBindingIntentSelection: requester
                ? requester.resolveManagedPurposeBindingIntentSelection : params.resolveManagedPurposeBindingIntentSelection,
              resolveManagedPurposeBindingIntent: requester
                ? requester.resolveManagedPurposeBindingIntent : params.resolveManagedPurposeBindingIntent,
              managedProviderAccountAuthority: managedProviderAccountAuthorityFor(requester),
              readModelProjection: requester ? createRequesterLaunchModelProjectionReader(requester, () => isForegroundAccountCurrent())
                : createAccountScopedProviderModelProjectionReader({
                    serverUrl: params.serverBaseUrl,
                    readCredentials: async () => params.credentials,
                    readAccountSettingsSnapshot: async () => getActiveAccountSettingsSnapshot(),
                    isCurrent: isForegroundAccountCurrent,
                  }),
              ...(requester
                ? {
                    requesterSessionBootstrap: requester.bootstrap,
                    requesterSessionRuntimeContext: requester,
                    connectedAccountsOwner: requester.connectedAccountsOwner,
                    subscribeAccountSettingsSnapshot:
                      requester.subscribeAccountSettingsSnapshot,
                  }
                : {}),
              ...(activateSessionPurposeBindings
                ? {
                    activateSessionPurposeBindings:
                      activateSessionPurposeBindings,
                  }
                : {}),
              ...(activatePurposeBindings ? { activatePurposeBindings } : {}),
              ...(resolvePurposeSnapshot
                ? {
                    resolveExternalAgentSessionPurposeBindingSnapshot: async ({
                      authorizedPurposes,
                      signal,
                    }) =>
                      await resolvePurposeSnapshot({
                        authorizedPurposes,
                        signal,
                      }),
                  }
                : {}),
              ...(requester && requesterHomeActions
                ? {
                    resolveSessionTeamCredentialBindingIntents: async ({
                      teamResourceSelections,
                      signal,
                    }) => {
                      if (!(await isForegroundAccountCurrent()))
                        throw new Error('requester_session_not_current');
                      return await resolveForegroundTeamCredentialBindingIntents(
                        {
                          teamResourceSelections,
                          signal,
                          resolveTeamCredentialResourceCatalog:
                            createForegroundTeamResourceCatalogResolver({
                              homeDomainAction: requesterHomeActions,
                              serverId:
                                requester.bootstrap.attribution.serverId,
                              accountId:
                                requester.bootstrap.attribution.accountId,
                            }),
                        },
                      );
                    },
                  }
                : !requester &&
                    params.resolveSessionTeamCredentialBindingIntents
                  ? {
                      resolveSessionTeamCredentialBindingIntents:
                        params.resolveSessionTeamCredentialBindingIntents,
                    }
                  : {}),
              resolveConnectedServiceAuthForSpawn: async (input) => {
                const entry = findCatalogEntry(input.agentId);
                if (
                  !entry ||
                  readDeclaredCatalogConnectedServiceIds(entry).length === 0
                ) {
                  return null;
                }
                if (!(await isForegroundAccountCurrent()))
                  throw new Error('requester_session_not_current');
                const accountSettings =
                  (requester
                    ? requester.readAccountSettingsSnapshot()
                    : getActiveAccountSettingsSnapshot()
                  )?.settings ?? null;
                const resumeReachabilityRequired =
                  Boolean(input.vendorResumeId) &&
                  resolveConnectedServicesProviderStateSharingPolicyV1(
                    (
                      accountSettings as Readonly<
                        Record<string, unknown>
                      > | null
                    )?.connectedServicesProviderStateSharingSettingsV1,
                    input.agentId,
                  ).stateMode === 'shared';
                return await withSessionAccountHome(requester, () =>
                  resolveConnectedServiceAuthForLaunch({
                    ...input,
                    agentId: input.agentId,
                    activeServerDir:
                      requester?.activeServerDir ??
                      configuration.activeServerDir,
                    baseDir:
                      requester?.connectedServicesMaterializationBaseDir ??
                      params.connectedServicesMaterializationBaseDir,
                    credentials:
                      requester?.bootstrap.credentials ?? params.credentials,
                    api: requester?.api ?? params.api,
                    accountUsageStore:
                      requester?.providerAccountUsageStore ??
                      providerAccountUsageStore,
                    nowMs: () => Date.now(),
                    predictiveSwitchGuard: requester
                      ? (requester.predictiveSwitchGuard ?? null)
                      : (connectedServicePredictiveSwitchGuard ?? null),
                    accountSettings,
                    processEnv: params.processEnv ?? process.env,
                    credentialRefreshService: requester
                      ? requester.connectedServiceRefreshCoordinator
                      : params.getConnectedServiceRefreshCoordinator(),
                    ...(requester
                      ? {
                          allowNativeAccountState: false,
                          connectedAccountsOwner:
                            requester.connectedAccountsOwner,
                          qualifiedConnectedAccountApi:
                            requester.qualifiedConnectedAccountApi,
                          accountPluginSettingsSource: createRequesterPluginSettingsSource({
                            bootstrap: requester.bootstrap, signal: input.signal,
                            isCurrent: isForegroundAccountCurrent,
                          }),
                          isAccountRuntimeCurrent: isForegroundAccountCurrent,
                        }
                      : {}),
                    resumeReachabilityRequired,
                  }, selection => createSessionQualifiedAuthGroupSwitchCoordinator({
                    ...selection,
                    sessionId: input.sessionId ?? null,
                    accountContext: requester,
                    assertCurrent: async signal => {
                      signal?.throwIfAborted();
                      if (!await isForegroundAccountCurrent()) throw new Error('requester_session_not_current');
                      signal?.throwIfAborted();
                    },
                  })),
                );
              },
              resolveDaemonSpawnHooks: async (agentId) => {
                const entry = findCatalogEntry(agentId);
                const getDaemonSpawnHooks = entry?.getDaemonSpawnHooks;
                return getDaemonSpawnHooks ? await getDaemonSpawnHooks() : null;
              },
              connectedAccountRequestAuthRegistry,
              resolveConnectedAccountRequestAuthHttpPort:
                requireConnectedAccountRequestAuthHttpPort,
              connectedServicesMaterializationBaseDir:
                requester?.connectedServicesMaterializationBaseDir ??
                params.connectedServicesMaterializationBaseDir,
            }),
          );
          if (!prepared.ok) {
            await releaseUnadoptedContext();
            return prepared;
          }
          releasePreparation = prepared.prepared.cleanup;
          if (request.sessionBirth) {
            const { agentModeId, agentModeUpdatedAt, ...birthOptions } = request.sessionBirth;
            const directory = request.directory;
            const modelSelection = prepared.prepared.modelSelection ?? undefined;
            const startRecipe = prepared.prepared.startRecipe;
            const sessionCreationCorrespondence = startRecipe ? bindRawSpawnStartCorrespondence({
              sessionCreationTag: birthOptions.sessionCreationTag,
              execution: { machineId: params.machineId, directory: { kind: 'path', path: directory } },
              recipe: startRecipe,
            }) : birthOptions.sessionCreationCorrespondence;
            const admittedRecipe = sessionCreationCorrespondence?.recipe;
            const bindingOwner = params.prepareNativeTeamCredentialBinding;
            const birthSignal = AbortSignal.any([signal, shutdownCancellationDomains.daemonWorkSignal]);
            const committed = await withSessionAccountHome(requester, () => commitDaemonLaunchSession({
              api: requester?.api ?? params.api,
              credentials: requester?.bootstrap.credentials ?? params.credentials,
              directory,
              agentId: request.agentId,
              agentIsolation: params.agentIsolation, // Whether a guest's Direct Session could be read here.
              signal: birthSignal,
              initialTriggerDrafts: prepared.prepared.initialTriggerDrafts,
              accountSettings: (requester?.readAccountSettingsSnapshot() ?? getActiveAccountSettingsSnapshot())?.settings,
              onCommitted: birth => { committedBirth = birth; },
              startingMachineId: requester && !requester.bootstrap.allowNativeAccountCredentials ? null : params.machineId,
              agentModeId,
              agentModeUpdatedAt,
              options: {
                ...birthOptions,
                ...(requester ? { requesterSessionBootstrap: requester.bootstrap } : {}),
                directory,
                machineId: params.machineId,
                backendTarget: request.backendTarget,
                agentTarget: request.agentTarget,
                runtimeDescriptorV1: request.runtimeDescriptorV1,
                permissionMode: prepared.prepared.permissionMode ?? request.permissionMode,
                permissionModeUpdatedAt: prepared.prepared.permissionModeUpdatedAt ?? request.permissionModeUpdatedAt,
                profileId: request.profileId,
                modelSelection,
                approvalProfileId: admittedRecipe?.approvalProfileId,
                initialSessionRolesV1: prepared.prepared.initialSessionRolesV1,
                workspaceWrites: prepared.prepared.workspaceWrites,
                connectedServices: admittedRecipe ? admittedRecipe.connectedServices : request.connectedServices,
                transcriptStorage: admittedRecipe?.transcriptStorage ?? undefined,
                capabilitySelection: admittedRecipe?.capabilitySelection ?? undefined,
                ...(sessionCreationCorrespondence ? { sessionCreationCorrespondence,
                  sessionCreationTag: sessionCreationCorrespondence.sessionCreationTag } : {}),
                teamCredentialBindings: mergeSessionTeamCredentialBindingIntents({
                  explicit: birthOptions.teamCredentialBindings,
                  admitted: prepared.prepared.teamCredentialBindings,
                }),
              },
              ...(bindingOwner && modelSelection ? { prepareNativeTeamCredentialBinding: binding => bindingOwner({
                ...binding, agentTargetKey: modelSelection.ref.agentTargetKey, modelId: modelSelection.ref.modelId, signal: birthSignal,
              }) } : {}),
            }));
            if (!committed.ok) {
              await cleanup();
              const { errorCode, errorMessage, errorDetail } = committed.result;
              const code = errorDetail && 'code' in errorDetail && typeof errorDetail.code === 'string'
                ? errorDetail.code : errorCode;
              return { ok: false as const, error: errorDetail?.kind === 'launch_error'
                ? errorDetail : { kind: 'launch_error' as const, code, message: errorMessage } };
            }
            releaseUnlaunchedBirth = committed.session.releaseNativeBindingOnLaunchFailure;
            attachFile = await createSessionAttachFile({ happySessionId: committed.session.sessionId, payload: committed.session.attachPayload });
            sessionCreation = { sessionId: committed.session.sessionId, attachFilePath: attachFile.filePath };
          }
          return {
            ok: true as const,
            prepared: {
              ...prepared.prepared,
              ...(sessionCreation ? { sessionCreation } : {}),
              claim: async (claim: Parameters<typeof prepared.prepared.claim>[0]) => {
                try {
                  const result = await prepared.prepared.claim(claim);
                  runnerClaimStarted = result.ok;
                  return result;
                } finally {
                  if (runnerClaimStarted) committedBirth?.starting?.releasePreparation();
                }
              },
              cleanup,
            },
          };
        } catch (error) {
          await cleanup();
          if (error instanceof SessionTeamCredentialLaunchUnavailableError) {
            return { ok: false as const, error: {
              kind: 'launch_error' as const, code: error.code, message: error.message, failureCause: error.failureCause,
            } };
          }
          logger.debug(
            '[DAEMON RUN] Foreground Session Account admission unavailable',
            { error: serializeAxiosErrorForLog(error) },
          );
          return {
            ok: false as const,
            error: createForegroundProviderError(
              'provider_authorization_changed',
              { machineId: request.machineId },
            ),
          };
        }
      },
      getHttpPort: () => {
        if (!foregroundAgentRuntimeHttpPort) {
          throw new Error(
            'Foreground Agent runtime daemon service is unavailable',
          );
        }
        return foregroundAgentRuntimeHttpPort;
      },
      promoteDaemonServiceAuthority: async (input) => {
        return await promoteForegroundDaemonServiceAuthority({
          happyHomeDir: configuration.happyHomeDir,
          publicReleaseRing: configuration.publicReleaseRing,
          trackedSessions: params.trackedSessionsByKey,
          ...input,
        });
      },
    });
  const externalSessionHostOperationOwner =
    params.externalSessionHostOperationOwner ??
    createExternalSessionHostOperationOwner();
  const createSessionManagedProviderCustodyDispatchForSession = async (
    sessionId: string,
  ): Promise<RunnerManagedServicesCustodyDispatchV1> => {
    const encryption = deferSessionRpcEncryption({ reason: 'session-control',
      credentials: params.credentials,
      idOrPrefix: sessionId,
      unavailable: () => new PluginError({
        code: 'plugin_services_managed_provider_custody_unavailable',
        message: 'Runner managed Provider custody transport is unavailable',
      }),
    });
    return async (request, options) => {
      if (options?.signal?.aborted) {
        throw new PluginError({
          code: 'plugin_operation_aborted',
          message: 'Runner managed Provider custody operation was aborted',
        });
      }
      const raw = await callSessionRpc({
        token: params.credentials.token,
        sessionId,
        method: `${sessionId}:${RUNNER_MANAGED_SERVICES_CUSTODY_RPC_METHOD}`,
        request,
        ...encryption,
      });
      if (options?.signal?.aborted) {
        throw new PluginError({
          code: 'plugin_operation_aborted',
          message: 'Runner managed Provider custody operation was aborted',
        });
      }
      return RunnerManagedServicesCustodyResultV1Schema.parse(raw);
    };
  };
  const createSessionManagedProviderCustodyDispatch = async (
    scope: RunnerManagedProviderCustodyScopeV1,
  ): Promise<RunnerManagedServicesCustodyDispatchV1> =>
    await createSessionManagedProviderCustodyDispatchForSession(
      scope.sessionId,
    );
  const createSessionManagedServiceEndpointReadRpc = async (
    sessionId: string,
  ) => {
    const encryption = deferSessionRpcEncryption({ reason: 'session-control',
      credentials: params.credentials,
      idOrPrefix: sessionId,
      unavailable: () => new PluginError({
        code: 'plugin_services_managed_provider_custody_unavailable',
        message: 'Runner managed-service request transport is unavailable',
      }),
    });
    return Object.freeze({
      async call(
        rpcInput: Readonly<{
          method: string;
          request: unknown;
          timeoutMs: number | null;
          signal?: AbortSignal;
        }>,
      ): Promise<unknown> {
        return await callSessionRpc({
          token: params.credentials.token,
          sessionId,
          method: `${sessionId}:${rpcInput.method}`,
          request: rpcInput.request,
          timeoutMs: rpcInput.timeoutMs,
          ...(rpcInput.signal ? { signal: rpcInput.signal } : {}),
          ...encryption,
        });
      },
    });
  };
  const createSessionManagedProviderCustodyClient = async (
    scope: RunnerManagedProviderCustodyScopeV1,
    dependencies: Parameters<
      typeof createRunnerManagedServicesClient
    >[0]['dependencies'],
  ) => {
    return createRunnerManagedServicesClient({
      scope,
      dependencies,
      dispatch: await createSessionManagedProviderCustodyDispatch(scope),
      endpointReadRpc: await createSessionManagedServiceEndpointReadRpc(
        scope.sessionId,
      ),
    });
  };
  const runnerDaemonPluginServicesHost = createDaemonRunnerInvocationServices({
    readLentRunAccounts: input => executionRunConnectedServicesBridge.readLentRunAccounts(input),
    prepareProviderTransition: async ({ selection, requester, tracked, lease, agentId, launchResourceScope, sessionId, signal }) =>
      await withSessionAccountHome(requester, async () => {
        const options = tracked.spawnOptions;
        const effectiveBackendTarget = normalizeDaemonBackendTargetV2Input(options?.backendTarget);
        if (!options || !effectiveBackendTarget) throw createForegroundProviderError('provider_switch_unsupported');
        const credentials = requester?.bootstrap.credentials ?? params.credentials;
        const settingsScopeKey = resolveForegroundAccountSettingsScopeKey(credentials);
        const settingsLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
        const savedSecretOperationContext = requester ? withLentProvider(requester.bootstrap.savedSecretOperationContext, tracked) : undefined;
        const connectedAccountTransition = 'connectedAccountSelection' in selection ? selection : null;
        if (savedSecretOperationContext && 'providerConnectionId' in selection) {
          assertLentProviderKey(savedSecretOperationContext, tracked, selection.providerConnectionId);
        }
        const readAccountSettingsSnapshot = () => {
          if (savedSecretOperationContext) return savedSecretOperationContext.readSnapshot();
          const snapshot = getActiveAccountSettingsSnapshot();
          return snapshot?.scopeKey === settingsScopeKey && settingsLifetime === getActiveAccountSettingsSnapshotLifetimeToken()
            ? snapshot : null;
        };
        const serverUrl = requester?.bootstrap.serverHttpBaseUrl ?? params.serverBaseUrl;
        const projectProviderModels = params.projectProviderModels;
        const agentCliLaunch = tracked.runnerAgentInvocationContext?.agentCliLaunch;
        const catalogEntry = await lease.registry.acquireAgentCatalogEntry?.(agentId);
        const registry = requester?.connectedServiceRuntimeRegistry ?? connectedServiceRuntimeRegistry;
        const target = registry.getBySessionId(sessionId);
        const memberLaunch = (target?.agentLaunchTarget?.memberIdentity ?? target?.agentLaunchMaterials?.memberIdentity) !== undefined;
        // An isolated requester's native home is selected by its Connected Account
        // owner at Start; this transition has no admitted source, so staging is refused.
        const isolatedNativeHomeSourceRoot = requester && !requester.bootstrap.allowNativeAccountCredentials ? null : undefined;
        const activatePurposeBindings = requester ? requester.activatePurposeBindings : params.activatePurposeBindings;
        return await prepareRunnerProviderTransition({
          admittedAgentCliLaunch: { ok: true, ...(agentCliLaunch ? { launchSpec: agentCliLaunch.spec } : {}) },
          options: { ...options, machineId: params.machineId },
          agentIsolation: params.agentIsolation,
          effectiveBackendTarget, catalogAgentId: agentId,
          modelSelection: 'connectedAccountSelection' in selection
            ? { v: 2, updatedAt: Date.now(), ref: selection.connectedAccountSelection }
            : { v: 1, updatedAt: Date.now(), ref: selection },
          ...(connectedAccountTransition ? {
            connectedAccountBinding: connectedAccountTransition.connectedAccountBinding,
            resolveManagedPurposeBindingIntentSelection: requester
              ? requester.resolveManagedPurposeBindingIntentSelection : params.resolveManagedPurposeBindingIntentSelection,
            managedProviderAccountAuthority: managedProviderAccountAuthorityFor(requester),
            purposeBindings: activatePurposeBindings ? { activatePurposeBindings } : undefined,
            connectedAccountRequestAuth: connectedAccountRequestAuthService,
            observeConnectedAccountSourceModels: requester ? undefined : params.observeConnectedAccountSourceModels,
          } : {}),
          profileEnvironmentVariables: options.environmentVariables ?? {},
          daemonSpawnHooks: await catalogEntry?.getDaemonSpawnHooks?.() ?? null,
          persistedProviderBinding: options.providerBindingMetadataV1 ?? null,
          normalizedExistingSessionId: sessionId,
          pluginRuntimeLease: {
            currentRegistry: lease.registry,
            projectRefusals: undefined,
            acquire: async () => lease,
            async release() {},
          },
          launchResourceScope, signal, memberLaunch, isolatedNativeHomeSourceRoot,
          processEnv: params.processEnv ?? process.env,
          readAccountSettingsSnapshot,
          ...(requester ? { providerRuntimeHomeDir: requester.activeServerDir, savedSecretOperationContext } : {}),
          resolveProvidersFeatureEnabled: () => resolveDaemonProvidersFeatureEnabled({
            api: requester?.api ?? params.api,
            env: params.processEnv,
            resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot,
          }),
          readModelProjection: requester ? createRequesterLaunchModelProjectionReader(requester, undefined, savedSecretOperationContext)
            : createAccountScopedProviderModelProjectionReader({
              serverUrl,
              readCredentials: async () => readAccountSettingsSnapshot() ? credentials : null,
              readAccountSettingsSnapshot: async () => readAccountSettingsSnapshot(),
              isCurrent: async () => Boolean(readAccountSettingsSnapshot()),
              ...(projectProviderModels ? { localAdmittedProjection: {
                machineId: params.machineId,
                read: (projection, projectionSignal) => projectProviderModels(projection, projectionSignal),
              } } : {}),
            }),
        });
      }),
    managedProviderAccountAuthorityFor,
    createRequesterLaunchModelProjectionReader,
    readSessionMetadata: readPersistedConnectedServiceSwitchSessionMetadata,
    params, runnerExecutionRunSnapshots, acquireDaemonPluginRuntimeRegistryLease, createSessionManagedProviderCustodyDispatch, createSessionManagedProviderCustodyClient, resolveSessionAccountContext, withSessionAccountHome, shutdownCancellationDomains, releaseSessionAccountContext, connectedServiceRuntimeRegistry,
  });
  const withRetainedRunnerAgentServiceBinding = async <T>(
    binding: AgentExecutionRunRunnerBindingV1,
    runnerSnapshotIdentity: string,
    operation: (attested: RetainedRunnerAgentServiceBinding) => Promise<T>,
  ): Promise<T> => {
    const lease = await acquireDaemonPluginRuntimeRegistryLease();
    try {
      const attest = lease.registry.attestRetainedRunnerAgentServiceBinding;
      if (!attest) throw new PluginError({
        code: 'plugin_services_retained_generation_untrusted',
        message: 'Retained Agent source attestation is unavailable',
      });
      const attested = await attest({ binding, runnerSnapshotIdentity });
      const result = await operation(attested);
      await attested.assertStillAvailable();
      return result;
    } finally {
      await lease.release();
    }
  };
  const runnerAgentDaemonFacetService = createRunnerAgentDaemonFacetService({
    externalSessionHostOperationOwner,
    get machineId() { return params.machineId; },
    authorizeCurrent: async ({ sessionId, runner, retainedAgent }) => {
      const tracked = findTrackedSessionByHappySessionId(
        params.trackedSessionsByKey.values(),
        sessionId,
      );
      if (
        !tracked ||
        !authorizeTrackedRunnerAgentDaemonServiceOperation({
          tracked,
          sessionId,
          runner,
          retainedAgent,
          witness: undefined,
          allowIdleCurrentGeneration: true,
        })
      ) {
        return false;
      }
      return (
        (
          await authorizeRunnerAgentNewTurn({
            retainedAgent,
          })
        ).status === 'admitted'
      );
    },
    authorizeActiveTurn: async ({
      sessionId,
      runner,
      retainedAgent,
      witness,
    }) => {
      const tracked = findTrackedSessionByHappySessionId(
        params.trackedSessionsByKey.values(),
        sessionId,
      );
      if (
        !tracked ||
        !authorizeTrackedRunnerAgentDaemonServiceOperation({
          tracked,
          sessionId,
          runner,
          retainedAgent,
          witness,
          allowIdleCurrentGeneration: false,
        })
      ) {
        return false;
      }
      return (
        (
          await authorizeRunnerAgentNewTurn({
            retainedAgent,
          })
        ).status === 'admitted'
      );
    },
    resolveRetainedExternalSessionAgentContribution: async ({
      retainedAgent,
      runner,
    }) => {
      try {
        const verified = await verifyRunnerAgentBindingAgainstGeneration({
          paths: resolvePluginStorePaths({
            happyHomeDir: configuration.happyHomeDir,
          }),
          binding: retainedAgent,
          developmentRunnerSnapshotIdentity: runner.snapshotIdentity,
        });
        const leaf = await loadRetainedAgentRuntimeLeaf({
          paths: resolvePluginStorePaths({ happyHomeDir: configuration.happyHomeDir }),
          binding: retainedAgent,
          developmentRunnerSnapshotIdentity: runner.snapshotIdentity,
        });
        return Object.freeze({ ...projectManifestAgentContribution({
          definition: verified.declaredAgent,
          provenance:
            verified.manifestAuthority === 'bundled_first_party'
              ? 'first_party'
              : 'external',
          source: {
            kind:
              verified.manifestAuthority === 'bundled_first_party'
                ? 'bundled'
                : 'package',
          },
          pluginId: verified.manifest.id,
        }), catalogEntry: leaf.catalogEntry, dispose: leaf.dispose });
      } catch {
        return null;
      }
    },
    snapshotVoiceAuthority: async ({ retainedAgent, runner }) => {
      const verifiedRetainedAgent =
        await attestRetainedAgentForVoice({
          paths: resolvePluginStorePaths({ happyHomeDir: configuration.happyHomeDir }),
          retainedAgent,
          runner,
        });
      if (!verifiedRetainedAgent) return null;
      const lease = await acquireDaemonPluginRuntimeRegistryLease();
      try {
        if (
          (
            await authorizeRunnerAgentNewTurn({
              retainedAgent: verifiedRetainedAgent.binding,
            })
          ).status !== 'admitted'
        ) {
          return null;
        }
        const voiceAuthority =
          resolveRetainedAgentSessionRealtimeVoiceAuthority({
            runtimeRegistry: lease.registry,
            retainedAgent: verifiedRetainedAgent.binding,
          });
        if (!voiceAuthority) return null;
        return {
          agentSourceCustody: verifiedRetainedAgent.binding.sourceCustody,
          providers: snapshotAgentSessionRealtimeVoiceProviders({
            runtimeRegistry: lease.registry,
            policyAgentRef: voiceAuthority.policyAgentRef,
          }).flatMap(({ provider, lifecycle }) => {
            const declaration = voiceAuthority.resolveDeclaration(
              provider.identity,
            );
            if (
              !declaration ||
              !voiceAuthority.isCurrent(provider.identity) ||
              voiceAuthority.resolveProviderOccurrenceId(provider.identity) !==
                lifecycle.occurrenceId
            ) {
              return [];
            }
            return [
              {
                provider: provider.identity,
                providerGeneration: lifecycle.occurrenceId,
                declaration,
              },
            ];
          }),
        };
      } finally {
        await lease.release();
      }
    },
    waitVoiceAuthorityRetired: async ({
      retainedAgent,
      runner,
      provider,
      providerGeneration,
      signal,
    }) => {
      const verifiedRetainedAgent =
        await attestRetainedAgentForVoice({
          paths: resolvePluginStorePaths({ happyHomeDir: configuration.happyHomeDir }),
          retainedAgent,
          runner,
        });
      if (!verifiedRetainedAgent) return;
      const lease = await acquireDaemonPluginRuntimeRegistryLease();
      let retirementSignal: AbortSignal | null = null;
      try {
        if (
          (
            await authorizeRunnerAgentNewTurn({
              retainedAgent: verifiedRetainedAgent.binding,
            })
          ).status !== 'admitted'
        ) {
          return;
        }
        const voiceAuthority =
          resolveRetainedAgentSessionRealtimeVoiceAuthority({
            runtimeRegistry: lease.registry,
            retainedAgent: verifiedRetainedAgent.binding,
          });
        retirementSignal =
          voiceAuthority &&
          voiceAuthority.isCurrent(provider) &&
          voiceAuthority.resolveProviderOccurrenceId(provider) ===
            providerGeneration
            ? voiceAuthority.resolveRetirementSignal(provider)
            : null;
      } finally {
        await lease.release();
      }
      if (!retirementSignal || retirementSignal.aborted) {
        return;
      }
      await new Promise<void>((resolve, reject) => {
        const onRetired = () => {
          cleanup();
          resolve();
        };
        const onAborted = () => {
          cleanup();
          reject(new Error('voice_authority_wait_aborted'));
        };
        const cleanup = () => {
          retirementSignal?.removeEventListener('abort', onRetired);
          signal?.removeEventListener('abort', onAborted);
        };
        retirementSignal.addEventListener('abort', onRetired, { once: true });
        signal?.addEventListener('abort', onAborted, { once: true });
        if (retirementSignal?.aborted) {
          onRetired();
        } else if (signal?.aborted) {
          onAborted();
        }
      });
    },
  });
  /** The respawn owner's entry for a runner that ended unexpectedly (its spared Agent rides along). */
  const handleRunnerUnexpectedExit = async (tracked: TrackedSession, exit: ChildExit): Promise<void> => {
    const transientSpawnOptions = tracked.happySessionId
      ? takeVersionRuntimeRefreshTransientSpawnOptions(
          tracked.happySessionId,
          tracked.pid,
        )
      : undefined;
    const disposition = sessionRunnerRespawnManager.handleUnexpectedExit(
      tracked,
      exit,
      {
        forceRestart: params.connectedServicesRestartRequestedSessions.has(
          tracked.trackingKey,
        ),
        ...(tracked.plannedRestartReason ? { restartReason: tracked.plannedRestartReason } : {}),
        ...(transientSpawnOptions
          ? { spawnOptionsOverride: transientSpawnOptions }
          : {}),
      },
    );
    if (disposition === 'scheduled') {
      runnerRespawnScheduledSessions.add(tracked.trackingKey);
    } else if (disposition === 'ignored' && tracked.happySessionId) {
      await sparedHeldAgents.end(tracked.happySessionId);
      runnerRespawnScheduledSessions.delete(tracked.trackingKey);
      await settleCapturedRunnerTerminal({
        sessionId: tracked.happySessionId,
        previousTrackingKey: tracked.trackingKey,
        reason: 'no_restart',
      });
    } else {
      runnerRespawnScheduledSessions.delete(tracked.trackingKey);
      if (tracked.happySessionId && disposition === 'terminal') await sessionRunnerRespawnManager.awaitTerminalSettlement(tracked.happySessionId);
    }
  };
  const onChildExitedBase = createOnChildExited({
    releaseSessionOwnedNativeBindings: params.releaseSessionOwnedNativeBindings,
    skillStore: params.skillStore,
    observeSessionScopeExit: async tracked => {
      const sessionId = normalizeOptionalString(tracked.happySessionId);
      sessionLiveWorkProducer.notifySessionsEnded([tracked]);
      const runner = resolveTrackedSessionRunnerIdentity(tracked);
      // Explicit Stop retains the runner tuple until its attachment-fenced
      // control retirement publishes `stopped`. Unexpected exits, including
      // startup refusals, have no such later publisher. A Session whose content
      // stays closed here has nothing this Machine could write.
      if (sessionId && !keepsAccountContentClosed(tracked, params.externalActionAccountId) && !/^PID-\d+$/.test(sessionId) && tracked.stopRequestedAtMs === undefined
        && runner?.processStartTimeMs !== undefined) {
        const expectedRunner = { pid: runner.pid, startTimeMs: runner.processStartTimeMs };
        const retire = async (context: NonNullable<StopSessionOptions['metadataContext']>) => {
          const rawSession = await fetchSessionByIdCompat({ reason: 'session-control', token: context.credentials.token, sessionId });
          if (!rawSession) return;
          await updateSessionMetadataWithRetry({ ...context, token: context.credentials.token,
            sessionId, rawSession, updater: async metadata => {
              if (!isCurrentTrackedSession(params.trackedSessionsByKey, tracked)) return metadata;
              const retired = await retireObservedSessionRunnerMetadata({ metadata, expectedRunner,
                trackedSession: tracked, sessionId, happyHomeDir: configuration.happyHomeDir });
              return isCurrentTrackedSession(params.trackedSessionsByKey, tracked) ? retired : metadata;
            } });
        };
        const requester = tracked.requesterSessionRuntimeContext;
        if (requester) {
          // Exit tracking has already marked this runner as retiring. Consume
          // its retained Account lifetime before cleanup releases it; resolving
          // a new live-runner requester here would correctly refuse that exit.
          // Once that person signed out, nothing can be written for them and the ended Session just goes.
          if (await requester.isCurrent()) await runWithServerHttpBaseUrl(requester.bootstrap.serverHttpBaseUrl, () => retire({
            credentials: requester.bootstrap.credentials,
            currentness: { verifyCurrent: () => requester.isCurrent() },
          }));
        } else if (!isAnotherAccountsSession(tracked, params.externalActionAccountId ?? null)) {
          // Without the other person's sign-in this Machine can't write to their Session, and none can be
          // fetched for a runner that already ended: waiting for one would keep the ended Session forever.
          await withSessionStopMetadataContext(sessionId, retire,
            tracked.requesterWorkAttributionV1 ?? tracked.spawnOptions?.requesterWorkAttributionV1);
        }
      }
      await params.observeSessionScopeExit?.(tracked);
    },
    ownerRemainder,
    spareHeldAgent: async tracked => {
      if (tracked.happySessionId && versionRuntimeRefreshAttemptHandoff.readPreparedProviderRestart(
        tracked.happySessionId, tracked.pid, tracked,
      )) return null;
      return sparedHeldAgents.spare(tracked);
    },
    endStrandedHeldAgent: tracked => sparedHeldAgents.endStranded(tracked),
    trackedSessionsByKey: params.trackedSessionsByKey,
    spawnResourceCleanupByKey: params.spawnResourceCleanupByKey,
    sessionAttachCleanupByKey: params.sessionAttachCleanupByKey,
    getApiMachineForSessions: params.getApiMachineForSessions,
    beforeUnexpectedExitSettlement: async (tracked, _exit, lifetimeAccount) => {
      const sessionId = normalizeOptionalString(tracked.happySessionId);
      if (sessionId && tracked.startedBy === 'daemon') {
        const cycle = runnerTerminalCycleBySessionId.get(sessionId) ?? {
          entriesByKey: new Map(),
        };
        runnerTerminalCycleBySessionId.set(sessionId, cycle);
        const previousEntry = cycle.entriesByKey.get(tracked.trackingKey);
        if (previousEntry?.tracked === tracked
          && (previousEntry.admission.status !== 'unavailable'
            || (previousEntry.admission.reason !== undefined
              && isSessionTerminalPermanentlyUnavailable(previousEntry.admission.reason)))) {
          return;
        }
        const entry: {
          tracked: TrackedSession;
          admission: CapturedRunnerTerminal;
          lifetimeAccount?: SessionNativeCredentialLifetimeAccount;
        } = previousEntry?.tracked === tracked ? previousEntry : {
          tracked,
          ...(lifetimeAccount ? { lifetimeAccount } : {}),
          admission: {
            status: 'unavailable',
            sessionId,
          },
        };
        cycle.entriesByKey.set(tracked.trackingKey, entry);
        try {
          const captured = await params
            .getApiMachineForSessions()
            ?.captureMachineSessionTerminal(sessionId);
          if (captured?.status === 'captured') {
            entry.admission = {
              status: 'captured',
              sessionId: captured.sessionId,
              authority: captured.authority,
            };
          } else if (captured?.status === 'already_inactive') {
            entry.admission = {
              status: 'already_inactive',
              sessionId,
            };
          } else if (captured?.status === 'rejected') {
            entry.admission = { status: 'unavailable', sessionId, reason: captured.reason };
          }
        } catch (error) {
          logger.debug(
            '[DAEMON RUN] Failed to capture Session publisher authority before respawn; marker will retain recovery custody',
            {
              sessionId,
              pid: tracked.pid,
              error: error instanceof Error ? error.message : String(error),
            },
          );
        }
      }
    },
    retireSessionRunnerOwnedManagedServices: async ({ sessionId }) => await retireSessionRunnerOwnedManagedServices(sessionId),
    onUnexpectedExit: handleRunnerUnexpectedExit,
    isExitUnexpectedOverride: (tracked) => {
      if (!params.connectedServicesRestartRequestedSessions.has(tracked.trackingKey)) {
        return null;
      }
      return true;
    },
    onPidPromoted: onTrackedSessionPidPromoted,
    shouldPreserveSessionMarkerOnExit: async ({
      trackedSession,
      unexpected,
    }) => {
      if (
        unexpected &&
        trackedSession.startedBy === 'daemon' &&
        trackedSession.publishedTerminalControlServiceabilityAttachmentLifecycle !==
          'borrowed'
      )
        return true;
      return await shouldRetainTrackedTerminalHostExitMarker({
        tracked: trackedSession,
        happyHomeDir: configuration.happyHomeDir,
      });
    },
    onFinalTrackedSessionExitStaged: async ({ pid, trackedSession }) => {
      if (params.connectedServicesRestartRequestedSessions.has(trackedSession.trackingKey)) return;
      const sessionId = normalizeOptionalString(trackedSession.happySessionId);
      if (!sessionId) return;
      const terminal =
        trackedSession.happySessionMetadataFromLocalWebhook?.terminal ??
        trackedSession.hostedTerminal;
      const attachmentInfo = await readTerminalHostAttachmentInfo({
        happyHomeDir: configuration.happyHomeDir,
        sessionId,
      }).catch((error) => {
        logger.debug(
          '[DAEMON RUN] Preserved runner-exit marker but could not read its terminal-host attachment',
          {
            sessionId,
            pid,
            error,
          },
        );
        throw error;
      });
      const borrowedAttachmentId =
        trackedSession.publishedTerminalControlServiceabilityAttachmentLifecycle ===
        'borrowed'
          ? trackedSession.publishedTerminalControlServiceabilityAttachmentId
          : attachmentInfo?.version === 3 &&
              (!trackedSession.publishedTerminalControlServiceabilityAttachmentId ||
                trackedSession.publishedTerminalControlServiceabilityAttachmentId ===
                  attachmentInfo.attachmentId)
            ? attachmentInfo.attachmentId
            : undefined;
      if (borrowedAttachmentId) {
        const terminalMode =
          attachmentInfo?.version === 3 &&
          attachmentInfo.attachmentId === borrowedAttachmentId
            ? resolveTerminalHostRealizedMode({
                terminal: trackedSession.happySessionMetadataFromLocalWebhook?.terminal,
                launchedTerminal: trackedSession.hostedTerminal,
                hostKind: attachmentInfo.handle.kind,
                attachmentId: borrowedAttachmentId,
              })
            : terminal?.mode;
        if (terminalMode && terminalMode !== 'plain') {
          await retireTerminalControlServiceabilityForCurrentAccount({
            sessionId,
            attachmentId: borrowedAttachmentId,
            terminalMode,
          });
        }
        if (
          attachmentInfo?.version === 3 &&
          attachmentInfo.attachmentId === borrowedAttachmentId
        ) {
          const disposition = await executeTerminalHostDisposition({
            happyHomeDir: configuration.happyHomeDir,
            sessionId,
            expectedAttachmentId: borrowedAttachmentId,
            intent: { kind: 'release_borrowed_host', reason: 'provider_exit' },
          });
          if (disposition.status !== 'retired') {
            throw Object.assign(new Error('borrowed_terminal_attachment_retirement_failed'), { failureCause: disposition.failureCause });
          }
        }
        return;
      }
      if (trackedSession.stopRequestedReason === 'user_process_kill') return;
      const candidate = await resolveTrackedSessionTerminalHostExitCandidate({
        tracked: trackedSession,
        pid,
        happyHomeDir: configuration.happyHomeDir,
        attachmentInfo,
      });
      if (candidate) registerDisconnectedTerminalHostCandidate(candidate);
    },
  });
  // A runner that ended while no daemon watched it (its own crash, or the previous daemon's
  // death took it) and whose Agent is still held: the same spare, respawn and adoption as a
  // crash this daemon observes. An Agent that can't be kept is ended and the respawn starts a
  // new one; the settlement on connection ends its cut-off turn. Startup never waits on it; a held, not yet adopted Agent is a known state.
  for (const tracked of params.startupTerminalRecovery?.heldAgentRespawnCandidates ?? []) {
    void (async () => {
      const spared = await sparedHeldAgents.spare(tracked);
      if (spared) {
        tracked.sparedHeldAgentV1 = { ...spared.held, ...(spared.turnId ? { turnId: spared.turnId } : {}) };
        spared.handOff();
      } else await sparedHeldAgents.endStranded(tracked);
      await handleRunnerUnexpectedExit(tracked, { reason: 'process-missing', code: null, signal: null });
    })().catch((error) => {
      logger.warn('[DAEMON RUN] Held Agent of an ended runner was not handed to respawn', {
        sessionId: tracked.happySessionId, error: serializeAxiosErrorForLog(error),
      });
    });
  }
  onChildExited = async (pid, exit) => {
    // A Session-addressed end (one Session of a session host) concerns only that Session.
    const hostedBeforeExit = trackedSessionsForProcess(params.trackedSessionsByKey, pid)
      .filter(tracked => exit.trackingKey === undefined || tracked.trackingKey === exit.trackingKey).map((tracked) => ({
      tracked,
      startupResolver: params.spawnResultResolverByKey.get(tracked.trackingKey),
      // Read before the exit owner settles it: its respawn clears this Session's intent.
      connectedServiceRestartWasRequested: params.connectedServicesRestartRequestedSessions.has(tracked.trackingKey),
      // The exit owner releases the requester context this reads.
      belongsToAnotherAccount: isAnotherAccountsSession(tracked, params.externalActionAccountId ?? null),
    }));
    await onChildExitedBase(pid, exit);
    sessionLiveWorkProducer.notifySessionsEnded(hostedBeforeExit.map(({ tracked }) => tracked));
    // The runner exit is the edge that ends its managed services and execution runs (I5).
    void retireEndedRunnerOwnedState().catch(error => {
      logger.warn('[DAEMON RUN] Ended-runner state retirement failed; the next runner exit or startup retries it', { error });
    });
    for (const { tracked, startupResolver } of hostedBeforeExit) {
      if (
        !isCurrentTrackedSession(params.trackedSessionsByKey, tracked) &&
        startupResolver &&
        params.spawnResultResolverByKey.get(tracked.trackingKey) === startupResolver
      ) {
        startupResolver(buildChildExitBeforeWebhookFailure({ pid, ...exit }));
      }
    }
    void params.connectedServiceGroupHomeCleanupScheduler
      ?.cleanupPendingDeletedGroupHomes()
      .catch((error) => {
        logger.debug(
          '[DAEMON RUN] Connected-service group home cleanup tick failed (non-fatal)',
          error,
        );
      });
    void params.connectedServiceMaterializedHomeCleanupScheduler
      ?.cleanupPendingMaterializedHomes()
      .catch((error) => {
        logger.debug(
          '[DAEMON RUN] Connected-service materialized home cleanup tick failed (non-fatal)',
          error,
        );
      });
    for (const { tracked: trackedBeforeExit, connectedServiceRestartWasRequested, belongsToAnotherAccount } of hostedBeforeExit) {
      // A wrapper→runner promotion moves the Session off this pid: like the
      // Session's own exit, it ends this process's custody.
      const trackedAfterExit = trackedSessionAfterExit(params.trackedSessionsByKey, pid, trackedBeforeExit,
        exit.trackingKey !== undefined);
      if (trackedAfterExit === trackedBeforeExit) continue;
      // This Session ended in this process: drop its own target, or its spawn's unadopted bootstrap.
      // Sessions and spawns the process still hosts keep their own targets.
      const endedSessionId = trackedBeforeExit.happySessionId;
      const endedTrackingKey = trackedBeforeExit.trackingKey;
      if (trackedAfterExit?.trackingKey !== endedTrackingKey
        && !(endedSessionId && trackedAfterExit?.happySessionId === endedSessionId)) {
        const endedTarget = connectedServiceRuntimeRegistry.getSessionTarget(pid, endedSessionId, endedTrackingKey);
        if (endedTarget && (endedTarget.sessionId
          ? endedTarget.sessionId === endedSessionId
          : endedTarget.spawnTrackingKey === endedTrackingKey)) {
          connectedServiceRuntimeRegistry.unregisterTarget(endedTarget);
        }
      }
      await releaseExecutionRunAuthorityForRunnerExit({
        runnerPid: trackedBeforeExit.sessionRunnerPid ?? pid,
        runnerIdentity: trackedBeforeExit,
      });
      await runnerExecutionRunSnapshots.releaseForRunnerExit(trackedBeforeExit);
      if (trackedAfterExit !== null) {
        logger.debug(
          '[DAEMON RUN] PID ownership changed while observing child exit; preserving replacement runtime custody',
          {
            pid,
            exitedSessionId: trackedBeforeExit.happySessionId,
            replacementSessionId: trackedAfterExit.happySessionId,
          },
        );
        continue;
      }
      if (
        trackedBeforeExit.agentRuntimeDaemonServiceAuthorityFilePath &&
        trackedBeforeExit.agentRuntimeDaemonServiceCapabilityHash
      ) {
        await removeAgentRuntimeDaemonServiceAuthorityIfOwned({
          happyHomeDir: configuration.happyHomeDir,
          publicReleaseRing: configuration.publicReleaseRing,
          path: trackedBeforeExit.agentRuntimeDaemonServiceAuthorityFilePath,
          capabilityDigest:
            trackedBeforeExit.agentRuntimeDaemonServiceCapabilityHash,
        }).catch((error) => {
          logger.debug(
            '[DAEMON RUN] Runner Agent authority owner cleanup failed (non-fatal)',
            error,
          );
          return false;
        });
      }
      delete trackedBeforeExit.agentRuntimeDaemonServiceCapabilityHash;
      delete trackedBeforeExit.agentRuntimeDaemonServiceNativeRealtimeAdmission;
      const restartWasRequested =
        connectedServiceRestartWasRequested ||
        runnerRespawnScheduledSessions.has(trackedBeforeExit.trackingKey);
      if (trackedSessionsForProcess(params.trackedSessionsByKey, pid).length === 0) {
        connectedServiceRuntimeRegistry.unregisterPid(pid);
      }
      // A wrapper→runner promotion keeps the Session (and its key) in custody.
      if (connectedServiceRestartWasRequested && !isCurrentTrackedSession(params.trackedSessionsByKey, trackedBeforeExit)) {
        params.connectedServicesRestartRequestedSessions.delete(trackedBeforeExit.trackingKey);
      }
      if (trackedBeforeExit?.happySessionId) {
        const stillLive = Array.from(params.trackedSessionsByKey.values()).some(
          (child) => child.happySessionId === trackedBeforeExit.happySessionId,
        );
        if (!stillLive) {
          await connectedServiceTurnDeferralQueue.cancelSession(
            trackedBeforeExit.happySessionId,
            restartWasRequested ? 'session_restarting' : 'session_terminated',
          );
        }
        if (!stillLive && !restartWasRequested) {
          await devicesRole()?.computerRoutes()?.closeSession(trackedBeforeExit.happySessionId);
          const retainedTerminalCandidate =
            disconnectedTerminalHostCandidates.find(
              (candidate) => candidate.sessionId === trackedBeforeExit.happySessionId,
            );
          const retainedTerminal = retainedTerminalCandidate
            ? await superviseDisconnectedTerminalHost(retainedTerminalCandidate)
            : null;
          // The existing exact-host supervision owns absence. A surviving
          // provider still uses these Session-scoped ports/secrets; unknown
          // evidence stays fenced rather than becoming artifact absence.
          if (retainedTerminal?.state === 'unknown') {
            logger.warn(
              '[DAEMON RUN] Session hook cleanup deferred while terminal-host retirement is unproven',
              {
                sessionId: trackedBeforeExit.happySessionId,
                reason: retainedTerminal.reason,
              },
            );
          }
          if (
            (!retainedTerminal || retainedTerminal.state === 'stopped') &&
            !Array.from(params.trackedSessionsByKey.values()).some(
              (child) =>
                child.happySessionId === trackedBeforeExit.happySessionId,
            )
          ) {
            await disposeSessionHookArtifactsForSession({
              happyHomeDir: configuration.happyHomeDir,
              sessionId: trackedBeforeExit.happySessionId,
            }).catch(() => {
              logger.warn('[DAEMON RUN] Session hook artifact cleanup failed', {
                sessionId: trackedBeforeExit.happySessionId,
                reason: 'artifact_cleanup_failed',
              });
            });
          }
          await disposeTerminalAttachmentInfoForSession({
            happyHomeDir: configuration.happyHomeDir,
            sessionId: trackedBeforeExit.happySessionId,
          }).catch((error) => {
            logger.debug(
              '[DAEMON RUN] Terminal attachment cleanup failed (non-fatal)',
              error,
            );
          });
          // Deleting the Session purges its Browser. This daemon may never hear that another person
          // deleted theirs, so theirs is purged when its process ends.
          const browser = devicesRole()?.browser;
          void (belongsToAnotherAccount ? browser?.purgeForSessionDeleted : browser?.releaseForEndedRunner)?.(
            trackedBeforeExit.happySessionId,
          ).catch((error) => {
            logger.debug(
              '[DAEMON RUN] Browser release after an ended Session process failed (non-fatal)',
              error,
            );
          });
          // While this runner lived, a waiting message's start was answered "already running", and nobody asks again.
          if (sessionRunnerRespawnManager.prepareAutomaticResumeAdmission(trackedBeforeExit.happySessionId)()) {
            // The message this runner was started for and never took would only end the next one the same way.
            // While the daemon goes down, the runner may end for that alone; the next daemon asks again.
            const { happySessionId: ended, spawnOptions } = trackedBeforeExit;
            const reopened = spawnOptions?.scopedSessionReopen;
            const reopenedFor = reopened && { requestId: reopened.waitingMessageId, requestedAt: reopened.requestedAt };
            const ownRequest = reopenedFor ?? spawnOptions?.executionAuthorization;
            void (async () => {
              if (!ownRequest) logger.infoFile('[DAEMON RUN] The ended runner was started for no message', { sessionId: ended });
              else if (!isRuntimePublicationQuiescing()) await reportGivenUpStart(ended, trackedBeforeExit, ownRequest);
              await params.recoverWaitingSessionStart?.(ended, reopenedFor);
            })().catch(error => logger.warn(
              '[DAEMON RUN] Messages waiting for a start could not be checked after a runner ended', {
                sessionId: trackedBeforeExit.happySessionId, error: serializeAxiosErrorForLog(error) }));
          }
        }
        void queueHostedWebStaticAssetSync('session_exit');
      }
    }
  };
  observeConnectedServiceRestartProcessMissing = (tracked) => {
    // A hosted Session's end is its own; the host process and its other Sessions live on.
    const exit = { reason: 'process-missing', code: null, signal: null,
      ...(tracked.hostedSession ? { trackingKey: tracked.trackingKey } : {}) };
    // This is an OS observation, not an End/Stop acknowledgement. The child-exit
    // owner retains the Promise and custody; shutdown drains it before teardown.
    void onChildExited(tracked.pid, exit).catch(error => {
      logger.warn(
        '[DAEMON RUN] Connected-service restart exit settlement remains pending',
        error,
      );
    });
  };
  const protectedOwnerPublications = new WeakMap<TrackedSession,
    Promise<Awaited<ReturnType<typeof persistProtectedRunnerOwnerMetadata>> | PluginError>>();
  const stopSession = async (
    sessionId: string,
    options?: StopSessionOptions,
    resumeAdmission?: ReturnType<SessionRunnerRespawnManager['prepareFreshExplicitResumeAdmission']>,
    recordExplicitIntent?: () => Promise<void | false>,
    stopCredentials = params.credentials,
  ): Promise<StopSessionResult> => {
    logger.infoFile('[DAEMON STOP] Received Stop', { event: 'session_stop_received', sessionId,
      ...sessionStopRequestDiagnostics(options) });
    const request = { reason: 'daemon_stop_session', requestedAtMs: Date.now() } as const;
    // Physical Stops coalesce; each external Stop must still retire launch admission.
    // Exact Action/handoff stops claim their process-specific intent before signalling.
    if (!options?.expectedTrackedRunner && !resumeAdmission && !recordExplicitIntent) {
      sessionRunnerRespawnManager.markStopRequested(sessionId, request);
    }
    if (options?.stopIntent === 'explicit_stop') {
      // This computer can't read the hold their person's Stop wrote, so it keeps a mark and a Resume from before it ends here.
      const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
      if (!tracked || startsOnlyByItsPerson(tracked)) await keepScopedSessionStoppedByPerson(sessionId).catch(error =>
        logger.warn('[DAEMON STOP] The Stop of a scoped Session was not recorded', { sessionId, error: serializeAxiosErrorForLog(error) }));
      if (startsOnlyByItsPerson(tracked)) await reportGivenUpStart(sessionId, tracked);
    }
    const result = await disconnectedTerminalHostResumeLifecycle.runStop(
      sessionId,
      async () => {
        if (await recordExplicitIntent?.() === false) return { stopResult: { status: 'not_found' as const } };
        if (!options?.expectedTrackedRunner && !resumeAdmission && recordExplicitIntent) {
          sessionRunnerRespawnManager.markStopRequested(sessionId, request);
        }
        const stopStartedAtMs = Date.now();
        if (!options?.expectedTrackedRunner && resumeAdmission) resumeAdmission.retireIncumbent(request);
        if (!options?.keepsAutomaticRecovery) {
          const automaticRecoveryOwners = [
            'inactive_usage_limit',
            'runtime_auth',
            'temporary_throttle',
          ] as const;
          const automaticRecoveryCancellations = await Promise.allSettled([
            params.cancelInactiveSessionUsageLimitRecoveryAfterExplicitStop?.({
              sessionId,
            }) ?? Promise.resolve(null),
            runtimeAuthRecoveryScheduler.cancel({ sessionId }),
            temporaryThrottleScheduler.cancel({ sessionId }),
          ].map((cancellation, index) => cancellation.finally(() => {
            logger.infoFile('[DAEMON STOP] Automatic recovery owner cancellation completed', {
              sessionId, owner: automaticRecoveryOwners[index], elapsedMs: Date.now() - stopStartedAtMs,
            });
          })));
          automaticRecoveryCancellations.forEach((result, index) => {
            if (result.status !== 'rejected') return;
            logger.warn(
              '[DAEMON RUN] Automatic recovery cancellation failed after explicit Stop',
              {
                sessionId,
                owner: automaticRecoveryOwners[index],
                error: serializeAxiosErrorForLog(result.reason),
              },
            );
          });
          temporaryThrottleResumeSnapshotsBySessionId.delete(sessionId);
          // Only the Session's own Account can open its wait, whoever's computer runs it.
          await withSessionAccountContext(sessionId, async (accountContext) => {
            const stage = (accountContext?.daemonSessionMutationCustody ?? params.daemonSessionMutationCustody).stage;
            if (!stage) return;
            await withSessionAccountHome(accountContext, () => cancelStoredSessionUsageLimitWait({
              credentials: accountContext?.bootstrap.credentials ?? stopCredentials,
              sessionId,
              mutationCustody: { stage },
              ...(!accountContext && options?.metadataContext?.resolveAuthorizationHeaders
                ? { resolveAuthorizationHeaders: options.metadataContext.resolveAuthorizationHeaders } : {}),
            }));
          }).catch((error) => {
            logger.warn(
              '[DAEMON RUN] Failed to publish explicit Stop recovery cancellation',
              {
                sessionId,
                error: serializeAxiosErrorForLog(error),
              },
            );
          });
        }
        physicallyRetiredTerminalAttachmentIdBySessionId.delete(sessionId);
        logger.infoFile('[DAEMON STOP] Recovery cancellation completed', {
          sessionId,
          elapsedMs: Date.now() - stopStartedAtMs,
        });
        // A Start acknowledgement does not await owner metadata. A Stop that
        // immediately follows it must not retire the attested writer first.
        const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
        if (tracked) await protectedOwnerPublications.get(tracked);
        const trackedStopResult = await stopSessionCore(sessionId, options?.expectedTrackedRunner ? {
          ...options,
          beforeSignalExactTrackedRunner: async (tracked) => {
            if (await options.beforeSignalExactTrackedRunner?.(tracked) === false) return false;
            sessionRunnerRespawnManager.markStopRequested(sessionId,
              { reason: 'daemon_stop_session', requestedAtMs: Date.now() });
            return true;
          },
        } : options);
        logger.infoFile('[DAEMON STOP] Physical stop owner completed', {
          sessionId,
          elapsedMs: Date.now() - stopStartedAtMs,
          status: trackedStopResult.status,
          ...(trackedStopResult.status === 'incomplete'
            ? { reason: trackedStopResult.reason }
            : {}),
        });
        const physicallyRetiredAttachmentId =
          physicallyRetiredTerminalAttachmentIdBySessionId.get(sessionId);
        physicallyRetiredTerminalAttachmentIdBySessionId.delete(sessionId);
        if (
          isTerminalHostPhysicallyRetiredStopResult(trackedStopResult) &&
          physicallyRetiredAttachmentId
        ) {
          return {
            stopResult: trackedStopResult,
            retireCandidate: {
              sessionId,
              attachmentId: physicallyRetiredAttachmentId,
            },
          };
        }
        if (
          trackedStopResult.status !== 'incomplete' ||
          trackedStopResult.reason !== 'tracked_runner_absent'
        ) {
          return { stopResult: trackedStopResult };
        }
        const normalizedSessionId = sessionId.trim();
        const candidate = disconnectedTerminalHostCandidates.find(
          (value) => value.sessionId === normalizedSessionId,
        );
        if (!candidate) return { stopResult: trackedStopResult };
        const runnerProbe = await probeSessionRunnerServiceability({
          sessionId: normalizedSessionId,
          trackedSessions: params.trackedSessionsByKey.values(),
          probeCapability: async () =>
            await probeAlreadyRunningExistingSessionServiceability({
              sessionId: normalizedSessionId,
              credentials: stopCredentials,
              abortSignal: shutdownCancellationDomains.daemonWorkSignal,
              isShuttingDown: isRuntimePublicationQuiescing,
            }),
        });
        if (runnerProbe.state !== 'runner_absent')
          return { stopResult: trackedStopResult };

        const candidateTrackedSessionsByKey = new Map<SessionTrackingKey, TrackedSession>([
          [
            candidate.trackingKey,
            {
              trackingKey: candidate.trackingKey,
              startedBy: 'daemon',
              happySessionId: normalizedSessionId,
              pid: candidate.pid,
            },
          ],
        ]);
        const stopDisconnectedHost = createStopSession({
          trackedSessionsByKey: candidateTrackedSessionsByKey,
          expectedTerminalAttachmentId: candidate.attachmentId,
          terminalHostAdapters:
            (await params.loadTerminalHostAdapters?.()) ?? {},
          provenTerminalHostKindsByPid: new Map([
            [candidate.pid, candidate.handle.kind],
          ]),
          ...(candidate.terminalMode
            ? {
                provenTerminalModesByPid: new Map([
                  [candidate.pid, candidate.terminalMode],
                ]),
              }
            : {}),
          requireTerminalTopologyProof: true,
          areTrackedRunnersExited: async ({ runners }) =>
            await waitForTrackedRunnerProcessesExit({
              runners,
              timeoutMs: 0,
              pollIntervalMs: 0,
            }),
          waitForTrackedRunnersExit: async ({ runners }) =>
            await waitForTrackedRunnerProcessesExit({
              runners,
              timeoutMs: configuration.daemonStopSessionWaitForExitMs,
              pollIntervalMs:
                configuration.daemonStopSessionWaitForExitPollIntervalMs,
            }),
          retireExactTerminalControlServiceability: async ({
            sessionId,
            attachmentInfo,
            terminalMode,
          }) => {
            return await retireTerminalControlServiceabilityForCurrentAccount({
              sessionId,
              attachmentId: attachmentInfo.attachmentId,
              terminalMode,
            });
          },
        });
        const candidateStopResult =
          await stopDisconnectedHost(normalizedSessionId, options);
        return isTerminalHostPhysicallyRetiredStopResult(candidateStopResult)
          ? {
              stopResult: candidateStopResult,
              retireCandidate: {
                sessionId: normalizedSessionId,
                attachmentId: candidate.attachmentId,
              },
            }
          : { stopResult: candidateStopResult };
      },
    );
    if (result.status === 'stopped' || result.status === 'not_found') {
      params.getApiMachineForSessions()?.retireDaemonTerminalSessionMutationOutbox(sessionId.trim());
    }
    return result;
  };
  const stopSessionExplicit = async (sessionId: string, signal?: AbortSignal): Promise<StopSessionResult> => {
    try {
      return await withSessionStopMetadataContext(sessionId, async metadataContext => {
        const { credentials } = metadataContext;
        return await stopSession(sessionId, { metadataContext, transport: 'local_http' }, undefined, async () => {
          const stopRawSession = await fetchSessionByIdCompat({ reason: 'session-control', token: credentials.token, sessionId, signal });
          if (!stopRawSession || stopRawSession.id !== sessionId) {
            throw new Error('Explicit Stop intent could not be persisted for the exact Session');
          }
          const accountEncryptionCurrentness = await fetchAccountEncryptionCurrentness({ credentials: credentials, token: credentials.token, signal });
          const owner = resolveSessionOwningMachineId({ credentials, rawSession: stopRawSession,
            accountEncryptionMode: accountEncryptionCurrentness.mode });
          if (!owner.ok || owner.machineId !== params.machineId) {
            throw new Error('Explicit Stop target is not owned by this Machine');
          }
          await recordSessionStopIntent({ credentials, sessionId, rawSession: stopRawSession, stopIntent: 'explicit_stop',
            accountEncryptionCurrentness,
            ...(metadataContext.currentness ? { currentness: metadataContext.currentness } : {}),
          });
        }, credentials);
      }, undefined, signal);
    } catch (error) {
      logger.warn('[DAEMON STOP] Explicit Stop could not settle', { sessionId, error: serializeAxiosErrorForLog(error) });
      return { status: 'incomplete', reason: 'explicit_stop_failed' };
    }
  };
  const isSessionAlreadyRunning = async (sessionId: string): Promise<boolean> =>
    await isSessionRunnerActive(sessionId);
  const controlToken = randomBytes(32).toString('base64url');
  const recordConnectedServiceContinuationProviderActivity =
    createConnectedServiceProviderActivityProofRecorder({
      // `runtimeAuthRecoveryScheduler` is constructed later in this function; the
      // recorder only runs on turn-lifecycle events after startup completes.
      runtimeAuthRecovery: {
        markProviderOutcomeProofByIdentity: async (input) => {
          await runtimeAuthRecoveryScheduler.markProviderOutcomeProofByIdentity(
            input,
          );
        },
        markSignInRecoveredByAnswer: async (input) =>
          await runtimeAuthRecoveryScheduler.markSignInRecoveredByAnswer(input),
      },
      logDebug: (message, error) => logger.debug(message, error),
    });
  const runtimeAuthRecoveryJitterMaxMs = resolvePositiveIntEnv(
    params.processEnv
      .HAPPIER_CONNECTED_SERVICES_RUNTIME_AUTH_RECOVERY_JITTER_MS,
    250,
    { min: 1, max: 60_000 },
  );
  const settleLostSessionRuntimeAuthUsageLimitWait = async (sessionId: string): Promise<void> =>
    await withSessionAccountContext(sessionId, async (accountContext) =>
      await withSessionAccountHome(accountContext, async () => {
        const stage = (accountContext?.daemonSessionMutationCustody ?? params.daemonSessionMutationCustody).stage;
        if (!stage) throw new Error('lost_runtime_auth_wait_custody_unavailable');
        await settleLostRuntimeAuthUsageLimitWait({ sessionId,
          credentials: accountContext?.bootstrap.credentials ?? params.credentials,
          mutationCustody: { stage }, recordedRecoveries: runtimeAuthRecoveryScheduler,
          machine: { id: params.machineId, host: params.currentMachineHost ?? null, homeDir: params.currentMachineHomeDir ?? null } });
      }));
  const recordRuntimeAuthRecoveryDiagnostic = (
    diagnostic: RuntimeAuthRecoveryDiagnostic,
  ): void => {
    logger.debug(
      '[DAEMON RUN] Connected-service runtime-auth recovery diagnostic',
      diagnostic,
    );
    if (diagnostic.transcriptEvent) {
      runtimeAuthRecoveryScheduler.schedulePendingVisibleEventDrain({
        deliver: deliverRuntimeAuthRecoveryVisibleEvent,
        sessionId: diagnostic.sessionId,
        onError: (error) => {
          logger.debug(
            '[DAEMON RUN] Failed to commit connected-service runtime-auth recovery session event (non-fatal)',
            {
              sessionId: diagnostic.sessionId,
              serviceId: diagnostic.serviceId,
              error: serializeAxiosErrorForLog(error),
            },
          );
        },
      });
    }
    // A superseded recovery leaves no record behind, so nothing else would end the wait it showed.
    if (diagnostic.event === 'runtime_auth_recovery_superseded') {
      void settleLostSessionRuntimeAuthUsageLimitWait(diagnostic.sessionId).catch((error) => {
        logger.warn('[DAEMON RUN] Superseded recovery could not end its Session wait; the next connection retries it', {
          sessionId: diagnostic.sessionId, error: serializeAxiosErrorForLog(error) });
      });
    }
    if (
      diagnostic.event === 'runtime_auth_recovery_dead_letter' ||
      diagnostic.event === 'runtime_auth_recovery_terminal'
    ) {
      logger.warn(
        '[DAEMON RUN] Connected-service runtime-auth recovery stopped',
        diagnostic,
      );
    }
  };
  const resolveCurrentRuntimeAuthFailureSourceForSession: NonNullable<
    Parameters<
      typeof authorizeConnectedServiceRuntimeAuthFailureSource
    >[0]['resolveCurrentRuntimeAuthFailureSource']
  > = async ({
    sessionId: liveSessionId,
    tracked,
    classification: liveClassification,
  }) => {
    // The Agent's process never held a pool account that pays for its model.
    if (readModelSourceRefusal(liveSessionId, liveClassification.serviceId)) return null;
    return await withSessionAccountContext(liveSessionId, async (accountContext) =>
      await withSessionAccountHome(accountContext, async () => {
        const agentId = resolveTrackedSessionCatalogAgentId(tracked);
        return await resolveCurrentRuntimeAuthFailureSource({
          classification: liveClassification,
          readRuntimeIdentity: async (request) => {
            const transport = createSessionConnectedServiceAuthTransport({
              credentials:
                accountContext?.bootstrap.credentials ?? params.credentials,
              sessionId: liveSessionId,
            });
            const result = await transport.readConnectedServiceRuntimeIdentity({
              serviceId: request.serviceId,
              reason: 'usage_limit',
              requireExactProof: true,
              expected: {
                groupId: request.groupId,
                profileId: request.profileId,
                generation: request.generation,
                ...(request.credentialRevision
                  ? { credentialRevision: request.credentialRevision }
                  : {}),
              },
            });
            if (!result?.ok) {
              return {
                status: 'unavailable',
                reason: `connected-service runtime identity transport unavailable (${result?.code ?? result?.error ?? 'unknown'})`,
              };
            }
            if (!result.value.ok) {
              return {
                status: 'unavailable',
                reason: `connected-service runtime identity probe unavailable (${result.value.errorCode ?? 'unknown'})`,
              };
            }
            if (result.value.serviceId !== request.serviceId) return null;
            return {
              serviceId: request.serviceId,
              proofStrength: result.value.identity.proofStrength,
              providerAccountId: normalizeOptionalString(
                result.value.identity.providerAccountId,
              ),
              profileId: normalizeOptionalString(result.value.runtime?.profileId),
              groupId: normalizeOptionalString(result.value.runtime?.groupId),
              generation: normalizeNullableGeneration(
                result.value.runtime?.generation,
              ),
              credentialRevision: normalizeOptionalString(
                result.value.runtime?.credentialRevision,
              ),
            };
          },
          resolveCurrentCredential: async (serviceId, profileId) => {
            // Released V2/V3 sealed-credential reads remain scalar-keyed on the server
            // wire; first-party services translate at this named ingress. External
            // qualified services have no scalar credential identity here and report
            // typed unavailability instead of a guessed lookup.
            const credentialIngressServiceId =
              resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
                serviceId,
              );
            if (!credentialIngressServiceId) return null;
            const resolutions =
              await resolveConnectedServiceCredentialResolutions({
                credentials:
                  accountContext?.bootstrap.credentials ?? params.credentials,
                api: accountContext?.api ?? params.api,
                bindings: [{ serviceId: credentialIngressServiceId, profileId }],
              });
            const resolution =
              resolutions?.get(credentialIngressServiceId) ?? null;
            return resolution?.revisionSemantics === 'revisioned'
              ? resolution
              : null;
          },
          resolveLegacySourceRevision: agentId
            ? (compatibilityInput) =>
                resolveLegacyConnectedServiceRuntimeAuthFailureSourceRevisionThroughCatalog(
                  agentId,
                  compatibilityInput,
                )
            : null,
        });
      }),
    );
  };
  const resolveConnectedAccountUsageIdentity = async (serviceId: string) => {
    const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(serviceId);
    if (!service) return null;
    const lease = await acquireDaemonPluginRuntimeRegistryLease();
    try {
      return lease.registry.contributes.connectedAccountDescriptorsById
        .get(buildQualifiedPluginContributionKey(service))?.definition.usageIdentity ?? null;
    } finally { await lease.release(); }
  };
  const resolveProviderQualifiedRuntimeAuthFailureSourceForSession: NonNullable<
    Parameters<
      typeof authorizeConnectedServiceRuntimeAuthFailureSource
    >[0]['resolveProviderQualifiedRuntimeAuthFailureSource']
  > = async ({ sessionId, classification }) => {
    return await withSessionAccountContext(sessionId, async (accountContext) =>
      await withSessionAccountHome(accountContext, async () => {
        const groupId =
          typeof classification.groupId === 'string'
            ? classification.groupId.trim()
            : '';
        if (!groupId || typeof classification.serviceId !== 'string')
          return classification;
        // The V4 group owner accepts canonical qualified service refs directly.
        if (
          !(await readQualifiedConnectedServiceAuthGroup({
            sessionId,
            serviceId: classification.serviceId,
            groupId,
          }))
        ) {
          return classification;
        }
        return await resolveRuntimeAuthFailureSourceProfile({
          classification,
          requiresProviderOrganizationId: (await resolveConnectedAccountUsageIdentity(classification.serviceId))?.requiredContext === 'organization',
          getGroupMembers: async () =>
            (
              await readQualifiedConnectedServiceAuthGroup({
                sessionId,
                serviceId: classification.serviceId,
                groupId,
              })
            )?.members.filter(isOwnedQualifiedConnectedAccountGroupMemberV4).map((member) => ({
              profileId: member.connectedAccountId,
            })) ?? null,
          resolveProviderAccountIdentity: async (profileId) => {
            const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(classification.serviceId);
            if (!service) return null;
            const material = await readQualifiedConnectedAccountCredentialMaterial({
              credentials: accountContext?.bootstrap.credentials ?? params.credentials,
              account: { service, accountId: profileId },
              requestPurpose: 'connected-accounts:auth-group',
              getAccountEncryptionMode: (signal) => resolveConnectedServiceAccountMode(accountContext?.api ?? params.api, { signal }),
            });
            return material ? readQualifiedConnectedAccountCredentialIdentity(material) : null;
          },
        });
      }),
    );
  };
  const resolveRegisteredRuntimeAuthFailureSourceForSession: NonNullable<
    Parameters<
      typeof authorizeConnectedServiceRuntimeAuthFailureSource
    >[0]['resolveRegisteredRuntimeAuthFailureSource']
  > = async ({
    sessionId: liveSessionId,
    tracked,
    classification: liveClassification,
  }) => {
    // The runtime registry binds sessions by canonical qualified service key.
    const serviceId = liveClassification.serviceId;
    if (typeof serviceId !== 'string' || !serviceId) return null;
    const refused = readModelSourceRefusal(liveSessionId, serviceId)?.classification;
    if (refused?.profileId) {
      return { serviceId: refused.serviceId, groupId: refused.groupId, profileId: refused.profileId,
        generation: refused.groupGeneration ?? null, credentialRevision: refused.expectedCredentialRevision ?? null };
    }
    const target =
      connectedServiceRuntimeRegistry.getBySessionId(liveSessionId);
    if (
      !target ||
      target.pid !== tracked.pid ||
      target.sessionId !== liveSessionId
    )
      return null;
    return readConnectedServiceRuntimeAuthFailureSourceBinding(target, serviceId);
  };
  const resolvePinnedTeamPoolSourceMetadata = async (
    accountContext: RequesterSessionRuntimeContext | null,
    sessionId: string,
    signal?: AbortSignal,
  ) => {
    if (!accountContext) return { metadata: null, archivedAt: undefined };
    const credentials = accountContext.bootstrap.credentials;
    return await resolvePersistedConnectedServiceSwitchSessionState({ token: credentials.token, credentials, sessionId, signal });
  };

  const runConnectedServiceRuntimeAuthFailureRecovery = async (
    input: Readonly<{
      sessionId: string;
      switchesThisTurn?: number;
      interruptedOriginId?: string;
      resumePromptMode?: SessionContinuationResumePromptModeV1;
      // Scheduler replays (`scheduler_retry`) of persisted intents may be superseded when the
      // failing profile is no longer the session's spawned active profile; in-band reports
      // (default `daemon_report`) are fresh evidence and always run the pipeline.
      recoveryInvocationSource?: 'daemon_report' | 'scheduler_retry';
      signal?: AbortSignal;
      classification: ConnectedServiceRuntimeFailureClassification;
      sourceAuthorization?: RuntimeAuthFailureSourceAuthorization;
      requestedSwitch?: true;
    }>,
  ): Promise<unknown> => {
    const admittedSource = input.sourceAuthorization?.status === 'authorized' ? input.sourceAuthorization : null;
    const modelSourceRefusal = readModelSourceRefusal(input.sessionId, input.classification.serviceId);
    // A pool that doesn't move by itself also ends here; its owner's own request still looks for a usable account.
    if (modelSourceRefusal?.usedUp && !input.requestedSwitch) return { status: 'pool_used_up' as const, resetsAtMs: modelSourceRefusal.resetsAtMs };
    return await withSessionAccountContext(input.sessionId, async (accountContext) => {
      const sessionCredentials =
        accountContext?.bootstrap.credentials ?? params.credentials;
      return await withSessionAccountHome(accountContext, async () => {
        const runtimeFailureAtMs = Date.now();
        const interruptedOriginId = resolveConnectedServiceContinuationOriginId({
          source:
            input.recoveryInvocationSource === 'scheduler_retry'
              ? 'scheduler_retry'
              : 'daemon_report',
          activeTurnId: Array.from(params.trackedSessionsByKey.values()).find(
            (tracked) => tracked.happySessionId === input.sessionId,
          )?.activeTurnId,
          reportId: input.interruptedOriginId,
        });
        const trackedRecoverySession =
          admittedSource?.tracked ??
          findTrackedSessionByHappySessionId(
            params.trackedSessionsByKey.values(),
            input.sessionId,
          );
        const inactiveRecoverySession = trackedRecoverySession
          ? null
          : (admittedSource?.inactive ??
            (await resolveInactiveConnectedServiceSessionContext({
              token: sessionCredentials.token,
              credentials: sessionCredentials,
              sessionId: input.sessionId,
              currentMachineId: params.machineId,
            })));
        const runtimeAuthV4Support =
          params.resolveQualifiedConnectedAccountV4Support?.() ?? 'absent';
        // The classification carries the canonical qualified service key (sanitize is the
        // sole ingress and normalizes released bundled scalar ids). The reverse scalar
        // mapping stays only for the bounded V2/V3 compatibility seams below.
        const runtimeAuthServiceKey =
          typeof input.classification.serviceId === 'string'
            ? readBuiltInLegacyConnectedAccountServiceKeyIngress(
                input.classification.serviceId,
              )
            : null;
        const legacyRuntimeAuthService =
          resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
            input.classification.serviceId,
          );
        const qualifiedRuntimeAuthService = runtimeAuthServiceKey
          ? resolveQualifiedConnectedAccountServiceForIngressServiceId(
              runtimeAuthServiceKey,
            )
          : null;
        const buildRuntimeAuthApplication = (
          options: Readonly<{
            commitAccountSwitchEvents: boolean;
            dryRun?: boolean;
          }>,
        ) =>
          buildConnectedServiceAuthApplicationSession({
            sessionId: input.sessionId,
            restartReason: input.classification.kind,
            commitAccountSwitchEvents: options.commitAccountSwitchEvents,
            ...(options.dryRun ? { dryRun: true } : {}),
          });
        const qualifiedCoordinator =
          runtimeAuthV4Support === 'advertised' &&
          runtimeAuthServiceKey &&
          qualifiedRuntimeAuthService
            ? await createSessionQualifiedAuthGroupSwitchCoordinator({
                sessionId: input.sessionId,
                accountContext,
                serviceId: runtimeAuthServiceKey,
                reason: input.classification.kind,
                applyGeneration: async (generation) =>
                  await buildRuntimeAuthApplication({
                    commitAccountSwitchEvents: true,
                  })({
                    ...generation,
                    serviceId: runtimeAuthServiceKey,
                  }),
              })
            : null;
        const qualifiedRuntimeAuthSwitchCoordinator: NonNullable<
          Parameters<
            typeof handleConnectedServiceRuntimeAuthFailureForSession
          >[0]['switchCoordinator']
        > | null =
          qualifiedCoordinator &&
          qualifiedRuntimeAuthService &&
          runtimeAuthServiceKey
            ? {
                confirmMemberQuotaExhausted: async (request) => {
                  if (request.serviceId !== runtimeAuthServiceKey) return 'unavailable';
                  await assertSessionAccountCurrent(input.sessionId, accountContext);
                  return await qualifiedCoordinator.confirmMemberQuotaExhausted({
                    ...request,
                    serviceId: qualifiedRuntimeAuthService,
                  });
                },
                observeCurrentGenerationForRecovery: async (observation) => {
                  if (observation.serviceId !== runtimeAuthServiceKey) throw new Error('qualified_connected_account_runtime_auth_service_mismatch');
                  await assertSessionAccountCurrent(input.sessionId, accountContext);
                  return await qualifiedCoordinator.observeCurrentGenerationForRecovery({ ...observation, serviceId: qualifiedRuntimeAuthService });
                },
                switchAfterClassifiedFailure: async (switchInput) => {
                  if (switchInput.serviceId !== runtimeAuthServiceKey)
                    throw new Error(
                      'qualified_connected_account_runtime_auth_service_mismatch',
                    );
                  await assertSessionAccountCurrent(
                    input.sessionId,
                    accountContext,
                  );
                  return await qualifiedCoordinator.switchAfterClassifiedFailure({
                    ...switchInput,
                    serviceId: qualifiedRuntimeAuthService,
                  });
                },
              }
            : null;
        const switchCoordinator = qualifiedRuntimeAuthSwitchCoordinator;
        if (!runtimeAuthServiceKey) {
          // Sanitize owns classification ingress; an unparseable key here means a caller
          // bypassed it. Fail the recovery visibly instead of guessing an identity.
          return {
            status: 'recovery_handler_failed' as const,
            reason: 'runtime_auth_service_key_unparseable',
          };
        }
        const readRuntimeAuthContinuationPolicy = (explicit?: unknown) => resolveContinuationResumePromptMode({
          serviceId: runtimeAuthServiceKey,
          groupId: input.classification.groupId,
          explicit,
          readAccountSettings: accountContext
            ? () => accountContext.readAccountSettingsSnapshot().settings : undefined,
          loadGroupPolicy: input.classification.groupId ? async () => (await readQualifiedConnectedServiceAuthGroup({
            serviceId: runtimeAuthServiceKey, groupId: input.classification.groupId!, sessionId: input.sessionId,
          }))?.policy ?? null : undefined,
        });
        const interruptedContinuation = interruptedOriginId
          ? {
              interruptedOriginId,
              resumePromptMode: await readRuntimeAuthContinuationPolicy(input.resumePromptMode),
              customResumePrompt: readContinuationCustomResumePrompt(
                accountContext
                  ? accountContext.readAccountSettingsSnapshot().settings
                  : (getActiveAccountSettingsSnapshot()?.settings ?? null),
              ),
              recoveryKind: input.classification.kind,
            }
          : null;
        const continuationRecovery = runtimeAuthRecoveryScheduler.readForSession(input.sessionId)
          .find(intent => (intent.attemptId ?? buildRuntimeAuthRecoveryKey(intent)) === interruptedOriginId);
        const sendContinuation =
          createConnectedServiceContinuationHandler({
            credentials: sessionCredentials,
            isCurrent: async () => {
              await assertSessionAccountCurrent(input.sessionId, accountContext);
              return true;
            },
            interruptedOriginId,
            resumePromptMode: interruptedContinuation?.resumePromptMode ?? 'off',
            resolveResumePromptMode: () => readRuntimeAuthContinuationPolicy(),
            customResumePrompt:
              interruptedContinuation?.customResumePrompt ?? null,
            pendingQueueDeliveryTiming: (accountContext?.readAccountSettingsSnapshot() ?? getActiveAccountSettingsSnapshot())
              ?.settings.sessionPendingQueueDeliveryTiming,
            recoveryKind: input.classification.kind,
            ...(input.recoveryInvocationSource === 'scheduler_retry' || continuationRecovery ? { runtimeAuthRecovery: {
              armedAtMs: continuationRecovery?.armedAtMs ?? Number.NaN,
              isCurrent: () => runtimeAuthRecoveryScheduler.readForSession(input.sessionId).some(intent =>
                (intent.attemptId ?? buildRuntimeAuthRecoveryKey(intent)) === interruptedOriginId
                && (intent.status === 'waiting' || intent.status === 'checking' || intent.status === 'resumed_awaiting_proof')),
              readActiveTurnId: () => findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), input.sessionId)?.activeTurnId ?? null,
            } } : {}),
            resolveInterruption: ({ sessionId, action, switchReason }) =>
              resolveConnectedServiceContinuationInterruptionForSwitch({
                sessionId,
                interruptedSessionId: input.sessionId,
                action,
                switchReason,
                failureDriven: true,
                turnDeferralQueue: connectedServiceTurnDeferralQueue,
              }),
          });
        const continueAfterRuntimeAuthSwitch: typeof sendContinuation = async continuation => {
          if (!modelSourceRefusal) return await sendContinuation(continuation);
          // The next turn repeats the same message. It can start before this send returns.
          const { turnId } = modelSourceRefusal;
          modelSourceRefusal.turnId = null;
          let sent = false;
          try {
            const result = await sendContinuation(continuation);
            sent = result?.status === 'enqueued';
            return result;
          } finally {
            if (!sent) modelSourceRefusal.turnId ??= turnId;
          }
        };
        let supersedingSourceConverged = false;
        const scopedTemporaryThrottleRecovery = {
          ...temporaryThrottleRecovery,
          enable: async (
            temporaryThrottleInput: Parameters<
              typeof temporaryThrottleRecovery.enable
            >[0],
          ) =>
            await temporaryThrottleRecovery.enable({
              ...temporaryThrottleInput,
              continuation: interruptedContinuation,
            }),
        };
        const result = await handleConnectedServiceRuntimeAuthFailureForSession({
          getChildren: () => Array.from(params.trackedSessionsByKey.values()),
          resolveInactiveSession: async ({ sessionId }) => {
            if (sessionId === input.sessionId && inactiveRecoverySession) {
              return inactiveRecoverySession;
            }
            return await resolveInactiveConnectedServiceSessionContext({
              token: sessionCredentials.token,
              credentials: sessionCredentials,
              sessionId,
              currentMachineId: params.machineId,
            });
          },
          resolveRegisteredRuntimeAuthFailureSource:
            resolveRegisteredRuntimeAuthFailureSourceForSession,
          resolveCurrentRuntimeAuthFailureSource:
            resolveCurrentRuntimeAuthFailureSourceForSession,
          resolveProviderQualifiedRuntimeAuthFailureSource:
            resolveProviderQualifiedRuntimeAuthFailureSourceForSession,
          resolvePinnedTeamPoolSourceMetadata: sessionId => resolvePinnedTeamPoolSourceMetadata(accountContext, sessionId, input.signal),
          readPinnedTeamPoolGroup: async ({ serviceId, groupId }) => {
            if (!accountContext || runtimeAuthV4Support !== 'advertised') return null;
            const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(serviceId);
            return service ? await accountContext.qualifiedConnectedAccountApi.readGroup({
              service, groupId, ...(input.signal ? { signal: input.signal } : {}),
            }) : null;
          },
          switchCoordinator,
          switchCore: connectedServiceSessionAuthSwitchCore,
          temporaryThrottleRecovery: scopedTemporaryThrottleRecovery,
          emitSessionEvent: async (sessionId, event) => {
            await commitConnectedServiceAccountSwitchSessionEventWithNotification(
              {
                sessionId,
                event,
                logContext: 'runtime-auth',
              },
            );
          },
          sessionId: input.sessionId,
          ...(input.recoveryInvocationSource
            ? { recoveryInvocationSource: input.recoveryInvocationSource }
            : {}),
          classification: input.classification,
          ...(input.requestedSwitch ? { requestedSwitch: true as const } : {}),
          ...(input.sourceAuthorization
            ? { sourceAuthorization: input.sourceAuthorization }
            : {}),
          recoverAfterPoolExhaustion: async (exhaustion) => {
            if (!interruptedOriginId || !accountContext) return null;
            const credentials = accountContext.bootstrap.credentials;
            const shutdownSignal = shutdownCancellationDomains.daemonWorkSignal;
            const signal = input.signal ? AbortSignal.any([input.signal, shutdownSignal]) : shutdownSignal;
            // The pin is a fact of the committed Session view. A runner's initial
            // webhook can precede birth metadata, including a newly admitted pin.
            const pinnedTeamPool = exhaustion.sourceAuthorization.pinnedTeamPool;
            const source = pinnedTeamPool
              ? { metadata: pinnedTeamPool.sourceMetadata, archivedAt: pinnedTeamPool.archivedAt }
              : await resolvePersistedConnectedServiceSwitchSessionState({
                token: credentials.token, credentials, sessionId: input.sessionId, signal,
              });
            if (!source.metadata?.multiProviderPoolPinV1) return null;
            const { recoverMultiProviderPoolForSession } = await import('../connectedServices/runtimeAuth/recoverMultiProviderPoolForSession');
            const result = await recoverMultiProviderPoolForSession({
              sessionId: input.sessionId,
              attemptId: interruptedOriginId,
              sourceMetadata: source.metadata,
              archivedAt: source.archivedAt,
              signal,
              exhaustion,
              resolveRequesterTransition: async (sourceAuthorization) => {
                signal.throwIfAborted();
                const tracked = sourceAuthorization.tracked;
                const attribution = tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1;
                if (attribution && (attribution.accountId !== accountContext.bootstrap.attribution.accountId
                  || attribution.serverId !== accountContext.bootstrap.attribution.serverId)) return null;
                return {
                  credentials,
                  executionAuthority: 'account_automation',
                  signal,
                  operationContext: accountContext.bootstrap.savedSecretOperationContext,
                  connectedServiceAdmission: await resolveConnectedServiceAdmission(credentials, accountContext, {
                    sessionId: input.sessionId, signal,
                  }),
                  runtimeRecovery: {
                    resumeAfterTransition: true,
                    localOwningMachineStop: {
                      machineId: params.machineId,
                      // The physical owner records the exact runner's exit. A person Stop here
                      // would also cancel the recovery that is awaiting this lifecycle Stop.
                      stop: async (sessionId) => {
                        if (!tracked) return { status: 'not_found' };
                        await assertSessionAccountCurrent(sessionId, accountContext, accountContext.bootstrap.attribution, signal);
                        signal.throwIfAborted();
                        return await disconnectedTerminalHostResumeLifecycle.runStop(sessionId, async () => {
                          const stopResult = await stopSessionCore(sessionId, {
                            expectedTrackedRunner: { tracked, sessionRunnerPid: tracked.sessionRunnerPid,
                              processStartTimeMs: tracked.processStartTimeMs, processCommandHash: tracked.processCommandHash },
                            beforeSignalExactTrackedRunner: () => { signal.throwIfAborted(); },
                            metadataContext: { credentials },
                          });
                          const attachmentId = physicallyRetiredTerminalAttachmentIdBySessionId.get(sessionId);
                          physicallyRetiredTerminalAttachmentIdBySessionId.delete(sessionId);
                          return { stopResult, ...(attachmentId ? { retireCandidate: { sessionId, attachmentId } } : {}) };
                        });
                      },
                    },
                    spawnSession: (options, launchSignal) => spawnSessionForInternalResume({
                      ...options,
                      requesterSessionBootstrap: accountContext.bootstrap,
                      requesterSessionRuntimeContext: accountContext,
                      requesterWorkAttributionV1: accountContext.bootstrap.attribution,
                    }, undefined, launchSignal),
                  },
                };
              },
            });
            if (result?.status === 'multi_provider_pool_switched' && !signal.aborted) {
              await continueAfterRuntimeAuthSwitch({
                sessionId: input.sessionId, attemptId: interruptedOriginId,
                action: 'restart_requested', switchReason: 'automatic_runtime_failure',
              }).catch(() => logger.debug('[DAEMON RUN] Multi-provider transition continuation could not be queued'));
            }
            return result;
          },
          refreshConnectedServiceCredentialForRuntimeAuthFailure: async (
            refreshInput,
          ) => {
            const refreshCoordinator = accountContext
              ? (accountContext.connectedServiceRefreshCoordinator ?? null)
              : params.getConnectedServiceRefreshCoordinator();
            const legacyServiceId =
              resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
                refreshInput.serviceId,
              );
            if (!legacyServiceId) {
              throw new Error(
                'runtime_auth_credential_legacy_refresh_unavailable',
              );
            }
            if (!refreshCoordinator) {
              return {
                status: 'credential_missing' as const,
                credential: null,
                diagnostic: {
                  serviceId: legacyServiceId,
                  profileId: refreshInput.profileId,
                  reason: 'runtime_auth_failure' as const,
                  status: 'credential_missing' as const,
                  expiresAt: null,
                  expiryAgeMs: null,
                  refreshWindowMs: 0,
                },
              };
            }
            return await refreshCoordinator.refreshConnectedServiceCredentialForRuntimeAuthFailure(
              {
                ...refreshInput,
                serviceId: legacyServiceId,
              },
            );
          },
          continueAfterRuntimeAuthSwitch,
          settleSupersedingRuntimeGroupGeneration: async (settlementInput) => {
            const adopted = await settleSupersedingRuntimeAuthGenerationForSource({
              recovery: {
                status: 'switch_attempted',
                result: settlementInput.result,
              },
              serviceId: settlementInput.serviceId,
              groupId: settlementInput.groupId,
              sessionId: settlementInput.sessionId,
              fromProfileId: settlementInput.fromProfileId,
              consumeCommittedAuthGroupGeneration,
            });
            supersedingSourceConverged = true;
            return adopted;
          },
        });
        if (
          isSupersededRuntimeAuthFailure({
            result,
          })
        )
          return result;
        if (input.requestedSwitch && result.status === 'switch_attempted' && 'result' in result
          && (result.result.status === 'switched' || result.result.status === 'observed_generation')) {
          await endUsageLimitWaitOfReplacedAccount(input.sessionId);
        }
        if (modelSourceRefusal) {
          // The refused request already recorded the account and moved the pool for every Session on it.
          if (result.status !== 'switch_attempted' || !('result' in result)) return result;
          const moved = result.result;
          if ((moved.status === 'switched' || moved.status === 'observed_generation') && moved.activeProfileId && moved.credentialRevision) {
            modelSourceRefusal.continuedOn = { serviceId: modelSourceRefusal.classification.serviceId, profileId: moved.activeProfileId,
              groupId: modelSourceRefusal.classification.groupId, groupGeneration: moved.generation, credentialRevision: moved.credentialRevision };
          }
          return result;
        }
        if (
          input.recoveryInvocationSource !== 'scheduler_retry' &&
          input.classification.kind === 'usage_limit' &&
          input.classification.groupId &&
          input.classification.profileId
        ) {
          const serviceId = readBuiltInLegacyConnectedAccountServiceKeyIngress(
            input.classification.serviceId,
          );
          const quotaCoordinator = accountContext
            ? (accountContext.connectedServiceQuotasCoordinator ?? null)
            : params.getConnectedServiceQuotasCoordinator();
          if (serviceId && quotaCoordinator) {
            const committedGeneration =
              resolveCommittedGenerationFromRuntimeAuthRecovery({
                serviceId,
                groupId: input.classification.groupId,
                recovery: result,
              });
            try {
              await quotaCoordinator.recordRuntimeUsageLimitExhaustionAndFanout({
                sourceSessionId: input.sessionId,
                serviceId,
                groupId: input.classification.groupId,
                exhaustedProfileId: input.classification.profileId,
                sourceProviderAccountId:
                  input.classification.sourceProviderAccountId ?? null,
                sourceAccountLabel:
                  input.classification.sourceAccountLabel ?? null,
                sourceGroupGeneration:
                  input.classification.groupGeneration ?? null,
                resetAtMs: input.classification.resetsAtMs,
                ...(committedGeneration
                  ? {
                      committedGeneration:
                        committedGeneration.committedGeneration,
                      sourceRequiresConvergence:
                        committedGeneration.sourceRequiresConvergence &&
                        !supersedingSourceConverged,
                    }
                  : {}),
              });
            } catch (error) {
              logger.debug(
                '[DAEMON RUN] Failed to fan out connected-service runtime usage-limit exhaustion (non-fatal)',
                error,
              );
            }
          }
        }
        logger.debug(
          '[DAEMON RUN] Connected-service reactive runtime-auth switch attempt',
          buildConnectedServiceRuntimeAuthSwitchAttemptLogContext({
            sessionId: input.sessionId,
            classification: input.classification,
            result,
            routedThroughFsm: true,
            startedAtMs: runtimeFailureAtMs,
            finishedAtMs: Date.now(),
          }),
        );
        return result;
      });
    }, admittedSource?.tracked?.requesterWorkAttributionV1 ?? admittedSource?.tracked?.spawnOptions?.requesterWorkAttributionV1);
  };
  const deliverRuntimeAuthRecoveryVisibleEvent = async (
    delivery: RuntimeAuthRecoveryVisibleEventDelivery,
  ): Promise<void> => {
    await withSessionAccountContext(delivery.sessionId, async (accountContext) => {
      const usageLimitRecovery = buildRuntimeAuthUsageLimitRecoveryProjection(
        delivery.recoveryIntent,
      );
      await withSessionAccountHome(accountContext, () =>
        (
          accountContext?.daemonSessionMutationCustody ??
          params.daemonSessionMutationCustody
        ).stageTranscriptEvent({
          sessionId: delivery.sessionId,
          eventId: buildRuntimeAuthRecoveryAttemptTransitionLocalId(delivery),
          data: readRuntimeAuthRecoveryTranscriptLine(delivery),
          ...(usageLimitRecovery ? { usageLimitRecovery } : {}),
        }),
      );
    });
  };
  const runtimeAuthRecoveryScheduler: RuntimeAuthRecoveryScheduler =
    createRuntimeAuthRecoverySchedulerForDaemon({
      activeServerDir: configuration.activeServerDir,
      nowMs: () => Date.now(),
      baseBackoffMs: resolvePositiveIntEnv(
        params.processEnv
          .HAPPIER_CONNECTED_SERVICES_RUNTIME_AUTH_RECOVERY_BASE_DELAY_MS,
        1_000,
        { min: 1, max: 24 * 60 * 60_000 },
      ),
      maxBackoffMs: resolvePositiveIntEnv(
        params.processEnv
          .HAPPIER_CONNECTED_SERVICES_RUNTIME_AUTH_RECOVERY_MAX_DELAY_MS,
        60_000,
        { min: 1, max: 24 * 60 * 60_000 },
      ),
      jitterMs: () =>
        Math.floor(Math.random() * runtimeAuthRecoveryJitterMaxMs),
      recover: runConnectedServiceRuntimeAuthFailureRecovery,
      continueAfterUsageLimitReset: async (intent, { probeRequired, requestedResumePromptMode }) => {
        return await withSessionAccountContext(intent.sessionId, async (accountContext) =>
          await withSessionAccountHome(accountContext, async () => {
            const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
            const isCurrent = async () => {
              await assertSessionAccountCurrent(intent.sessionId, accountContext);
              if (!runtimeAuthRecoveryScheduler.isCurrentUsageLimitContinuation(intent)) return false;
              const runtime = connectedServiceRuntimeRegistry.getBySessionId(intent.sessionId);
              if (!runtime) return true;
              const binding = runtime.activeBindings.find((candidate) => candidate.serviceId === intent.serviceId);
              return Boolean(binding && binding.profileId === intent.profileId && binding.groupId === null);
            };
            if (!(await isCurrent())) return { status: 'recovery_superseded' };
            const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(intent.serviceId);
            const profileId = intent.profileId;
            if (!service || !profileId) return { status: 'recovery_superseded' };
            const readAccount = async () => {
              // Current credential resolution is V4-only, including retained native projections.
              // A transport failure must reach the scheduler's retry owner, never a legacy fallback.
              const material = await readQualifiedConnectedAccountCredentialMaterial({
                credentials, account: { service, accountId: profileId },
                requestPurpose: 'connected-accounts:quota-qualification',
                getAccountEncryptionMode: (signal) => resolveConnectedServiceAccountMode(
                  accountContext?.api ?? params.api, { signal },
                ),
              });
              return material ? {
                ...readQualifiedConnectedAccountCredentialIdentity(material),
                requiresProviderOrganizationId: (await resolveConnectedAccountUsageIdentity(intent.serviceId))?.requiredContext === 'organization',
              } : null;
            };
            const account = await readAccount();
            if (!account || !isCurrentUsageLimitRecoveryAccount({ classification: intent.classification, ...account })) {
              return { status: 'recovery_superseded' };
            }
            const [rawSession, accountEncryptionCurrentness] = await Promise.all([
              fetchSessionByIdCompat({ reason: 'session-control', token: credentials.token, sessionId: intent.sessionId }),
              fetchAccountEncryptionCurrentness({ credentials: credentials, token: credentials.token }),
            ]);
            if (!rawSession) return { status: 'recovery_superseded' };
            const metadata = tryReadSessionMetadataRecord({
              rawSession, credentials, accountEncryptionMode: accountEncryptionCurrentness.mode,
            });
            const recovery = buildRuntimeAuthUsageLimitRecoveryProjection(intent);
            if (!metadata || metadata.machineId !== params.machineId || !recovery) return { status: 'recovery_superseded' };
            return await continueAccountQualifiedSessionAfterUsageLimitReset({
              classification: intent.classification, readAccount,
              readActiveBinding: () => connectedServiceRuntimeRegistry.getBySessionId(intent.sessionId)
                ?.activeBindings.find((binding) => binding.serviceId === intent.serviceId),
              continuation: {
                credentials, sessionId: intent.sessionId, rawSession, metadata, recovery, nowMs: Date.now(),
                ...(probeRequired ? { checkAccount: async () => await (accountContext
                  ? accountContext.connectedServiceQuotasCoordinator : params.getConnectedServiceQuotasCoordinator('account_limit_check'))
                  ?.checkAccountLimit({ account: { service, accountId: profileId },
                    providerLimitId: intent.classification.providerLimitId ?? null }) ?? 'unavailable' } : {}),
                requestedResumePromptMode,
                resolveResumePromptMode: () => resolveContinuationResumePromptMode({
                  serviceId: intent.serviceId,
                  groupId: intent.groupId,
                  readAccountSettings: () => (accountContext?.readAccountSettingsSnapshot() ?? getActiveAccountSettingsSnapshot())?.settings,
                  loadGroupPolicy: intent.groupId ? async () => (await readQualifiedConnectedServiceAuthGroup({
                    sessionId: intent.sessionId, serviceId: intent.serviceId, groupId: intent.groupId!,
                  }))?.policy ?? null : undefined,
                }),
                customResumePrompt: (accountContext?.readAccountSettingsSnapshot() ?? getActiveAccountSettingsSnapshot())
                  ?.settings.usageLimitRecoverySettingsV1?.customResumePrompt ?? null,
                pendingQueueDeliveryTiming: (accountContext?.readAccountSettingsSnapshot() ?? getActiveAccountSettingsSnapshot())
                  ?.settings.sessionPendingQueueDeliveryTiming,
                isCurrent,
              },
            });
          }),
        );
      },
      recordDiagnostic: recordRuntimeAuthRecoveryDiagnostic,
    });
  runtimeAuthRecoveryScheduler.schedulePendingVisibleEventDrain({
    deliver: deliverRuntimeAuthRecoveryVisibleEvent,
    onError: (error) => {
      logger.debug(
        '[DAEMON RUN] Failed to commit hydrated connected-service runtime-auth recovery session event (non-fatal)',
        {
          error: serializeAxiosErrorForLog(error),
        },
      );
    },
  });
  connectedServicePredictiveSwitchGuard =
    createConnectedServicePredictiveSwitchGuard({
      readTurnState: (sessionId) =>
        connectedServiceTurnDeferralQueue.getTurnLifecycleState(sessionId),
      resolvePredictiveSoftSwitchMode: async (input) =>
        await resolvePredictiveSoftSwitchModeForInput(input),
    });
  // Single async server-features fetch source shared by the local-services inventory gate and
  // the browser daemon feature gate (OWNER-GATE). One fetch source, two consumers — no second
  // fetch is introduced. The gates own caching the resolved snapshot.
  const resolveServerFeaturesSnapshot = async () =>
    params.resolveServerFeaturesSnapshot ? await params.resolveServerFeaturesSnapshot() :
      fetchServerFeaturesSnapshot({
        serverUrl: resolveServerHttpBaseUrl(),
      });
  function listProjectServices(): readonly ProjectManagedServiceHandle[];
  function listProjectServices(options: Readonly<{ requireComplete: true; workspaceRoot?: string }>): Promise<readonly ProjectManagedServiceHandle[]>;
  function listProjectServices(options?: Readonly<{ requireComplete: true; workspaceRoot?: string }>) {
    const owner = pluginRuntimeController.getState().activeRegistry?.projectManagedServices;
    if (options) {
      if (!owner) return Promise.reject(Object.assign(new Error('Project service native owner is unavailable'),
        { code: 'project_service_bindings_unavailable' }));
      return owner.listProjectServices(options);
    }
    return owner?.listProjectServices() ?? [];
  }
  const projectManagedServices: Pick<
    ReturnType<typeof createManagedServicesOwner>,
    'listProjectServices' | 'resolveProjectService' | 'resolveProjectServiceDeclaration' | 'readProcessRoots'
  > & Partial<Pick<ReturnType<typeof createManagedServicesOwner>, 'activity' | 'restoreProjectServices'>> = {
    ...(params.projectManagedServiceActivity ? { activity: params.projectManagedServiceActivity } : {}),
    readProcessRoots: () =>
      pluginRuntimeController.getState().activeRegistry
        ?.projectManagedServices.readProcessRoots() ?? [],
    listProjectServices,
    restoreProjectServices: async () => {
      const owner = pluginRuntimeController.getState().activeRegistry?.projectManagedServices;
      if (!owner) throw Object.assign(new Error('Project service native owner is unavailable'), { code: 'project_service_bindings_unavailable' });
      return await owner.restoreProjectServices();
    },
    resolveProjectServiceDeclaration: (targetId) =>
      pluginRuntimeController.getState().activeRegistry?.projectManagedServices.resolveProjectServiceDeclaration(targetId) ?? null,
    resolveProjectService: (target) =>
      pluginRuntimeController
        .getState()
        .activeRegistry?.projectManagedServices.resolveProjectService(
          target,
        ) ?? { status: 'unknown' },
  };
  const localServicesActionFeatureGate = createLocalServicesDaemonFeatureGate({
    env: params.processEnv,
    resolveServerFeaturesSnapshot,
  });
  await localServicesActionFeatureGate.refresh();
  const localServicesRuntime = createLocalServicesDaemonRuntime({
    processOwnershipRuntime,
    readRecordedProgramFailures: accountId => params.getApiMachineForSessions()?.readRecordedProgramFailures(accountId) ?? [],
    readEndedProcessRoots: params.endedProcessRoots,
    serverId: params.serverId,
    projectDefinitionAccount: { account: { credentials: params.credentials }, serverHttpBaseUrl: params.serverBaseUrl },
    get machineId() { return params.machineId; },
    projectManagedServices,
    projectServiceStarter: {
      resolveRuntime: async (ingress) =>
        (await params
          .getApiMachineForSessions()
          ?.resolveProjectFiniteRuntime(ingress)) ?? null,
      acquirePluginRuntime: acquireDaemonPluginRuntimeRegistryLease,
    },
    accountId:
      readPreviewAccountIdFromToken(params.credentials.token) ?? undefined,
    previewServer: {
      token: params.credentials.token,
      get serverBaseUrl() { return params.serverBaseUrl; },
    },
    workspaceFacts: async (account) =>
      readLocalServiceWorkspaceFacts({
        credentials: params.credentials,
        serverId: params.serverId,
        serverBaseUrl: params.serverBaseUrl,
        machineId: params.machineId,
        markers: await listSessionMarkers(),
        ...(account ? { account } : {}),
      }),
    processEnv: params.processEnv,
    sessionProcessSource: params.trackedSessionsByKey,
    activeSessionProcessPids: () => [...params.trackedSessionsByKey.values()]
      .flatMap(session => [session.pid, readTrackedSessionProcessIdentity(session).pid]),
    sessionHeldAgents: () => readSessionHeldAgents(params.trackedSessionsByKey.values()),
    // These are the selected Happier Home/UI endpoint authorities. The scanner admits
    // only literal-loopback HTTP(S) URLs and their exact matching bindings.
    internalEndpointUrls: () => [
      configuration.apiServerUrl,
      configuration.serverUrl,
      configuration.webappUrl,
    ],
    // `localServices.inventory` is server-represented (default-allow): the inventory scan
    // respects the server decision. Supply the daemon's server-features snapshot so a server
    // that disables the product stops the daemon scanning (mirrors the quotas daemon gate).
    // The runtime refreshes + caches this on each inventory tick; a failed/missing snapshot
    // keeps the gate fail-closed.
    resolveServerFeaturesSnapshot,
    hostedWebStaticAssets: {
      verifyArtifact: verifyHostedWebStaticAssetArtifact,
    },
  });
  const resolveTrackedHostedWebStaticAssetSessionIds = (): readonly string[] =>
    Object.freeze([
      ...new Set(
        [...params.trackedSessionsByKey.values()]
          .map((tracked) => normalizeOptionalString(tracked.happySessionId))
          .filter(
            (sessionId) =>
              sessionId.length > 0 && !/^PID-\d+$/u.test(sessionId),
          ),
      ),
    ]);
  const syncHostedWebStaticAssetsForTrackedSessions = async (
    reason: HostedWebStaticAssetSyncReason,
  ): Promise<void> => {
    const sessionIds = resolveTrackedHostedWebStaticAssetSessionIds();
    if (sessionIds.length === 0) {
      await localServicesRuntime.syncHostedWebStaticAssets([]);
      return;
    }

    let runtimeRegistryLease: Awaited<
      ReturnType<typeof acquireAuthoritativePluginRuntimeRegistryLease>
    > | null = null;
    try {
      let sourceRegistry: ResolvedContributionRegistry;
      if (params.resolveHostedWebStaticAssetContributionRegistry) {
        sourceRegistry =
          await params.resolveHostedWebStaticAssetContributionRegistry();
      } else {
        runtimeRegistryLease =
          await acquireDaemonPluginRuntimeRegistryLease();
        sourceRegistry = runtimeRegistryLease.registry.contributes;
      }
      const sourceResults = await Promise.all(
        sessionIds.map(
          async (sessionId) =>
            await resolveHostedWebStaticAssetLifecycleSource({
              registry: sourceRegistry,
              sessionId,
              machineId: params.machineId,
            }),
        ),
      );
      const sourceDiagnostics = sourceResults.flatMap(
        (result) => result.diagnostics,
      );
      if (sourceDiagnostics.length > 0) {
        logger.debug(
          '[DAEMON RUN] Hosted-web static asset source returned diagnostics',
          {
            reason,
            diagnostics: sourceDiagnostics,
          },
        );
      }

      const result = await localServicesRuntime.syncHostedWebStaticAssets(
        sourceResults.flatMap((sourceResult) => sourceResult.contributions),
      );
      if (result.diagnostics.length > 0) {
        logger.debug(
          '[DAEMON RUN] Hosted-web static asset sync returned diagnostics',
          {
            reason,
            diagnostics: result.diagnostics,
          },
        );
      }
    } catch (error) {
      logger.debug(
        '[DAEMON RUN] Hosted-web static asset sync failed; clearing active hosted-web previews',
        error,
      );
      await localServicesRuntime
        .syncHostedWebStaticAssets([])
        .catch((clearError) => {
          logger.debug(
            '[DAEMON RUN] Failed to clear hosted-web static assets after sync failure',
            clearError,
          );
        });
    } finally {
      if (runtimeRegistryLease) {
        await runtimeRegistryLease.release().catch((error: unknown) => {
          logger.debug(
            '[DAEMON RUN] Failed to release plugin runtime registry lease after hosted-web static asset sync',
            error,
          );
        });
      }
    }
  };
  let hostedWebStaticAssetSyncPromise: Promise<void> = Promise.resolve();
  let hostedWebStaticAssetSyncPending = false;
  queueHostedWebStaticAssetSync = (reason) => {
    // All callers waiting for the next snapshot share its pass. An edge during
    // that pass can still schedule one successor.
    if (hostedWebStaticAssetSyncPending) return hostedWebStaticAssetSyncPromise;
    hostedWebStaticAssetSyncPending = true;
    hostedWebStaticAssetSyncPromise = hostedWebStaticAssetSyncPromise
      .catch(() => undefined)
      .then(async () => {
        hostedWebStaticAssetSyncPending = false;
        await syncHostedWebStaticAssetsForTrackedSessions(reason);
      });
    return hostedWebStaticAssetSyncPromise;
  };
  void queueHostedWebStaticAssetSync('startup');
  const runtimeActionRouteProviderTarget = params.api as Readonly<{
    setComputerRoutesProvider?: (
      provider: (() => ComputerRoutes | null) | null,
    ) => void;
    setBrowserDaemonControlRoutesProvider?: (
      provider: (() => BrowserDaemonControlRoutes | null) | null,
    ) => void;
    setBrowserDaemonContextRoutesProvider?: (
      provider: (() => BrowserContextRoutes | null) | null,
    ) => void;
    setBrowserDaemonAutomationRoutesProvider?: (
      provider: (() => BrowserAutomationRoutes | null) | null,
    ) => void;
    setBrowserUiAutomationProvider?: (
      provider: (() => BrowserUiAutomationRouteOwner | null) | null,
    ) => void;
    setBrowserAutomationRuntimeProvisionerProvider?: (
      provider: (() => ProvisionBrowserAutomationRuntime | null) | null,
    ) => void;
    setBrowserDiagnosticsActionRoutesProvider?: (
      provider: (() => BrowserDiagnosticsActionRoutes | null) | null,
    ) => void;
    setBrowserRecordingRoutesProvider?: (
      provider: (() => BrowserRecordingRoutes | null) | null,
    ) => void;
    setDesignRenderRouteProvider?: (
      provider: (() => import('@/daemon/browser/sidecar/designRenderRoute').DaemonDesignRenderRoute | null) | null,
    ) => void;
    setLocalServicesRuntimeActionRoutesProvider?: (
      provider: (() => LocalServicesRuntimeActionRoutes | null) | null,
    ) => void;
    setSimulatorPreviewRoutesProvider?: (
      provider: (() => SimulatorPreviewRoutes | null) | null,
    ) => void;
  }>;
  // Requester custody stays with machine core; the devices role's computer use consumes it.
  const computerRequesterHost: ComputerRequesterHost = {
    custodianAccountId: params.externalActionAccountId ?? null,
    installationId: readInstallationIdentityIfExistsSync()?.installationId ?? null,
    readHomeServerIdentityId: async signal =>
      (await params.resolveCurrentMachineExecutionOriginContext?.(signal))?.serverIdentityId ?? null,
    readSessionRequester: async (sessionId, signal) => {
      try {
        return await withSessionAccountContext(sessionId, async context => {
          if (context) return context.bootstrap;
          // A recovered Session without loaded requester ports is not
          // proof of owner custody. Reuse the private-birth owner before
          // retaining the ordinary owner's existing desktop behavior.
          const origin = await params.resolveCurrentMachineExecutionOriginContext?.(signal);
          return await resolveRequesterSessionExecutionIdentityForHost({
            happyHomeDir: configuration.happyHomeDir,
            serverId: params.requesterSessionCustodyServerId ?? params.serverId,
            serverHttpBaseUrl: params.serverBaseUrl, sessionId, machineId: params.machineId,
            hostHomeServerIdentityId: origin?.machineId === params.machineId ? origin.serverIdentityId : null,
            sessionCustodianAccountId: params.externalActionAccountId, credentials: params.credentials,
            runtimeContext: null, signal,
            isCurrent: () => !signal?.aborted && !controlRuntimeResourcesDisposed && !isRuntimePublicationQuiescing(),
          });
        }, undefined, signal);
      } catch (cause) {
        signal?.throwIfAborted();
        if (cause instanceof PluginError) throw cause;
        throw new PluginError({ code: 'agent_isolation_unavailable', message: 'Requester desktop is unavailable' }, { cause });
      }
    },
    agentIsolation: params.agentIsolation,
    prepareNativeOperation: async request => {
      const machine = params.getApiMachineForSessions();
      if (!machine) throw new PluginError({ code: 'agent_isolation_unavailable', message: 'Requester desktop is unavailable' });
      return machine.prepareNativeOperation(request);
    },
  };
  const extensionBridgeCustodianAccountId =
    params.externalActionAccountId ??
    readPreviewAccountIdFromToken(params.credentials.token) ??
    undefined;
  const extensionBridge =
    params.extensionBridge ??
    createExtensionCdpControlTransport({
      readMachineLabel: () => {
        const snapshot = params.getApiMachineForSessions()?.getMachineMetadataSnapshot();
        return (snapshot?.status === 'ready' ? readMachineName(snapshot.metadata) : null) ?? params.currentMachineHost;
      },
      readSessionLabel: sessionId => resolveTrackedSessionNotificationTitle(
        Array.from(params.trackedSessionsByKey.values()).find(child => child.happySessionId === sessionId)),
      ...(extensionBridgeCustodianAccountId
        ? { custodianAccountId: extensionBridgeCustodianAccountId }
        : {}),
    });
  const devicesRoleActivation = createMachineRoleActivationRuntime({
    ...(params.machineRoles ? { roles: params.machineRoles } : {}),
    contexts: { devices: {
      params: { ...params, extensionBridge, extensionBridgeCustodianAccountId },
      runtimeActionRouteProviderTarget, resolveServerFeaturesSnapshot, computerRequesterHost,
      loadDevicePools: async () => {
        const installationId = computerRequesterHost.installationId;
        if (!installationId) return [];
        return await pluginRuntimeController.getState().activeRegistry?.resolveDevicePools?.(installationId) ?? [];
      },
      sessionAccounts: { resolveSessionAccountContext, releaseSessionAccountContext },
      readSessionAccountId: sessionId => {
        const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
        return (readTrackedRequester(tracked, params.serverId)
          ?? tracked?.requesterSessionRuntimeContext?.bootstrap.attribution)?.accountId ?? null;
      },
      shutdownSignal: shutdownCancellationDomains.daemonWorkSignal,
    } },
  });
  devicesRole = () => devicesRoleActivation.get('devices');
  // Activated at the same point the devices runtimes used to be built (before control readiness).
  await devicesRoleActivation.start();
  let managedServiceDurabilityOwner: ManagedServiceDurabilityOwner | null =
    null;
  let managedServiceEndpointReadOwner: ReturnType<
    typeof createDaemonManagedServiceEndpointReadOwner
  > | null = null;
  const acquireTemporaryPreview = localServicesRuntime.previewRoutes.acquireTemporaryApplication;
  // Only Tailscale Serve stays a Machine's own route; a Home without a public address opens its quick tunnel itself.
  const temporaryRelayContext = { env: params.processEnv };
  const localServicesRuntimeActionRoutes: LocalServicesRuntimeActionRoutes = {
    inventoryRoutes: localServicesRuntime.inventoryRoutes,
    launcherRoutes: localServicesRuntime.launcherRoutes,
    previewRoutes: localServicesRuntime.previewRoutes,
    actionRoutes: localServicesRuntime.actionRoutes,
    publicPreviewRoutes: createLocalServicePublicPreviewServerRoutes({
      token: params.credentials.token,
      accountId: readPreviewAccountIdFromToken(params.credentials.token) ?? undefined,
      get serverBaseUrl() { return params.serverBaseUrl; },
      homeEnabled: () => localServicesActionFeatureGate.isEnabled('localServices.publicPreview'),
      temporary: acquireTemporaryPreview && {
        get machineId() { return params.machineId; },
        signal: shutdownCancellationDomains.daemonWorkSignal,
        isEnabled: () => localServicesActionFeatureGate.isEnabled('localServices.temporaryPreview'),
        describe: id => getTemporaryRelayAccessOffer({ kind: 'builtin', id }),
        inspect: (id, signal) => inspectTemporaryRelayAccess({ provider: { kind: 'builtin', id }, ctx: temporaryRelayContext, signal }),
        acquire: (request, context) => acquireTemporaryPreview(request, context),
        open: (id, origin, signal) => openTemporaryRelayAccess({ provider: { kind: 'builtin', id }, origin, ctx: temporaryRelayContext, signal }),
        publishStopped: change => params.getApiMachineForSessions()?.emitTemporaryPreviewStopped(change),
      },
    }),
    relocateService: createProjectServiceRelocationRoute({
      get serverBaseUrl() { return params.serverBaseUrl; },
      credentials: params.credentials,
      projectManagedServices,
      resolveWorkspaceSyncHandoffAdapter: () => params.resolveWorkspaceSyncHandoffAdapter?.() ?? null,
    }),
  };
  runtimeActionRouteProviderTarget.setLocalServicesRuntimeActionRoutesProvider?.(
    () => localServicesRuntimeActionRoutes,
  );
  const localServicesMachineRpcRoutes: DaemonLocalServicesMachineRpcRoutes & Readonly<{
    localServicesInventory: LocalServicesDaemonRuntime['inventoryRoutes'];
  }> = {
    get machineId() { return params.machineId; },
    serverId: params.serverId,
    accountId:
      readPreviewAccountIdFromToken(params.credentials.token) ?? undefined,
    projectManagedServices,
    sessionAccounts: { resolveSessionAccountContext, releaseSessionAccountContext },
    resolveLauncherActionExecutor: ({ ingress }) => ({
      execute: async (actionId, input, context) => {
        if (
          !ingress?.machineAdmission ||
          !ingress.verifyMachineAdmissionCurrent ||
          !(await ingress.verifyMachineAdmissionCurrent())
        )
          return {
            ok: false,
            errorCode: 'machine_admission_required',
            error: 'machine_admission_required',
          };
        const requester = readRequesterAccountActionContext(ingress.callerInputAuthorization);
        // An admitted guest's own Session custody, lent once by the Services ingress (withGuestSession).
        const session = requester ? null : ingress.requesterSessionBootstrap ?? null;
        const selected = await resolveLocalServiceActionCredentials({
          credentials: params.credentials,
          readCredentials: () => readStoredCredentialsForServerId(params.serverId),
          actorAccountId: ingress.machineAdmission.actorAccountId,
          requester: requester ?? session,
        });
        if (!selected.ok)
          return { ok: false, errorCode: selected.errorCode, error: selected.errorCode,
            failureCause: projectActionFailureCauseV1(new RpcError(selected.errorCode, selected.errorCode),
              'local_services.credential_selection') };
        const { credentials } = selected;
        await localServicesActionFeatureGate.refresh();
        const apiMachineForSessions = params.getApiMachineForSessions();
        const executor: ReturnType<
          typeof createCliActionExecutorFromCredentials
        > = createCliActionExecutorFromCredentials({
          credentials,
          machineId: params.machineId,
          serverId: params.serverId,
          serverApiUrl: requester?.serverHttpBaseUrl ?? session?.serverHttpBaseUrl ?? params.serverBaseUrl,
          ...(requester ? { admittedAccountEncryptionMode: requester.accountEncryptionCurrentness.mode,
            savedSecretOperationContext: requester.savedSecretOperationContext }
            : session ? { admittedAccountEncryptionMode: session.accountEncryptionMode,
              savedSecretOperationContext: session.savedSecretOperationContext } : {}),
          ...(ingress.requesterSessionBootstrap ? { requesterSessionBootstrap: ingress.requesterSessionBootstrap } : {}),
          readCredentials: async () => requester ? requester.credentials : session ? session.credentials
            : await readStoredCredentialsForServerId(params.serverId),
          ...(apiMachineForSessions ? { runActionOperation: request => {
            const context: import('@/rpc/handlers/_actionDispatchAdapter').RpcActionExecutorContext = { ...request.context,
              machineAdmission: ingress.machineAdmission,
              verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent,
              ...(ingress.requesterSessionBootstrap ? { requesterSessionBootstrap: ingress.requesterSessionBootstrap } : {}),
            };
            return apiMachineForSessions.runActionOperation({ ...request, context });
          } } : {}),
          machineActionDirectTargetTransport: {
            machineId: params.machineId,
            ...(apiMachineForSessions ? { prepareRequesterCredentials: apiMachineForSessions.prepareRequesterCredentials } : {}),
            workspaceSyncPreflightTarget: (request, context) => {
              const machine = params.getApiMachineForSessions();
              if (!machine) throw Object.assign(new Error('Machine transport is unavailable'), { code: 'machine_transport_unavailable' });
              return machine.preflightWorkspaceSyncRelationshipTarget(request, context);
            },
            machineServiceAction: request => {
              const machine = params.getApiMachineForSessions();
              return machine ? machine.executeMachineServiceAction(request)
                : Promise.resolve({ kind: 'unavailable' as const, reason: 'admission_unavailable' as const });
            },
            machineReboot: request => {
              const machine = params.getApiMachineForSessions();
              return machine ? machine.executeMachineRebootAction({ ...request, context: { ...request.context,
                // Only this receiving factory possesses genuine transport custody.
                machineAdmission: ingress.machineAdmission,
                verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent,
              } }) : Promise.resolve({ kind: 'unavailable' as const, reason: 'admission_unavailable' as const });
            },
            invoke: async (method, request, options) => {
              const machine = params.getApiMachineForSessions();
              if (!machine) throw Object.assign(new Error('Machine transport is unavailable'), { code: 'machine_transport_unavailable' });
              return await machine.invokeLocalMachineAction(method, request, {
                ...options, rpcContext: options?.rpcContext ?? ingress,
              });
            },
          },
          resolveServerFeaturesSnapshot,
          prepareHostReviewedChildren: createLocalServicesDaemonRestartPreparation({
            routes: localServicesRuntimeActionRoutes, ingress, featureGate: localServicesActionFeatureGate,
          }),
          prepareLocalServiceStartApproval: async ({ input, context, executeCanonicalAction }) => {
            const prepare = localServicesRuntime.launcherRoutes.prepareStartApproval;
            if (!prepare || !localServicesActionFeatureGate.isEnabled('localServices.launcher')) return {
              ok: false, errorCode: 'approval_context_unavailable', error: 'approval_context_unavailable',
            };
            return prepare(input, ingress, context, executeCanonicalAction);
          },
          runtimeActionExecute: createLocalServicesDaemonRuntimeActionExecutor({
            routes: localServicesRuntimeActionRoutes,
            ingress,
            featureGate: localServicesActionFeatureGate,
          }),
        });
        return await executor.execute(actionId, input, context);
      },
    }),
    localServicesInventory: localServicesRuntime.inventoryRoutes,
    localServicesLauncher: localServicesRuntime.launcherRoutes,
    localServicesPreview: localServicesRuntime.previewRoutes,
    localServicesActions: localServicesRuntime.actionRoutes,
    localServicesPublicPreview:
      localServicesRuntimeActionRoutes.publicPreviewRoutes,
  };
  params.onLocalServicesRoutesReady?.(localServicesMachineRpcRoutes);
  params.onLocalServicesSummaryReady?.({
    ...localServicesRuntime,
    isProjectServiceExecutionLive: () =>
      localServicesRuntime.hasProjectServiceStarter() &&
      params.getApiMachineForSessions()?.isProjectFiniteExecutionLive() ===
        true &&
      localServicesActionFeatureGate.isEnabled('localServices.launcher') &&
      localServicesActionFeatureGate.isEnabled('localServices.managed'),
  });
  params.onLocalServicesPreviewRoutesReady?.(
    localServicesRuntime.previewRoutes,
  );
  {
    const machineAccessLossReceiver: Parameters<ApiMachineClient['registerMachineAccessLossReceiver']>[0] = {
      serverId: params.serverId,
      readLiveWorkInventory: params.readLiveWorkInventory,
      readRequesterMachineResourceAccountIds: () => [
        ...params.readRequesterServiceForwardAccountIds?.() ?? [],
        ...devicesRole()?.computerRoutes()?.readRequesterAccountIds() ?? [],
      ],
      releaseRequesterComputerSelections: async input =>
        await devicesRole()?.computerRoutes()?.releaseRequesterSelections(input) ?? { kind: 'settled' },
      // Owner ruling 2026-11-20 (RU2 1): a withdrawn person's Sessions end through the
      // ordinary Stop once their admitted turn finishes. The Machine client attaches after
      // this runtime returns, so the live-work producer exists before any call arrives.
      endRequesterSessions: createRequesterSessionAccessLossEnd({
        serverId: params.serverId,
        happyHomeDir: configuration.happyHomeDir,
        activeServerDir: configuration.activeServerDir,
        readSessions: () => params.trackedSessionsByKey.values(),
        // The runner pushes its own live work and can answer a local read when a report is missing.
        readLiveWorkItems: async () => (await sessionLiveWorkProducer.read('changed')).items,
        subscribeLiveWork: (sessionId, listener) => sessionLiveWorkProducer.subscribe(listener, sessionId),
        isRequesterAccessCurrent: async (tracked, signal) =>
          await tracked.requesterSessionRuntimeContext?.bootstrap.verifyRuntimeMachineAdmissionCurrent?.(signal) ?? false,
        // Same daemon-initiated Stop as the Machine guard: physical end is daemon-owned and the
        // Stop borrows the requester's metadata authority itself only while it still resolves.
        stopSession: async (tracked, lifecycleStateReason) => await stopSession(tracked.happySessionId!, {
          lifecycleStateReason, expectedTrackedRunner: {
            tracked, sessionRunnerPid: tracked.sessionRunnerPid, processStartTimeMs: tracked.processStartTimeMs,
            processCommandHash: tracked.processCommandHash,
          } }),
        lifetimeSignal: shutdownCancellationDomains.daemonWorkSignal,
      }),
      cleanupRequesterMachineResources: async ({ requesterAccountId }) => {
        // A running Service is open-ended access: the withdrawn person's own Services end here.
        const services = listProjectServices().filter(service => service.kind === 'workspace'
          && service.requester.accountId === requesterAccountId);
        const [stopped] = await Promise.all([
          Promise.all(services.map(service => service.stop())),
          pluginRuntimeController.retireHostResourceWatches(requesterAccountId),
          params.cleanupRequesterServiceForwards?.(requesterAccountId),
        ]);
        return { kind: stopped.every(({ status }) => status === 'stopped' || status === 'accepted') ? 'settled' : 'incomplete' };
      },
      resolveInstallationId: () =>
        readInstallationIdentityIfExistsSync()?.installationId ?? null,
    };
    if (params.onMachineAccessLossReceiverReady) {
      params.onMachineAccessLossReceiverReady(machineAccessLossReceiver);
    } else {
      params.getApiMachineForSessions()?.registerMachineAccessLossReceiver(machineAccessLossReceiver);
    }
  }
  const apiMachineForSessions = params.getApiMachineForSessions();
  apiMachineForSessions?.registerLocalServicesRoutes(
    localServicesMachineRpcRoutes,
  );
  const disposeControlRuntimeResources = async (): Promise<void> => {
    if (controlRuntimeResourcesDisposed) return;
    controlRuntimeResourcesDisposed = true;
    releaseInactiveSessionControlLaunchScope();
    await managedServiceEndpointReadOwner?.dispose();
    managedServiceEndpointReadOwner = null;
    unsubscribeConnectedServiceRuntimeTargetRegistrations();
    unsubscribeConnectedServiceRuntimeTargetRegistrations = () => {};
    unsubscribeRunnerAgentAuthorityCurrentness();
    unsubscribeRunnerAgentAuthorityCurrentness = () => {};
    await connectedServiceTurnDeferralQueue.cancelAll('daemon_shutdown');
    providerAccountUsagePersistence.dispose();
    // Stop recovery timers so a waiting intent cannot fire switch/restart work into a stopped
    // daemon. The next owner re-arms persisted custody after state publication.
    for (const unsubscribe of stopRuntimeAuthQuotaSubscriptions) unsubscribe();
    stopRuntimeAuthQuotaSubscriptions.clear();
    runtimeAuthRecoveryScheduler.dispose();
    temporaryThrottleScheduler.dispose();
    // The devices role withdraws its routes and stops its browser, recording, simulator and
    // computer runtimes (and the iOS helper child) with the daemon.
    await devicesRoleActivation.stop();
    if (!params.extensionBridge) {
      extensionBridge.dispose();
    }
    runtimeActionRouteProviderTarget.setLocalServicesRuntimeActionRoutesProvider?.(
      null,
    );
    await shutdownCancellationDomains.stopManagedLocalServices(
      localServicesRuntime,
    );
  };
  const executionRunAccountAccess = createExecutionRunRequesterAccountAccess({
    resolveSession: resolveSessionAccountContext,
    releaseSession: releaseSessionAccountContext,
    assertSession: assertSessionAccountCurrent,
    createRequester: params.createRequesterSessionRuntimeContext,
  });
  const readRequesterNativeOfferedModel: NonNullable<MachineRpcHandlerDeps['readRequesterNativeOfferedModel']> =
    async (bootstrap, request, signal) => await executionRunAccountAccess.withContext(null, async context => {
      // Supplying a bootstrap makes the account access owner either borrow its
      // requester runtime or throw; it never selects the daemon's Account.
      const requester = context!;
      return await withSessionAccountHome(requester, () => withAgentPreflightCatalog({
        agentId: resolveExecutionRunRuntimeBackendId(request.backendTarget), signal,
      }, catalog => readNativeExecutionRunOfferedModel({ ...request, ...catalog, signal,
        promptCredentials: requester.bootstrap.credentials, accountSettings: requester.readAccountSettingsSnapshot().settings,
        machineId: params.machineId,
        ...(params.projectProviderModelsForAccount && requester.resolveManagedPurposeBindingIntent ? {
          readProviderModels: (projectionRequest: import('@happier-dev/protocol/rpc/providers').DaemonProviderModelProjectionRequestV1) => {
            const isCurrent = () => requester.isCurrent(signal);
            return params.projectProviderModelsForAccount!(projectionRequest, {
              getAccountSettingsSnapshot: requester.readAccountSettingsSnapshot,
              resolveManagedPurposeBindingIntent: requester.resolveManagedPurposeBindingIntent!,
              resolveManagedPurposeBindingIntentSelection: requester.resolveManagedPurposeBindingIntentSelection,
              invokeConnectedAccountNativeModels: requester.invokeConnectedAccountNativeModels,
              savedSecretOperationContext: requester.bootstrap.savedSecretOperationContext,
              signal: signal ?? new AbortController().signal, isCurrent,
              accountReadScope: { serverUrl: requester.bootstrap.serverHttpBaseUrl,
                readCredentials: async () => requester.bootstrap.credentials,
                readAccountSettingsSnapshot: async () => requester.readAccountSettingsSnapshot(), isCurrent },
            });
          },
        } : {}),
        preflightDependencies: { createApiClient: async () => requester.api,
          savedSecretOperationContext: requester.bootstrap.savedSecretOperationContext,
          activatePurposeBindings: requester.activatePurposeBindings, connectedAccountsOwner: requester.connectedAccountsOwner },
      })));
    }, undefined, signal, bootstrap);
  const resolveDaemonAuthBridge = async (
    serviceId: ConnectedAccountServiceKey,
    requesterSessionBootstrap?: import('../sessionEncryption/requesterSessionCredentials').AdmittedRequesterSessionBootstrap,
  ): Promise<Readonly<{
    pluginId: string;
    registration: ConnectedServiceDaemonAuthBridgeRegistration;
  }> | null> => {
    const legacyServiceId =
      resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
        serviceId,
      );
    if (!legacyServiceId) return null;
    const service =
      resolveQualifiedConnectedAccountServiceForIngressServiceId(serviceId);
    if (!service) return null;
    return Object.freeze({
      pluginId: service.pluginId,
      registration: Object.freeze({
        serviceId,
        refresh: async (request, context) => {
          return await executionRunAccountAccess.withContext(context?.target.sessionId || null, async (requesterContext) => {
            const refreshCoordinator = requesterContext
              ? (requesterContext.connectedServiceRefreshCoordinator ?? null)
              : params.getConnectedServiceRefreshCoordinator();
            if (!refreshCoordinator || !context || !context.isCurrent()) {
              return {
                status: 'unavailable' as const,
                reason: 'connected_service_daemon_auth_bridge_unavailable',
              };
            }
            const selection = context.target.connectedServiceSelections.find(
              (candidate) => candidate.serviceId === serviceId,
            );
            if (
              !selection?.credentialRevision ||
              !request.expectedCredentialRevision ||
              !request.refreshAttemptId
            ) {
              return {
                status: 'unavailable' as const,
                reason: 'connected_service_runtime_auth_target_unavailable',
              };
            }
            if (context.target.sessionId)
              await assertSessionAccountCurrent(
                context.target.sessionId,
                requesterContext,
              );
            const expectedCredentialRevision = request.expectedCredentialRevision;
            const refreshAttemptId = request.refreshAttemptId;
            return await withSessionAccountHome(requesterContext, async () => {
              const result =
                await refreshCoordinator.refreshConnectedServiceCredentialForRuntimeAuthBridge(
                  {
                    target: context.target,
                    isCurrent: context.isCurrent,
                    serviceId,
                    acceptSettledCredentialRevision:
                      context.acceptSettledCredentialRevision,
                    profileId:
                      selection.kind === 'profile'
                        ? selection.profileId
                        : selection.activeProfileId,
                    expectedCredentialRevision,
                    ...(request.refusedCredential ? { refusedCredential: request.refusedCredential } : {}),
                    refreshAttemptId,
                    authority: request.runId
                      ? context.authority
                      : (trackedSessionOnProcess(params.trackedSessionsByKey, context.target.pid, context.target.sessionId) ??
                        context.authority),
                  },
                );
              if (context.target.sessionId)
                await assertSessionAccountCurrent(
                  context.target.sessionId,
                  requesterContext,
                );
              return result;
            });
          }, undefined, undefined, requesterSessionBootstrap);
        },
      } satisfies ConnectedServiceDaemonAuthBridgeRegistration),
    });
  };
  const recoverExecutionRunRuntimeFailure: NonNullable<CreateExecutionRunConnectedServicesBridgeDeps['recoverRuntimeFailure']> = async ({ runId, parentSessionId, requesterSessionBootstrap, interruptedOriginId, selection, classification, isCurrent, signal, refreshCredential, onRecoveryWaiting }) => {
        return await executionRunAccountAccess.withContext(parentSessionId, async (context) => {
          const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(selection.serviceId);
          if (!service || !isCurrent()) return { status: 'failed' as const, reason: 'runtime_recovery_stale' };
          const groupId = selection.kind === 'group' ? selection.groupId : null;
          const resumePromptMode = await resolveContinuationResumePromptMode({ serviceId: selection.serviceId, groupId,
            readAccountSettings: context ? () => context.readAccountSettingsSnapshot().settings : undefined,
            loadGroupPolicy: groupId ? async () => (await readQualifiedConnectedServiceAuthGroup({ serviceId: selection.serviceId, groupId, accountContext: context, ...(parentSessionId ? { sessionId: parentSessionId } : {}) }))?.policy ?? null : undefined });
          const continuation = { interruptedOriginId, resumePromptMode, recoveryKind: classification.kind,
            customResumePrompt: readContinuationCustomResumePrompt(context ? context.readAccountSettingsSnapshot().settings : (getActiveAccountSettingsSnapshot()?.settings ?? null)) };
          const coordinator = await createSessionQualifiedAuthGroupSwitchCoordinator({ sessionId: parentSessionId, accountContext: context,
            serviceId: selection.serviceId, reason: classification.kind, applyGeneration: acknowledgeConnectedServiceLaunchGeneration });
          const scope = { kind: 'run' as const, runId };
          return await withSessionAccountHome(context, async () => {
            await executionRunAccountAccess.assertCurrent(parentSessionId, context);
            if (!isCurrent()) return { status: 'failed' as const, reason: 'runtime_recovery_stale' };
            const result = await recoverConnectedServiceRuntimeFailure({ scope, selection, classification, signal, isCurrent, continuation, temporaryThrottleScheduler, refreshCredential, onRecoveryWaiting, nowMs: () => Date.now(),
              switchCoordinator: {
                confirmMemberQuotaExhausted: async (input) => {
                  if (!coordinator || !isCurrent()) return 'unavailable';
                  return await coordinator.confirmMemberQuotaExhausted({ ...input, serviceId: service });
                },
                switchAfterClassifiedFailure: async (input) => {
                  if (!coordinator || !isCurrent()) return { status: 'stale_context', generation: selection.kind === 'group' ? selection.generation : 0 };
                  await executionRunAccountAccess.assertCurrent(parentSessionId, context);
                  return await coordinator.switchAfterClassifiedFailure({ ...input, serviceId: service,
                    ...(selection.kind === 'group' && selection.credentialRevision ? { expectedFailureSource: {
                      profileId: selection.activeProfileId, groupGeneration: selection.generation,
                      credentialRevision: selection.credentialRevision, isCurrent,
                    } } : {}) });
                },
              },
            });
            await executionRunAccountAccess.assertCurrent(parentSessionId, context);
            return isCurrent() ? result
              : { status: 'failed' as const, reason: 'runtime_recovery_stale' };
          });
        }, undefined, signal, requesterSessionBootstrap);
      };
  const handleSessionConnectedServiceRuntimeAuthRefresh =
    createSessionConnectedServiceRuntimeAuthRefreshHandler({
      registry: connectedServiceRuntimeRegistry,
      resolveDaemonAuthBridge,
      onCredentialRevisionAdopted: async (accepted) => {
        const sessionId = accepted.target.sessionId;
        if (!sessionId || accepted.selection.kind !== 'profile'
          || connectedServiceRuntimeRegistry.getBySessionId(sessionId) !== accepted.target) return;
        for (const intent of runtimeAuthRecoveryScheduler.readForSession(sessionId)) {
          if (!intent.attemptId || intent.groupId !== null
            || intent.serviceId !== accepted.selection.serviceId
            || intent.profileId !== accepted.selection.profileId) continue;
          await runtimeAuthRecoveryScheduler.markAwaitingProviderOutcomeProofByKey({
            sessionId, serviceId: intent.serviceId, profileId: intent.profileId, groupId: null,
            failingAccessTokenFingerprint: intent.classification.failingAccessTokenFingerprint ?? null,
            expectedAttemptId: intent.attemptId,
            expectedPendingTargetCredentialRevision: accepted.previousCredentialRevision,
            result: { status: 'continuation_enqueued', credentialRevision: accepted.credentialRevision },
          });
        }
      },
      captureSessionAuthority: (target) => {
        const tracked = trackedSessionOnProcess(params.trackedSessionsByKey, target.pid, target.sessionId);
        if (
          !tracked ||
          !target.sessionId ||
          tracked.happySessionId !== target.sessionId
        )
          return null;
        return {
          identity: tracked,
          isCurrent: () =>
            tracked.pid === target.pid &&
            isCurrentTrackedSession(params.trackedSessionsByKey, tracked) &&
            tracked.happySessionId === target.sessionId,
        };
      },
    });
  // Execution-run connected-services bridge: runners (which spawn run backends in-process) ask
  // the daemon to resolve + materialize via the canonical spawn-auth owner with a RUN-scoped
  // materialization key, and the run registers into the canonical runtime registry so its
  // refresh/quota views cover materialized run homes without either coordinator owning writes.
  const resolveExecutionRunMaterializationBaseDir = async (
    parentSessionId: string | null,
    runId: string,
  ): Promise<string | null> => {
    const tracked = parentSessionId === null ? undefined : findTrackedSessionByHappySessionId(
      params.trackedSessionsByKey.values(),
      parentSessionId,
    );
    let attribution = parentSessionId === null
      ? (await readRetainedExecutionRunRecord(runId).catch(() => null))?.requesterWorkAttributionV1
      : tracked?.requesterWorkAttributionV1 ??
      tracked?.spawnOptions?.requesterWorkAttributionV1;
    if (!attribution && parentSessionId !== null) {
      const installation = readInstallationIdentityIfExistsSync();
      if (installation && params.requesterSessionCustodyServerId) {
        const retained = await listRequesterSessionCredentialBindings({
          happyHomeDir: configuration.happyHomeDir,
          serverId: params.requesterSessionCustodyServerId,
          machineId: params.machineId,
          installationId: installation.installationId,
        });
        const custody = findRequesterSessionCredentialBinding(retained, parentSessionId);
        if (custody.status === 'unavailable') return null;
        if (custody.status === 'bound') attribution = custody.binding.attribution;
      }
    }
    if (attribution) {
      if (
        attribution.serverId !== params.serverId ||
        attribution.machineId !== params.machineId
      )
        return null;
      if (attribution.accountId === params.externalActionAccountId)
        return params.connectedServicesMaterializationBaseDir;
      return resolveRequesterSessionRuntimeDirectories({
        activeServerDir: configuration.activeServerDir,
        connectedServicesMaterializationBaseDir:
          params.connectedServicesMaterializationBaseDir,
        attribution,
      }).connectedServicesMaterializationBaseDir;
    }
    // Only an actual retained owned runner supplies ordinary cleanup custody.
    // Absence of a requester file does not assign an unknown Session to Alice.
    return parentSessionId === null || tracked ? params.connectedServicesMaterializationBaseDir : null;
  };
  const captureExecutionRunConnectedServicesRunnerIdentity = createExecutionRunConnectedServicesRunnerIdentityCapture({
    get machineId() { return params.machineId; }, serverId: params.serverId ?? undefined, externalActionAccountId: params.externalActionAccountId ?? undefined,
    trackedSessionsByKey: params.trackedSessionsByKey, getApiMachineForSessions: params.getApiMachineForSessions,
    isCurrent: () => !controlRuntimeResourcesDisposed && !isRuntimePublicationQuiescing(),
  });
  const executionRunConnectedServicesBridge =
    createExecutionRunConnectedServicesBridge({
      classifyRuntimeFailure: classifyConnectedServiceRuntimeFailureForTarget,
      recoverRuntimeFailure: recoverExecutionRunRuntimeFailure,
      recordRuntimeTurnCompleted: async ({ runId }) => {
        const lifecycle = { sessionId: connectedServiceRecoveryScopeKey({ kind: 'run', runId }),
          event: 'assistant_message_end' as const, terminalStatus: 'completed' as const };
        await temporaryThrottleScheduler.recordTurnLifecycle({ ...lifecycle, observedAtMs: Date.now() });
      },
      getRunRuntimeTarget: (runKey) =>
        connectedServiceRuntimeRegistry.getRunTargetByRunKey(runKey),
      adoptRunCredentialRevision: (input) =>
        connectedServiceRuntimeRegistry.adoptExactCredentialRevisionForRun(
          input,
        ),
      resolveRunCredentialRevisionTarget: (input) =>
        connectedServiceRuntimeRegistry.resolveExactRunCredentialRevisionTarget(
          input,
        ),
      resolveDaemonAuthBridge,
      recoverRejectedStart: async ({
        parentSessionId,
        requesterSessionBootstrap,
        selection,
        modelId,
        isCurrent,
      }) => {
        const service =
          resolveQualifiedConnectedAccountServiceForIngressServiceId(
            selection.serviceId,
          );
        if (
          !service ||
          !selection.credentialRevision ||
          !isCurrent() ||
          params.resolveQualifiedConnectedAccountV4Support?.() !== 'advertised'
        ) {
          return { status: 'stale_context', generation: selection.generation };
        }
        const credentialRevision = selection.credentialRevision;
        return await executionRunAccountAccess.withContext(parentSessionId, async (context) => {
          const coordinator =
            await createSessionQualifiedAuthGroupSwitchCoordinator({
              sessionId: parentSessionId,
              accountContext: context,
              serviceId: selection.serviceId,
              reason: 'execution_run_rejected_start',
              applyGeneration: acknowledgeConnectedServiceLaunchGeneration,
            });
          if (!coordinator || !isCurrent())
            return { status: 'stale_context' as const, generation: selection.generation };
          // Pool truth changes here; this Run's host releases and rematerializes its own
          // activation. The request-auth coordinator's applyGeneration does no Session work.
          await executionRunAccountAccess.assertCurrent(parentSessionId, context);
          return await withSessionAccountHome(context, () =>
            coordinator.switchAfterClassifiedFailure({
              serviceId: service,
              groupId: selection.groupId,
              observedProfileId: selection.activeProfileId,
              reason: 'plan',
              limitCategory: 'plan_invalid',
              quotaScope: 'model',
              providerLimitId: modelId,
              rejectedStart: true,
              expectedFailureSource: {
                profileId: selection.activeProfileId,
                groupGeneration: selection.generation,
                credentialRevision,
                isCurrent,
              },
            }),
          );
        }, undefined, undefined, requesterSessionBootstrap);
      },
      resolveAuthForSpawn: async ({ parentSessionId, requesterSessionBootstrap, lentConnectedAccounts, ...input }) => {
        if (lentConnectedAccounts) {
          const { owner, credentialRevisionsByServiceId } = await openLentConnectedAccounts({ read: lentConnectedAccounts,
            connectedServices: input.connectedServicesBindingsRaw, reloadController: pluginRuntimeController });
          return await resolveConnectedServiceAuthForLaunch({ ...input, ...(parentSessionId ? { sessionId: parentSessionId } : {}),
            activateQualifiedPurposeBindings: snapshot => input.activateQualifiedPurposeBindings(snapshot, null, owner),
            connectedAccountsOwner: owner, grantedCredentialRevisionsByServiceId: credentialRevisionsByServiceId,
            requesterWorkAttributionV1: parentSessionId === null ? undefined : readTrackedRequester(
              findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), parentSessionId), params.serverId ?? ''),
            allowNativeAccountState: false, accountSettings: null, accountUsageStore: null, predictiveSwitchGuard: null,
            credentialRefreshService: null, activeServerDir: configuration.activeServerDir,
            baseDir: params.connectedServicesMaterializationBaseDir, credentials: params.credentials, api: params.api,
            nowMs: () => Date.now(), processEnv: params.processEnv ?? process.env }, async () => null);
        }
        const context = await readRequesterHomeWithinActionLifetime(
          () => executionRunAccountAccess.resolve(parentSessionId, requesterSessionBootstrap, input.signal), input.signal);
        const assertPreparationCurrent = () => readRequesterHomeWithinActionLifetime(
          () => executionRunAccountAccess.assertCurrent(parentSessionId, context, undefined, input.signal), input.signal);
        let retained = false;
        try {
          await assertPreparationCurrent();
          const resolved = await withSessionAccountHome(context, () =>
            resolveConnectedServiceAuthForLaunch({
              ...input,
              activateQualifiedPurposeBindings: snapshot => input.activateQualifiedPurposeBindings(snapshot, context),
              ...(parentSessionId ? { sessionId: parentSessionId } : {}),
              activeServerDir:
                context?.activeServerDir ?? configuration.activeServerDir,
              baseDir:
                context?.connectedServicesMaterializationBaseDir ??
                params.connectedServicesMaterializationBaseDir,
              credentials: context?.bootstrap.credentials ?? params.credentials,
              api: context?.api ?? params.api,
              accountUsageStore:
                context?.providerAccountUsageStore ?? providerAccountUsageStore,
              nowMs: () => Date.now(),
              predictiveSwitchGuard: context
                ? (context.predictiveSwitchGuard ?? null)
                : (connectedServicePredictiveSwitchGuard ?? null),
              accountSettings: context
                ? context.readAccountSettingsSnapshot().settings
                : (getActiveAccountSettingsSnapshot()?.settings ?? null),
              processEnv: params.processEnv ?? process.env,
              credentialRefreshService: context
                ? context.connectedServiceRefreshCoordinator
                : params.getConnectedServiceRefreshCoordinator(),
              ...(context
                ? {
                    allowNativeAccountState: false,
                    connectedAccountsOwner: context.connectedAccountsOwner,
                    requesterWorkAttributionV1: context.bootstrap.attribution,
                    accountPluginSettingsSource: createRequesterPluginSettingsSource({
                      bootstrap: context.bootstrap, signal: input.signal,
                      isCurrent: async () => { await assertPreparationCurrent(); return true; },
                    }),
                    isAccountRuntimeCurrent: async () => {
                      await assertPreparationCurrent();
                      return true;
                    },
                  }
                : {}),
            }, selection => createSessionQualifiedAuthGroupSwitchCoordinator({
              ...selection,
              sessionId: parentSessionId,
              accountContext: context,
            })),
          );
          try {
            await assertPreparationCurrent();
          } catch (error) {
            try { await resolved?.cleanupOnFailure?.(); }
            finally { await resolved?.materializationPurposeLease?.dispose(); }
            throw error;
          }
          if (!resolved) return null;
          retained = true;
          return { ...resolved, requesterSessionRuntimeContext: context,
            releaseAccountContext: async () => await executionRunAccountAccess.release(context) };
        } finally {
          if (!retained) await executionRunAccountAccess.release(context);
        }
      },
      prepareRequesterHome: createExecutionRunRequesterHomePreparer({ activeServerDir: configuration.activeServerDir,
        readIsolation: () => params.agentIsolation?.read(), resolveBaseDir: resolveExecutionRunMaterializationBaseDir }),
      registerRunTargets: (registration, signal) => {
        return registerExecutionRunConnectedServicesTarget({ registry: connectedServiceRuntimeRegistry,
          registration, withSessionAccountContext: executionRunAccountAccess.withContext,
          assertSessionAccountCurrent: executionRunAccountAccess.assertCurrent, signal });
      },
      unregisterRunTargets: (runKey) => {
        connectedServiceRuntimeRegistry.unregisterRunKey(runKey);
      },
      finishRunRecovery: async (runKey) => {
        await temporaryThrottleScheduler.finishRun(runKey);
        await params.connectedServiceGroupHomeCleanupScheduler?.cleanupPendingDeletedGroupHomes();
      },
      resolveRunMaterializedRoot: async ({
        runKey,
        agentId,
        parentSessionId,
      }) => {
        const baseDir =
          await resolveExecutionRunMaterializationBaseDir(parentSessionId, runKey);
        return baseDir
          ? resolveConnectedServiceMaterializedRootDir({
              baseDir,
              materializationKey: runKey,
              agentId,
            })
          : null;
      },
      createAdoptedRootCleanup: async ({
        runKey,
        agentId,
        materializedRoot,
        parentSessionId,
      }) => {
        const baseDir =
          await resolveExecutionRunMaterializationBaseDir(parentSessionId, runKey);
        // A retained ordinary marker may already carry its exact root even
        // when its runner is gone. The canonical cleanup owner validates it
        // against the ordinary root; a Bob/unknown root never passes that proof.
        return createAdoptedExecutionRunRootCleanup({
          materializationBaseDir:
            baseDir ?? params.connectedServicesMaterializationBaseDir,
          materializationKey: runKey,
          agentId,
          materializedRoot,
          removeRoot: async (root) => {
            await rm(root, { recursive: true, force: true });
          },
        });
      },
      captureRunnerIdentity: captureExecutionRunConnectedServicesRunnerIdentity,
      acquireAgentPurposeContributions: async ({ agentId }) => {
        const lease = await acquireDaemonPluginRuntimeRegistryLease();
        let catalogEntry;
        try {
          catalogEntry = await lease.registry.acquireAgentCatalogEntry?.(agentId);
        } catch (error) {
          await lease.release();
          throw error;
        }
        return Object.freeze({
          contributions: lease.registry.contributes,
          catalogEntry,
          isCurrent: () =>
            pluginRuntimeController.isRuntimeRegistryCurrent(lease.registry),
          release: lease.release,
        });
      },
      purposeBindingOwner: Object.freeze({
        activatePurposeBindings: async (input, { parentSessionId, requesterSessionBootstrap, requesterSessionRuntimeContext, lentConnectedAccounts, signal }) => {
          if (lentConnectedAccounts) {
            const owner = lentConnectedAccounts.owner ?? (await openLentConnectedAccounts({ ...lentConnectedAccounts,
              reloadController: pluginRuntimeController })).owner;
            return { lease: owner.activatePurposeBindings(input), lentAccountsOwner: owner };
          }
          const context = requesterSessionRuntimeContext ?? await readRequesterHomeWithinActionLifetime(
            () => executionRunAccountAccess.resolve(parentSessionId, requesterSessionBootstrap, signal), signal);
          const release = async () => {
            if (!requesterSessionRuntimeContext) await executionRunAccountAccess.release(context);
          };
          try {
            const activate = context
              ? context.activatePurposeBindings
              : params.activatePurposeBindings;
            if (!activate)
              throw new Error(
                'connected_account_purpose_binding_owner_unavailable',
              );
            await readRequesterHomeWithinActionLifetime(
              () => executionRunAccountAccess.assertCurrent(parentSessionId, context, undefined, signal), signal);
            const lease = await withSessionAccountHome(context, async () =>
              activate(input),
            );
            return { lease, releaseAccountContext: release };
          } catch (error) {
            await release();
            throw error;
          }
        },
      }),
      requestAuthRegistry: connectedAccountRequestAuthRegistry,
      resolveRequestAuthHttpPort: requireConnectedAccountRequestAuthHttpPort,
      createRedactionLease: () => createProviderRedactionLease({ values: [] }),
      clearTerminalCleanupReceipt:
        clearExecutionRunConnectedServicesCleanupReceipt,
    });
  releaseExecutionRunAuthorityForRunnerExit =
    executionRunConnectedServicesBridge.releaseForRunnerExit;
  type EnforcedProviderInputAdmission = {
    kind: 'generation_pending';
    target: ConnectedServiceRuntimeTarget;
    targetWitness: ProviderInputAdmissionTargetWitness;
    readonly epochId: string;
    readonly desired: Readonly<{
      serviceId: ConnectedAccountServiceKey;
      groupId: string;
      profileId: string;
      generation: number;
      credentialRevision: ConnectedServiceCredentialRevisionV1 | null;
    }>;
  };
  type EnforcedUnavailableProviderInputAdmission = {
    kind: 'group_unavailable';
    target: ConnectedServiceRuntimeTarget;
    targetWitness: ProviderInputAdmissionTargetWitness;
    readonly serviceId: ConnectedAccountServiceKey;
    readonly groupId: string;
  };
  type EnforcedCurrentTruthProviderInputAdmission =
    | EnforcedProviderInputAdmission
    | EnforcedUnavailableProviderInputAdmission;
  const enforcedProviderInputAdmissions = new Map<
    string,
    EnforcedProviderInputAdmission
  >();
  const enforcedUnavailableProviderInputAdmissions = new Map<
    string,
    EnforcedUnavailableProviderInputAdmission
  >();
  const pendingProviderInputAdmissionsByEpochId = new Map<
    string,
    EnforcedProviderInputAdmission
  >();
  const providerInputAdmissionRecords =
    createProviderInputAdmissionRecordTracker<EnforcedCurrentTruthProviderInputAdmission>();
  const providerInputAdmissionScopeKey = (
    sessionId: string,
    serviceId: string,
    groupId: string,
  ) => `${sessionId}\0${serviceId}\0${groupId}`;
  const registeredTargetMatchesProviderInputAdmission = (
    target: ConnectedServiceRuntimeTarget,
    admission: EnforcedProviderInputAdmission,
  ): boolean => {
    const exactSelection = target.connectedServiceSelections.some(
      (selection) =>
        selection.serviceId === admission.desired.serviceId &&
        selection.kind === 'group' &&
        selection.groupId === admission.desired.groupId &&
        selection.activeProfileId === admission.desired.profileId &&
        selection.generation === admission.desired.generation &&
        selection.credentialRevision === admission.desired.credentialRevision,
    );
    return target.activeBindings.some(
      (binding) =>
        binding.serviceId === admission.desired.serviceId &&
        binding.groupId === admission.desired.groupId &&
        binding.profileId === admission.desired.profileId &&
        binding.groupGeneration === admission.desired.generation &&
        // The live binding is retained for legacy readers, but admission
        // transfer is authorized only by the post-hot-apply selection's
        // exact revision—not by a null binding revision.
        (binding.credentialRevision === admission.desired.credentialRevision ||
          exactSelection),
    );
  };
  advanceProviderInputAdmissionsAfterHotApplyRegistration = ({
    previousTarget,
    registeredTarget,
  }) => {
    if (
      !previousTarget ||
      registeredTarget.pid !== previousTarget.pid ||
      registeredTarget.sessionId !== previousTarget.sessionId
    )
      return;
    const registeredWitness =
      captureProviderInputAdmissionTargetWitness(registeredTarget);
    if (
      !registeredWitness ||
      !isCurrentProviderInputAdmissionTarget(registeredWitness)
    )
      return;
    for (const admission of pendingProviderInputAdmissionsByEpochId.values()) {
      if (
        admission.target !== previousTarget ||
        admission.targetWitness.targetReference !== previousTarget ||
        admission.targetWitness.runtimeIdentityKey !==
          previousTarget.runtimeIdentityKey ||
        admission.targetWitness.revision !== previousTarget.revision ||
        !registeredTargetMatchesProviderInputAdmission(
          registeredTarget,
          admission,
        )
      )
        continue;
      admission.target = registeredTarget;
      admission.targetWitness = registeredWitness;
    }
    for (const [
      scopeKey,
      admission,
    ] of enforcedUnavailableProviderInputAdmissions) {
      if (
        admission.target !== previousTarget ||
        admission.targetWitness.targetReference !== previousTarget ||
        admission.targetWitness.runtimeIdentityKey !==
          previousTarget.runtimeIdentityKey ||
        admission.targetWitness.revision !== previousTarget.revision
      )
        continue;
      enforcedUnavailableProviderInputAdmissions.set(scopeKey, {
        ...admission,
        target: registeredTarget,
        targetWitness: registeredWitness,
      });
    }
  };
  const resolveSharedGenerationTargetMaterializedEnv = async (
    input: Readonly<{
      ownerId: CatalogAgentId;
      tracked: TrackedSession | null;
      accountContext?: RequesterSessionRuntimeContext | null;
      target: Readonly<{
        serviceId: ConnectedAccountServiceKey;
        groupId: string;
        profileId: string;
        generation: number;
      }>;
    }>,
  ): Promise<Readonly<Record<string, string>> | null> => {
    if (input.tracked) {
      return input.tracked.spawnOptions?.environmentVariables ?? {};
    }
    const descriptor = await getConnectedServiceStateSharingDescriptor(
      input.ownerId,
    ).catch(() => null);
    if (
      descriptor?.providerSupportStatus !== 'supported' ||
      !descriptor.nativeHome
    ) {
      return null;
    }
    const legacyServiceId =
      resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
        input.target.serviceId,
      );
    if (!legacyServiceId) return null;
    const materializedRoot = await readCurrentCatalogHook(input.ownerId, entry => resolveConnectedServiceMaterializedHomeRoot(
      input.ownerId,
      {
        activeServerDir:
          input.accountContext?.activeServerDir ??
          configuration.activeServerDir,
        serviceId: legacyServiceId,
        profileId: input.target.profileId,
        selection: {
          kind: 'group',
          serviceId: input.target.serviceId,
          groupId: input.target.groupId,
          activeProfileId: input.target.profileId,
          fallbackProfileId: input.target.profileId,
          generation: input.target.generation,
          policy: null,
        },
      },
      entry,
    ));
    return materializedRoot
      ? { [descriptor.nativeHome.environmentKey]: materializedRoot,
          [HAPPIER_CONNECTED_SERVICE_TARGET_MATERIALIZED_ROOT_ENV_KEY]: materializedRoot }
      : null;
  };
  const createDurableGenerationConsumer = (
    options?: Readonly<{
      accountContext?: RequesterSessionRuntimeContext | null;
      sessionId?: string;
      qualifiedPoolChanges?: ReadonlySet<ConnectedAccountServiceKey>;
    }>,
  ) => {
    const accountContext = options?.accountContext ?? null;
    const sessionCredentials =
      accountContext?.bootstrap.credentials ?? params.credentials;
    const sessionApi = accountContext?.api ?? params.api;
    const sessionRuntimeRegistry = accountContext
      ? accountContext.connectedServiceRuntimeRegistry
      : connectedServiceRuntimeRegistry;
    if (!sessionRuntimeRegistry)
      throw new Error('requester_session_runtime_owner_unavailable');
    const resolveSessionProjection = async () => {
      if (!accountContext)
        return (
          latestConnectedServiceProjectionSnapshot ??
          (await fetchConnectedServiceProjectionSnapshot())
        );
      if (!options?.sessionId) throw new Error('requester_session_not_current');
      await assertSessionAccountCurrent(options.sessionId, accountContext);
      return await fetchConnectedServiceProjectionSnapshot(
        undefined,
        options.sessionId,
      );
    };
    const enforceGenerationProviderInputAdmissions = async (
      input: Readonly<{
        target: Readonly<{
          serviceId: ConnectedAccountServiceKey;
          groupId: string;
          profileId: string;
          generation: number;
          credentialRevision: ConnectedServiceCredentialRevisionV1 | null;
        }>;
        sessionIds: readonly string[];
        executionAuthority: ConnectedServiceGenerationExecutionAuthority;
      }>,
    ): Promise<
      | Readonly<{
          status: 'ready';
          admissionsBySessionId: Map<
            string,
            EnforcedCurrentTruthProviderInputAdmission
          >;
        }>
      | Readonly<{
          status: 'failed';
          result: Readonly<{
            reconciliationDisposition: 'failed';
            errorCode: string;
          }>;
        }>
    > => {
      for (const sessionId of input.sessionIds)
        await assertSessionAccountCurrent(sessionId, accountContext);
      const admissionsBySessionId = new Map<
        string,
        EnforcedCurrentTruthProviderInputAdmission
      >();
      for (const sessionId of input.sessionIds) {
        const unavailable = enforcedUnavailableProviderInputAdmissions.get(
          providerInputAdmissionScopeKey(
            sessionId,
            input.target.serviceId,
            input.target.groupId,
          ),
        );
        if (
          unavailable &&
          isCurrentProviderInputAdmissionTarget(unavailable.targetWitness)
        ) {
          admissionsBySessionId.set(sessionId, unavailable);
        }
      }
      if (input.executionAuthority === 'passive_projection') {
        return { status: 'ready', admissionsBySessionId };
      }
      for (const sessionId of input.sessionIds) {
        if (admissionsBySessionId.get(sessionId)?.kind === 'group_unavailable')
          continue;
        const admissionTarget =
          sessionRuntimeRegistry.getBySessionId(sessionId);
        if (!admissionTarget) continue;
        const targetWitness =
          captureProviderInputAdmissionTargetWitness(admissionTarget);
        if (!targetWitness) {
          return {
            status: 'failed',
            result: {
              reconciliationDisposition: 'failed',
              errorCode: 'provider_input_admission_target_released',
            },
          };
        }
        const epochId = buildProviderInputGenerationEpochId({
          runtimeIdentityKey: admissionTarget.runtimeIdentityKey,
          targetRevision: admissionTarget.revision,
          serviceId: input.target.serviceId,
          groupId: input.target.groupId,
          desired: {
            profileId: input.target.profileId,
            generation: input.target.generation,
            credentialRevision: input.target.credentialRevision,
          },
        });
        const admissionOutcome = await requestProviderInputAdmissionForTarget(
          admissionTarget,
          {
            action: 'enforce',
            reason: 'generation_pending',
            serviceId: input.target.serviceId,
            groupId: input.target.groupId,
            epochId,
          },
          targetWitness,
        );
        if (admissionOutcome.status === 'cancelled') {
          return {
            status: 'failed',
            result: {
              reconciliationDisposition: 'failed',
              errorCode: 'provider_input_admission_cancelled',
            },
          };
        }
        const enforcedAdmission = {
          kind: 'generation_pending' as const,
          target: admissionTarget,
          targetWitness,
          epochId,
          desired: input.target,
        };
        admissionsBySessionId.set(sessionId, enforcedAdmission);
        enforcedProviderInputAdmissions.set(
          providerInputAdmissionScopeKey(
            sessionId,
            input.target.serviceId,
            input.target.groupId,
          ),
          enforcedAdmission,
        );
        pendingProviderInputAdmissionsByEpochId.set(epochId, enforcedAdmission);
      }
      return { status: 'ready', admissionsBySessionId };
    };
    const recordGenerationProviderInputAdmissions = (
      input: Readonly<{
        admissionsBySessionId: ReadonlyMap<
          string,
          EnforcedCurrentTruthProviderInputAdmission
        >;
        adoptedTarget: object;
      }>,
    ): void => {
      for (const [sessionId, admission] of input.admissionsBySessionId) {
        providerInputAdmissionRecords.record({
          sessionId,
          adoptedTarget: input.adoptedTarget,
          record: admission,
        });
      }
    };
    return new ConnectedServiceAuthGroupGenerationConsumer({
      onRecipientApplied: (applied) => {
        // A recovery may apply a generation itself, so its wake must run outside this application.
        void runtimeAuthRecoveryScheduler.wakeAfterPoolSwitch(applied).catch(error =>
          logger.warn('[DAEMON RUN] Usage-limit check after a pool switch failed', serializeAxiosErrorForLog(error)));
      },
      enforceGroupUnavailable: async ({ sessionId, serviceId, groupId }) => {
        await assertSessionAccountCurrent(sessionId, accountContext);
        const target = sessionRuntimeRegistry.getBySessionId(sessionId);
        if (!target) return;
        const targetWitness =
          captureProviderInputAdmissionTargetWitness(target);
        if (!targetWitness)
          throw new Error('provider_input_admission_target_released');
        const outcome = await requestProviderInputAdmissionForTarget(
          target,
          {
            action: 'enforce',
            reason: 'group_unavailable',
            serviceId,
            groupId,
          },
          targetWitness,
        );
        if (outcome.status === 'cancelled')
          throw new Error('provider_input_admission_cancelled');
        enforcedUnavailableProviderInputAdmissions.set(
          providerInputAdmissionScopeKey(sessionId, serviceId, groupId),
          {
            kind: 'group_unavailable',
            target,
            targetWitness,
            serviceId,
            groupId,
          },
        );
      },
      clearAdoptedGeneration: async (pending) => {
        const adopted = pending.providerAdoptedTarget;
        if (adopted.credentialRevision === null) {
          throw new Error('credential_revision_missing');
        }
        await assertSessionAccountCurrent(pending.sessionId, accountContext);
        const current = options?.qualifiedPoolChanges?.has(adopted.serviceId)
          ? await readQualifiedConnectedServiceAuthGroup({
              serviceId: adopted.serviceId,
              groupId: adopted.groupId,
              sessionId: pending.sessionId,
              accountContext,
            }).then(group => group && { activeProfileId: group.activeConnectedAccountId, generation: group.generation })
          : (await resolveSessionProjection()).groups.find(
              (group) => group.serviceId === adopted.serviceId && group.groupId === adopted.groupId,
            );
        const admissionKey = providerInputAdmissionScopeKey(
          pending.sessionId,
          adopted.serviceId,
          adopted.groupId,
        );
        const recordedAdmission = providerInputAdmissionRecords.read({
          sessionId: pending.sessionId,
          adoptedTarget: adopted,
        });
        const scopedAdmission =
          enforcedProviderInputAdmissions.get(admissionKey);
        const unavailableAdmission =
          enforcedUnavailableProviderInputAdmissions.get(admissionKey);
        let admission =
          recordedAdmission ??
          (scopedAdmission &&
          scopedAdmission.desired.serviceId === adopted.serviceId &&
          scopedAdmission.desired.groupId === adopted.groupId &&
          scopedAdmission.desired.profileId === adopted.profileId &&
          scopedAdmission.desired.generation === adopted.generation &&
          scopedAdmission.desired.credentialRevision ===
            adopted.credentialRevision
            ? scopedAdmission
            : unavailableAdmission);
        if (
          !current ||
          current.activeProfileId !== adopted.profileId ||
          current.generation !== adopted.generation
        )
          throw new Error('provider_adoption_authoritative_fence_superseded');
        if (admission && !sessionRuntimeRegistry.resolveExactSessionGroupApplicationTarget(admission.target)) {
          return { status: 'superseded' as const };
        }
        const settledRuntimeTarget =
          sessionRuntimeRegistry.adoptExactGroupApplicationForSession({
            sessionId: pending.sessionId,
            serviceId: adopted.serviceId,
            groupId: adopted.groupId,
            profileId: adopted.profileId,
            generation: adopted.generation,
            credentialRevision: adopted.credentialRevision,
          });
        if (!settledRuntimeTarget) {
          throw new Error('provider_adoption_runtime_binding_unavailable');
        }
        try {
          await persistSessionConnectedServiceBindings({
            token: sessionCredentials.token, credentials: sessionCredentials, sessionId: pending.sessionId,
            providerObservedAccount: { serviceId: adopted.serviceId, groupId: adopted.groupId, profileId: adopted.profileId },
            isCurrent: async () => {
              await assertSessionAccountCurrent(pending.sessionId, accountContext);
              return sessionRuntimeRegistry.getBySessionId(pending.sessionId) === settledRuntimeTarget;
            },
          });
        } catch (error) {
          logger.warn('[ConnectedServices] Applied account metadata publication failed', {
            sessionId: pending.sessionId, error: serializeAxiosErrorForLog(error),
          });
        }
        if (
          admission &&
          !isCurrentProviderInputAdmissionTarget(admission.targetWitness)
        ) {
          const currentTarget = sessionRuntimeRegistry.resolveExactSessionGroupApplicationTarget(admission.target);
          const currentWitness = currentTarget
            ? captureProviderInputAdmissionTargetWitness(currentTarget)
            : null;
          const currentTargetMatchesAdopted =
            currentTarget?.activeBindings.some(
              (binding) =>
                binding.serviceId === adopted.serviceId &&
                binding.groupId === adopted.groupId &&
                binding.profileId === adopted.profileId &&
                binding.groupGeneration === adopted.generation &&
                binding.credentialRevision === adopted.credentialRevision,
            ) === true;
          if (
            currentTarget &&
            currentWitness &&
            admission.target.pid === currentTarget.pid &&
            currentTargetMatchesAdopted
          ) {
            if (admission.kind === 'generation_pending') {
              admission.target = currentTarget;
              admission.targetWitness = currentWitness;
            } else {
              admission = {
                ...admission,
                target: currentTarget,
                targetWitness: currentWitness,
              };
              enforcedUnavailableProviderInputAdmissions.set(
                admissionKey,
                admission,
              );
            }
            providerInputAdmissionRecords.record({
              sessionId: pending.sessionId,
              adoptedTarget: adopted,
              record: admission,
            });
          }
        }
        const releaseAdmissionRecord = () => {
          if (!admission) return;
          providerInputAdmissionRecords.delete({
            sessionId: pending.sessionId,
            adoptedTarget: adopted,
          });
          if (
            admission.kind === 'generation_pending' &&
            pendingProviderInputAdmissionsByEpochId.get(admission.epochId) ===
              admission
          ) {
            pendingProviderInputAdmissionsByEpochId.delete(admission.epochId);
          }
          if (
            admission.kind === 'generation_pending' &&
            enforcedProviderInputAdmissions.get(admissionKey) === admission
          ) {
            enforcedProviderInputAdmissions.delete(admissionKey);
          }
          if (
            admission.kind === 'group_unavailable' &&
            enforcedUnavailableProviderInputAdmissions.get(admissionKey) ===
              admission
          ) {
            enforcedUnavailableProviderInputAdmissions.delete(admissionKey);
          }
        };
        const clearResult =
          await clearProviderInputAdmissionAfterDurableAdoption({
            verifyAdoptionStillCurrent: () =>
              !admission ||
              isCurrentProviderInputAdmissionTarget(admission.targetWitness),
            // Current projection + exact provider proof are the canonical adoption fence.
            // Pending generation state is runtime-local, so there is no offline session row to clear.
            clearDurableAdoption: async () => ({ status: 'cleared' as const }),
            hasOutstandingRunnerAdmission: () =>
              admission !== undefined &&
              isCurrentProviderInputAdmissionTarget(admission.targetWitness) &&
              enforcedProviderInputAdmissions.get(admissionKey) === admission,
            clearRunnerAdmission: async () => {
              const runtimeTarget =
                admission?.target ??
                sessionRuntimeRegistry.getBySessionId(pending.sessionId);
              if (!runtimeTarget) return;
              if (admission) {
                const clearOutcome =
                  await requestProviderInputAdmissionForTarget(
                    runtimeTarget,
                    {
                      action: 'clear',
                      serviceId: adopted.serviceId,
                      groupId: adopted.groupId,
                      applicationSettled: true,
                      ...(admission.kind === 'generation_pending'
                        ? { epochId: admission.epochId }
                        : {}),
                    },
                    admission.targetWitness,
                  );
                if (clearOutcome.status === 'cancelled') {
                  throw new Error('provider_input_admission_cancelled');
                }
                if (clearOutcome.value.status === 'enforced') {
                  throw new Error(
                    'provider_input_admission_clear_invalid_response',
                  );
                }
                if (clearOutcome.value.status === 'not_matched') {
                  releaseAdmissionRecord();
                  return { status: 'not_matched' as const };
                }
                releaseAdmissionRecord();
                return { status: 'cleared' as const };
              }
              await requestProviderInputAdmissionForTarget(runtimeTarget, {
                action: 'clear',
                serviceId: adopted.serviceId,
                groupId: adopted.groupId,
                applicationSettled: true,
              });
              return { status: 'cleared' as const };
            },
          });
        if (clearResult.status === 'superseded') releaseAdmissionRecord();
        return clearResult;
      },
      verifySharedGenerationApplication: async ({
        sessionId,
        committedGeneration,
        applicationOwnerId,
      }) => {
        await assertSessionAccountCurrent(sessionId, accountContext);
        const tracked = findTrackedSessionByHappySessionId(
          params.trackedSessionsByKey.values(),
          sessionId,
        );
        const trackedAgentId = resolveTrackedSessionCatalogAgentId(tracked);
        if (tracked && trackedAgentId !== applicationOwnerId) return null;
        const agentId =
          trackedAgentId ?? (applicationOwnerId as CatalogAgentId);
        const targetMaterializedEnv =
          await resolveSharedGenerationTargetMaterializedEnv({
            ownerId: agentId,
            accountContext,
            tracked,
            target: committedGeneration.decisionCommittedTarget,
          });
        if (!targetMaterializedEnv) return null;
        return await resolveSharedGenerationApplicationProof({
          agentId,
          targetMaterializedEnv,
          committedGeneration,
          resolveCredentialResolution: async (binding) => {
            const legacyServiceId =
              resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
                binding.serviceId,
              );
            if (!legacyServiceId) return null;
            const resolutions =
              await resolveConnectedServiceCredentialResolutions({
                credentials: sessionCredentials,
                api: sessionApi,
                bindings: [{ ...binding, serviceId: legacyServiceId }],
              });
            const resolution = resolutions.get(legacyServiceId) ?? null;
            return resolution?.revisionSemantics === 'revisioned'
              ? resolution
              : null;
          },
          resolveRuntimeAuthAdapter: async (resolvedAgentId) =>
            await getConnectedServiceRuntimeAuthAdapter(
              resolvedAgentId as CatalogAgentId,
            ),
        });
      },
      resolveGenerationApplicationScope: async ({
        sessionId,
        serviceId,
        applicationOwnerId,
      }) => {
        await assertSessionAccountCurrent(sessionId, accountContext);
        const tracked = findTrackedSessionByHappySessionId(
          params.trackedSessionsByKey.values(),
          sessionId,
        );
        return await readSessionApplicationScope(tracked, serviceId, applicationOwnerId);
      },
      applySharedGenerationApplication: async ({
        representativeSessionId,
        applicationOwnerId,
        applicationCohortSessionIds,
        committedGeneration,
        executionAuthority,
      }) => {
        const target = committedGeneration.decisionCommittedTarget;
        const admissions = await enforceGenerationProviderInputAdmissions({
          target,
          sessionIds: [...new Set(applicationCohortSessionIds)],
          executionAuthority,
        });
        if (admissions.status === 'failed') return admissions.result;
        const legacyTargetServiceId =
          resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
            target.serviceId,
          );
        if (!legacyTargetServiceId) {
          return {
            reconciliationDisposition: 'failed',
            errorCode: 'shared_generation_application_unavailable',
          };
        }
        const ownerId = applicationOwnerId as CatalogAgentId;
        const scope = await resolveConnectedServiceGenerationApplicationScope(
          target.serviceId,
          ownerId,
        );
        if (
          scope.status !== 'supported' ||
          scope.scope !== 'shared_group_auth_surface'
        ) {
          return {
            reconciliationDisposition: 'failed',
            errorCode: 'shared_generation_application_unavailable',
          };
        }
        const resolutions = await resolveConnectedServiceCredentialResolutions({
          credentials: sessionCredentials,
          api: sessionApi,
          bindings: [
            { serviceId: legacyTargetServiceId, profileId: target.profileId },
          ],
        }).catch(() => {
          logger.warn('[Connected Services] credential_revision_read_failed');
          return null;
        });
        const resolution = resolutions?.get(legacyTargetServiceId) ?? null;
        if (
          !resolution ||
          resolution.revisionSemantics !== 'revisioned'
        ) {
          return {
            reconciliationDisposition: 'failed',
            errorCode: 'credential_revision_missing',
          };
        }
        const targetMaterializedEnv =
          await resolveSharedGenerationTargetMaterializedEnv({
            ownerId,
            accountContext,
            tracked: null,
            target,
          });
        const adapter = await getConnectedServiceRuntimeAuthAdapter(
          ownerId,
        ).catch(() => {
          logger.warn('[Connected Services] runtime_auth_adapter_unavailable');
          return null;
        });
        if (!targetMaterializedEnv || !adapter?.hotApply) {
          return {
            reconciliationDisposition: 'failed',
            errorCode: 'shared_generation_application_unavailable',
          };
        }
        const targetMaterializedRoot =
          resolveConnectedServiceTargetMaterializedRoot({
            agentId: ownerId,
            targetMaterializedEnv,
          });
        const nativeHome = targetMaterializedRoot
          ? await createConnectedServiceRuntimeAuthNativeHome({
              agentId: ownerId,
              root: targetMaterializedRoot,
            })
          : null;
        const supersedingTargetObservation: {
          authoritativeTarget?: Readonly<{
            profileId: string;
            generation: number;
            credentialRevision: ConnectedServiceCredentialRevisionV1 | null;
          }>;
        } = {};
        const applied = await adapter
          .hotApply({
            target: { agentId: ownerId },
            selection: {
              serviceId: target.serviceId,
              groupId: target.groupId,
              activeProfileId: target.profileId,
              profileId: target.profileId,
              groupGeneration: target.generation,
              credentialRevision: resolution.credentialRevision,
            },
            credential: resolution.record,
            ...(nativeHome ? { nativeHome } : {}),
            validateCurrentBeforeMutation: async () => {
              const currentness =
                await validateConnectedServiceGroupMutationCurrentness(
                  {
                    serviceId: target.serviceId,
                    groupId: target.groupId,
                    profileId: target.profileId,
                    generation: target.generation,
                    credentialRevision: resolution.credentialRevision,
                  },
                  representativeSessionId,
                );
              if (
                currentness.current === false &&
                'authoritativeTarget' in currentness &&
                currentness.authoritativeTarget
              ) {
                supersedingTargetObservation.authoritativeTarget =
                  currentness.authoritativeTarget;
              }
              return currentness;
            },
          })
          .catch(() => {
            logger.warn('[Connected Services] shared_generation_application_failed');
            return null;
          });
        if (!applied?.applied) {
          const authoritativeTarget =
            supersedingTargetObservation.authoritativeTarget;
          if (
            applied?.status === 'superseded_after_apply' &&
            authoritativeTarget
          ) {
            if (authoritativeTarget.generation === target.generation && target.credentialRevision !== null
              && authoritativeTarget.credentialRevision === null) {
              return { reconciliationDisposition: 'failed', errorCode: 'superseded_authoritative_revision_missing' };
            }
            const decisionCommittedTarget = { ...target, ...authoritativeTarget };
            return { reconciliationDisposition: 'superseded_after_apply', errorCode: null,
              authoritativeGeneration: buildConnectedServiceAuthGroupCommittedGenerationFact({
                decisionId: buildConnectedServiceAuthGroupTargetEpochIdentity(decisionCommittedTarget),
                provenance: 'reconciliation', requestedTarget: { profileId: authoritativeTarget.profileId },
                decisionCommittedTarget,
              }) };
          }
          return {
            reconciliationDisposition: 'failed',
            errorCode:
              typeof applied?.reason === 'string'
                ? applied.reason
                : 'shared_generation_application_unverified',
          };
        }
        const adopted = await resolveSharedGenerationApplicationProof({
          agentId: ownerId,
          targetMaterializedEnv,
          committedGeneration,
          resolveCredentialResolution: async () => resolution,
          resolveRuntimeAuthAdapter: async () => adapter,
        });
        if (!adopted) {
          return {
            reconciliationDisposition: 'failed',
            errorCode: 'shared_generation_application_unverified',
          };
        }
        recordGenerationProviderInputAdmissions({
          admissionsBySessionId: admissions.admissionsBySessionId,
          adoptedTarget: adopted,
        });
        return {
          reconciliationDisposition: 'converged',
          errorCode: null,
          providerAdoptedTarget: adopted,
        };
      },
      applyCommittedGeneration: async ({
        sessionId,
        committedGeneration,
        generationApplyReason,
        executionAuthority,
        applicationOwnerId,
        applicationCohortSessionIds,
      }) => {
        const target = committedGeneration.decisionCommittedTarget;
        const admissionSessionIds = [
          ...new Set(applicationCohortSessionIds ?? [sessionId]),
        ];
        const admissions = await enforceGenerationProviderInputAdmissions({
          target,
          sessionIds: admissionSessionIds,
          executionAuthority,
        });
        if (admissions.status === 'failed') return admissions.result;
        const tracked = findTrackedSessionByHappySessionId(
          params.trackedSessionsByKey.values(),
          sessionId,
        );
        if (!tracked)
          return {
            reconciliationDisposition: 'failed',
            errorCode: 'session_not_found',
          };
        const result =
          await connectedServiceAuthGroupPreTurnSwitchCoordinator.applyCommittedGeneration(
            {
              sessionId,
              serviceId: target.serviceId,
              groupId: target.groupId,
              activeProfileId: target.profileId,
              generation: target.generation,
              credentialRevision: target.credentialRevision,
              reason: generationApplyReason,
              allowRestart: executionAuthority !== 'passive_projection',
              executionAuthority,
            },
          );
        if (result.providerAdoptedTarget) {
          recordGenerationProviderInputAdmissions({
            admissionsBySessionId: admissions.admissionsBySessionId,
            adoptedTarget: result.providerAdoptedTarget,
          });
        }
        return result;
      },
    });
  };
  const consumeCommittedAuthGroupGeneration = async (
    input: Parameters<
      ConnectedServiceAuthGroupGenerationConsumer['consume']
    >[0],
  ) => {
    return await withSessionAccountContext(input.sessions[0]?.sessionId ?? null, async (accountContext) => {
      for (const session of input.sessions)
        await assertSessionAccountCurrent(session.sessionId, accountContext);
      return await withSessionAccountHome(accountContext, () =>
        createDurableGenerationConsumer({
          accountContext,
          sessionId: input.sessions[0]?.sessionId,
        }).consume(input),
      );
    });
  };
  const runtimeGenerationTarget = (
    target: ReturnType<ConnectedServiceRuntimeRegistry['listTargets']>[number],
  ) => ({
    sessionId: target.sessionId,
    agentId: target.agentId,
    connectedServiceMaterializationIdentityV1:
      target.connectedServiceMaterializationIdentityV1,
    connectedServicesBindingsRaw: target.connectedServicesBindingsRaw,
    isCurrent: () => resolveCurrentRuntimeGenerationTarget(target) !== null,
    activeBindings: target.activeBindings.map((binding) => ({
      serviceId: binding.serviceId,
      groupId: binding.groupId,
      profileId: binding.profileId,
      generation: binding.groupGeneration,
      credentialRevision: binding.credentialRevision,
    })),
  });
  const isCurrentRuntimeGenerationTarget = (
    target: ConnectedServiceRuntimeTarget,
  ): boolean => {
    // Exit settlement can retain a tracked entry after its purpose lease is
    // disposed, or remove it before unregistering the target. Registry
    // membership alone cannot authorize Session rematerialization.
    if (!connectedServiceRuntimeRegistry.isRunTarget(target)) {
      const tracked = trackedSessionOnProcess(params.trackedSessionsByKey, target.pid, target.sessionId);
      if (!tracked || tracked.reportMarkerCustody?.retiring === true) return false;
    }
    return connectedServiceRuntimeRegistry
      .listTargets()
      .some((candidate) => candidate === target);
  };
  const reconciledProjectionByRuntimeTarget = new WeakMap<
    ConnectedServiceRuntimeTarget,
    ConnectedServiceProjectionSnapshot
  >();
  const resolveCurrentRuntimeGenerationTarget = (target: ConnectedServiceRuntimeTarget): ConnectedServiceRuntimeTarget | null => {
    if (connectedServiceRuntimeRegistry.isRunTarget(target)) {
      return isCurrentRuntimeGenerationTarget(target) ? target : null;
    }
    const current = connectedServiceRuntimeRegistry.resolveExactSessionGroupApplicationTarget(target);
    return current && isCurrentRuntimeGenerationTarget(current) ? current : null;
  };
  const stampRuntimeTargetReconciledProjection = (
    target: ConnectedServiceRuntimeTarget, projection: ConnectedServiceProjectionSnapshot,
  ): void => {
    const current = resolveCurrentRuntimeGenerationTarget(target);
    if (current) reconciledProjectionByRuntimeTarget.set(current, projection);
  };
  let runtimeTargetReconciliationTail: Promise<void> = Promise.resolve();
  const reconcileDirectCredentialProjectionForTargets = async (
    projectionSnapshot: ConnectedServiceProjectionSnapshot,
    targets: ReadonlyArray<ConnectedServiceRuntimeTarget>,
    executionAuthority: ConnectedServicesProjectionNotification['executionAuthority'],
    signal?: AbortSignal,
    accountContext: RequesterSessionRuntimeContext | null = null,
  ): Promise<void> => {
    const runtimeRegistry = accountContext
      ? accountContext.connectedServiceRuntimeRegistry
      : ownedConnectedServiceRuntimeRegistry;
    await reconcileConnectedServiceDirectCredentialRevisions({
      projectsService: projectionSnapshot.projectsService,
      credentialRevisions: projectionSnapshot.credentialRevisions,
      resolveCredentialPresence: projectionSnapshot.resolveCredentialPresence,
      listRuntimeTargets: () =>
        targets
          .filter((target) => runtimeRegistry?.isSessionTarget(target) === true
            || runtimeRegistry?.isRunTarget(target) === true)
          .map(runtimeGenerationTarget),
      applyLiveCredentialRevision: async (input) => {
        if (accountContext && !(await accountContext.isCurrent()))
          throw new Error('requester_session_not_current');
        await applyConnectedServiceProjectionCredentialUpdate({
          input,
          listRuntimeTargets: () =>
            runtimeRegistry?.listRefreshTargets() ?? [],
          stopSession,
          getRefreshCoordinator: () =>
            accountContext
              ? (accountContext.connectedServiceRefreshCoordinator ?? null)
              : params.getConnectedServiceRefreshCoordinator(),
        });
      },
      executionAuthority,
      ...(signal ? { signal } : {}),
    });
  };
  const reconcileRuntimeTargetGenerationForTarget = async (
    target: ConnectedServiceRuntimeTarget,
    sessionMetadata?: Readonly<Record<string, unknown>>,
    requireFreshProjection = false,
    reconcileDirectCredentialProjection = true,
    executionAuthority: ConnectedServiceGenerationExecutionAuthority = 'passive_projection',
    qualifiedPoolChanges?: ReadonlySet<ConnectedAccountServiceKey>,
    signal?: AbortSignal,
  ): Promise<void> => {
    // Execution runs have no proven in-place generation-apply capability. Their exact run-key
    // pre-effect admission fence owns current-generation enforcement, so a retained parent
    // sessionId must never route the run through parent metadata or the session consumer.
    if (connectedServiceRuntimeRegistry.isRunTarget(target)) return;
    const sessionId = target.sessionId;
    if (!sessionId || !resolveCurrentRuntimeGenerationTarget(target)) return;
    // Its accounts were lent at its start; no Account here holds a newer generation of them.
    if (keepsAccountContentClosed(findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId),
      params.externalActionAccountId)) return;
    return await withSessionAccountContext(sessionId, async (accountContext) =>
      await withSessionAccountHome(accountContext, async () => {
        // A fresh/manual generation application already owns this exact runtime transition.
        // Its hot-apply registration emits a registry notification before adoption is cleared;
        // do not start a competing passive consumer that can clear the same runner admission.
        if (
          executionAuthority === 'passive_projection' &&
          [...pendingProviderInputAdmissionsByEpochId.values()].some(
            (admission) => admission.target === target,
          )
        ) {
          return;
        }
        const projectionBoundary =
          await continueProviderInputAdmissionReconciliationAfterLifecycleFence({
            isCancelled: () =>
              shutdownCancellationDomains.daemonWorkSignal.aborted ||
              isRuntimePublicationQuiescing(),
            continueReconciliation: async () =>
              accountContext
                ? await fetchConnectedServiceProjectionSnapshot(
                    undefined,
                    sessionId,
                  )
                : requireFreshProjection
                  ? await fetchConnectedServiceProjectionSnapshot()
                  : (latestConnectedServiceProjectionSnapshot ??
                    (await fetchConnectedServiceProjectionSnapshot())),
          });
        if (projectionBoundary.status === 'cancelled') return;
        const projectionSnapshot = projectionBoundary.value;
        const currentTarget = resolveCurrentRuntimeGenerationTarget(target);
        if (!currentTarget) return;
        target = currentTarget;
        if (
          executionAuthority === 'passive_projection' &&
          reconciledProjectionByRuntimeTarget.get(target) === projectionSnapshot
        )
          return;
        const projectsService = (serviceId: ConnectedAccountServiceKey) =>
          qualifiedPoolChanges?.has(serviceId) === true || projectionSnapshot.projectsService(serviceId);
        let effectiveSessionMetadata = sessionMetadata;
        if (!effectiveSessionMetadata && hasConnectedServiceAuthGroupGenerationScope(
          runtimeGenerationTarget(target), projectsService,
        )) {
          const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
          const [rawSession, accountEncryptionCurrentness] = await Promise.all([
            fetchSessionByIdCompat({ reason: 'session-control',
              token: credentials.token,
              sessionId,
              projection: SESSION_DETAIL_RUNTIME_SNAPSHOT_PROJECTION,
            }),
            readAccountEncryptionCurrentnessForRead({ credentials, token: credentials.token }),
          ]);
          effectiveSessionMetadata = rawSession
            ? (tryDecryptSessionOwnerMetadataView({
                credentials:
                  accountContext?.bootstrap.credentials ?? params.credentials,
                rawSession,
                accountEncryptionMode: accountEncryptionCurrentness.mode,
              }) ?? undefined)
            : undefined;
        }
        const currentBeforeReconciliation = resolveCurrentRuntimeGenerationTarget(target);
        if (
          !currentBeforeReconciliation ||
          (!accountContext && !qualifiedPoolChanges &&
            latestConnectedServiceProjectionSnapshot !== projectionSnapshot)
        )
          return;
        target = currentBeforeReconciliation;
        if (executionAuthority === 'passive_projection'
          && reconciledProjectionByRuntimeTarget.get(target) === projectionSnapshot) return;
        const providerAdoptedTargets = effectiveSessionMetadata
          ? readConnectedServiceProviderAdoptedAuthGroupGenerationsFromMetadata(
              effectiveSessionMetadata,
            ).map((entry) => entry.providerAdoptedTarget)
          : [];
        const generationTarget = runtimeGenerationTarget(target);
        // A named V4 change only carries the service. In particular, omission from
        // the legacy Account profile is not evidence that the qualified pool is empty.
        const qualifiedGroups = new Map<ConnectedAccountServiceKey, ConnectedServiceProjectionSnapshot['groups']>();
        const qualifiedCredentials = new Map<ConnectedAccountServiceKey, Map<string, string | null>>();
        const qualifiedApi = accountContext?.qualifiedConnectedAccountApi ?? qualifiedConnectedAccountApi;
        await Promise.all([...qualifiedPoolChanges ?? []].map(async (serviceId) => {
          const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(serviceId);
          const groupIds = new Set([
            ...parseConnectedServiceBindingSelections(generationTarget.connectedServicesBindingsRaw).flatMap(
              selection => selection.kind === 'group' && selection.serviceId === serviceId ? [selection.groupId] : [],
            ),
            ...generationTarget.activeBindings.flatMap(
              binding => binding.serviceId === serviceId && binding.groupId ? [binding.groupId] : [],
            ),
          ]);
          if (!service || groupIds.size === 0) return;
          const groups = await Promise.all([...groupIds].map(groupId => qualifiedApi.readGroup({ service, groupId, signal })));
          qualifiedGroups.set(serviceId, groups.flatMap(group => group ? [{
            serviceId, groupId: group.ref.groupId, activeProfileId: group.activeConnectedAccountId, generation: group.generation,
          }] : []));
          const accounts = groups.some(group => group?.activeConnectedAccountId)
            ? (await qualifiedApi.listAccounts({ service, signal })).accounts : [];
          qualifiedCredentials.set(serviceId, new Map(accounts.flatMap(account => account.status === 'connected'
            ? [[account.ref.accountId, account.credentialRevision] as const] : [])));
        }));
        signal?.throwIfAborted();
        if (qualifiedPoolChanges) {
          // A newer projection for another service does not supersede these
          // qualified group reads. Settlement checks the qualified authority.
          if (!resolveCurrentRuntimeGenerationTarget(target)) return;
        } else if (latestConnectedServiceProjectionSnapshot !== projectionSnapshot && !accountContext) return;
        await reconcileConnectedServiceAuthGroupGenerationForRuntimeTarget({
          target: generationTarget,
          projectsService,
          providerAdoptedTargets,
          consumer: createDurableGenerationConsumer({
            accountContext,
            sessionId,
            qualifiedPoolChanges,
          }),
          listCurrentGroups: async (serviceId) => qualifiedGroups.get(serviceId)
            ?? projectionSnapshot.groups.filter(group => group.serviceId === serviceId),
          resolveCredentialRevision: (serviceId, profileId) => qualifiedCredentials.has(serviceId)
            ? qualifiedCredentials.get(serviceId)?.get(profileId) ?? null
            : projectionSnapshot.resolveCredentialRevision(serviceId, profileId),
          resolveCredentialPresence: (serviceId, profileId) => {
            const credentials = qualifiedCredentials.get(serviceId);
            if (!credentials) return projectionSnapshot.resolveCredentialPresence(serviceId, profileId);
            const credentialRevision = credentials.get(profileId);
            return credentialRevision === undefined ? { status: 'absent' }
              : credentialRevision === null ? { status: 'legacy_unfenced' }
                : { status: 'present', credentialRevision };
          },
          executionAuthority,
        });
        if (reconcileDirectCredentialProjection) {
          const currentAfterApplication = resolveCurrentRuntimeGenerationTarget(target);
          await reconcileDirectCredentialProjectionForTargets(
            projectionSnapshot,
            currentAfterApplication ? [currentAfterApplication] : [],
            'passive_projection',
            signal,
            accountContext,
          );
        }
        if (
          reconcileDirectCredentialProjection &&
          resolveCurrentRuntimeGenerationTarget(target) &&
          (accountContext ||
            latestConnectedServiceProjectionSnapshot === projectionSnapshot)
        ) {
          stampRuntimeTargetReconciledProjection(target, projectionSnapshot);
        }
      }),
    );
  };
  const scheduleRuntimeTargetGenerationReconciliation = (
    offeredTarget: ConnectedServiceRuntimeTarget,
    sessionMetadata?: Readonly<Record<string, unknown>>,
    requireFreshProjection = false,
    reconcileDirectCredentialProjection = true,
  ): Promise<void> => {
    const scheduled = runtimeTargetReconciliationTail.then(async () => {
      const currentTarget = resolveCurrentRuntimeGenerationTarget(offeredTarget);
      if (!currentTarget) return;
      await reconcileRuntimeTargetGenerationForTarget(
        currentTarget,
        sessionMetadata,
        requireFreshProjection,
        reconcileDirectCredentialProjection,
      );
    });
    runtimeTargetReconciliationTail = scheduled.catch(() => undefined);
    return scheduled;
  };
  const reconcileObservedSessionGenerations = async (
    target: ConnectedServiceRuntimeTarget,
    signal: AbortSignal,
    options: Readonly<{
      changedServiceIds?: ReadonlySet<ConnectedAccountServiceKey> | null;
      live?: boolean;
      catchUp?: boolean;
      reconcileDirectCredentialProjection?: boolean;
    }> = {},
  ): Promise<void> => {
    const { sessionId } = target;
    if (!sessionId || !ownedConnectedServiceRuntimeRegistry.isSessionTarget(target)) {
      await scheduleRuntimeTargetGenerationReconciliation(target, undefined, false, options.reconcileDirectCredentialProjection);
      return;
    }
    await connectedServiceSessionAuthSwitchCore.run({
      sessionId,
      reason: 'automatic_runtime_failure',
      execute: async () => {
        signal.throwIfAborted();
        // The notice may arrive while the predecessor is retiring.
        const current = ownedConnectedServiceRuntimeRegistry.getBySessionId(sessionId);
        if (!current) return;
        const qualifiedPoolChanges = (options.catchUp || options.changedServiceIds)
          && params.resolveQualifiedConnectedAccountV4Support?.() === 'advertised'
          ? new Set([
              ...parseConnectedServiceBindingSelections(current.connectedServicesBindingsRaw)
                .flatMap(selection => selection.kind === 'group' ? [selection.serviceId] : []),
              ...current.activeBindings.flatMap(binding => binding.groupId ? [binding.serviceId] : []),
            ].filter(serviceId => (!options.changedServiceIds || options.changedServiceIds.has(serviceId))
              && parseQualifiedPluginContributionKey(serviceId)))
          : undefined;
        await reconcileRuntimeTargetGenerationForTarget(
          current, undefined, false, options.reconcileDirectCredentialProjection,
          options.live || qualifiedPoolChanges?.size ? 'runtime_recovery' : 'passive_projection',
          qualifiedPoolChanges?.size ? qualifiedPoolChanges : undefined,
          signal,
        );
      },
    });
  };
  unsubscribeConnectedServiceRuntimeTargetRegistrations =
    connectedServiceRuntimeRegistry.subscribeTargetRegistrations((target) => {
      const tracked = trackedSessionOnProcess(params.trackedSessionsByKey, target.pid, target.sessionId) ?? null;
      if (
        !connectedServiceRuntimeRegistry.isRunTarget(target) &&
        !tracked?.happySessionMetadataFromLocalWebhook
      ) {
        return;
      }
      void scheduleRuntimeTargetGenerationReconciliation(target).catch(
        (error) => {
          logger.debug(
            '[DAEMON RUN] Failed to reconcile connected-service group generation after runtime registration',
            {
              pid: target.pid,
              sessionId: target.sessionId,
              error: serializeAxiosErrorForLog(error),
            },
          );
        },
      );
    });
  const refreshTrackedRunnerAgentAuthority = async (
    tracked: TrackedSession,
    sessionId: string,
    httpPort: number,
  ): Promise<void> => {
    const registryAccess = createTrackedRunnerAgentRegistryAccess({ tracked, acquireLease: acquireDaemonPluginRuntimeRegistryLease });
    try {
      await refreshTrackedRunnerAgentRuntimeDaemonServiceAuthority({
        happyHomeDir: configuration.happyHomeDir,
        publicReleaseRing: configuration.publicReleaseRing,
        httpPort,
        sessionId,
        tracked,
        resolveCurrentRetainedAgent: registryAccess.resolveCurrentRetainedAgent,
        ...(params.hardRevokeRunningSessionsForGenerationIntegrityFailure
          ? {
              hardRevokeRunningSessionsForGenerationIntegrityFailure:
                params.hardRevokeRunningSessionsForGenerationIntegrityFailure,
            }
          : {}),
        reserveManagedDependencyRetention: registryAccess.reserveManagedDependencyRetention,
      });
    } finally {
      await registryAccess.release();
    }
  };
  unsubscribeRunnerAgentAuthorityCurrentness =
    pluginRuntimeController.subscribeRunningSessionDisposition((result) => {
      if (
        result.changedPluginIds.length === 0 ||
        result.runningSessionDisposition !== 'revokeRunningSessions'
      ) {
        return;
      }
      const providerFences = new Set<string>();
      for (const tracked of params.trackedSessionsByKey.values()) {
        const sessionId = normalizeOptionalString(tracked.happySessionId);
        const runnerPid = tracked.sessionRunnerPid ?? tracked.pid;
        let authorityRemoval: Promise<boolean> | null = null;
        const denyRunnerAgentAuthority = (): Promise<boolean> => {
          if (authorityRemoval) return authorityRemoval;
          const authorityPath =
            tracked.agentRuntimeDaemonServiceAuthorityFilePath;
          const capabilityDigest =
            tracked.agentRuntimeDaemonServiceCapabilityHash;
          tracked.agentRuntimeRunnerRestartDisposition =
            'runner_authority_unavailable';
          delete tracked.agentRuntimeDaemonServiceCapabilityHash;
          delete tracked.agentRuntimeDaemonServiceNativeRealtimeAdmission;
          delete tracked.agentRuntimeDaemonServiceAdmittedTurnId;
          delete tracked.agentRuntimeDaemonServiceAdmittedInputId;
          delete tracked.agentRuntimeDaemonServiceAdmittedUserMessageSeq;
          delete tracked.agentRuntimeDaemonServiceAdmittedUserMessageSeqs;
          authorityRemoval =
            authorityPath && capabilityDigest
              ? removeAgentRuntimeDaemonServiceAuthorityIfOwned({
                  happyHomeDir: configuration.happyHomeDir,
                  publicReleaseRing: configuration.publicReleaseRing,
                  path: authorityPath,
                  capabilityDigest,
                }).catch(() => false)
              : Promise.resolve(false);
          return authorityRemoval;
        };
        const agentTargeted = (async (): Promise<boolean> => {
          const authorityPath =
            tracked.agentRuntimeDaemonServiceAuthorityFilePath;
          const runnerIdentity = resolveTrackedSessionRunnerIdentity(tracked);
          const processStartTimeMs = runnerIdentity?.processStartTimeMs;
          const processCommandHash = runnerIdentity?.processCommandHash;
          if (
            !sessionId ||
            !authorityPath ||
            !Number.isSafeInteger(runnerPid) ||
            runnerPid < 1 ||
            typeof processStartTimeMs !== 'number' ||
            !Number.isSafeInteger(processStartTimeMs) ||
            processStartTimeMs < 0 ||
            typeof processCommandHash !== 'string'
          ) {
            return false;
          }
          const authority =
            await readAgentRuntimeDaemonServiceAuthorityForVerifiedMarker({
              happyHomeDir: configuration.happyHomeDir,
              publicReleaseRing: configuration.publicReleaseRing,
              path: authorityPath,
              sessionId,
              runner: {
                pid: runnerPid,
                processStartTimeMs,
                processCommandHash,
              },
            });
          if (
            !authority ||
            !tracked.runnerAgentSourceCustodyV1 ||
            !pluginSourceCustodyV1Equal(
              tracked.runnerAgentSourceCustodyV1,
              authority.retainedAgent.sourceCustody,
            ) ||
            !isPluginRunningSessionDispositionTarget(result, {
              pluginId: authority.retainedAgent.pluginId,
              immutableGenerationId:
                authority.retainedAgent.sourceCustody.kind === 'managed'
                  ? authority.retainedAgent.sourceCustody.immutableGenerationId
                  : '',
            })
          ) {
            return false;
          }
          const capturedRunnerIdentity = {
            pid: tracked.pid,
            sessionRunnerPid: tracked.sessionRunnerPid,
            processStartTimeMs: tracked.processStartTimeMs,
            processCommandHash: tracked.processCommandHash,
          };
          const activeTurnId =
            tracked.activeTurnId ??
            tracked.reattachedInterruptedTurnId ??
            tracked.agentRuntimeDaemonServiceAdmittedTurnId ??
            null;
          // Hard disable/trust loss/quarantine is a live revocation:
          // fence tracked admission synchronously with durable
          // publication, then retire the exact document and runner
          // through their existing owners.
          const targetedAuthorityRemoval = denyRunnerAgentAuthority();
          await updateSessionMarkerActiveTurn({
            trackingKey: tracked.trackingKey,
            sessionId,
            activeTurnId,
          }).catch(() => false);
          await targetedAuthorityRemoval;
          if (
            tracked.pid !== capturedRunnerIdentity.pid ||
            !isCurrentTrackedSession(params.trackedSessionsByKey, tracked) ||
            tracked.sessionRunnerPid !==
              capturedRunnerIdentity.sessionRunnerPid ||
            tracked.processStartTimeMs !==
              capturedRunnerIdentity.processStartTimeMs ||
            tracked.processCommandHash !==
              capturedRunnerIdentity.processCommandHash ||
            resolveTrackedSessionRunnerIdentity(tracked)?.processStartTimeMs !== processStartTimeMs ||
            resolveTrackedSessionRunnerIdentity(tracked)?.processCommandHash !== processCommandHash
          ) {
            return true;
          }
          await stopSession(sessionId, {
            expectedTrackedRunner: {
              tracked,
              sessionRunnerPid: capturedRunnerIdentity.sessionRunnerPid,
              processStartTimeMs: capturedRunnerIdentity.processStartTimeMs,
              processCommandHash: capturedRunnerIdentity.processCommandHash,
            },
          }).catch((error) => {
            logger.debug(
              '[DAEMON RUN] Failed to terminate hard-revoked Runner Agent session',
              error,
            );
          });
          return true;
        })().catch((error) => {
          logger.debug(
            '[DAEMON RUN] Failed to resolve direct Runner Agent revocation authority',
            error,
          );
          return false;
        });
        void (async () => {
          const persistedMarker = sessionId
            ? await readSessionMarker(tracked.trackingKey)
            : null;
          const runnerIdentity = resolveTrackedSessionRunnerIdentity(tracked);
          const persistedMarkerIsExact = Boolean(
            persistedMarker &&
            runnerIdentity &&
            persistedMarker.pid === runnerIdentity.pid &&
            persistedMarker.happySessionId === sessionId &&
            persistedMarker.processCommandHash === runnerIdentity.processCommandHash &&
            persistedMarker.processStartTimeMs === runnerIdentity.processStartTimeMs,
          );
          const persistedManagedProviderAuthority = persistedMarkerIsExact
            ? (persistedMarker?.runnerManagedDependencyRetentionV1
                ?.adoptedManagedProviderAuthority ?? null)
            : null;
          // The marker is the sole live P authority writer. The
          // tracked projection may retain only an exact cleanup
          // identity after policy fencing so a later hard
          // revocation remains idempotent; it never authorizes
          // Provider effects.
          const managedProviderAuthority =
            persistedManagedProviderAuthority ??
            tracked.runnerManagedDependencyRetentionV1
              ?.adoptedManagedProviderAuthority ??
            null;
          const providerTargeted = Boolean(
            sessionId &&
            managedProviderAuthority &&
            isPluginRunningSessionDispositionTarget(result, {
              pluginId: managedProviderAuthority.pluginId,
              immutableGenerationId:
                managedProviderAuthority.sourceCustody.kind === 'managed'
                  ? managedProviderAuthority.sourceCustody.immutableGenerationId
                  : '',
            }),
          );
          if (!providerTargeted || !sessionId || !managedProviderAuthority) {
            return;
          }

          const fenceKey = `${sessionId}\0${managedProviderAuthority.pluginId}${
            result.runningSessionRevocationScope
              ? `\0${result.runningSessionRevocationScope.immutableGenerationId}`
              : ''
          }`;
          if (providerFences.has(fenceKey)) return;
          providerFences.add(fenceKey);
          const capturedProviderRunnerIdentity = {
            pid: tracked.pid,
            sessionRunnerPid: tracked.sessionRunnerPid,
            processStartTimeMs: tracked.processStartTimeMs,
            processCommandHash: tracked.processCommandHash,
          };
          void (async () => {
            try {
              const dispatch =
                await createSessionManagedProviderCustodyDispatchForSession(
                  sessionId,
                );
              const fenced = await dispatch({
                v: 1,
                kind: 'fenceHardRevocation',
                pluginId: managedProviderAuthority.pluginId,
                sourceCustody: managedProviderAuthority.sourceCustody,
              });
              if (fenced.kind !== 'hardRevocationFenced') {
                throw new Error(
                  'Runner returned the wrong managed Provider hard-revocation result',
                );
              }
            } catch (error) {
              logger.debug(
                '[DAEMON RUN] Failed to fence hard-revoked managed Provider custody',
                error,
              );
              if (await agentTargeted) {
                // The Agent revocation path above owns the
                // exact runner stop for a combined plugin.
                return;
              }
              if (
                tracked.pid !== capturedProviderRunnerIdentity.pid ||
                !isCurrentTrackedSession(params.trackedSessionsByKey, tracked) ||
                normalizeOptionalString(tracked.happySessionId) !== sessionId ||
                tracked.sessionRunnerPid !==
                  capturedProviderRunnerIdentity.sessionRunnerPid ||
                tracked.processStartTimeMs !==
                  capturedProviderRunnerIdentity.processStartTimeMs ||
                tracked.processCommandHash !==
                  capturedProviderRunnerIdentity.processCommandHash
              ) {
                return;
              }
              await stopSessionCore(sessionId, {
                expectedTrackedRunner: {
                  tracked,
                  sessionRunnerPid:
                    capturedProviderRunnerIdentity.sessionRunnerPid,
                  processStartTimeMs:
                    capturedProviderRunnerIdentity.processStartTimeMs,
                  processCommandHash:
                    capturedProviderRunnerIdentity.processCommandHash,
                },
                beforeSignalExactTrackedRunner: () => {
                  sessionRunnerRespawnManager.markStopRequested(sessionId, {
                    reason: 'daemon_stop_session',
                    requestedAtMs: Date.now(),
                  });
                },
              }).catch((stopError) => {
                logger.debug(
                  '[DAEMON RUN] Failed to terminate Runner after managed Provider custody revocation failure',
                  stopError,
                );
              });
            }
          })();
        })().catch((error) => {
          logger.debug(
            '[DAEMON RUN] Failed to resolve durable Runner revocation authority',
            error,
          );
        });
      }
    });
  const managedServiceEndpointProjectionRoot = join(
    resolvePluginStorePaths({
      happyHomeDir: configuration.happyHomeDir,
    }).stateDir,
    'managed-servers',
  );
  managedServiceDurabilityOwner = createManagedServiceDurabilityOwner({
    rootDir: managedServiceEndpointProjectionRoot,
    observeProcessStartIdentity: observeManagedServiceProcessStartIdentity,
  });
  retireEndedRunnerOwnedState = (reason) => {
    if (controlRuntimeResourcesDisposed || isRuntimePublicationQuiescing()) return Promise.resolve();
    const retirement = endedRunnerStateRetirement.then(async () => {
      if (reason !== 'expired_ephemeral_runs') {
        const retiredPids = await managedServiceDurabilityOwner!.retireEndedSessionRunnerOwnedProjections({ processOwnership: processOwnershipRuntime });
        if (retiredPids.length) logger.infoFile('[DAEMON RUN] Retired retained managed services of ended owners', { retiredPids });
      }
      await collectEndedExecutionRunMarkers(params.trackedSessionsByKey, reason, params.credentials);
    });
    endedRunnerStateRetirement = retirement.catch(() => undefined);
    return retirement;
  };
  managedServiceEndpointReadOwner = createDaemonManagedServiceEndpointReadOwner(
    {
      credentials: params.credentials,
      resolveProjection: async (query) =>
        await managedServiceDurabilityOwner!.resolveEndpointProjection(query),
    },
  );
  params.onManagedServiceEndpointReadHostReady?.(
    managedServiceEndpointReadOwner.bindHost,
  );
  params.onManagedServiceSessionClientAccessResolverReady?.(
    managedServiceEndpointReadOwner.resolveSessionClientAccess,
  );
  params.onManagedServiceSessionBaseUrlResolverReady?.(async (input) => {
    const projection =
      await managedServiceDurabilityOwner!.resolveEndpointProjection({
        pluginId: input.pluginId,
        sessionId: input.sessionId,
        contributionId: input.contributionId,
        selector: { kind: 'currentSessionManagedSpawn' },
      });
    return projection?.endpoint.baseUrl ?? null;
  });
  const resolveTrackedRunnerRuntimeCurrentness = async (
    tracked: TrackedSession | null | undefined,
  ) =>
    await resolveAuthoritativeTrackedRunnerAgentRuntimeCurrentness(tracked, {
      machineId: params.machineId,
      serverId: params.serverId,
      accountId: params.externalActionAccountId,
      accountSnapshot: getActiveAccountSettingsSnapshot(),
    });
  const refreshTrackedSessionRuntimeSnapshotForPlannedRestart = async (
    input: Readonly<{
      sessionId: string;
      tracked: TrackedSession;
    }>,
  ): Promise<void> => {
    if (input.tracked.reattachedInterruptedTurnId && !input.tracked.activeTurnId) {
      await applyTrackedSessionTurnLifecycle({
        trackedSessions: params.trackedSessionsByKey.values(),
        sessionId: input.sessionId,
        event: 'reconcile_reattached',
        readReattachedTurnSnapshot: async sessionId => {
          if (!isCurrentTrackedSession(params.trackedSessionsByKey, input.tracked)) return null;
          const attribution = input.tracked.requesterWorkAttributionV1 ?? input.tracked.spawnOptions?.requesterWorkAttributionV1;
          return await withSessionProcessContext(sessionId, async (accountContext) => {
            const snapshot = await withSessionAccountHome(accountContext, () => fetchSessionByIdCompat({ reason: 'session-control',
              token: accountContext?.bootstrap.credentials.token ?? params.credentials.token, sessionId,
            }));
            await assertSessionProcessCurrent(sessionId, accountContext, attribution);
            return isCurrentTrackedSession(params.trackedSessionsByKey, input.tracked) ? snapshot : null;
          }, attribution);
        },
      });
    }
    if (!input.tracked.spawnOptions) return;
    try {
      await refreshTrackedSessionsRuntimeSnapshot({
        sessionId: input.sessionId,
        incomingOptions: input.tracked.spawnOptions,
        trackedSessions: [input.tracked],
        readPersistedSessionMetadata:
          readPersistedConnectedServiceSwitchSessionMetadata,
      });
    } catch (error) {
      logger.warn(
        '[DAEMON RUN] Failed to refresh session runtime snapshot before planned restart',
        { sessionId: input.sessionId, error },
      );
    }
  };
  const resolveSessionRunnerStatusState = async (
    input: Readonly<{
      sessionId: string;
      observedAtMs?: number;
    }>,
  ) => {
    const tracked = findTrackedSessionByHappySessionId(
      params.trackedSessionsByKey.values(),
      input.sessionId,
    );
    if (tracked?.reattachedInterruptedTurnId || shouldRefreshSessionRunnerResumeIdentity(tracked)) {
      await refreshTrackedSessionRuntimeSnapshotForPlannedRestart({
        sessionId: input.sessionId,
        tracked,
      });
    }
    const agentRuntimeCurrentness =
      await resolveTrackedRunnerRuntimeCurrentness(tracked);
    const state = resolveSessionRunnerRuntimeState({
      sessionId: input.sessionId,
      tracked,
      currentIdentity: resolveCurrentSessionRunnerLaunchIdentity(),
      agentRuntimeVersionState: agentRuntimeCurrentness.versionState,
      agentRuntimeRestartUnavailableReason:
        agentRuntimeCurrentness.restartUnavailableReason,
      resolveActivityDisabledReason: resolveSessionRunnerActivityDisabledReason,
      machineId: params.machineId,
      observedAtMs: input.observedAtMs ?? Date.now(),
    });
    return { state, tracked };
  };
  const resolveSessionRunnerStatus = async (
    input: Readonly<{
      sessionId: string;
      observedAtMs?: number;
    }>,
  ) => (await resolveSessionRunnerStatusState(input)).state;
  const resolveSessionRunnerStatusV2 = async (
    input: Readonly<{
      sessionId: string;
      observedAtMs?: number;
    }>,
  ) => {
    const { state, tracked } = await resolveSessionRunnerStatusState(input);
    return await resolveSessionRunnerRuntimeStatusV2({ state, tracked });
  };
  const handleSessionRunnerRestart = async (
    request: RestartSessionRunnerRequest,
    options?: Readonly<{ allowNativeBackgroundInterruption: true }>,
    requestRestart: Parameters<typeof restartSessionRunnerOnCurrentRuntime>[0]['requestRestart'] = requestSessionRunnerVersionRuntimeRefresh,
  ): Promise<RestartSessionRunnerResult> => {
    const tracked = findTrackedSessionByHappySessionId(
      params.trackedSessionsByKey.values(),
      request.sessionId,
    );
    const expectedRunnerProcessIdentity =
      tracked && !('v' in request)
        ? captureRunnerRestartIdentityWitness(tracked)
        : undefined;
    const currentIdentity = resolveCurrentSessionRunnerLaunchIdentity();
    const agentRuntimeCurrentness =
      await resolveTrackedRunnerRuntimeCurrentness(tracked);
    return await restartSessionRunnerOnCurrentRuntime({
      request,
      expectedRunnerProcessIdentity,
      tracked,
      currentIdentity,
      resolveCurrentIdentity: resolveCurrentSessionRunnerLaunchIdentity,
      agentRuntimeVersionState: agentRuntimeCurrentness.versionState,
      agentRuntimeRestartUnavailableReason:
        agentRuntimeCurrentness.restartUnavailableReason,
      resolveAgentRuntimeCurrentness:
        resolveTrackedRunnerRuntimeCurrentness,
      requestRestart,
      readNativeRuntimeActivity: readSessionRunnerNativeRuntimeActivity,
      ...options,
      resolveActivityDisabledReason:
        resolveSessionRunnerActivity,
      refreshTrackedSessionRuntimeSnapshot:
        refreshTrackedSessionRuntimeSnapshotForPlannedRestart,
    });
  };
  const restartSessionWithConnectedAccount: NonNullable<Parameters<typeof createDaemonExternalActionExecution>[0]['restartSessionWithConnectedAccount']> = async (input, owner) => {
    const { connectedAccountModel, sessionId, machineId, signal } = input;
    const leaseScope = createProviderLaunchResourceScope({
      onCleanupError: () => logger.warn('[DAEMON] Failed to release replacement Provider custody'),
    });
    leaseScope.register(owner.releaseAccount);
    let references = 1;
    const release = async () => { if (--references === 0) await leaseScope.release().catch(() => undefined); };
    const retain = () => {
      references++;
      let held = true;
      return async () => {
        if (!held) return;
        held = false;
        await release();
      };
    };
    try {
      if (!connectedAccountModel) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      signal?.throwIfAborted();
      const status = await resolveSessionRunnerStatusV2({ sessionId });
      const state = readSessionRunnerRuntimeStateForRestartV1(status.state, { sessionId, machineId });
      if ('ok' in state) return state;
      const request = buildSessionRunnerProviderBindingRestartRequestV2({ runtimeState: state, runnerProcessIdentity: status.runnerProcessIdentity });
      if ('ok' in request) return request;
      let providerRefusal: Readonly<{ ok: false; errorCode: string; error: string; failureCause?: unknown }> | undefined;
      const result = await handleSessionRunnerRestart(request, undefined, async planned => {
        signal?.throwIfAborted();
        const tracked = planned.tracked;
        const options = tracked.spawnOptions;
        const agentId = resolveTrackedSessionCatalogAgentId(tracked);
        const backendTarget = options?.backendTarget;
        if (!agentId || !backendTarget) {
          providerRefusal = { ok: false, errorCode: 'provider_incompatible_with_agent', error: 'provider_incompatible_with_agent' };
          return { signaled: false };
        }
        const connectedServices = ConnectedServiceBindingsV2IngressSchema.safeParse(resolveTrackedConnectedServiceBindingsRaw(tracked));
        const registry = await acquireDaemonPluginRuntimeRegistryLease();
        leaseScope.register(registry.release);
        const lifetime = shutdownCancellationDomains.daemonWorkSignal;
        const selection = { v: 2 as const, ref: connectedAccountModel.modelRef, updatedAt: Date.now() };
        const prepareNonPurposeProvider = async (): Promise<never> => { throw new Error('Expected Connected Account purpose launch'); };
        const prepared = await prepareProviderLaunch({
          selection, agentId, machineId,
          backendTarget,
          previousBinding: options?.providerBindingMetadataV1 ?? null,
          connectedServices: connectedServices.success ? connectedServices.data : null,
          featureEnabled: () => resolveDaemonProvidersFeatureEnabled({ api: params.api, env: params.processEnv,
            resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot }),
          managedPurposeContext: {
            lease: registry, happyHomeDir: configuration.happyHomeDir, signal: lifetime,
            resolveManagedPurposeBindingIntentSelection: owner.provider.resolveManagedPurposeBindingIntentSelection,
            ...(params.projectProviderModelsForAccount ? { readModelProjection: (query, querySignal) =>
              params.projectProviderModelsForAccount!(query, { ...owner.provider, signal: querySignal }) } : {}),
            purposeBindings: owner.purposeBindings, connectedAccountRequestAuth: connectedAccountRequestAuthService,
            accountAuthority: owner.provider.managedRuntimeAccount,
            restartCredentialAdmission: { operationId: sessionId, binding: connectedAccountModel.binding,
              joinsSavedAccounts: owner.accountId === (readTrackedRequester(tracked, params.serverId)?.accountId ?? params.externalActionAccountId),
              requestAuth: connectedAccountRequestAuthService, signal },
          },
          resolvePrerequisites: prepareNonPurposeProvider,
          createAuthorizationAttempt: prepareNonPurposeProvider,
        });
        signal?.throwIfAborted();
        if (!prepared.ok) {
          providerRefusal = { ok: false, errorCode: prepared.error.code, error: prepared.error.code,
            failureCause: prepared.error.failureCause };
          return { signaled: false };
        }
        if (prepared.kind !== 'managedPurpose') return { signaled: false };
        return await requestSessionRunnerVersionRuntimeRefresh({ ...planned,
          canSignal: async () => !signal?.aborted && (await planned.canSignal?.() ?? true),
          preparedProviderRestart: { purpose: prepared, modelSelection: { ...selection, ref: prepared.selection }, retain },
        });
      });
      return providerRefusal ?? result;
    } finally { await release(); }
  };
  const onSessionStartupFailure = createOnDaemonSessionStartupFailure({
    trackedSessionsByKey: params.trackedSessionsByKey,
    spawnAwaiterByKey: params.spawnAwaiterByKey,
  });
  const externalActionAccountId = params.externalActionAccountId?.trim() ?? '';
  const externalActionInstallationIdentity = externalActionAccountId
    ? readInstallationIdentityIfExistsSync()
    : null;
  const pluginActionCurrentIntent = createCredentialedTargetActionCurrentIntent(
    params.credentials,
  );
  const externalActionTranscriptFollowLeaseRegistry = externalActionAccountId
    ? createSessionTranscriptFollowLeaseRegistry({
        // The registry is daemon-lifetime so retained follow leases are
        // not lost between finite HTTP requests.
        idleTtlMs: DEFAULT_SESSION_TRANSCRIPT_FOLLOW_LEASE_IDLE_TTL_MS,
      })
    : null;
  const externalActionContributedInvoker = externalActionAccountId
    ? createDaemonExternalActionContributedInvoker({
        managedProviderOperationAuthority: params.managedProviderOperationAuthority,
        observePluginExecution: request => observeContributedPluginExecution(request),
      })
    : null;
  const externalActionContributedDefinitionLister = externalActionAccountId
    ? createDaemonExternalActionContributedDefinitionLister()
    : null;
  const externalActionTargetResolver = externalActionAccountId
    ? createDaemonExternalActionTargetResolver({
        credentials: params.credentials,
        get serverApiUrl() { return params.serverBaseUrl; },
        ...(params.resolveServerFeaturesSnapshot
          ? {
              resolveServerFeaturesSnapshot:
                params.resolveServerFeaturesSnapshot,
            }
          : {}),
        ...(params.currentMachineHost
          ? { currentMachineHost: params.currentMachineHost }
          : {}),
        ...(params.currentMachineHomeDir
          ? { currentMachineHomeDir: params.currentMachineHomeDir }
          : {}),
      })
    : null;
  const isSessionCallerCurrent: NonNullable<
    Parameters<
      typeof createDaemonApprovalExecutionOriginCurrentnessFromCredentials
    >[0]['isSessionCallerCurrent']
  > = async ({ caller, signal }) => {
    if (signal?.aborted) return false;
    const tracked = Array.from(params.trackedSessionsByKey.values()).find(
      (candidate) => candidate.happySessionId === caller.sessionId,
    );
    if (tracked) {
      const authority = await resolveTrackedAgentRuntimeDaemonServiceAuthority(
        tracked,
        caller.sessionId,
      );
      return (
        !signal?.aborted &&
        authority !== null &&
        Array.from(params.trackedSessionsByKey.values()).includes(tracked)
      );
    }
    return foregroundAgentRuntimeAdmission.isSessionCurrent(caller.sessionId);
  };
  const externalActionApprovalExecutionOriginCurrentness =
    createDaemonApprovalExecutionOriginCurrentnessFromCredentials({
      credentials: params.credentials,
      get machineId() { return params.machineId; },
      serverId: params.serverId,
      get serverApiUrl() { return params.serverBaseUrl; },
      ...(params.resolveCurrentMachineExecutionOriginContext
        ? { resolveCurrentMachineExecutionOriginContext: params.resolveCurrentMachineExecutionOriginContext }
        : {}),
      currentMachineHost: params.currentMachineHost,
      currentMachineHomeDir: params.currentMachineHomeDir,
      isSessionCallerCurrent,
      ...(params.resolveServerFeaturesSnapshot
        ? {
            resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot,
          }
        : {}),
    });
  const externalActionContributedApprovalReplay =
    externalActionAccountId && externalActionApprovalExecutionOriginCurrentness
      ? createDaemonExternalActionContributedApprovalReplay({
          credentials: params.credentials,
          isApprovalExecutionOriginCurrent:
            externalActionApprovalExecutionOriginCurrentness,
        })
      : null;
  const requesterAccountOperationContext = createRequesterAccountOperationContext({ get machineId() { return params.machineId; },
    custodianAccountId: externalActionAccountId, installationIdentity: externalActionInstallationIdentity });
  const observeContributedPluginExecution = (request: Parameters<ApiMachineClient['observePluginActionExecution']>[0]) => {
    const client = params.getApiMachineForSessions();
    if (!client) return Promise.resolve({ ok: false as const, errorCode: 'action_operation_unavailable', error: 'action_operation_unavailable' });
    const requester = readRequesterAccountActionContext(request.rpcContext?.externalActionExecutionAuthorization);
    return client.observePluginActionExecution(requester ? { ...request, rpcContext: {
      ...request.rpcContext,
      ...requesterAccountOperationContext(client, requester, request.rpcContext?.signal),
    } } : request);
  };
  const relayDiscussionAgentPublication = async (
    credentials: typeof params.credentials, serverHttpBaseUrl: string,
    publication: DiscussionAgentPublisherPrivateRequestV1, signal?: AbortSignal,
  ) => await runWithServerHttpBaseUrl(serverHttpBaseUrl, async () => {
    const sessionId = publication.request.sessionId;
    try {
      return DiscussionAgentPublisherResponseV1Schema.parse(await callSessionRpc({ token: credentials.token, sessionId,
        method: `${sessionId}:${SESSION_RPC_METHODS.DISCUSSION_AGENT_POST_V1}`,
        request: publication, timeoutMs: null, ...(signal ? { signal } : {}),
        ...deferSessionRpcEncryption({ reason: 'session-control', credentials, idOrPrefix: sessionId, ...(signal ? { signal } : {}) }) }));
    } catch (error) {
      if (error instanceof SessionRpcTransportUnavailableError) return { v: 1 as const, ok: false as const, error: 'discussion_post_denied' as const };
      throw error;
    }
  });
  const subscribeManagedMachineChanges: ApiMachineClient['onManagedMachinePolicyInvalidated'] = listener => {
    const apiMachine = params.getApiMachineForSessions();
    if (!apiMachine) throw Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' });
    return apiMachine.onManagedMachinePolicyInvalidated(listener);
  };
  const readGuestHomeHostIdentity = async (homeId: string) => {
    // Consume the bound Home's existing observation, never probe host identity
    // during acquire. Missing or another Home's facts leave networking alone.
    const snapshot = await params.resolveServerFeaturesSnapshot?.();
    if (readServerIdentityIdFromFeaturesSnapshot(snapshot) !== homeId) return undefined;
    const homeHost = snapshot?.status === 'ready' ? snapshot.features.homeHostFact : undefined;
    return homeHost?.kind === 'known' && params.currentMachineHost
      ? { homeMachineHost: homeHost.machineName, controllerMachineHost: params.currentMachineHost }
      : undefined;
  };
  const readOwnActionsSettings = () => createActionSettingsProvider({
    scopeKey: resolveForegroundAccountSettingsScopeKey(params.credentials) }).getActionsSettings();
  const managedMachinePolicyAdapter = createDaemonManagedMachineActionAdapter({
    preparationShutdownSignal: shutdownCancellationDomains.daemonWorkSignal,
    readGuestHomeHostIdentity,
    credentials: params.credentials,
    executeTeamCredentialBrokerAction: params.executeTeamCredentialBrokerAction,
    managedGuestLocalStop: createManagedGuestLocalStop({
      captureElevation: () => params.getApiMachineForSessions()?.captureMachineAdminAccess() ?? null,
      requestProcessExit: () => {
        logger.infoFile('[DAEMON RUN] CLI shutdown origin', {
          caller: 'managed_guest_local_stop',
          reason: 'retention_process_exit',
        });
        params.requestShutdown('happier-cli');
      },
    }),
    get machineId() { return params.machineId; },
    get serverBaseUrl() { return params.serverBaseUrl; },
    serverId: params.serverId,
    prepareRequesterAccountContext: request => externalActionIngressOwner?.prepareRequesterAccountContext?.(request) ?? Promise.resolve(null),
    resolveCurrentMachineExecutionOriginContext:
      params.resolveCurrentMachineExecutionOriginContext,
    installationIdentity: externalActionInstallationIdentity,
    managedProviderOperationAuthority: params.managedProviderOperationAuthority,
    ...(params.prepareTeamCredentialNativeSource ? { prepareTeamCredentialNativeSource: params.prepareTeamCredentialNativeSource } : {}),
    subscribeManagedMachineChanges,
    onSessionTargetNativeAbsent: async ({ sessionId, managedId }) => {
      const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
      if (!tracked || tracked.spawnOptions?.managedTargetPlacement?.managedId !== managedId) return;
      await withSessionStopMetadataContext(sessionId, async metadataContext => {
        const result = await stopSession(sessionId, { metadataContext, expectedTrackedRunner: {
          tracked, sessionRunnerPid: tracked.sessionRunnerPid, processStartTimeMs: tracked.processStartTimeMs,
          processCommandHash: tracked.processCommandHash,
        } }, undefined, undefined, metadataContext.credentials);
        if (result.status === 'incomplete') {
          logger.warn('[DAEMON RUN] Confirmed absent Session target Stop remains incomplete', { sessionId, managedId, reason: result.reason });
        }
      });
    },
    ...(params.readManagedMachinePolicyCurrent
      ? { readPolicyCurrent: params.readManagedMachinePolicyCurrent }
      : {}),
    ...(params.readManagedMachineTargetCurrent
      ? { readTargetCurrent: params.readManagedMachineTargetCurrent }
      : {}),
    acquireRuntimeRegistryLease: acquireDaemonPluginRuntimeRegistryLease,
    executeManagedPolicyAction: (machine, context, runApproved, purpose, _actionOrigin, reviewedMachineRead, cause) => executeManagedMachinePolicyAction({
      machine, reviewedMachineRead, causedByCustodian: cause?.causedByCustodian, acceptedWork: cause?.acceptedWork, purpose, context, runApproved, serverId: params.serverId,
      readOwnActionsSettings,
      createExecutor: overrides => createExternalActionExecutor(params.credentials, undefined, undefined, undefined, undefined, overrides),
    }),
    waitForActionOperationCompletion: async (...args: Parameters<ApiMachineClient['waitForActionOperationCompletion']>) => {
      const currentApiMachine = params.getApiMachineForSessions();
      if (!currentApiMachine) {
        throw Object.assign(new Error('target_unavailable'), {
          code: 'target_unavailable',
        });
      }
      return await currentApiMachine.waitForActionOperationCompletion(...args);
    },
    findActionOperationByRequestIdentity: (...args: Parameters<ApiMachineClient['findActionOperationByRequestIdentity']>) => {
      const currentApiMachine = params.getApiMachineForSessions();
      if (!currentApiMachine) throw Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' });
      return currentApiMachine.findActionOperationByRequestIdentity(...args);
    },
    observeActionExecution: async (request) => {
      const currentApiMachine = params.getApiMachineForSessions();
      if (!currentApiMachine) {
        throw Object.assign(new Error('target_unavailable'), {
          code: 'target_unavailable',
        });
      }
      return await currentApiMachine.observeActionExecution(request);
    },
  });
  const externalActionIngressExecutor: ExternalActionIngressOwner['executor'] = {
    execute: (...args) =>
      createExternalActionExecutor(params.credentials).execute(...args),
    observeSessionBirth: (...args) =>
      createExternalActionExecutor(params.credentials).observeSessionBirth(...args),
    replayApprovedApprovalRequest: (...args) =>
      createExternalActionExecutor(params.credentials).replayApprovedApprovalRequest(...args),
    continueConfidentialApprovalRequest: (...args) =>
      createExternalActionExecutor(params.credentials).continueConfidentialApprovalRequest(...args),
  };
  const externalActionIngressOwner: ExternalActionIngressOwner | undefined =
    externalActionAccountId &&
    externalActionTranscriptFollowLeaseRegistry &&
    externalActionContributedInvoker &&
    externalActionContributedApprovalReplay &&
    externalActionContributedDefinitionLister &&
    externalActionTargetResolver &&
    externalActionApprovalExecutionOriginCurrentness
      ? {
          currentServerId: params.serverId,
          get currentServerHttpBaseUrl() { return params.serverBaseUrl; },
          admitPlainOwnAccount: async accountId => {
            if (accountId === externalActionAccountId) await admitCliReportedAccountMode('plain', params.credentials);
          },
          approvalAcknowledgement: createSignedRootActionApprovalAcknowledgement(),
          invokeResource: async (method, request, context) => {
            const apiMachine = params.getApiMachineForSessions();
            if (!apiMachine) throw new PluginError({ code: 'service_admission_unavailable' });
            return apiMachine.invokeLocalMachineAction(method, request, { signal: context.signal,
              localActionContext: context.localActionContext, rpcContext: context });
          },
          acquirePluginRuntimeRegistryLease: acquireDaemonPluginRuntimeRegistryLease,
          resolvePluginExecutionOriginContext: () => params.resolveCurrentMachineExecutionOriginContext?.() ?? null,
          resolveAccountPluginExecutionSelection: async (pluginId, signal) =>
            await params.getApiMachineForSessions()?.resolveAccountPluginExecutionSelection(pluginId, signal)
              ?? { kind: 'unavailable', code: 'plugin_account_execution_unavailable' },
          prepareRequesterAccountContext: async ({ authorization, purpose, ownExternalSessionCloudRead, approvedAskReplay, signal, verifyWorkspaceSyncPrepareCurrent, verifyServiceMoveChildCurrent, deploymentChildExecution, receivingAdmission }) => {
            const privatePurpose = purpose ?? { kind: 'external_action' as const };
            // Installed custody follows this control runtime, not its socket publication.
            const isRetainedCustodyCurrent = async () => !controlRuntimeResourcesDisposed && !isRuntimePublicationQuiescing()
              && !shutdownCancellationDomains.daemonWorkSignal.aborted;
            let executeManagedFiniteWake: ((request: ManagedMachinePolicyRequest) => Promise<ActionExecuteResult>) | undefined;
            const resolveRequesterSessionBootstrap: NonNullable<Parameters<typeof prepareInstalledRequesterAccountActionContext>[0]['resolveRequesterSessionBootstrap']> = async (sessionId, attribution) => {
              const runtime = await params.resolveRequesterSessionRuntimeContext?.(sessionId, attribution);
              if (runtime) {
                // The Session may end while this request still uses its sign-in.
                const releaseOperation = retainRequesterSessionRuntimeContext(runtime);
                return { ...runtime.bootstrap, isCurrent: () => runtime.isCurrent(signal),
                  release: async () => { releaseOperation(); await releaseSessionAccountContext(runtime); } };
              }
              // Native Account Sessions have no private birth. Replay uses the
              // same exact-Session custody owner as their original admission.
              const custody = await readOrdinaryRequesterSessionAccountCustodyForHost({
                happyHomeDir: configuration.happyHomeDir,
                serverId: params.requesterSessionCustodyServerId ?? params.serverId,
                serverHttpBaseUrl: params.serverBaseUrl, sessionId, machineId: params.machineId,
                hostHomeServerIdentityId: authorization.binding.serverIdentityId,
                sessionCustodianAccountId: params.externalActionAccountId,
                credentials: params.credentials, attribution,
                isCurrent: isRetainedCustodyCurrent,
                ...(signal ? { signal } : {}),
              });
              return custody ? { ...custody, release: async () => {} } : null;
            };
            const prepared = await prepareInstalledRequesterAccountActionContext({ authorization, purpose: privatePurpose,
              targetResolution: {
                ...(params.resolveServerFeaturesSnapshot ? { resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot } : {}),
                ...(params.currentMachineHost ? { currentMachineHost: params.currentMachineHost } : {}),
                ...(params.currentMachineHomeDir ? { currentMachineHomeDir: params.currentMachineHomeDir } : {}),
                keepsRequesterSession: async sessionId => {
                  const kept = await resolveRequesterSessionBootstrap(sessionId, { serverId: params.serverId,
                    accountId: authorization.binding.accountId, machineId: params.machineId, installationId: authorization.binding.installationId });
                  try { return kept !== null && await kept.isCurrent(); } finally { await kept?.release(); }
                },
              },
              ...(ownExternalSessionCloudRead ? { ownExternalSessionCloudRead } : {}),
              isRetainedCustodyCurrent,
              ...(verifyWorkspaceSyncPrepareCurrent ? { verifyWorkspaceSyncPrepareCurrent } : {}),
              ...(verifyServiceMoveChildCurrent ? { verifyServiceMoveChildCurrent } : {}),
              ...(deploymentChildExecution ? { deploymentChildExecution } : {}),
              ...(receivingAdmission ? { receivingAdmission } : {}),
              ...(approvedAskReplay ? { approvedAskReplay } : {}),
              requesterSessionCustodyServerId: params.requesterSessionCustodyServerId ?? params.serverId,
              machineId: params.machineId,
              serverId: params.serverId, serverHttpBaseUrl: params.serverBaseUrl,
              ownCredentials: params.credentials,
              resolveAuthenticatedOwnAccountId: async accountSignal => await params.getApiMachineForSessions()?.resolveAuthenticatedAccountIdForBearer({
                token: params.credentials.token, serverId: params.serverId, serverHttpBaseUrl: params.serverBaseUrl, signal: accountSignal,
              }),
              resolveRequesterSessionBootstrap,
              resolveScopedRequesterSession: async (sessionId, attribution) => readScopedRequesterSessionCustody({
                trackedSessions: params.trackedSessionsByKey, sessionId, serverId: params.serverId,
                serverHttpBaseUrl: params.serverBaseUrl, attribution,
                isCurrent: async () => !signal?.aborted && await isRetainedCustodyCurrent(),
              }),
              // The Run's own retained requester custody, the same one its dispatch spent.
              resolveWorkflowRunRequesterCustody: async (runId, attribution) => {
                const retained = await acquireWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir,
                  serverId: attribution.serverId, machineId: attribution.machineId,
                  installationId: attribution.installationId, scopeId: runId, accountId: attribution.accountId,
                  homeServerIdentityId: authorization.binding.serverIdentityId, serverHttpBaseUrl: params.serverBaseUrl,
                  ...(signal ? { signal } : {}) });
                return retained ? { credentials: retained.credentials, release: retained.release,
                  isCurrent: async () => !signal?.aborted && await isRetainedCustodyCurrent() } : null;
              },
              resolveCurrentMachineExecutionOriginContext: signal => params.resolveCurrentMachineExecutionOriginContext?.(signal)
                ?? Promise.resolve(null),
              createApiTokenSessionExecutor: credentials => createExternalActionExecutor(credentials),
              createSessionStopEffect: (requester, installation) => createRequesterSessionStopEffect({
                requester, purpose: privatePurpose, machineId: params.machineId, installation, stopSession,
              }),
              createExecutor: (admitted, installation) => {
                if (privatePurpose.kind === 'managed_finite_wake') {
                  const target = privatePurpose.target;
                  const native = createDaemonManagedMachineActionAdapter({ credentials: admitted.credentials,
                    readGuestHomeHostIdentity,
                    controllerCredentials: params.credentials,
                    executeTeamCredentialBrokerAction: params.executeTeamCredentialBrokerAction,
                    subscribeManagedMachineChanges,
                    machineId: params.machineId, serverBaseUrl: admitted.serverHttpBaseUrl, serverId: params.serverId,
                    resolveCurrentMachineExecutionOriginContext: params.resolveCurrentMachineExecutionOriginContext,
                    installationIdentity: installation,
                    managedProviderOperationAuthority: params.managedProviderOperationAuthority,
                    ...(params.prepareTeamCredentialNativeSource ? { prepareTeamCredentialNativeSource: params.prepareTeamCredentialNativeSource } : {}),
                    ...(params.readManagedMachinePolicyCurrent ? { readPolicyCurrent: params.readManagedMachinePolicyCurrent } : {}),
                    ...(params.readManagedMachineTargetCurrent ? { readTargetCurrent: params.readManagedMachineTargetCurrent } : {}),
                    acquireRuntimeRegistryLease: acquireDaemonPluginRuntimeRegistryLease,
                    observeActionExecution: async request => {
                      const apiMachine = params.getApiMachineForSessions();
                      if (!apiMachine) throw Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' });
                      return await apiMachine.observeActionExecution({ ...request,
                        rpcContext: requesterAccountOperationContext(apiMachine, admitted, signal),
                      });
                    },
                    executeManagedPolicyAction: (machine, context, runApproved, purpose, actionOrigin, reviewedMachineRead, cause) => {
                      const requester = readRequesterAccountActionContext(actionOrigin) ?? admitted;
                      return executeManagedMachinePolicyAction({
                        machine, reviewedMachineRead, acceptedWork: cause?.acceptedWork, purpose, context, runApproved, serverId: params.serverId,
                        readOwnActionsSettings,
                        createExecutor: overrides => createExternalActionExecutor(requester.credentials,
                          undefined, undefined, undefined, undefined, overrides, requester),
                      });
                    },
                  });
                  executeManagedFiniteWake = async request => {
                    const refused = { ok: false as const, errorCode: 'requester_account_context_unavailable', error: 'requester_account_context_unavailable' };
                    const origin = request.actionOrigin;
                    if (request.signal?.aborted || request.purpose.kind !== 'accepted-input-start'
                      || !sameStrictJsonValue(request.purpose.target, target)
                      || !origin || origin.token !== admitted.authorization.token
                      || !sameStrictJsonValue(origin.binding, admitted.authorization.binding)
                      || request.machine.id !== target.managedId || request.machine.homeId !== target.homeId
                      || request.machine.enrolledMachineId !== target.enrolledMachineId
                      || !sameStrictJsonValue(request.machine.controller, target.controller)
                      || !await admitted.isCurrent()) return refused;
                    const release = admitted.retain();
                    try {
                      return await runWithServerHttpBaseUrl(admitted.serverHttpBaseUrl,
                        () => native.executePolicy({ ...request, actionOrigin: admitted.authorization }));
                    } finally { await release(); }
                  };
                }
                return createExternalActionExecutor(admitted.credentials,
                  undefined, undefined, undefined, undefined, undefined, admitted);
              },
              ...(signal ? { signal } : {}) });
            return prepared ? { ...prepared,
              ...(executeManagedFiniteWake ? { executeManagedFiniteWake } : {}) } : null;
          },
          resolveEncryption: async (signal) => {
            const own = projectInstalledAccountEncryption(params.credentials);
            if (!own) return null;
            const origin =
              await params.resolveCurrentMachineExecutionOriginContext?.(
                signal,
              );
            if (!origin || origin.machineId !== params.machineId) return null;
            const serverHttpBaseUrl = params.serverBaseUrl;
            return {
              serverIdentityId: origin.serverIdentityId,
              ...own,
              resolveAuthenticatedOwnAccountId: async (accountSignal?: AbortSignal) => {
                if (controlRuntimeResourcesDisposed || isRuntimePublicationQuiescing()
                  || params.serverBaseUrl !== serverHttpBaseUrl) return null;
                const token = params.credentials.token;
                const ownAccountId = await params.getApiMachineForSessions()?.resolveAuthenticatedAccountIdForBearer({
                  token, serverId: params.serverId, serverHttpBaseUrl, signal: accountSignal,
                });
                const authenticated = ownAccountId === undefined
                  ? (await runWithServerHttpBaseUrl(serverHttpBaseUrl, () =>
                      fetchAccountProfile({ token, projection: 'self', signal: accountSignal }))).id
                  : ownAccountId;
                return !controlRuntimeResourcesDisposed && !isRuntimePublicationQuiescing()
                  && params.serverBaseUrl === serverHttpBaseUrl ? authenticated : null;
              },
            };
          },
          resolveTarget: externalActionTargetResolver,
          // The ingress owner is published before Machine sync attaches. Build
          // its credentialed executor at the request boundary so every native
          // adapter belongs to the current Machine lifecycle.
          executor: externalActionIngressExecutor,
          ...(externalActionInstallationIdentity
            ? {
                externalActionMachineRequestPrivateKey:
                  externalActionInstallationIdentity.privateKey,
              }
            : {}),
        }
      : undefined;
  const resolveConnectedServiceAdmission = async (
    credentials: StoredCredentials,
    requester: RequesterSessionRuntimeContext | null,
    request: Readonly<{ sessionId: string | null; signal?: AbortSignal }>,
  ) => {
    const requesterId = readPreviewAccountIdFromToken(credentials.token);
    const installedAccount = credentials.token === params.credentials.token || (
      requesterId !== null && requesterId === params.externalActionAccountId
    );
    if (requester ? requester.bootstrap.attribution.accountId !== requesterId : !installedAccount) return undefined;
    const { createConnectedServiceLaunchAuthGroupSwitch } = await import('../connectedServices/resolveConnectedServiceAuthForLaunch');
    return {
      api: requester ? requester.api : params.api,
      qualifiedConnectedAccountApi: requester ? requester.qualifiedConnectedAccountApi : qualifiedConnectedAccountApi,
      accountUsageStore: requester ? requester.providerAccountUsageStore : providerAccountUsageStore,
      predictiveSwitchGuard: requester ? requester.predictiveSwitchGuard : connectedServicePredictiveSwitchGuard,
      credentialRefreshService: requester
        ? requester.connectedServiceRefreshCoordinator : params.getConnectedServiceRefreshCoordinator(),
      authGroupSwitchCoordinator: createConnectedServiceLaunchAuthGroupSwitch(selection =>
        createSessionQualifiedAuthGroupSwitchCoordinator({
          ...selection, sessionId: request.sessionId, accountContext: requester,
          ...(request.sessionId === null && requester ? {
            assertCurrent: async signal => {
              if (!await requester.isCurrent(signal)) throw new Error('requester_session_not_current');
            },
          } : {}),
        }), request.signal),
    };
  };
  const quotaRecoveryCreditUnavailable = {
    ok: false,
    errorCode: 'connected_service_quota_recovery_credit_unavailable',
    error: 'connected_service_quota_recovery_credit_unavailable',
  } as const;
  const consumeInstalledRecoveryCredit = async (input: Parameters<ConnectedServiceQuotasCoordinator['consumeRecoveryCreditForProfile']>[0]) => {
    const coordinator = params.getConnectedServiceQuotasCoordinator('manual_recovery_credit');
    return coordinator ? await coordinator.consumeRecoveryCreditForProfile(input) : quotaRecoveryCreditUnavailable;
  };
  /** This computer's own signed-in Account, as the requester of work it starts itself. */
  const prepareInstalledRequester = async (accountId: string, signal?: AbortSignal,
    machineAdmission: import('@/settings/secrets/savedSecretOperationContext').SavedSecretOperationContextV1['machineAdmission'] =
      { actorAccountId: accountId, custodianAccountId: accountId }) => {
    if (accountId !== externalActionAccountId || isRuntimePublicationQuiescing()) return null;
    const readSignal = signal ?? shutdownCancellationDomains.daemonWorkSignal;
    const source = await captureFreshAgentIsolationAccountSource(readSignal);
    if (!source || source.hostAccountAgent.accountId !== accountId) return null;
    const machine = params.getApiMachineForSessions();
    const runtime = await machine?.resolveInstalledAccountObservationRuntime(readSignal);
    if (!runtime || runtime.accountId !== accountId || runtime.serverId !== params.serverId
      || runtime.machineId !== params.machineId || !sameStoredCredentials(runtime.credentials, params.credentials)) return null;
    const serverId = params.requesterSessionCustodyServerId ?? params.serverId;
    const { prepareRequesterSessionBootstrap } = await import('../sessionEncryption/requesterSessionCredentials');
    return await prepareRequesterSessionBootstrap({
      ownRequestEvidence: { kind: 'admitted' },
      credentials: runtime.credentials,
      attribution: { accountId, serverId, machineId: params.machineId, installationId: source.hostAccountAgent.installationId },
      homeServerIdentityId: source.origin.serverIdentityId,
      boundary: { serverId, serverHttpBaseUrl: params.serverBaseUrl, happyHomeDir: configuration.happyHomeDir },
      verifyMachineAdmissionCurrent: async currentSignal => !currentSignal?.aborted
        && !isRuntimePublicationQuiescing() && params.getApiMachineForSessions() === machine
        && Boolean(await runtime.isCurrent?.()),
      machineAdmission,
      ...(signal ? { signal } : {}),
    });
  };
  const readHostedSessionMetadata = (sessionId: string) =>
    findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId)?.happySessionMetadataFromLocalWebhook;
  const externalActionExecutionInput: Parameters<typeof createDaemonExternalActionExecution>[0] = {
    readHostedSessionMetadata,
    prepareInstalledRequester,
    restartSessionWithConnectedAccount,
    consumeConnectedServiceRecoveryCredit: async ({ sessionId, request, context }) => {
      const authorization = context.externalActionExecutionAuthorization;
      const binding = authorization?.binding;
      if (!binding || !('authentication' in binding)) return quotaRecoveryCreditUnavailable;
      const { signal } = context;
      signal?.throwIfAborted();
      const isCustodian = hasInstalledRuntimeAccountCustody(context.machineAdmission, authorization);
      if (!canTargetConnectedServiceQuotaResetV1({ isCustodian, sessionId, providerCreditId: request.providerCreditId })) {
        return quotaRecoveryCreditUnavailable;
      }
      if (isCustodian) return await consumeInstalledRecoveryCredit(request);
      const attribution = projectRpcRequesterWorkAttribution({ callerInputAuthorization: authorization }, params.requesterSessionCustodyServerId);
      if (!attribution) return quotaRecoveryCreditUnavailable;
      let settled: ConnectedServiceQuotaRecoveryCreditConsumeResult | undefined;
      try {
        return await withSessionAccountContext(sessionId ?? null, async requester => {
          const coordinator = requester?.connectedServiceQuotasCoordinator;
          if (!coordinator) return quotaRecoveryCreditUnavailable;
          signal?.throwIfAborted();
          settled = await withSessionAccountHome(requester, () => coordinator.consumeRecoveryCreditForProfile(request));
          return settled;
        }, attribution, signal);
      } catch (error) {
        if (settled !== undefined) {
          logger.warn('[DAEMON] Connected Account recovery credit requester retirement incomplete');
          return settled;
        }
        if (isPluginError(error) && error.code === 'requester_session_not_current') {
          return { ok: false, errorCode: error.code, error: error.code };
        }
        throw error;
      }
    },
    resolveTransitionConnectedServiceAdmission: (credentials, requester, { sessionId, signal }) =>
      sessionId ? resolveConnectedServiceAdmission(credentials, requester, { sessionId, signal }) : Promise.resolve(undefined),
    readGuestHomeHostIdentity,
    params, requiresPortableSessionSpawnServerIdentity, requesterAccountOperationContext, acquireDaemonPluginRuntimeRegistryLease, shutdownCancellationDomains, isSessionCallerCurrent, externalActionApprovalExecutionOriginCurrentness, externalActionIngressOwner, externalActionContributedApprovalReplay, observeContributedPluginExecution, relayDiscussionAgentPublication, externalActionInstallationIdentity, ownerRemainder, isRuntimePublicationQuiescing, pluginRuntimeController, connectedAccountRequestAuthRegistry, requireConnectedAccountRequestAuthHttpPort, localServicesActionFeatureGate, localServicesRuntimeActionRoutes, localServicesRuntime, externalActionContributedInvoker, externalActionContributedDefinitionLister, externalActionTranscriptFollowLeaseRegistry,
  };
  const multiProviderPoolLaunch: import('@/session/creation/admitMultiProviderPoolLaunchRoute').MultiProviderPoolLaunchPort = {
    admitRoute: async (candidate, bootstrap) => {
      const { signal } = candidate;
      if (candidate.requesterAccountId !== (bootstrap?.attribution.accountId ?? externalActionAccountId)) {
        throw new Error('requester_session_custody_runtime_unavailable');
      }
      const requester = bootstrap
        ? await params.createRequesterSessionRuntimeContext?.(bootstrap, { bootstrapOwnership: 'borrowed' }) ?? null
        : null;
      if (bootstrap && !requester) throw new Error('requester_session_custody_runtime_unavailable');
      try {
        const credentials = bootstrap?.credentials ?? params.credentials;
        const ports = await resolveConnectedServiceAdmission(credentials, requester, { sessionId: null, signal });
        if (!ports) throw new Error('requester_session_custody_runtime_unavailable');
        const { admitMultiProviderPoolLaunchRoute: admitRoute } =
          await import('@/session/creation/admitMultiProviderPoolLaunchRoute');
        return await withSessionAccountHome(requester, () => admitRoute(candidate, { ...ports, credentials }));
      } finally {
        await requester?.dispose().catch(() => logger.debug('[DAEMON] Failed to release pool launch requester context'));
      }
    },
    prepareRequester: prepareInstalledRequester,
  };
  let actionExecutorFactory: DaemonExternalActionExecutorFactory | undefined;
  const createExternalActionExecutor: DaemonExternalActionExecutorFactory = (...args) => {
    let executor: ReturnType<DaemonExternalActionExecutorFactory> | undefined;
    const load = async () => {
      const { createDaemonExternalActionExecution } = await import('@/daemon/externalActions/execution');
      actionExecutorFactory ??= createDaemonExternalActionExecution(externalActionExecutionInput);
      return executor ??= actionExecutorFactory(...args);
    };
    return {
      execute: async (...request) => {
        const execute = async () => (await load()).execute(...request);
        // Keep startup recovery paused until the requester has settled the
        // new Session. The physical launch finishes earlier at webhook readiness.
        if (request[0] === SESSION_SPAWN_NEW_ACTION_ID_V1) return spawnRequestCoalescer.runWithRequesterSettlement(execute);
        const messageSessionId = request[0] === SESSION_MESSAGE_SEND_ACTION_ID_V1 ? readRecord(request[1])?.sessionId : undefined;
        return typeof messageSessionId === 'string' ? spawnRequestCoalescer.runMessageSend(messageSessionId, execute) : execute();
      },
      prepare: async (...request) => (await load()).prepare(...request),
      observeSessionBirth: async (...request) => (await load()).observeSessionBirth(...request),
      replayApprovedApprovalRequest: async (...request) => (await load()).replayApprovedApprovalRequest(...request),
      continueConfidentialApprovalRequest: async (...request) => (await load()).continueConfidentialApprovalRequest(...request),
    };
  };
  const sessionAccountActionAuthorizationParams = (
    credentials: StoredCredentials,
    requesterRuntime: RequesterSessionRuntimeContext | null,
    serverHttpBaseUrl: string,
  ): Parameters<typeof createDaemonSessionAccountActionAuthorizationPreparer>[0] => ({
    credentials, requesterRuntime, serverHttpBaseUrl, machineId: params.machineId, serverId: params.serverId,
    requesterSessionCustodyServerId: params.requesterSessionCustodyServerId,
    externalActionAccountId: params.externalActionAccountId,
    resolveCurrentMachineExecutionOriginContext: params.resolveCurrentMachineExecutionOriginContext,
    resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot,
    isSessionCallerCurrent,
    isRuntimeCurrent: () => !controlRuntimeResourcesDisposed && !isRuntimePublicationQuiescing(),
    readTrackedSessionAttribution: sessionId => {
      const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
      return tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1;
    },
  });
  const executeSessionAccountAction: ReturnType<
    typeof createDaemonSessionAccountActionExecutor
  > | null = externalActionIngressOwner
    ? (operation, authority) => withWebLatencyTrace(operation.requestId, async (): Promise<ActionExecuteResult> => {
        const requesterStartedAt = Date.now();
        let requesterResolved = false;
        let requesterRuntime: RequesterSessionRuntimeContext | null = null;
        try {
          requesterRuntime = await readRequesterHomeWithinActionLifetime(
            async () => !await authority.isCurrent() ? null
              : await resolveSessionAccountContext(authority.sessionId, undefined, authority.signal), authority.signal);
          requesterResolved = true;
          const credentials = requesterRuntime?.bootstrap.credentials ?? params.credentials;
          const serverHttpBaseUrl = requesterRuntime?.bootstrap.serverHttpBaseUrl ?? params.serverBaseUrl;
          const authorizationParams = sessionAccountActionAuthorizationParams(credentials, requesterRuntime, serverHttpBaseUrl);
          const execute = createDaemonSessionAccountActionExecutor({
            getMachineClient: () => params.getApiMachineForSessions(),
            serverId: params.serverId,
            serverHttpBaseUrl,
            token: credentials.token,
            credentials,
            requesterRuntime,
            startLimits: findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), authority.sessionId)?.scopedSessionRequester?.limits,
            readHostedSessionMetadata,
            // A requester's mode was admitted with its bootstrap; the daemon's own Account reads its currentness.
            readAccountEncryptionMode: async signal => requesterRuntime?.bootstrap.accountEncryptionMode
              ?? (await readAccountEncryptionCurrentnessForRead({ credentials, token: credentials.token,
                serverBaseUrl: serverHttpBaseUrl, ...(signal ? { signal } : {}) })).mode,
            resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot,
            machineId: params.machineId,
            anotherAccountSession: requesterRuntime !== null
              && requesterRuntime.bootstrap.attribution.accountId !== params.externalActionAccountId,
            initialStartDiagnostic: { phase: 'requester_runtime',
              elapsedMs: Math.max(0, Date.now() - requesterStartedAt), requesterRuntimeBound: Boolean(requesterRuntime) },
            postAgentDiscussionMessage: async (request, witness, options) => await relayDiscussionAgentPublication(
              credentials, serverHttpBaseUrl, { request, witness }, options?.signal),
            createExecutor: (getCurrentTurnWorkDepth, isCallerCurrent, postAgentDiscussionMessage, knownExecutionPlacement) =>
              createExternalActionExecutor(
                credentials,
                getCurrentTurnWorkDepth,
                isCallerCurrent,
                undefined,
                requesterRuntime,
                undefined,
                undefined,
                postAgentDiscussionMessage,
                knownExecutionPlacement,
              ),
            prepareSessionAccountCatalog: admission => readDaemonSessionAccountCatalogOperation(authorizationParams, admission),
            prepareExternalActionAuthorization: createDaemonSessionAccountActionAuthorizationPreparer(authorizationParams),
          });
          return await withSessionAccountHome(requesterRuntime, () => execute(operation, authority));
        } catch (error) {
          if (authority.signal?.aborted) return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
          const homeFailure = readRequesterHomeActionFailure(error);
          if (homeFailure) return homeFailure;
          const carriedFailure = readActionFailureEnvelope(error)
            ?? (error instanceof Error ? readActionFailureEnvelope(error.cause) : null);
          if (carriedFailure) return carriedFailure;
          const phase = requesterResolved ? 'session_account.credentialed_factory' : 'session_account.requester_runtime';
          const failure = normalizeActionExecutorThrownError(error, phase);
          if (failure.errorCode === 'target_unavailable') {
            return { ok: false, ...failure, error: 'target_unavailable' };
          }
          const homeErrorCode = readHomeRefusalCode(error)
            ?? (error instanceof HttpStatusError && failure.errorCode === 'not_authenticated' ? failure.errorCode : null);
          if (homeErrorCode) {
            return { ok: false, errorCode: homeErrorCode, error: homeErrorCode, failureCause: { ...failure.failureCause, errorCode: homeErrorCode } };
          }
          logger.warnLocalFile('[Session Account Action] Failed', {
            actionId: operation.actionId, failureCause: failure.failureCause,
          });
          // Requester custody names why this Session's sign-in is unavailable.
          if (!requesterResolved && isPluginError(error)) {
            const withoutSignIn = refuseAgentActionWithoutRequesterSignInV1();
            const requesterAccountId = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), authority.sessionId)?.scopedSessionRequester?.attribution.accountId;
            return error.code === withoutSignIn.errorCode
              ? (requesterAccountId && refuseByRequesterActionChoices(requesterAccountId, operation.actionId, operation.surface ?? 'agent')) || withoutSignIn : { ok: false, errorCode: failure.errorCode, error: failure.errorCode, failureCause: failure.failureCause };
          }
          return { ok: false, errorCode: 'internal_error', error: 'internal_error', failureCause: failure.failureCause };
        } finally {
          await releaseSessionAccountContext(requesterRuntime);
        }
      }, authority.sessionId)
    : null;
  const externalActionApi:
    | NonNullable<
        Parameters<typeof startDaemonControlServer>[0]['externalActionApi']
      >
    | undefined = externalActionIngressOwner
    ? {
        currentAccountId: externalActionAccountId,
        resolveManagedControlControllerTarget: async (actionId, input, signal) => await resolveManagedControlControllerTarget({
          actionId, rawInput: input, credentials: params.credentials,
          serverHttpBaseUrl: params.serverBaseUrl, signal,
        }),
        executeOriginalAccountAction: async request => {
          const origin = await params.resolveCurrentMachineExecutionOriginContext?.(request.signal);
          if (!origin || origin.machineId !== params.machineId)
            return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
          return await dispatchOriginalAccountAction({
            credentials: params.credentials,
            readExecutorMachine: params.readMachine,
            serverHttpBaseUrl: params.serverBaseUrl,
            serverIdentityId: origin.serverIdentityId,
            actionId: request.actionId, input: request.input,
            requestId: request.actionRequestId ?? randomUUID(),
            target: request.target ?? { kind: 'machine', machineId: params.machineId },
            invocation: { caller: { kind: 'host' }, surface: request.surface ?? 'cli', authority: request.authority },
            authority: request.authority, signal: request.signal,
          });
        },
        readAccountCurrentness: createAccountServerPatCurrentnessReader({
          get serverBaseUrl() { return params.serverBaseUrl; },
        }),
        readEncryptionAccess: createAccountServerPatEncryptionAccessReader({
          accountId: externalActionAccountId,
          get serverBaseUrl() { return params.serverBaseUrl; },
        }),
        verifyPat: createDaemonPatVerifier({
          accountId: externalActionAccountId,
          introspect: createAccountServerPatIntrospector({
            daemonConnectionToken: params.credentials.token,
            get serverBaseUrl() { return params.serverBaseUrl; },
          }),
        }),
        resolveInstallationId: () =>
          readInstallationIdentityIfExistsSync()?.installationId ?? null,
        verifyExecutionAuthorization: async (input) => {
          const installation = readInstallationIdentityIfExistsSync();
          if (
            !installation ||
            installation.installationId !==
              input.authorization.binding.installationId
          )
            return false;
          return await verifyExternalActionExecutionAuthorizationCurrent({
            ...input,
            privateKey: installation.privateKey,
            installationId: installation.installationId,
            serverHttpBaseUrl: params.serverBaseUrl,
          });
        },
        mintExecutionAuthorization: async ({
          actionId,
          envelope,
          machineId,
          pat,
          signal,
        }) =>
          await mintExternalActionExecutionAuthorization({
            actionId,
            envelope,
            machineId,
            pat,
            serverHttpBaseUrl: params.serverBaseUrl,
            ...(signal ? { signal } : {}),
          }),
        ...externalActionIngressOwner,
        get currentServerHttpBaseUrl() { return externalActionIngressOwner.currentServerHttpBaseUrl; },
      }
    : undefined;
  /**
   * The control-runtime shutdown phases, in the one order the daemon uses. Each
   * phase is independent: a runner cleanup that rejects must not stop External
   * Session generations from retiring, control-runtime resources from being
   * disposed, or the control socket from being stopped — a shutdown that skipped
   * them would still report itself finished. Failures are collected and rethrown
   * afterwards so the caller still sees exactly what failed.
   */
  const runControlRuntimeShutdownPhases = async (
    trailingPhases: ReadonlyArray<
      readonly [phase: string, run: () => Promise<void>]
    > = [],
  ): Promise<void> => {
    // Owning native removal keeps its installed transport and Account lifetime
    // until settlement. Rejection retains recovery custody rather than teardown.
    await onChildExitedBase.awaitPendingExits();
    await sessionRunnerRespawnManager.awaitTerminalSettlement();
    // Runners can outlive the daemon. Releasing their invocations during shutdown
    // must preserve the running model binding for reattachment.
    shutdownCancellationDomains.beginShutdown();
    const failures: unknown[] = [];
    const phases: ReadonlyArray<readonly [string, () => Promise<void>]> = [
      ['runner_plugin_mcp', async () => { await runnerPluginMcp.dispose(); }],
      [
        'runner_plugin_services_host',
        async () => {
          await runnerDaemonPluginServicesHost.dispose();
          await runnerExecutionRunSnapshots.dispose();
        },
      ],
      [
        'runner_agent_daemon_facets',
        async () => {
          await runnerAgentDaemonFacetService.dispose();
        },
      ],
      [
        'external_session_host_operations',
        async () => {
          await externalSessionHostOperationOwner.retire();
        },
      ],
      ...(externalActionIngressOwner?.approvalAcknowledgement
        ? [['external_action_approval_acknowledgement', externalActionIngressOwner.approvalAcknowledgement.close] as const]
        : []),
      ...(externalActionTranscriptFollowLeaseRegistry
        ? [
            [
              'external_action_transcript_follow_leases',
              async () => {
                await externalActionTranscriptFollowLeaseRegistry.dispose();
              },
            ] as const,
          ]
        : []),
      ['control_runtime_resources', disposeControlRuntimeResources],
      ['idle_session_host', sessionHostPlacement.stopIdleHost],
      ['ended_runner_state_retirement', async () => { await endedRunnerStateRetirement; }],
      ...trailingPhases,
    ];
    for (const [phase, run] of phases) {
      try {
        await run();
      } catch (error) {
        failures.push(error);
        logger.debug(
          `[DAEMON RUN] Control-runtime shutdown phase failed: ${phase}`,
          error,
        );
      }
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) {
      throw new AggregateError(
        failures,
        'Daemon control-runtime shutdown phases failed',
      );
    }
  };
  // Opaque RPC release handles only. The canonical PID cleanup owner retains
  // custody; this map carries no broker authority or selection state.
  const providerBrokerBindingReleaseById = new Map<
    string,
    Readonly<{
      sessionId: string;
      cleanup: () => Promise<void>;
      readManagedBinding?: (proof: ManagedRunBindingProof, signal?: AbortSignal) => Promise<ManagedRunBindingResult | null>;
      managedConsumerCredential?: string;
    }>
  >();
  // An attached Run owns this opaque preparation handle. The parent Session's
  // registered cleanup remains the fallback when the Run cannot retire it.
  const selectedMcpPreparationReleaseById = new Map<
    string,
    Readonly<{
      sessionId: string;
      runId: string;
      tracked: TrackedSession;
      cleanup: () => Promise<void>;
    }>
  >();
  // A brokered Session endpoint is this daemon process's tunnel listener,
  // pinned to the resource revision it opened at. Absent: never opened here.
  const sessionBrokeredTeamEndpointCurrentness = new WeakMap<TrackedSession, 'current' | 'not_current'>();
  const readSessionBrokeredTeamEndpoint = (tracked: TrackedSession | null | undefined): RunnerSessionBrokeredTeamEndpoint => {
    if (!tracked || !usesBrokeredTeamModel(tracked)) return 'not_brokered';
    // A runner retained across a daemon restart still holds its predecessor's endpoint.
    return sessionBrokeredTeamEndpointCurrentness.get(tracked)
      ?? (tracked.reattachedFromDiskMarker === true ? 'not_current' : 'current');
  };
  type ManagedRunBindingOpen = Extract<AgentRuntimeDaemonServiceRequestV1['operation'], { kind: 'provider_managed.binding.open' }>;
  type ManagedRunBindingProof = Omit<ManagedRunBindingOpen, 'kind' | 'requestId'>;
  type ManagedRunBindingResult = Extract<Extract<AgentRuntimeDaemonServiceResponseV1, { ok: true }>['result'], { kind: 'provider_managed.binding' }>;
  const managedRunBindingProof = (operation: ManagedRunBindingProof): ManagedRunBindingProof => ({
    executionRunId: operation.executionRunId, executionRunOccurrenceId: operation.executionRunOccurrenceId,
    agentId: operation.agentId, modelId: operation.modelId, runtimeBindingBasis: operation.runtimeBindingBasis,
    expectedAccountSettingsScopeKey: operation.expectedAccountSettingsScopeKey,
  });
  const resolveAttachedProviderAccount = async (sessionId: string, tracked: TrackedSession,
    expectedScopeKey: string, signal: AbortSignal,
    code: 'provider_authorization_changed' | 'provider_endpoint_unavailable' = 'provider_endpoint_unavailable') => (async () => {
    const requester = await resolveSessionAccountContext(sessionId, undefined, signal);
    const refuse = (reason: RunProviderAuthorizationRefusal, outerCode = code) => reportRunProviderAuthorizationRefusal(
      reason, requester ? 'requester_account' : 'daemon_account', outerCode);
    let accountReturned = false;
    try {
      const credentials = requester ? requester.bootstrap.credentials : params.credentials;
      const requestAccountId = requester ? requester.bootstrap.attribution.accountId : readPreviewAccountIdFromToken(params.credentials.token);
      if (!requestAccountId) throw refuse('daemon_account_missing');
      if (resolveForegroundAccountSettingsScopeKey(credentials) !== expectedScopeKey) throw refuse('request_settings_scope_mismatch');
      if (requester && requester.bootstrap.attribution.serverId !== params.serverId) throw refuse('request_home_identity_mismatch');
      if (requester && requester.bootstrap.attribution.machineId !== params.machineId) throw refuse('request_machine_mismatch');
      const serverHttpBaseUrl = requester ? requester.bootstrap.serverHttpBaseUrl : params.serverBaseUrl;
      if (requester && normalizeServerHttpBaseUrl(serverHttpBaseUrl) !== normalizeServerHttpBaseUrl(params.serverBaseUrl)) {
        throw refuse('request_home_origin_mismatch');
      }
      const lifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
      const savedSecretOperationContext = requester ? withLentProvider(requester.bootstrap.savedSecretOperationContext, tracked) : undefined;
      const readSnapshotForAccount = () => savedSecretOperationContext ? savedSecretOperationContext.readSnapshot() : getActiveAccountSettingsSnapshot();
      const readSnapshot = () => {
        const snapshot = readSnapshotForAccount();
        return snapshot?.scopeKey === expectedScopeKey ? snapshot : null;
      };
      const readCustodyRefusal = (): RunProviderAuthorizationRefusal | null => {
        if (signal.aborted) return 'daemon_work_aborted';
        if (isRuntimePublicationQuiescing()) return 'daemon_publication_quiescing';
        if (!isCurrentTrackedSession(params.trackedSessionsByKey, tracked)) return 'tracked_runner_replaced';
        if (tracked.reportMarkerCustody?.retiring === true) return 'tracked_runner_retiring';
        if (tracked.happySessionId !== sessionId) return 'tracked_session_mismatch';
        if (requester) return tracked.requesterSessionRuntimeContext === requester ? null : 'requester_custody_replaced';
        return lifetimeToken === getActiveAccountSettingsSnapshotLifetimeToken() ? null : 'account_settings_lifetime_changed';
      };
      const isCurrentPidOwner = () => readCustodyRefusal() === null;
      const readCheckedAccountSnapshot = async (): Promise<
        { snapshot: NonNullable<ReturnType<typeof readSnapshot>>; reason?: never } | { reason: RunProviderAuthorizationRefusal; snapshot?: never }
      > => {
        const before = readCustodyRefusal();
        if (before) return { reason: before };
        try {
          await assertSessionAccountCurrent(sessionId, requester);
        } catch { return { reason: 'session_account_no_longer_current' }; }
        const after = readCustodyRefusal();
        if (after) return { reason: after };
        try {
          const snapshot = readSnapshotForAccount();
          if (!snapshot) return { reason: 'account_settings_snapshot_missing' };
          return snapshot.scopeKey === expectedScopeKey ? { snapshot } : { reason: 'account_settings_snapshot_scope_mismatch' };
        } catch { return { reason: 'account_settings_snapshot_unreadable' }; }
      };
      const readCurrentnessRefusal = async () => (await readCheckedAccountSnapshot()).reason ?? null;
      const isCurrent = async () => await readCurrentnessRefusal() === null;
      const purposeResolver = requester ? requester.resolveManagedPurposeBindingIntent : params.resolveManagedPurposeBindingIntent;
      const purposeSelectionResolver = requester ? requester.resolveManagedPurposeBindingIntentSelection : params.resolveManagedPurposeBindingIntentSelection;
      const activatePurposeBindings = requester ? requester.activatePurposeBindings : params.activatePurposeBindings;
      const observeConnectedAccountSourceModels = requester ? undefined : params.observeConnectedAccountSourceModels;
      const reason = await readCurrentnessRefusal();
      if (reason) throw refuse(reason);
      // Returned closures borrow the exact tracked runtime; PID retirement owns it.
      accountReturned = true;
      return { accountId: requestAccountId, credentials, requester, serverHttpBaseUrl,
        isCurrent, isCurrentPidOwner, readCurrentnessRefusal, readCheckedAccountSnapshot, refuse,
        managedProviderAccountAuthority: managedProviderAccountAuthorityFor(requester),
        ...(activatePurposeBindings && observeConnectedAccountSourceModels ? { connectedAccountProviderLaunch: {
          purposeBindings: { activatePurposeBindings },
          connectedAccountRequestAuth: connectedAccountRequestAuthService,
          observeConnectedAccountSourceModels,
        } } : {}),
        ...(savedSecretOperationContext ? { savedSecretOperationContext } : {}),
        release: async () => await releaseSessionAccountContext(requester),
        readCurrentAccountSettingsSnapshot: () => isCurrentPidOwner() ? readSnapshot() : null,
        readAccountSettingsSnapshot: async () => (await readCheckedAccountSnapshot()).snapshot ?? null,
        ...(purposeResolver ? { resolveManagedPurposeBindingIntent: async (input: Parameters<typeof purposeResolver>[0]) => {
          // The nested Connected Account reader checks the same requester at
          // entry. Share that read proof; keep the post-read fence fresh.
          const binding = await (async () => {
            const refusal = await readCurrentnessRefusal();
            if (refusal) throw refuse(refusal, 'provider_authorization_changed');
            return await withSessionAccountHome(requester, () => purposeResolver(input));
          })();
          const refusal = await readCurrentnessRefusal();
          if (refusal) throw refuse(refusal, 'provider_authorization_changed');
          return binding;
        } } : {}),
        ...(purposeSelectionResolver ? { resolveManagedPurposeBindingIntentSelection: (input: Parameters<typeof purposeSelectionResolver>[0]) =>
          withSessionAccountHome(requester, () => purposeSelectionResolver(input)) } : {}),
        withHome: <T>(read: () => Promise<T>) => runWithServerHttpBaseUrl(serverHttpBaseUrl, read),
      };
    } finally {
      if (!accountReturned) await releaseSessionAccountContext(requester);
    }
  })();
  const openAttachedManagedRunBinding = async (input: Readonly<{ sessionId: string; tracked: TrackedSession;
    proof: ManagedRunBindingProof; signal: AbortSignal }>): Promise<ManagedRunBindingResult | null> => {
    const proof = managedRunBindingProof(input.proof);
    const basis = proof.runtimeBindingBasis;
    if (!params.openAccountConnectionManagedConsumerSource || basis.deployment.kind !== 'managedLocal'
      || basis.deployment.managedRuntime.sharing !== 'connectionMachine'
      || basis.runtimeCredentialTransport?.destination.kind !== 'httpHeader') return null;
    // Traced phases run in callbacks; keep the managed narrowing in a local.
    const deployment = basis.deployment;
    const lifetime = new AbortController();
    const signal = AbortSignal.any([lifetime.signal, shutdownCancellationDomains.daemonWorkSignal]);
    const preparationSignal = AbortSignal.any([signal, input.signal]);
    const resources = createProviderLaunchResourceScope();
    const trace = <T>(phase: Parameters<typeof traceRunPreparationPhase>[1], work: () => Promise<T>) =>
      traceRunPreparationPhase(proof.executionRunId, phase, preparationSignal, work);
    let bindingPublished = false;
    try {
      const account = await trace('binding_account_context', () =>
        resolveAttachedProviderAccount(input.sessionId, input.tracked, proof.expectedAccountSettingsScopeKey, signal));
      resources.register(account.release);
      const resolveManagedPurposeBindingIntent = account.resolveManagedPurposeBindingIntent;
      if (!resolveManagedPurposeBindingIntent) return null;
      const admitRun = async (currentSignal: AbortSignal = signal) => {
        const readSignal = AbortSignal.any([signal, currentSignal]);
        try {
          // Resolve the exact Run occurrence and Provider selection once when
          // opening this binding; subsequent effects consume that admission.
          const current = await (async () => {
            if (!await account.isCurrent()) return null;
            return await account.withHome(async () => {
              const rpc = { token: account.credentials.token, sessionId: input.sessionId,
                method: `${input.sessionId}:${SESSION_RPC_METHODS.EXECUTION_RUN_BROKER_AUTHORITY_RESOLVE_V1}`,
                request: SessionExecutionRunBrokerAuthorityRequestV1Schema.parse({ v: 1, executionRunId: proof.executionRunId,
                  expectedOccurrenceId: proof.executionRunOccurrenceId, expectedProviderConnectionModel: {
                    agentId: proof.agentId, agentTargetKey: basis.agentTargetKey, providerConnectionId: basis.connectionId, modelId: proof.modelId,
                  } }), signal: readSignal,
                ...deferSessionRpcEncryption({ reason: 'session-control', credentials: account.credentials, idOrPrefix: input.sessionId, signal: readSignal }) };
              try {
                const response = SessionExecutionRunBrokerAuthorityResponseV1Schema.parse(await callSessionRpc(rpc));
                return await account.isCurrent() ? response : null;
              } catch (error) {
                if (error instanceof SessionRpcTransportUnavailableError) return null;
                throw error;
              }
            });
          })();
          return current?.status === 'current' && current.executionRunId === proof.executionRunId
            && current.occurrenceId === proof.executionRunOccurrenceId && current.parentSessionId === input.sessionId
            && await (() => account.isCurrent())();
        } catch { return false; }
      };
      input.signal.throwIfAborted();
      if (!await trace('binding_run_authority', () => admitRun(preparationSignal))) return null;
      // The existing binding lifetime is released by End/close and PID cleanup.
      // Its original identity and selection are in proof, not a fresh Run RPC.
      const isRunCurrent = async (currentSignal: AbortSignal = signal) =>
        !signal.aborted && !currentSignal.aborted && account.isCurrentPidOwner()
        && account.readCurrentAccountSettingsSnapshot() !== null;
      const targetMachineId = basis.deployment.gatewayPlacement?.kind === 'machine'
        ? basis.deployment.gatewayPlacement.machineId : params.machineId;
      const application = { agentTargetKey: basis.agentTargetKey, implementationIdentity: basis.deployment.implementationIdentity,
        endpointTemplateId: basis.endpoint.endpointTemplateId, protocol: basis.endpoint.protocol };
      const opened = await trace('managed_source_open', () => params.openAccountConnectionManagedConsumerSource!({ targetMachineId, accountId: account.accountId,
        runtimeBindingBasis: basis, agentId: proof.agentId, modelId: proof.modelId,
        request: { consumer: { kind: 'execution_run', executionRunId: proof.executionRunId }, executionRunOccurrenceId: proof.executionRunOccurrenceId,
          consumerMachineId: params.machineId, application, source: { kind: 'account_connection', connectionId: basis.connectionId,
            expectedConnectionSecurityFingerprint: basis.credentialAuthorization.connectionSecurityFingerprint,
            expectedManagedRuntimeBindingFingerprint: createProviderManagedRuntimeBindingFingerprintV1({
              implementationIdentity: deployment.implementationIdentity, managedRuntime: deployment.managedRuntime,
              purposeBindings: deployment.purposeBindings }) } },
        expectedAccountSettingsScopeKey: proof.expectedAccountSettingsScopeKey,
        readAccountSettingsSnapshot: async () => account.readCurrentAccountSettingsSnapshot(),
        resolveManagedPurposeBindingIntent, signal: preparationSignal, isCurrent: isRunCurrent }, account.requester ?? undefined));
      if (!opened) return null;
      resources.register(opened.retire);
      const endpointUrl = opened.access.endpointUrl(application.endpointTemplateId);
      if (!endpointUrl) return null;
      let cleanup: (() => Promise<void>) | null = null;
      const consumer = await trace('consumer_application_start', () => startManagedProviderConsumerApplication({ signal, endpointUrl, credentialTransport: basis.runtimeCredentialTransport,
        request: async request => {
          if (await isRunCurrent(request.signal) && await opened.revalidate(request.signal)) {
            return { ok: true, response: await opened.access.request(request) };
          }
          lifetime.abort();
          void cleanup?.().catch(() => undefined); // The existing PID cleanup retains failed release custody.
          return { ok: false, reasonCode: 'resource_forbidden' };
        } }));
      resources.register(consumer.cleanup);
      input.signal.throwIfAborted();
      if (!await trace('binding_source_currentness', () => opened.revalidate(preparationSignal))) return null;
      const bindingId = randomUUID();
      const result = { kind: 'provider_managed.binding' as const, bindingId, endpointUrl: consumer.endpointUrl,
        headers: { [basis.runtimeCredentialTransport.destination.name]: consumer.renderedCredential } };
      const release = resources.transfer();
      let unregister: (() => void) | null = null;
      cleanup = async () => {
        lifetime.abort();
        await release?.();
        providerBrokerBindingReleaseById.delete(bindingId);
        unregister?.();
      };
      unregister = registerSessionSpawnResourceCleanup({ trackingKey: input.tracked.trackingKey, spawnResourceCleanupByKey: params.spawnResourceCleanupByKey,
        label: 'provider_managed.binding.open',
        isCurrentOwner: account.isCurrentPidOwner,
        cleanup: async () => { await cleanup?.(); } });
      if (!unregister) { await cleanup(); return null; }
      providerBrokerBindingReleaseById.set(bindingId, { sessionId: input.sessionId,
        managedConsumerCredential: consumer.credential,
        cleanup: async () => { await cleanup?.(); },
        readManagedBinding: async (currentProof, currentSignal) => {
          if (!isDeepStrictEqual(currentProof, proof)) return null;
          if (!consumer.isCurrent()) { await cleanup?.(); return null; }
          const readSignal = currentSignal ? AbortSignal.any([signal, currentSignal]) : signal;
          if (!await isRunCurrent(readSignal)) {
            if (!readSignal.aborted) await cleanup?.();
            return null;
          }
          return consumer.isCurrent() ? result : null;
        } });
      bindingPublished = true;
      return result;
    } finally {
      if (!bindingPublished) {
        lifetime.abort();
        await resources.retire();
      }
    }
  };
  const resolveRunnerProviderPreparation = async (request: ExecutionRunProviderLaunchRequest,
    context: Parameters<AgentRuntimeDaemonServiceRoutes['dispatch']>[1]): Promise<RunnerExecutionRunProviderPreparation | null> => {
    const tracked = context.trackedSession;
    if (!tracked) throw reportRunProviderAuthorizationRefusal('run_runner_missing', 'runner_snapshot');
    if (!await context.isCurrent()) throw reportRunProviderAuthorizationRefusal('runner_service_no_longer_current', 'runner_snapshot');
    context.signal?.throwIfAborted();
    const account = await traceRunPreparationPhase(request.runId, 'request_account_context', context.signal, () =>
      resolveAttachedProviderAccount(context.sessionId, tracked, request.expectedAccountSettingsScopeKey,
        shutdownCancellationDomains.daemonWorkSignal, 'provider_authorization_changed'));
    try {
      if (account.savedSecretOperationContext && request.selection && 'providerConnectionId' in request.selection) {
        assertLentProviderKey(account.savedSecretOperationContext, tracked, request.selection.providerConnectionId);
      }
      const readCurrentnessRefusal = async () => await context.isCurrent()
        ? await account.readCurrentnessRefusal()
        : 'runner_service_no_longer_current' as const;
      const settings = await traceRunPreparationPhase(request.runId, 'request_settings', context.signal,
        () => account.readCheckedAccountSnapshot());
      if (settings.reason) throw account.refuse(settings.reason);
      const accountSettingsSnapshot = settings.snapshot;
      const serverSnapshot = await traceRunPreparationPhase(request.runId, 'request_features', context.signal,
        () => readServerFeaturesSnapshotForRead({
          serverUrl: params.serverBaseUrl,
          signal: context.signal,
          readOwner: params.resolveServerFeaturesSnapshot,
        }));
      const projectProviderModels = params.projectProviderModels;
      const refusal = await readCurrentnessRefusal();
      if (refusal) throw account.refuse(refusal);
      const isCurrent = async () => await readCurrentnessRefusal() === null;
      return { providerAccountId: account.accountId, machineId: params.machineId, happyHomeDir: configuration.happyHomeDir, accountSettingsSnapshot,
        readAccountSettingsSnapshot: account.readCurrentAccountSettingsSnapshot,
        ...(account.savedSecretOperationContext ? { savedSecretOperationContext: account.savedSecretOperationContext } : {}),
        featureEnabled: resolveCliFeatureDecision({ featureId: 'providers', env: params.processEnv,
          ...(serverSnapshot ? { serverSnapshot } : {}) }).state === 'enabled',
        readCurrentnessRefusal,
        ...(account.resolveManagedPurposeBindingIntent ? { resolveManagedPurposeBindingIntent: account.resolveManagedPurposeBindingIntent } : {}),
        ...(account.resolveManagedPurposeBindingIntentSelection ? { resolveManagedPurposeBindingIntentSelection: account.resolveManagedPurposeBindingIntentSelection } : {}),
        managedProviderAccountAuthority: account.managedProviderAccountAuthority,
        connectedAccountProviderLaunch: account.connectedAccountProviderLaunch,
        readModelProjection: account.requester
          ? createRequesterLaunchModelProjectionReader(account.requester, isCurrent, account.savedSecretOperationContext)
          : createAccountScopedProviderModelProjectionReader({ serverUrl: account.serverHttpBaseUrl,
              readCredentials: async () => await account.isCurrent() ? account.credentials : null,
              readAccountSettingsSnapshot: account.readAccountSettingsSnapshot,
              isCurrent,
              ...(projectProviderModels ? { localAdmittedProjection: {
                machineId: params.machineId,
                read: (projection, signal) => projectProviderModels(projection, signal),
              } } : {}),
            }),
        ...(request.teamCredentialModel ? { prepareTeamCredentialProviderBinding: async () => {
          const team = request.teamCredentialModel!;
          if (!params.openTeamCredentialProviderBinding
            || !request.selection || !('providerConnectionId' in request.selection) || request.selection.providerConnectionId !== null
            || request.selection.agentTargetKey !== team.agentTargetKey || request.selection.modelId !== team.modelId) {
            throw new SessionTeamCredentialLaunchUnavailableError();
          }
          if (team.deliveryMode === 'vendor-native') {
            const accepted = tracked.spawnOptions?.teamCredentialBindings?.find(binding => binding.slot.kind === 'provider_model');
            if (accepted?.resourceId !== team.resourceId || accepted.teamId !== team.teamId
              || accepted.deliveryMode !== team.deliveryMode || !team.nativeDelivery
              || !isDeepStrictEqual(accepted.nativeDelivery, team.nativeDelivery)) {
              throw new SessionTeamCredentialLaunchUnavailableError();
            }
          }
          return await params.openTeamCredentialProviderBinding({ sessionId: context.sessionId,
            consumer: { kind: 'execution_run', executionRunId: request.runId },
            teamId: team.teamId, resourceId: team.resourceId, expectedResourceRevision: team.expectedResourceRevision,
            deliveryMode: team.deliveryMode, ...(team.nativeDelivery ? { nativeDelivery: team.nativeDelivery } : {}),
            agentId: request.agentId, agentTargetKey: team.agentTargetKey, modelId: team.modelId,
            ...(account.savedSecretOperationContext ? { providerSettingsOperationContext: account.savedSecretOperationContext } : {}),
            signal: context.signal ?? shutdownCancellationDomains.daemonWorkSignal,
          });
        } } : {}),
        prepareManagedEndpoint: async ({ scope, authorization, registerCleanup, signal }) => {
          const unavailable = () => createForegroundProviderError('provider_endpoint_unavailable');
          if (scope.kind !== 'execution_run' || scope.executionRunId !== request.runId || !request.controllerOccurrenceId
            || !await context.isCurrent() || !await account.isCurrent()) throw unavailable();
          const proof: ManagedRunBindingProof = { executionRunId: request.runId,
            executionRunOccurrenceId: request.controllerOccurrenceId, agentId: request.agentId, modelId: authorization.binding.selection.model.id,
            runtimeBindingBasis: projectProviderRuntimeBindingBasis(authorization), expectedAccountSettingsScopeKey: request.expectedAccountSettingsScopeKey };
          const opened = await openAttachedManagedRunBinding({ sessionId: context.sessionId, tracked, proof,
            signal: signal ?? context.signal ?? shutdownCancellationDomains.daemonWorkSignal });
          const binding = opened ? providerBrokerBindingReleaseById.get(opened.bindingId) : null;
          if (!opened || !binding?.managedConsumerCredential || !binding.readManagedBinding) throw unavailable();
          registerCleanup(binding.cleanup);
          return { normalizedUrl: opened.endpointUrl, downstreamBearer: binding.managedConsumerCredential,
            cleanup: binding.cleanup,
            revalidateBeforeCommit: async (signal) => {
              if (await context.isCurrent() && await account.isCurrent()
                && providerBrokerBindingReleaseById.get(opened.bindingId) === binding && await binding.readManagedBinding!(proof, signal)) {
                return { ok: true as const };
              }
              await binding.cleanup();
              return { ok: false as const, error: unavailable() };
            },
          };
        },
      };
    } finally { await account.release(); }
  };
  const sessionLiveWorkProducer = createSessionLiveWorkProducer({
    startup: spawnRequestCoalescer,
    readRequester: tracked => readTrackedRequester(tracked, params.serverId),
    readSessions: () => [...params.trackedSessionsByKey.values()],
    readActivity: tracked => readSessionRunnerLiveWork(tracked, shutdownCancellationDomains.daemonWorkSignal),
  });
  notifySessionLiveWorkChanged = () => sessionLiveWorkProducer.notifyChanged();
  let sourceFollow: Readonly<{ machine: ApiMachineClient; serverHttpBaseUrl: string; personalSettingsLifetime: number; isCurrent: () => Promise<boolean>;
    dispatcher: ReturnType<typeof createSessionFollowOccurrenceDispatcher> }> | null = null;
  let sourceRunRoutes: Readonly<{ machine: ApiMachineClient; isCurrent: () => Promise<boolean>;
    routes: ReturnType<typeof createObservedAccountRunFollowRoutes> }> | null = null;
  shutdownCancellationDomains.daemonWorkSignal.addEventListener('abort', () => {
    sourceRunRoutes?.routes.dispose(); sourceRunRoutes = null;
  }, { once: true });
  const readFollowServerFeaturesSnapshot = async () => await params.api.getServerFeaturesSnapshot?.();
  const dispatchSessionFollowOccurrence = async (request: import('@/agent/runtime/session/follow/sessionFollowOccurrenceDispatcher').SessionFollowOccurrenceDispatch): Promise<import('@/agent/runtime/session/follow/sessionFollowOccurrenceDispatcher').SessionFollowReceiverRangeResult | SessionActivityChangedResult | void> => {
    const diagnostic = 'observations' in request ? { entry: 'receiver_range', destinationSessionId: request.destinationSessionId,
      ...(request.sourceSessionId ? { sourceSessionId: request.sourceSessionId } : {}) }
      : request.occurrence && !('original' in request.occurrence) ? { entry: 'occurrence',
        ...projectSessionFollowOccurrenceDiagnostic(request.occurrence) } : null;
    if (isRuntimePublicationQuiescing()) {
      if (diagnostic) logger.debug('[Session Follow] Daemon dispatch', { ...diagnostic, phase: 'publication', status: 'held', reason: 'quiescing' });
      return;
    }
    if (diagnostic) logger.debug('[Session Follow] Daemon dispatch', { ...diagnostic, phase: 'requester_context', status: 'started' });
    const sessionId = 'sourceSessionIdChanged' in request ? request.contextSessionId ?? null
      : 'accountFollowSourcesChanged' in request ? null
      : 'executionRunSourceChanged' in request ? 'sessionId' in request.executionRunSourceChanged ? request.executionRunSourceChanged.sessionId : null
      : 'observations' in request ? request.destinationSessionId
      : request.destinationSessionId ?? ('original' in request.occurrence
        ? request.occurrence.original.source.kind === 'execution_run' && 'sessionId' in request.occurrence.original.source
          ? request.occurrence.original.source.sessionId : request.contextSessionId ?? null
        : request.occurrence.sourceSessionId);
    return await withSessionProcessContext(sessionId, async requester => {
      if (diagnostic) logger.debug('[Session Follow] Daemon dispatch', { ...diagnostic, phase: 'requester_context',
        status: 'completed', requester: requester !== null });
      const machine = params.getApiMachineForSessions();
      const installation = readInstallationIdentityIfExistsSync();
      const signal = shutdownCancellationDomains.daemonWorkSignal;
      if (!installation) {
        if (diagnostic) logger.debug('[Session Follow] Daemon dispatch', { ...diagnostic, phase: 'installation', status: 'held', reason: 'installation_missing' });
        return;
      }
      if (requester) {
        if (diagnostic) logger.debug('[Session Follow] Daemon dispatch', { ...diagnostic, phase: 'requester_currentness', status: 'started' });
        if (!await requester.isCurrent(signal)) {
          if (diagnostic) logger.debug('[Session Follow] Daemon dispatch', { ...diagnostic, phase: 'requester_currentness', status: 'held', reason: 'requester_not_current' });
          return;
        }
        const bootstrap = requester.bootstrap;
        const dispatcher = createSessionFollowOccurrenceDispatcher({ accountId: bootstrap.attribution.accountId,
          credentials: bootstrap.credentials, serverId: bootstrap.attribution.serverId,
          serverHttpBaseUrl: bootstrap.serverHttpBaseUrl, machineId: params.machineId,
          installationId: installation.installationId, signal, rulesCache: requester.sessionFollowRuleCache,
          runRoutes: requester.sessionFollowRunRoutes,
          dispatchReceiverRange: async (range, sourcePublisher) => {
            await dispatchSessionFollowOccurrence({ ...range, ...(sourcePublisher ? { sourcePublisher } : {}) });
          },
          isCurrent: async () => !isRuntimePublicationQuiescing() && await requester.isCurrent(signal),
          subscribeInvalidation: bootstrap.subscribeSessionFollowRules,
          spawnSession, isSessionAlreadyRunning, resolveServerFeaturesSnapshot: readFollowServerFeaturesSnapshot,
          resolveSourceKeyContext: async () => {
            const origin = await createCurrentMachineExecutionOriginContextResolver({ serverUrl: bootstrap.serverHttpBaseUrl,
              resolveCurrentMachineId: () => params.machineId })(signal);
            return origin?.machineId === params.machineId && await requester.isCurrent(signal)
              ? { serverIdentityId: origin.serverIdentityId, authority: 'account_automation', surface: 'api', signal } : null;
          },
          isPersonalCurrent: () => bootstrap.savedSecretOperationContext.isCurrent(),
          dispatchPersonal: async (dispatch, isCurrent) => createPersonalFollowOccurrenceDispatcher({
            operationContext: bootstrap.savedSecretOperationContext,
            expoPushSender: requester.api.push(),
            isCurrent,
          })(dispatch),
        });
        try {
          if ('accountFollowSourcesChanged' in request) return await dispatcher.dispatchAccountSourceRange(request.accountFollowSourcesChanged);
          if ('executionRunSourceChanged' in request) return await dispatcher.dispatchExecutionRunSourceChange(request.executionRunSourceChanged, request.includeRun);
          if ('sourceSessionIdChanged' in request) return { receiverSessionIds: await dispatcher.readReceiverSessionIds(
            request.sourceSessionIdChanged, request.followReceiverAvailabilityChanged, request.followSourceChanged !== false) };
          if ('observations' in request) return await dispatcher.dispatchReceiverRange(request, request.sourcePublisher);
          if (request.destinationSessionId !== undefined) await dispatcher.dispatchReceiver({ occurrence: request.occurrence, destinationSessionId: request.destinationSessionId });
          else return await dispatcher.dispatch(request.occurrence);
        } finally { dispatcher.dispose(); }
        return;
      }
      if (diagnostic) logger.debug('[Session Follow] Daemon dispatch', { ...diagnostic, phase: 'installed_account', status: 'started' });
      const account = await machine?.resolveInstalledAccountObservationRuntime(signal);
      if (!machine || !account || account.serverId !== params.serverId
        || account.machineId !== params.machineId || account.accountId !== readPreviewAccountIdFromToken(params.credentials.token)
        || !sameStoredCredentials(account.credentials, params.credentials) || !await account.isCurrent?.()) {
        if (diagnostic) logger.debug('[Session Follow] Daemon dispatch', { ...diagnostic, phase: 'installed_account', status: 'held', reason: 'installed_account_not_current' });
        return;
      }
      // These retained readers borrow a finite Account endpoint. A same-Home
      // carrier replacement retires that context just like Machine replacement;
      // reconnect discovery rebuilds its Follow projections on the new origin.
      if (sourceFollow && sourceFollow.serverHttpBaseUrl !== account.serverHttpBaseUrl) {
        sourceFollow.dispatcher.dispose(); sourceFollow = null;
        sourceRunRoutes?.routes.dispose(); sourceRunRoutes = null;
      }
      if (!sourceFollow || sourceFollow.machine !== machine || !await sourceFollow.isCurrent()
        || sourceFollow.personalSettingsLifetime !== getActiveAccountSettingsSnapshotLifetimeToken()) {
        sourceFollow?.dispatcher.dispose();
        sourceFollow = null;
        const isCurrent = async () => !isRuntimePublicationQuiescing() && params.getApiMachineForSessions() === machine
          && Boolean(await account.isCurrent?.());
        if (!sourceRunRoutes || sourceRunRoutes.machine !== machine || !await sourceRunRoutes.isCurrent()) {
          sourceRunRoutes?.routes.dispose();
          sourceRunRoutes = { machine, isCurrent, routes: createObservedAccountRunFollowRoutes({ accountId: account.accountId,
            credentials: account.credentials, serverHttpBaseUrl: account.serverHttpBaseUrl, signal, isCurrent }) };
        }
        // Session receivers need the admitted Account observation. Personal
        // effects additionally need the exact saved-settings scope below.
        const snapshot = getActiveAccountSettingsSnapshot();
        const personalSettingsLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
        const operationContext = snapshot && account.serverId === configuration.activeServerId
          && snapshot.scopeKey === resolveForegroundAccountSettingsScopeKey(account.credentials)
          ? createInvocationSavedSecretOperationContextV1({ credentials: account.credentials,
            snapshot, readSourceSnapshot: getActiveAccountSettingsSnapshot, serverHttpBaseUrl: account.serverHttpBaseUrl,
            isCurrent: async () => personalSettingsLifetime === getActiveAccountSettingsSnapshotLifetimeToken() && await isCurrent(),
          }) : null;
        const push = new PushNotificationClient(account.credentials.token, { encryption: account.credentials.encryption }, account.serverHttpBaseUrl, account.serverId);
        const dispatcher = createSessionFollowOccurrenceDispatcher({ accountId: account.accountId, credentials: account.credentials,
          serverId: account.serverId, serverHttpBaseUrl: account.serverHttpBaseUrl, machineId: params.machineId,
          installationId: installation.installationId, signal,
          runRoutes: sourceRunRoutes.routes,
          dispatchReceiverRange: async (range, sourcePublisher) => {
            await dispatchSessionFollowOccurrence({ ...range, ...(sourcePublisher ? { sourcePublisher } : {}) });
          },
          isCurrent,
          subscribeInvalidation: listener => machine.onSessionFollowRulesChanged(listener),
          spawnSession, isSessionAlreadyRunning, resolveServerFeaturesSnapshot: readFollowServerFeaturesSnapshot,
          resolveSourceKeyContext: async () => {
            const origin = await params.resolveCurrentMachineExecutionOriginContext?.(signal);
            return origin?.machineId === params.machineId && await account.isCurrent?.()
              ? { serverIdentityId: origin.serverIdentityId, authority: 'account_automation', surface: 'api', signal } : null;
          },
          isPersonalCurrent: () => operationContext?.isCurrent() ?? false,
          dispatchPersonal: async (dispatch, isCurrent) => operationContext
            ? createPersonalFollowOccurrenceDispatcher({ operationContext, expoPushSender: push, isCurrent })(dispatch)
            : undefined,
        });
        sourceFollow = { machine, serverHttpBaseUrl: account.serverHttpBaseUrl, dispatcher, personalSettingsLifetime, isCurrent };
      }
      if ('accountFollowSourcesChanged' in request) return await sourceFollow.dispatcher.dispatchAccountSourceRange(request.accountFollowSourcesChanged);
      if ('executionRunSourceChanged' in request) return await sourceFollow.dispatcher.dispatchExecutionRunSourceChange(request.executionRunSourceChanged, request.includeRun);
      if ('sourceSessionIdChanged' in request) {
        if (request.followSourceChanged !== false) await sourceFollow.dispatcher.dispatchAccountSourceRange({ sourceSessionId: request.sourceSessionIdChanged });
        return { receiverSessionIds: await sourceFollow.dispatcher.readReceiverSessionIds(request.sourceSessionIdChanged,
          request.followReceiverAvailabilityChanged, request.followSourceChanged !== false) };
      }
      if ('observations' in request) return await sourceFollow.dispatcher.dispatchReceiverRange(request, request.sourcePublisher);
      if (request.destinationSessionId !== undefined) await sourceFollow.dispatcher.dispatchReceiver({ occurrence: request.occurrence, destinationSessionId: request.destinationSessionId });
      else return await sourceFollow.dispatcher.dispatch(request.occurrence);
    }, undefined, shutdownCancellationDomains.daemonWorkSignal);
  };
  const runnerPluginMcp = createDaemonRunnerPluginMcp({ acquireRegistry: acquireDaemonPluginRuntimeRegistryLease,
    readAllowNativeAccountState: async context => {
      if (keepsAccountContentClosed(context.trackedSession, params.externalActionAccountId)) return false;
      const attribution = context.trackedSession?.requesterWorkAttributionV1 ?? context.trackedSession?.spawnOptions?.requesterWorkAttributionV1;
      return await withSessionAccountContext(context.sessionId, async requester =>
        requester ? requester.bootstrap.allowNativeAccountCredentials === true : true,
        attribution, context.signal);
    },
    trackedSessions: params.trackedSessionsByKey, spawnResourceCleanupByKey: params.spawnResourceCleanupByKey,
    signal: shutdownCancellationDomains.daemonWorkSignal });
  // Install exact host handles before taking new work. Watch admission applies any recorded
  // Stop or Archive while the daemon was offline, using the same Stop and exit owners.
  const adoptedHostedSessions = sessionHostPlacement.adoptReattachedSessions({
    trackedSessions: params.trackedSessionsByKey.values(),
    observeExit: onChildExited,
    readPersistedLifecycle: (sessionId, tracked) => withSessionStopMetadataContext(sessionId, ({ credentials }) =>
      resolvePersistedConnectedServiceSwitchSessionState({ sessionId, token: credentials.token, credentials }),
    tracked.requesterWorkAttributionV1, shutdownCancellationDomains.daemonWorkSignal),
    stopReattachedSession: (sessionId, tracked) => withSessionStopMetadataContext(sessionId, async metadataContext => {
      metadataContext.currentness?.assertCurrent?.();
      const result = await stopSession(sessionId, { metadataContext, expectedTrackedRunner: {
        tracked, sessionRunnerPid: tracked.sessionRunnerPid, processStartTimeMs: tracked.processStartTimeMs,
        processCommandHash: tracked.processCommandHash,
      } }, undefined, undefined, metadataContext.credentials);
      if (result.status === 'incomplete') {
        logger.warn('[DAEMON RUN] Recorded Session Stop or Archive could not be applied', { sessionId, reason: result.reason });
      }
    }, tracked.requesterWorkAttributionV1, shutdownCancellationDomains.daemonWorkSignal),
    // Revision 0: the runner's own next push (revision 1+) always supersedes this read.
    observeLiveWork: (tracked, activity) => {
      if (tracked.happySessionId) sessionLiveWorkProducer.notifySessionChanged(tracked.happySessionId, { runnerPid: tracked.pid, revision: 0, activity });
    },
    isCurrentHost: tracked => params.accountKeyReceived !== true
      && resolveTrackedProcessVersionState(tracked, resolveCurrentSessionRunnerLaunchIdentity()) !== 'stale',
  });
  if (adoptedHostedSessions > 0) logger.debug('[DAEMON RUN] Reattached Sessions of a live session host', { count: adoptedHostedSessions });
  const { port: controlPort, stop: stopControlServer } =
    await startDaemonControlServer({
      // Role-owned control routes (new Sessions) refuse typed while their role is off.
      isMachineRoleActive: roleId => params.machineRoles?.activeRoles().has(roleId) ?? true,
      skillStore: params.skillStore,
      skillUsageRecorder: params.skillUsageRecorder,
      extensionBridge,
      onScmDiffSummaryResultUpdated: change => params.getApiMachineForSessions()?.emitScmDiffSummaryResultUpdated(change),
      onMemoryCommittedRows: async batch => {
        if (batch.serverId !== params.serverId || batch.accountId !== readPreviewAccountIdFromToken(params.credentials.token)) return false;
        const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), batch.sessionId);
        if (!tracked?.hostedSession || tracked.pid !== batch.hostPid || tracked.requesterSessionRuntimeContext
          || tracked.reportMarkerCustody?.retiring === true) return false;
        return await params.onMemoryCommittedRows?.(batch) ?? false;
      },
      onSessionActivityChanged: async (sessionId, occurrence, executionRunId, providerInputAdmissionReady, liveWork, executionAuthorizationToken) => {
        if (sessionId && providerInputAdmissionReady !== undefined) {
          const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
          if (tracked) tracked.providerInputAdmissionReady = providerInputAdmissionReady;
        }
        // The runner names its own Session. Its pushed live work applies without a read;
        // a content-free push rereads only that runner.
        // That it accepts input again, as after every reconnect, is no change of its work.
        if (sessionId && providerInputAdmissionReady === true && !liveWork && !occurrence && !executionRunId) {
          sessionLiveWorkProducer.notifySessionReachable(sessionId);
        } else sessionLiveWorkProducer.notifySessionChanged(sessionId, liveWork);
        if (executionRunId && sessionId === null) params.getApiMachineForSessions()?.emitExecutionRunSourceUpdated(executionRunId, executionAuthorizationToken);
        let result: Awaited<ReturnType<typeof dispatchSessionFollowOccurrence>> = undefined;
        if (occurrence) {
          result = await dispatchSessionFollowOccurrence({ occurrence, ...(sessionId ? { contextSessionId: sessionId } : {}) });
        }
        if (executionRunId) await dispatchSessionFollowOccurrence({ executionRunSourceChanged: { kind: 'execution_run', runId: executionRunId,
          ...(sessionId ? { sessionId } : { machineId: params.machineId }) }, includeRun: !occurrence });
        return result && !('receiverSessionIds' in result) ? result : undefined;
      },
      admissionDrain: params.admissionDrain,
      resolveRecoveredSpawnNonce: async (spawnNonce) =>
        await resolveRecoveredSpawnNonceAdmission({
          spawnNonce,
          happyHomeDir: configuration.happyHomeDir,
          getChildren: () => Array.from(params.trackedSessionsByKey.values()),
          probeSessionServiceability: async (sessionId) =>
            await probeSessionRunnerServiceability({
              sessionId,
              trackedSessions: params.trackedSessionsByKey.values(),
              probeCapability: async () =>
                await probeAlreadyRunningExistingSessionServiceability({
                  sessionId,
                  credentials: params.credentials,
                  abortSignal: shutdownCancellationDomains.daemonWorkSignal,
                  isShuttingDown: isRuntimePublicationQuiescing,
                }),
            }),
        }),
      runtimeActionExecute: params.runtimeActionExecute,
      withSessionAccountContext,
      readGuestRuntimeActionAdmission: (tracked, actionId) => readGuestRuntimeActionAdmission({ tracked, actionId,
        custodianAccountId: params.externalActionAccountId,
        readMachineEncryptionMode: () => params.getApiMachineForSessions()?.getMachineEncryptionMode() }),
      trackedSessionsByKey: params.trackedSessionsByKey,
      getChildren: () => Array.from(params.trackedSessionsByKey.values()),
      get machineId() { return params.machineId; },
      runtimeId: params.runtimeId ?? '',
      readDoctorResourceVitals: params.readDoctorResourceVitals,
      ...(params.readPluginCatalogProjection ? { readPluginCatalogProjection: params.readPluginCatalogProjection } : {}),
      ...(params.hasObservedWork ? { hasObservedWork: params.hasObservedWork } : {}),
      stopSession: (sessionId, intent, signal) => intent === 'explicit_stop'
        ? stopSessionExplicit(sessionId, signal) : stopSession(sessionId),
      spawnSession: spawnSessionFromLocalControl,
      requestShutdown: () => {
        logger.infoFile('[DAEMON RUN] CLI shutdown origin', {
          caller: 'daemon_control_stop',
          reason: 'authenticated_stop_request',
        });
        params.requestShutdown('happier-cli');
      },
      ...(params.requestSelfRestart
        ? { requestSelfRestart: params.requestSelfRestart }
        : {}),
      ...(params.pluginChangeService
        ? { pluginChangeService: params.pluginChangeService }
        : {}),
      pluginActionCurrentIntent,
      ...(externalActionApi ? { externalActionApi } : {}),
      ...(params.isShuttingDown
        ? { isShuttingDown: params.isShuttingDown }
        : {}),
      purgeBrowserStorageForLogout: async () => { await devicesRole()?.browser.purgeForLogout(); },
      beforeShutdown: async () => {
        const beforeShutdown = params.beforeShutdown;
        await runControlRuntimeShutdownPhases(
          typeof beforeShutdown === 'function'
            ? [
                [
                  'daemon_before_shutdown',
                  async () => {
                    await beforeShutdown();
                  },
                ],
              ]
            : [],
        );
      },
      onHappySessionWebhook: createSessionStartupReadinessHandler({
        isCurrentSessionHostProcess: sessionHostPlacement.isCurrentHostProcess,
        onHappySessionWebhook: async (...args) => {
          await params.onHappySessionWebhook(...args);
          notifySessionLiveWorkChanged();
        },
        reconcileCanonicalReadiness: async (tracked) => {
          if (!tracked.agentRuntimeDaemonServiceAuthorityFilePath) {
            return;
          }
          const canonicalSessionId = normalizeOptionalString(
            tracked.happySessionId,
          );
          if (!canonicalSessionId) {
            throw new Error(
              'Runner Agent canonical session authority is unavailable',
            );
          }
          await refreshTrackedRunnerAgentAuthority(
            tracked,
            canonicalSessionId,
            controlPort,
          );
        },
        reconcileFollowUp: async (sessionId, sessionMetadata) => {
          void queueHostedWebStaticAssetSync('session_webhook');
          const normalizedSessionId = normalizeOptionalString(sessionId);
          if (!normalizedSessionId) return;
          const tracked = [...params.trackedSessionsByKey.values()].find(
            (candidate) =>
              normalizeOptionalString(candidate.happySessionId) ===
              normalizedSessionId,
          );
          if (tracked) {
            await publishReportedTerminalControlServiceability({
              tracked,
              readTerminalAttachmentInfo: async (reportedSessionId) =>
                await readTerminalHostAttachmentInfo({
                  happyHomeDir: configuration.happyHomeDir,
                  sessionId: reportedSessionId,
                }),
              probeSessionRunnerServiceability: async (reportedSessionId) =>
                await probeSessionRunnerServiceability({
                  sessionId: reportedSessionId,
                  trackedSessions: params.trackedSessionsByKey.values(),
                  probeCapability: async () =>
                    await probeAlreadyRunningExistingSessionServiceability({
                      sessionId: reportedSessionId,
                      credentials: params.credentials,
                      abortSignal: shutdownCancellationDomains.daemonWorkSignal,
                      isShuttingDown: isRuntimePublicationQuiescing,
                    }),
                }),
              publishSessionRunnerControlServiceability: async (
                reportedSessionId,
                probe,
              ) => {
                if (probe.state !== 'runner_present') return false;
                return await publishCurrentTerminalControlServiceability({
                  credentials: params.credentials,
                  happyHomeDir: configuration.happyHomeDir,
                  sessionId: reportedSessionId,
                  serviceability: probe.control,
                });
              },
            });
          }
          void rehydrateConnectedServiceRuntimeIdentityForSessionReport({
            credentials: params.credentials,
            quotaCoordinator: params.getConnectedServiceQuotasCoordinator(),
            sessionId: normalizedSessionId,
            tracked: tracked ?? null,
          }).catch((error) => {
            logger.debug(
              '[DAEMON RUN] Failed to rehydrate connected-service runtime identity after session report',
              {
                sessionId: normalizedSessionId,
                error: serializeAxiosErrorForLog(error),
              },
            );
          });
          const currentTarget =
            connectedServiceRuntimeRegistry.getBySessionId(normalizedSessionId);
          if (!currentTarget) return;
          await scheduleRuntimeTargetGenerationReconciliation(
            currentTarget,
            sessionMetadata,
            true,
          );
        },
        onFollowUpError: (error, sessionId) => {
          logger.debug(
            '[DAEMON RUN] Failed to reconcile session startup follow-up',
            {
              sessionId,
              error: serializeAxiosErrorForLog(error),
            },
          );
        },
      }),
      onSessionStartupFailure,
      ...(params.admitPersistedTakeover
        ? { admitPersistedTakeover: params.admitPersistedTakeover }
        : {}),
      ...(params.sshTunnelSupervisor
        ? { sshTunnels: params.sshTunnelSupervisor }
        : {}),
      localServicesInventory: localServicesRuntime.inventoryRoutes,
      localServicesLauncher: localServicesRuntime.launcherRoutes,
      localServicesPreview: localServicesRuntime.previewRoutes,
      localServicesActions: localServicesRuntime.actionRoutes,
      localServicesPublicPreview:
        localServicesRuntimeActionRoutes.publicPreviewRoutes,
      agentRuntimeDaemonServices: {
        authorizeExecutionRunAction: async (operation, { sessionId, trackedSession, signal: requestSignal }) => {
          const child = operation.executionRun;
          if (!child || !isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession)) return false;
          const signal = AbortSignal.any([requestSignal, shutdownCancellationDomains.daemonWorkSignal]);
          return await withSessionAccountContext(sessionId, async requester => {
            const credentials = requester?.bootstrap.credentials ?? params.credentials;
            return await withSessionAccountHome(requester, async () => {
              // Only a protected Session lends its requester's Account to these
              // Actions, so only there does the Run's own requester decide.
              const protectedRequesterAccountId = requester?.bootstrap.attribution.accountId;
              const answer = await callSessionRpc({ token: credentials.token, sessionId,
                method: `${sessionId}:${SESSION_RPC_METHODS.EXECUTION_RUN_BROKER_AUTHORITY_RESOLVE_V1}`,
                request: { v: 1, executionRunId: child.runId, expectedOccurrenceId: child.occurrenceId,
                  ...(protectedRequesterAccountId ? { includeRequester: true as const } : {}) }, timeoutMs: null, signal,
                ...deferSessionRpcEncryption({ reason: 'session-control', credentials, idOrPrefix: sessionId, signal }) });
              if (protectedRequesterAccountId && isInvalidExecutionRunRpcParams(answer)) {
                throw new PluginError({ code: EXECUTION_RUN_REQUESTER_REFUSED_CODE, retryable: false,
                  message: 'This Session host is too old to say who requested this Run. Restart the Session, then retry.' });
              }
              const current = SessionExecutionRunBrokerAuthorityResponseV1Schema.parse(answer);
              const authorized = isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession)
                && current.status === 'current' && current.parentSessionId === sessionId
                && current.executionRunId === child.runId && current.occurrenceId === child.occurrenceId
                && current.runtimeState === 'active_turn' && current.activeTurnId === operation.witness.turnId;
              if (!authorized) return false;
              if (protectedRequesterAccountId && current.status === 'current'
                && isProtectedSessionContributorRun(protectedRequesterAccountId, current.requesterAccountId)) {
                throw new PluginError({ code: EXECUTION_RUN_REQUESTER_REFUSED_CODE, retryable: false,
                  message: 'This Run was not requested by the person this Session runs for, so it cannot use their Account.' });
              }
              return current.status === 'current' && current.actionInvocation
                ? { actionInvocation: current.actionInvocation } : true;
            });
          }, undefined, signal);
        },
        dispatch: async function dispatch(
          request: AgentRuntimeDaemonServiceRequestV1,
          context: Parameters<AgentRuntimeDaemonServiceRoutes['dispatch']>[1],
        ): Promise<AgentRuntimeDaemonServiceResponseV1> {
          const { sessionId, runner, trackedSession } = context;
          if (request.operation.kind === 'admitted_facts.read' || request.operation.kind === 'admitted_facts.release'
            || request.operation.kind === 'workflow_origin.delivery') {
            const operation = request.operation;
            const unavailable = { ok: false as const, error: { code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
              message: 'Requester Session facts are unavailable' } };
            // Only the launch this daemon admitted for this tracked Session, never one it selects again.
            const readAdmittedConfiguredAcpLaunch = async (isCurrent: () => Promise<boolean>) => {
              const admitted = trackedSession?.runnerAgentInvocationContext?.configuredAcpLaunch;
              if (!admitted || !await isCurrent()) return unavailable;
              return { ok: true as const, result: { kind: 'admitted_facts' as const, facts: {
                kind: 'configured_acp_launch' as const, definitionId: admitted.definitionId, material: admitted.material,
              } } };
            };
            if (operation.kind === 'admitted_facts.read' && operation.demand.kind === 'machine_sign_in') {
              const facts = trackedSession && !request.context.executionRunSnapshotId
                ? await readMachineSignInForScopedSession({ trackedSession, sessionId, daemonToken: params.credentials.token,
                  isCurrent: async () => !context.signal?.aborted
                    && isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession) && await context.isCurrent() }) : null;
              return facts ? { ok: true as const, result: { kind: 'admitted_facts' as const, facts } } : unavailable;
            }
            const prepareSkills = async (input: Omit<Parameters<typeof import('../agentRuntime/prepareAdmittedSessionSkills').prepareAdmittedSessionSkills>[0],
              'sessionId' | 'machineId' | 'contributes' | 'agentHasActionChannel' | 'skillStore' | 'startSkills' | 'startValues'>) => {
              const { prepareAdmittedSessionSkills } = await import('../agentRuntime/prepareAdmittedSessionSkills');
              const registry = input.runId === undefined ? await acquireDaemonPluginRuntimeRegistryLease() : undefined;
              try {
                const contributes = registry?.registry.contributes;
                const facts = await prepareAdmittedSessionSkills({
                  ...input,
                  sessionId,
                  machineId: params.machineId,
                  contributes,
                  agentHasActionChannel: input.runId !== undefined || (contributes?.catalogEntriesById[input.agentId]?.toolDelivery ?? 'unsupported') !== 'unsupported',
                  ...(params.skillStore ? { skillStore: params.skillStore } : {}),
                  startSkills: trackedSession?.startSkills,
                  startValues: trackedSession?.scopedSessionRequester?.startValues,
                });
                if (!facts) return unavailable;
                return { ok: true as const, result: { kind: 'admitted_facts' as const, facts } };
              } catch (error) {
                input.signal.throwIfAborted();
                const { PromptStackPreparationError } = await import('@happier-dev/protocol/prompts/library/resolvePromptStackSystemAppendBlocksV1');
                if (!isPluginError(error) && !(error instanceof PromptStackPreparationError)) throw error;
                return { ok: false as const, error: { code: error.code, message: error.message,
                  retryable: isPluginError(error) ? error.retryable : error.code === 'preparation_pending',
                  failureCause: projectActionFailureCauseV1(error, 'skills.prepare') } };
              } finally {
                await registry?.release().catch((error: unknown) => logger.debug('[Selected Skills] Registry release failed', { error: String(error) }));
              }
            };
            const requester = trackedSession?.requesterSessionRuntimeContext;
            // A scoped Session runs for a person with no runtime on this Machine: of the person's facts its runner reads
            // only the custom Agent launch this daemon admitted from their signed start, and the prompts and Skills that start brought.
            if (!requester && trackedSession?.scopedSessionRequester && operation.kind === 'admitted_facts.read'
              && (operation.demand.kind === 'configured_acp_launch' || operation.demand.kind === 'session_prompt_sources'
                || operation.demand.kind === 'selected_mcp'
                || operation.demand.kind === 'selected_skills' || operation.demand.kind === 'selected_skill_body')) {
              if (request.context.executionRunSnapshotId || trackedSession.happySessionId !== sessionId) return unavailable;
              const isCurrent = async () => !context.signal?.aborted
                && isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession) && await context.isCurrent();
              if (operation.demand.kind === 'configured_acp_launch') return await readAdmittedConfiguredAcpLaunch(isCurrent);
              if (operation.demand.kind === 'selected_mcp') {
                if (!await isCurrent()) return unavailable;
                const [{ refuseStartToolServers }, { publishLocalSessionCapabilityNotice }] = await Promise.all([
                  import('../agentRuntime/prepareAdmittedSessionMcp'), import('@/session/transport/rpc/localSessionRpcChannel')]);
                return { ok: true, result: { kind: 'admitted_facts', facts: await refuseStartToolServers(
                  trackedSession.scopedSessionRequester.startValues?.mcp, notice => publishLocalSessionCapabilityNotice({
                    sessionId, notice, expectedHostPid: trackedSession.pid, signal: context.signal ?? new AbortController().signal })) } };
              }
              if (operation.demand.kind === 'selected_skills' || operation.demand.kind === 'selected_skill_body') {
                const signal = context.signal;
                if (!signal || !await isCurrent()) return unavailable;
                if (operation.demand.kind === 'selected_skills') return await prepareSkills({ signal, isCurrent,
                  directory: context.invocationContext.cwd, agentId: context.retainedAgent.agentId, lifecycle: operation.demand.lifecycle });
                const { readAdmittedSessionSkillBody } = await import('../agentRuntime/prepareAdmittedSessionSkills');
                const outcome = await readAdmittedSessionSkillBody({ sessionId, signal, demand: operation.demand, startSkills: trackedSession.startSkills });
                return { ok: true, result: { kind: 'admitted_facts', facts: { kind: operation.demand.kind, outcome } } };
              }
              const { readBroughtPromptSources } = await import('../agentRuntime/readAdmittedSessionPromptSources');
              const sources = readBroughtPromptSources(trackedSession.scopedSessionRequester.startValues?.prompts);
              return await isCurrent() ? { ok: true, result: { kind: 'admitted_facts', facts: {
                kind: 'session_prompt_sources', project: null, sources } } } : unavailable;
            }
            const bootstrap = requester?.bootstrap;
            if (!trackedSession || request.context.executionRunSnapshotId || !bootstrap?.homeServerIdentityId
              || trackedSession.happySessionId !== sessionId || bootstrap.getBoundSessionId() !== sessionId
              || bootstrap.attribution.machineId !== params.machineId) return unavailable;
            const currentOrigin = await params.resolveCurrentMachineExecutionOriginContext?.(context.signal);
            const isCurrent = async () => !context.signal?.aborted
              && isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession)
              && trackedSession.requesterSessionRuntimeContext === requester
              && bootstrap.getBoundSessionId() === sessionId && await context.isCurrent();
            if (currentOrigin?.machineId !== bootstrap.attribution.machineId
              || currentOrigin.serverIdentityId !== bootstrap.homeServerIdentityId || !await isCurrent()) return unavailable;
            const serverHttpBaseUrl = normalizeServerHttpBaseUrl(bootstrap.serverHttpBaseUrl);
            if (operation.kind === 'admitted_facts.release') {
              const preparation = selectedMcpPreparationReleaseById.get(operation.demand.preparationId);
              if (!preparation || preparation.sessionId !== sessionId || preparation.runId !== operation.demand.runId
                || preparation.tracked !== trackedSession || !isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession)) {
                return unavailable;
              }
              await preparation.cleanup();
              return { ok: true as const, result: { kind: 'admitted_facts.released' as const } };
            }
            if (operation.kind === 'workflow_origin.delivery') {
              const signal = context.signal;
              if (!signal) return unavailable;
              const { deliverAdmittedWorkflowOrigin } = await import('../agentRuntime/deliverAdmittedWorkflowOrigin');
              return await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => deliverAdmittedWorkflowOrigin({
                sessionId, machineId: params.machineId, serverHttpBaseUrl, demand: operation.demand,
                bootstrap, signal, isCurrent,
              }));
            }
            const demand = operation.demand;
            if (demand.kind === 'session_home') {
              return { ok: true as const, result: { kind: 'admitted_facts' as const, facts: {
                kind: 'session_home' as const, homeServerIdentityId: bootstrap.homeServerIdentityId, serverHttpBaseUrl,
              } } };
            }
            if (demand.kind === 'session_settings' || demand.kind === 'execution_run_settings') {
              const minimumVersion = demand.kind === 'session_settings' ? demand.minimumVersion ?? undefined : undefined;
              if (!requester) return unavailable;
              const [refreshed, { projectProtectedSessionLiveSettings, projectProtectedSessionRunSettings }] = await Promise.all([
                bootstrap.refreshAccountSettings(minimumVersion, context.signal).catch(async (error: unknown) => {
                  // Home has not caught up with the announced version: the same typed refusal as the version check below.
                  const { isAccountSettingsStaleError } = await import('@/settings/accountSettings/accountSettingsRefreshError');
                  if (isAccountSettingsStaleError(error)) return false;
                  throw error;
                }),
                import('@/agent/runtime/lifecycle/sessionHostRequesterSettings'),
              ]);
              if (!refreshed) return unavailable;
              const settings = requester.readAccountSettingsSnapshot();
              if (settings.source !== 'network' || settings.settingsVersion < (minimumVersion ?? 0)) return unavailable;
              // Home custody can wait on I/O. Confirm the tracked runner once at delivery.
              if (!await bootstrap.isCurrent(context.signal) || !await isCurrent()) return unavailable;
              return { ok: true as const, result: { kind: 'admitted_facts' as const, facts: {
                ...(demand.kind === 'session_settings'
                  ? { kind: 'session_settings' as const, settings: projectProtectedSessionLiveSettings({
                    ...settings, settingsWithheld: bootstrap.settingsWithheld,
                  }) }
                  : { kind: 'execution_run_settings' as const, settings: projectProtectedSessionRunSettings({
                    settings: settings.settings, settingsWithheld: bootstrap.settingsWithheld,
                    rolesLeftOut: trackedSession?.scopedSessionRequester?.startValues?.roles?.leftOut,
                  }) }),
              } } };
            }
            if (demand.kind === 'configured_acp_launch') return await readAdmittedConfiguredAcpLaunch(isCurrent);
            if (demand.kind === 'role_sources') {
              const { readAdmittedRoleSources } = await import('../agentRuntime/readAdmittedRoleSources');
              return await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => readAdmittedRoleSources({
                sessionId, bootstrap, signal: context.signal, isCurrent, roleIds: demand.roleIds,
                startRoles: trackedSession?.scopedSessionRequester?.startValues?.roles,
              }));
            }
            if (demand.kind === 'widget_references') {
              const signal = context.signal;
              if (!signal || bootstrap.settingsWithheld) return unavailable;
              const { readAdmittedWidgets } = await import('../agentRuntime/readAdmittedWidgets');
              const references = await readAdmittedWidgets({ references: demand.references,
                operationContext: bootstrap.savedSecretOperationContext, accountEncryptionMode: bootstrap.accountEncryptionMode,
                home: { serverId: bootstrap.attribution.serverId, serverIdentityId: bootstrap.homeServerIdentityId },
                signal, isCurrent,
              });
              return references && await isCurrent()
                ? { ok: true, result: { kind: 'admitted_facts', facts: { kind: demand.kind, references } } }
                : unavailable;
            }
            if (demand.kind === 'capability_selection') {
              const { readAdmittedCapabilitySelection } = await import('../agentRuntime/readAdmittedCapabilitySelection');
              return await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => readAdmittedCapabilitySelection({
                sessionId, bootstrap, signal: context.signal, isCurrent,
              }));
            }
            if (demand.kind === 'role_overrides') {
              const { readAdmittedRoleOverrides } = await import('../agentRuntime/readAdmittedRoleOverrides');
              return await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => readAdmittedRoleOverrides({
                bootstrap, signal: context.signal, isCurrent,
                startRoles: trackedSession?.scopedSessionRequester?.startValues?.roles,
              }));
            }
            if (demand.kind === 'session_prompt_sources' || demand.kind === 'prompt_library_sources'
              || demand.kind === 'session_project_prompt') {
              const { readAdmittedSessionPromptSources } = await import('../agentRuntime/readAdmittedSessionPromptSources');
              return await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => readAdmittedSessionPromptSources({
                demand, sessionId, machineId: params.machineId, bootstrap, signal: context.signal, isCurrent,
                startPrompts: trackedSession?.scopedSessionRequester?.startValues?.prompts,
              }));
            }
            if (demand.kind === 'session_voice_prompt') {
              const signal = context.signal;
              if (!await bootstrap.isCurrent(signal)) return unavailable;
              try {
                const { resolveCliVoicePromptPreparation } = await import('@/agent/prompts/library/resolveCliVoicePromptStackBlocks');
                const { savedSecretOperationContext: operationContext } = bootstrap;
                const preparation = await resolveCliVoicePromptPreparation({ sessionId, signal, machineId: params.machineId,
                  credentials: operationContext.credentials, operationContext, serverId: bootstrap.attribution.serverId,
                  serverUrl: serverHttpBaseUrl });
                return { ok: true, result: { kind: 'admitted_facts', facts: { kind: demand.kind, preparation } } };
              } catch (error) {
                signal?.throwIfAborted();
                const { PromptStackPreparationError } = await import('@happier-dev/protocol/prompts/library/resolvePromptStackSystemAppendBlocksV1');
                if (!(error instanceof PromptStackPreparationError)) throw error;
                return { ok: false, error: { code: error.code, message: error.message,
                  retryable: error.code === 'preparation_pending', failureCause: projectActionFailureCauseV1(error) } };
              }
            }
            if (demand.kind === 'record_skill_use') {
              const recorder = params.skillUsageRecorder;
              if (!recorder) return unavailable;
              await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => recorder.recordSkillUse({
                skillIds: demand.skillIds, account: { accountId: bootstrap.attribution.accountId, serverHttpBaseUrl },
              }, { operationContext: bootstrap.savedSecretOperationContext, signal: context.signal }));
              return { ok: true, result: { kind: 'admitted_facts', facts: { kind: demand.kind } } };
            }
            if (demand.kind === 'selected_skill_body') {
              const signal = context.signal;
              if (!signal || !(trackedSession.hostedSession || trackedSession.startSkills)) return unavailable;
              const { readAdmittedSessionSkillBody } = await import('../agentRuntime/prepareAdmittedSessionSkills');
              const outcome = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => readAdmittedSessionSkillBody({
                sessionId, bootstrap, signal, demand, startSkills: trackedSession.startSkills,
              }));
              return { ok: true, result: { kind: 'admitted_facts', facts: { kind: demand.kind, outcome } } };
            }
            if (demand.kind === 'selected_mcp' || demand.kind === 'selected_skills' || demand.kind === 'selected_run_capabilities') {
              const attached = demand.kind === 'selected_run_capabilities' ? demand : undefined;
              const signal = context.signal;
              if (!signal || (attached?.skills && !trackedSession.hostedSession)) return unavailable;
              const directory = attached?.directory ?? context.invocationContext.cwd;
              const agentId = attached?.agentId ?? context.retainedAgent.agentId;
              const { readAdmittedSessionCapabilitySource } = await import('../agentRuntime/readAdmittedSessionCapabilitySource');
              const admittedSource = attached && !bootstrap.settingsWithheld
                ? await runWithServerHttpBaseUrl(serverHttpBaseUrl, async () => {
                  const source = await readAdmittedSessionCapabilitySource({ sessionId, bootstrap, signal });
                  return source && await bootstrap.ensureAccountSettingsCurrent(signal) ? source : null;
                })
                : undefined;
              if (admittedSource === null) return unavailable;

              const prepareSelectedMcp = async () => {
                const { prepareAdmittedSessionMcp } = await import('../agentRuntime/prepareAdmittedSessionMcp');
                const { publishLocalSessionCapabilityNotice } = await import('@/session/transport/rpc/localSessionRpcChannel');
                const isRuntimeCurrent = () => !isRuntimePublicationQuiescing()
                  && !shutdownCancellationDomains.daemonWorkSignal.aborted
                  && trackedSession.requesterSessionRuntimeContext === requester
                  && trackedSession.reportMarkerCustody?.retiring !== true
                  && trackedSession.stopRequestedAtMs === undefined
                  && isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession)
                  && bootstrap.getBoundSessionId() === sessionId
                  && authorizeTrackedRunnerAgentDaemonServiceOperation({ tracked: trackedSession, sessionId, runner,
                    retainedAgent: context.retainedAgent, witness: undefined, allowIdleCurrentGeneration: true });
                const lifetime = new AbortController();
                const resourceSignal = AbortSignal.any([lifetime.signal, shutdownCancellationDomains.daemonWorkSignal]);
                const dispatchRequestAuth = async (operation: Extract<AgentRuntimeDaemonServiceRequestV1['operation'],
                  { kind: 'mcp.request_auth.open' | 'mcp.request_auth.close' }>) => {
                  if (operation.kind === 'mcp.request_auth.open' && !isRuntimeCurrent()) {
                    throw new PluginError({ code: 'mcp_request_auth_not_active', message: 'MCP request-auth is unavailable' });
                  }
                  const response = await dispatch({ ...request, operation }, {
                    ...context, signal: resourceSignal, isCurrent: async () => isRuntimeCurrent(),
                  });
                  if (!response.ok) throw new PluginError({ code: response.error.code, message: response.error.message });
                  return response.result;
                };
                const cancelPreparation = () => lifetime.abort();
                signal.addEventListener('abort', cancelPreparation, { once: true });
                const registry = await acquireDaemonPluginRuntimeRegistryLease();
                let keep = false;
                try {
                  if (!isRuntimeCurrent()) return unavailable;
                  const prepared = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => prepareAdmittedSessionMcp({
                    sessionId, bootstrap, signal, isCurrent, admittedSource, machineId: params.machineId,
                    directory, agentId, registry: registry.registry,
                    // An admitted Controller workspace launches with an explicit native MCP configuration.
                    ...(trackedSession.controllerWorkspaceRelaySocketPath ? { detectedMcpServers: [] } : {}),
                    ...(attached?.capabilitySelection ? { capabilitySelection: attached.capabilitySelection } : {}),
                    ...(attached?.projectContext ? { projectContext: attached.projectContext } : {}),
                    // The Session says it once for itself; its attached Runs don't repeat it.
                    startTools: { selection: trackedSession.scopedSessionRequester?.startValues?.mcp,
                      keys: trackedSession.startToolKeys, announce: !attached },
                    ...(attached?.executionRunOccurrenceId !== undefined ? { executionRunOccurrence: {
                      runId: attached.runId, occurrenceId: attached.executionRunOccurrenceId,
                    } } : {}),
                    lifetime: resourceSignal,
                    readServerFeaturesSnapshot: () => readServerFeaturesSnapshotForRead({
                      serverUrl: serverHttpBaseUrl, signal, readOwner: params.resolveServerFeaturesSnapshot,
                    }),
                    isPlacementIsolated: params.agentIsolation?.read()?.enabled === true,
                    isRuntimeCurrent: async currentSignal => isRuntimeCurrent() && await bootstrap.isCurrent(currentSignal),
                    authorizeTurn: async (witness, currentSignal) => isRuntimeCurrent()
                      && authorizeTrackedRunnerAgentDaemonServiceOperation({ tracked: trackedSession, sessionId, runner,
                        retainedAgent: context.retainedAgent, witness, allowIdleCurrentGeneration: false })
                      && await bootstrap.isCurrent(currentSignal),
                    publishNotice: notice => publishLocalSessionCapabilityNotice({
                      sessionId, notice, expectedHostPid: trackedSession.pid, signal,
                    }),
                    requestAuth: {
                      async open(input) {
                        const result = await dispatchRequestAuth({ kind: 'mcp.request_auth.open', requestId: randomUUID(), ...input });
                        if (result.kind !== 'mcp.request_auth') throw new Error('mcp_request_auth_unavailable');
                        return { capabilityFile: result.capabilityFile, resource: result.resource };
                      },
                      async close(input) {
                        await dispatchRequestAuth({ kind: 'mcp.request_auth.close', requestId: randomUUID(), ...input });
                      },
                    },
                  }));
                  if (!prepared) return unavailable;
                  const preparationId = attached ? randomUUID() : null;
                  let unregister: (() => void) | null = null;
                  let cleanupPromise: Promise<void> | null = null;
                  const cleanup = async () => {
                    cleanupPromise ??= (async () => {
                      lifetime.abort();
                      try { await prepared.dispose(); } finally { await registry.release(); }
                      if (preparationId) selectedMcpPreparationReleaseById.delete(preparationId);
                      unregister?.();
                    })().catch(error => {
                      cleanupPromise = null;
                      throw error;
                    });
                    await cleanupPromise;
                  };
                  const registered = registerSessionSpawnResourceCleanup({
                    trackingKey: trackedSession.trackingKey, label: 'selected_mcp',
                    spawnResourceCleanupByKey: params.spawnResourceCleanupByKey,
                    isCurrentOwner: () => !signal.aborted && isRuntimeCurrent(),
                    cleanup,
                  });
                  if (!registered) {
                    await prepared.dispose();
                    return unavailable;
                  }
                  unregister = registered;
                  if (preparationId && attached) selectedMcpPreparationReleaseById.set(preparationId, {
                    sessionId, runId: attached.runId, tracked: trackedSession, cleanup,
                  });
                  keep = true;
                  return { ok: true as const, result: { kind: 'admitted_facts' as const, facts: {
                    ...prepared.facts,
                    ...(preparationId ? { preparationId } : {}),
                  } } };
                } catch (error) {
                  if (!isPluginError(error)) throw error;
                  return { ok: false as const, error: {
                    code: error.code, message: 'Selected MCP preparation was refused', retryable: error.retryable,
                  } };
                } finally {
                  signal.removeEventListener('abort', cancelPreparation);
                  if (!keep) {
                    lifetime.abort();
                    await registry.release().catch((error: unknown) =>
                      logger.debug('[Selected MCP] Registry release failed', { error: String(error) }));
                  }
                }
              };

              const prepareSelectedSkills = () => runWithServerHttpBaseUrl(serverHttpBaseUrl, () => prepareSkills({
                bootstrap, signal, isCurrent, runId: attached?.runId, admittedSource, directory, agentId,
                lifecycle: demand.kind === 'selected_skills' ? demand.lifecycle : undefined,
                accountChangesCursor: demand.kind === 'selected_skills' ? demand.accountChangesCursor : undefined,
                ...(attached?.capabilitySelection ? { capabilitySelection: attached.capabilitySelection } : {}),
                ...(attached?.projectContext ? { projectContext: attached.projectContext } : {}),
              }));

              if (demand.kind === 'selected_mcp') return await prepareSelectedMcp();
              if (demand.kind === 'selected_skills') return await prepareSelectedSkills();
              const [mcp, skills] = await Promise.allSettled([
                demand.executionRunOccurrenceId !== undefined ? prepareSelectedMcp() : undefined,
                demand.skills ? prepareSelectedSkills() : undefined,
              ]);
              // Wait for both preparations to settle before retiring an MCP relay
              // that would otherwise outlive a Run refused by Skills.
              if (mcp.status === 'rejected') throw mcp.reason;
              if (mcp.value && !mcp.value.ok) return mcp.value;
              if (skills.status === 'rejected' || (skills.value && !skills.value.ok)) {
                const preparationId = mcp.value?.result.facts.preparationId;
                if (preparationId) {
                  await selectedMcpPreparationReleaseById.get(preparationId)?.cleanup()
                    .catch((error: unknown) => logger.debug('[Selected MCP] Refused Run cleanup failed', { error: String(error) }));
                }
                if (skills.status === 'rejected') throw skills.reason;
                return skills.value ?? unavailable;
              }
              return { ok: true, result: { kind: 'admitted_facts', facts: {
                kind: demand.kind, mcp: mcp.value?.result.facts, skills: skills.value?.result.facts,
              } } };
            }
            if (demand.kind !== 'workspace_worker_preferences') return unavailable;
            const placement = trackedSession.launchPlacement;
            if (!placement) return unavailable;
            const { readProjectComputeWorkerPreferences } = await import('@/agent/prompting/coding/resolveProjectComputeGuidance');
            const preference = await readProjectComputeWorkerPreferences({
              credentials: bootstrap.credentials, serverHttpBaseUrl, signal: context.signal, isCredentialCurrent: isCurrent,
              operationContext: bootstrap.savedSecretOperationContext,
              workspace: { serverId: bootstrap.homeServerIdentityId, refId: placement.workspaceId },
            }).catch(error => {
              if (!context.signal?.aborted) logger.warnLocalFile('[DAEMON RUN] Workspace worker preferences unavailable', {
                sessionId, error: serializeAxiosErrorForLog(error),
              });
              return null;
            });
            if (!preference || !await bootstrap.isCurrent(context.signal) || !await isCurrent()) return unavailable;
            const { enabled, allowAdHoc, destinationLabel } = preference;
            return { ok: true as const, result: { kind: 'admitted_facts' as const, facts: {
              kind: 'workspace_worker_preferences' as const, enabled, allowAdHoc, ...(destinationLabel ? { destinationLabel } : {}),
            } } };
          }
          if (request.operation.kind === 'connected_account.identity.observe') {
            const observation = request.operation.observation;
            const unavailable = { ok: false as const, error: { code: 'connected_account_identity_observation_unavailable',
              message: 'Connected Account identity observation is unavailable' } };
            if (!trackedSession || request.context.executionRunSnapshotId || observation.sessionId !== sessionId) return unavailable;
            const isCurrent = async () => !context.signal?.aborted
              && isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession)
              && authorizeTrackedRunnerAgentDaemonServiceOperation({ tracked: trackedSession, sessionId, runner,
                retainedAgent: context.retainedAgent, witness: undefined, allowIdleCurrentGeneration: true })
              && await context.isCurrent();
            if (!await isCurrent()) return unavailable;
            return await withSessionAccountContext(sessionId, async accountContext => await withSessionAccountHome(accountContext, async () => {
              const registry = accountContext ? accountContext.connectedServiceRuntimeRegistry : connectedServiceRuntimeRegistry;
              if (!registry) return unavailable;
              const target = registry.getBySessionId(sessionId);
              if (!target || target.pid !== trackedSession.pid) return unavailable;
              const serviceId = buildQualifiedPluginContributionKey(observation.service);
              const binding = target.activeBindings.find(candidate => candidate.serviceId === serviceId && candidate.groupId !== null);
              if (!binding?.groupId) return unavailable;
              const groupId = binding.groupId;
              const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
              const getCurrentProviderSessionId = () => {
                if (context.signal?.aborted || !isCurrentTrackedSession(params.trackedSessionsByKey, trackedSession)) return null;
                const agentId = resolveTrackedSessionCatalogAgentId(trackedSession);
                return agentId ? resolveTrackedConnectedServiceVendorResumeId({ agentId, tracked: trackedSession }) : null;
              };
              await handleProviderObservedSessionAccount({
                runtimeRegistry: registry, sessionId, serviceId, groupId,
                providerOrganizationId: observation.providerOrganizationId, observedAtMs: observation.observedAtMs,
                sourceSessionId: observation.nativeSessionId, getCurrentProviderSessionId,
                isCurrent,
                getGroup: async () => {
                  const group = await readQualifiedConnectedServiceAuthGroup({ sessionId, serviceId, groupId, signal: context.signal });
                  return group ? { generation: group.generation, members: group.members.filter(isOwnedQualifiedConnectedAccountGroupMemberV4).map(member => ({ profileId: member.connectedAccountId })) } : null;
                },
                resolveProviderAccountIdentity: async profileId => {
                  const material = await readQualifiedConnectedAccountCredentialMaterial({ credentials,
                    account: { service: observation.service, accountId: profileId }, requestPurpose: 'connected-accounts:auth-group',
                    getAccountEncryptionMode: signal => resolveConnectedServiceAccountMode(accountContext?.api ?? params.api, { signal }),
                  });
                  return material ? readQualifiedConnectedAccountCredentialIdentity(material) : null;
                },
                reconcileGeneration: observed => scheduleRuntimeTargetGenerationReconciliation(observed,
                  trackedSession.happySessionMetadataFromLocalWebhook ?? undefined, true, false),
                publishAccount: async observed => {
                  const applied = observed.activeBindings.find(candidate => candidate.serviceId === serviceId && candidate.groupId === groupId);
                  if (!applied) return;
                  await assertSessionAccountCurrent(sessionId, accountContext);
                  await persistSessionConnectedServiceBindings({ token: credentials.token, credentials, sessionId,
                    providerObservedAccount: { serviceId, groupId, profileId: applied.profileId },
                    isCurrent: async () => registry.getBySessionId(sessionId) === observed
                      && getCurrentProviderSessionId() === observation.nativeSessionId && await isCurrent(),
                  });
                },
              });
              return { ok: true as const, result: { kind: 'connected_account.identity.observed' as const } };
            }), trackedSession.requesterWorkAttributionV1 ?? trackedSession.spawnOptions?.requesterWorkAttributionV1, context.signal);
          }
          if (request.operation.kind === 'execution_run.snapshot.acquire_v1'
            || request.operation.kind === 'execution_run.snapshot.release_v1'
            || request.operation.kind === 'execution_run.native_offered_model.read_v1'
            || request.operation.kind === 'execution_run.review_scm_scope.resolve_v1'
            || request.operation.kind === 'execution_run.commit_message_context.resolve_v1'
            || request.operation.kind === 'execution_run.scm_commit_target.capture_v1'
            || request.operation.kind === 'execution_run.provider.admit_v1'
            || request.operation.kind === 'execution_run.provider.prepare_v1'
            || request.operation.kind === 'execution_run.provider.revalidate_v1'
            || request.operation.kind === 'execution_run.provider.release_v1') {
            try {
              return await runnerExecutionRunSnapshots.dispatch(request, context);
            } catch (error) {
              const failure = projectRunnerDaemonPluginServicesFailure(error);
              logger.warnLocalFile('[EXECUTION RUN] Snapshot service operation failed', {
                sessionId,
                operation: request.operation.kind,
                ...classifyServerEndpointError(error),
                code: failure.code,
                cause: failure.cause,
              });
              return { ok: false as const, error: failure };
            }
          }
          const executionRunSnapshotId = request.context.executionRunSnapshotId;
          // Exact close authenticates against the invocation's retained snapshot and parent.
          // Snapshot release can precede it; every other operation still needs the live lease.
          const closesPluginServices = request.operation.kind === 'plugin_services.close_v1';
          const runSnapshot = executionRunSnapshotId && !closesPluginServices
            ? runnerExecutionRunSnapshots.read(executionRunSnapshotId, context) : null;
          if (executionRunSnapshotId && !closesPluginServices && !runSnapshot?.projection.agent) {
            return { ok: false as const, error: { code: 'execution_run_contribution_snapshot_unavailable',
              message: 'Execution Run executable snapshot is unavailable' } };
          }
          const retainedAgent = runSnapshot?.projection.agent?.binding ?? context.retainedAgent;
          if (request.operation.kind === 'own_conversation.page' || request.operation.kind === 'own_conversation.read_after') {
            if (!trackedSession || !await context.isCurrent()) return { ok: false as const, error: {
              code: 'own_conversation_unavailable', message: 'This Session no longer runs on this computer' } };
            // Also for a Session from before the owner chose separate users.
            const requester = trackedSession.requesterWorkAttributionV1 ?? trackedSession.spawnOptions?.requesterWorkAttributionV1
              ?? trackedSession.scopedSessionRequester?.attribution;
            const ownerAccountId = params.externalActionAccountId ?? readPreviewAccountIdFromToken(params.credentials.token);
            if (await guestAgentRunsAsAnotherUser({ isOwnersSession: !requester || requester.accountId === ownerAccountId,
              startedAsAnotherUser: request.operation.agentRunsAsAnotherUser === true, agentIsolation: params.agentIsolation, signal: context.signal })) return { ok: false as const, error: {
              code: 'own_conversation_unavailable', message: 'This Session\u2019s Agent runs as a separate user on this computer' } };
            const { readOwnConversation } = await import('../agentRuntime/readOwnConversation');
            // Scoped starts use a Session home in the installed Account's isolated namespace.
            // A requester sign-in attached later does not change the home the Agent launched with.
            const scopeAccountId = trackedSession.scopedSessionRequester
              ? ownerAccountId ?? 'unknown'
              : trackedSession.requesterSessionRuntimeContext?.bootstrap.attribution.accountId
                ?? (requester?.accountId !== ownerAccountId ? requester?.accountId : undefined);
            return await readOwnConversation(request.operation, {
              signal: context.signal,
              ...(scopeAccountId ? { nativeStoreScope: { accountId: scopeAccountId, sessionId } } : {}),
            });
          }
          if (request.operation.kind === 'agent_start.policy.read') {
            const unavailable = { ok: false as const, error: { code: 'requester_agent_start_policy_unavailable',
              message: 'Requester Agent-start policy is unavailable' } };
            if (!trackedSession || context.signal?.aborted || !await context.isCurrent()) return unavailable;
            const signal = context.signal
              ? AbortSignal.any([context.signal, shutdownCancellationDomains.daemonWorkSignal])
              : shutdownCancellationDomains.daemonWorkSignal;
            const attribution = trackedSession.requesterWorkAttributionV1 ?? trackedSession.spawnOptions?.requesterWorkAttributionV1;
            try {
              const reach = axios.get<{ rule?: unknown }>(`${params.serverBaseUrl}${CALLER_MACHINE_DRIVE_REACH_PATH_V1}`,
                { headers: { Authorization: `Bearer ${params.credentials.token}` }, signal })
                .then(({ data }) => {
                  const parsed = MachineReachV1Schema.safeParse(data?.rule);
                  return parsed.success ? parsed.data : null;
                })
                .catch(() => null);
              return await withSessionAccountContext(sessionId, async requester => {
                if (!requester) {
                  const origin = await params.resolveCurrentMachineExecutionOriginContext?.(signal);
                  const custody = await readOrdinaryRequesterSessionAccountCustodyForHost({
                    happyHomeDir: configuration.happyHomeDir,
                    serverId: params.requesterSessionCustodyServerId ?? params.serverId,
                    serverHttpBaseUrl: params.serverBaseUrl, sessionId, machineId: params.machineId,
                    hostHomeServerIdentityId: origin?.serverIdentityId ?? null,
                    sessionCustodianAccountId: params.externalActionAccountId,
                    credentials: params.credentials, attribution, signal,
                    isCurrent: () => context.isCurrent(),
                  });
                  if (!custody) return unavailable;
                  const settings = createActionSettingsProvider({
                    scopeKey: resolveForegroundAccountSettingsScopeKey(custody.credentials),
                    allowEnvironmentOverride: false,
                  }).getAccountSettings();
                  if (!settings) return unavailable;
                  const machineDriveReach = await reach;
                  if (!machineDriveReach) return unavailable;
                  return { ok: true as const, result: { kind: 'agent_start.policy' as const,
                    policy: { ...projectRequesterAgentStartPolicyV1(settings), machineDriveReach } } };
                }
                const policy = await withSessionAccountHome(requester,
                  () => readRequesterAgentStartPolicyV1({ runtime: requester, signal }));
                if (!policy || signal.aborted || !await context.isCurrent()) return unavailable;
                await assertSessionAccountCurrent(sessionId, requester, attribution, signal);
                const machineDriveReach = await reach;
                if (!machineDriveReach) return unavailable;
                return { ok: true as const, result: { kind: 'agent_start.policy' as const, policy: { ...policy, machineDriveReach } } };
              }, attribution, signal);
            } catch {
              return unavailable;
            }
          }
          if (request.operation.kind === 'mcp.plugin.prepare' || request.operation.kind === 'mcp.plugin.materialize'
            || request.operation.kind === 'mcp.plugin.discover'
            || request.operation.kind === 'mcp.plugin.close') {
            try {
              if (request.operation.kind !== 'mcp.plugin.close' && !runSnapshot) {
                const decision = await authorizeRunnerAgentNewTurn({ retainedAgent });
                if (decision.status !== 'admitted') return { ok: false as const, error: {
                  code: 'agent_runtime_daemon_service_generation_not_current', message: 'Runner Agent generation is not current' } };
              }
              return { ok: true as const, result: await runnerPluginMcp.dispatch(request.operation, { ...context,
                agentId: retainedAgent.agentId,
                ...(runSnapshot ? { runtimeRegistryLease: { ...runSnapshot.snapshot.runtimeRegistryLease, release: async () => {} } } : {}),
              }) };
            } catch (error) {
              return { ok: false as const, error: { code: isPluginError(error) ? error.code : 'plugin_mcp_preparation_unavailable',
                message: 'Plugin MCP preparation is unavailable' } };
            }
          }
          if (request.operation.kind === 'mcp.request_auth.open' || request.operation.kind === 'mcp.request_auth.close') {
            const operation = request.operation;
            const tracked = trackedSession;
            const unavailable = () => ({ ok: false as const, error: { code: 'mcp_request_auth_not_active', message: 'mcp_request_auth_not_active' } });
            if (!tracked || tracked.happySessionId !== sessionId || !isCurrentTrackedSession(params.trackedSessionsByKey, tracked)) return unavailable();
            if (operation.kind === 'mcp.request_auth.close') {
              await connectedAccountRequestAuthRegistry.retireSessionCapabilities({ parentSessionId: sessionId, materializationId: operation.materializationId });
              return { ok: true as const, result: { kind: 'mcp.request_auth.closed' as const } };
            }
            // Dispatch resolution and issuer catalog preparation share one
            // opening observation. Issuance retains its fresh effect fences.
            return await withWebLatencyTrace(operation.requestId, () => (async () => {
              let requesterContext: RequesterSessionRuntimeContext | null = null;
              try {
                const signal = context.signal ?? shutdownCancellationDomains.daemonWorkSignal;
                const requesterAdmissionStartedAt = performance.now();
                let requesterCheckpoint: 'requester_resolution' | 'requester_currentness' = 'requester_resolution';
                try {
                  requesterContext = await timeWebLatencyPhase('mcp.requester_resolution', () => resolveSessionAccountContext(sessionId, undefined, signal));
                  requesterCheckpoint = 'requester_currentness';
                  await timeWebLatencyPhase('mcp.requester_currentness', () => assertSessionAccountCurrent(sessionId, requesterContext));
                } catch (error) {
                  logger.infoFile('[mcp] Request-auth dispatch phase', { phase: 'requester_admission', status: 'failed',
                    checkpoint: requesterCheckpoint, failureCode: readMcpRequestAuthDiagnosticCode(error), sessionId,
                    ...readWebLatencyTracePoint(),
                    durationMs: Math.round(performance.now() - requesterAdmissionStartedAt) });
                  throw error;
                }
                const requester = requesterContext;
                logger.infoFile('[mcp] Request-auth dispatch phase', { phase: 'requester_admission', status: 'completed', sessionId,
                  ...readWebLatencyTracePoint(),
                  durationMs: Math.round(performance.now() - requesterAdmissionStartedAt) });
                const activate = requester ? requester.activatePurposeBindings : params.activatePurposeBindings;
                const established = requester ? requester.qualifiedConnectedAccountEstablishedRuntimeOwner : params.establishedConnectedAccountRuntimeOwner;
                if (!activate || !established) return unavailable();
                const credentials = requester ? requester.bootstrap.credentials : params.credentials;
                const snapshotLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
                const isCurrent = () => !isRuntimePublicationQuiescing() && !shutdownCancellationDomains.daemonWorkSignal.aborted
                  && isCurrentTrackedSession(params.trackedSessionsByKey, tracked)
                  && tracked.reportMarkerCustody?.retiring !== true
                  && tracked.happySessionId === sessionId
                  && (requester ? tracked.requesterSessionRuntimeContext === requester
                    : snapshotLifetime === getActiveAccountSettingsSnapshotLifetimeToken());
                if (!isCurrent()) return unavailable();
                const assertCurrent = async (requestSignal: AbortSignal) => {
                  requestSignal.throwIfAborted();
                  if (!isCurrent()) throw new Error('mcp_request_auth_not_active');
                  await assertSessionAccountCurrent(sessionId, requester);
                  if (!isCurrent()) throw new Error('mcp_request_auth_not_active');
                };
                const opened = await issueMcpRequestAuthCapability(operation, {
                  parentSessionId: sessionId,
                  admittedPluginRemote: operation.pluginPreparationId
                    ? runnerPluginMcp.readPreparedOAuthRemote(operation.pluginPreparationId, tracked, operation.serverId)
                    : undefined,
                  materializationBaseDir: requester ? requester.connectedServicesMaterializationBaseDir : params.connectedServicesMaterializationBaseDir,
                  readAccountSettingsSnapshot: () => requester ? requester.readAccountSettingsSnapshot() : getActiveAccountSettingsSnapshot(),
                  ...(requester ? { operationContext: requester.bootstrap.savedSecretOperationContext }
                    : { catalogCredentials: credentials }),
                  establishedOwner: { readMaterialSnapshot: input => timeWebLatencyPhase('mcp.credentials',
                    () => withSessionAccountHome(requester, () => established.readMaterialSnapshot(input))) },
                  activatePurposeBindings: activate, registry: connectedAccountRequestAuthRegistry,
                  httpPort: requireConnectedAccountRequestAuthHttpPort(), isCurrent, assertCurrent,
                  registerLifetimeCleanup: cleanup => registerSessionSpawnResourceCleanup({ trackingKey: tracked.trackingKey,
                    label: operation.kind,
                    spawnResourceCleanupByKey: params.spawnResourceCleanupByKey,
                    isCurrentOwner: isCurrent, cleanup }),
                  readExecutionRunAuthority: async (request, requestSignal) => {
                    await assertCurrent(requestSignal);
                    const response = await withSessionAccountHome(requester, async () => {
                      try {
                        return SessionExecutionRunBrokerAuthorityResponseV1Schema.parse(await callSessionRpc({ token: credentials.token, sessionId,
                          method: `${sessionId}:${SESSION_RPC_METHODS.EXECUTION_RUN_BROKER_AUTHORITY_RESOLVE_V1}`,
                          request, signal: requestSignal,
                          ...deferSessionRpcEncryption({ reason: 'session-control', credentials, idOrPrefix: sessionId, signal: requestSignal }) }));
                      } catch (error) {
                        if (error instanceof SessionRpcTransportUnavailableError) return null;
                        throw error;
                      }
                    });
                    await assertCurrent(requestSignal);
                    return response;
                  },
                }, signal);
                return { ok: true as const, result: { kind: 'mcp.request_auth' as const, ...opened } };
              } catch (error) {
                const code = readMcpRequestAuthFailureCode(error);
                return { ok: false as const, error: { code, message: code } };
              } finally {
                await releaseSessionAccountContext(requesterContext);
              }
            })(), sessionId);
          }
          if (request.operation.kind === 'action.execute') {
            return {
              ok: true as const,
              result: {
                kind: 'action.execution' as const,
                requestId: request.operation.requestId,
                outcome: executeSessionAccountAction
                  ? await executeSessionAccountAction(
                      request.operation,
                      context,
                    )
                  : {
                      ok: false as const,
                      errorCode: 'target_unavailable' as const,
                      error: 'target_unavailable',
                    },
              },
            };
          }
          if (request.operation.kind === 'turn.admission.authorize') {
            return await authorizeRunnerAgentTurnAdmission({ retainedAgent, witness: request.operation.witness,
              ...(request.operation.sealedGitIdentityV1 ? { sealedGitIdentityV1: request.operation.sealedGitIdentityV1 } : {}),
              ...(request.operation.keepsGitName ? { keepsGitName: true } : {}),
              ...(executionRunSnapshotId ? {} : { brokeredTeamEndpoint: readSessionBrokeredTeamEndpoint(trackedSession),
                session: { sessionId, accountId: readTrackedRequester(trackedSession, params.serverId)?.accountId ?? params.externalActionAccountId ?? null,
                  readHomeId: async () => (await params.resolveCurrentMachineExecutionOriginContext?.(context.signal))?.serverIdentityId ?? null,
                  agentIsolation: params.agentIsolation?.read() } }) });
          }
          if (request.operation.kind === 'session.open.attest') {
            const operation = request.operation;
            const tracked = trackedSession;
            if (!tracked || tracked.happySessionId !== sessionId || isActivatedExecutionRunFactoryBinding(retainedAgent)
              || (operation.openedRuntimeDescriptor && !tracked.hostedSession)) {
              return {
                ok: false as const,
                error: {
                  code: 'agent_runtime_daemon_service_session_open_attestation_unavailable',
                  message:
                    'Runner Agent session-open attestation custody is unavailable',
                },
              };
            }
            const enqueueOwnerPublication = (facts: Parameters<typeof persistProtectedRunnerOwnerMetadata>[0]['publication']) => {
              const daemonSignal = shutdownCancellationDomains.daemonWorkSignal;
              const signal = facts.kind === 'runtimeFacts' && context.signal
                ? AbortSignal.any([daemonSignal, context.signal]) : daemonSignal;
              const attribution = tracked.requesterWorkAttributionV1 ?? tracked.spawnOptions?.requesterWorkAttributionV1;
              const previous = protectedOwnerPublications.get(tracked) ?? Promise.resolve();
              const publication = previous.then(() => withSessionAccountContext(sessionId, async runtime => {
                if (!runtime) throw new Error('protected_runner_owner_metadata_account_context_unavailable');
                return await persistProtectedRunnerOwnerMetadata({
                  runtime, sessionId, retainedAgent, publication: facts, signal,
                  isTrackedCurrent: async () => {
                    const currentRunner = resolveTrackedSessionRunnerIdentity(tracked);
                    return tracked.happySessionId === sessionId
                      && isCurrentTrackedSession(params.trackedSessionsByKey, tracked)
                      && currentRunner !== null && processIdentityMatches(currentRunner, runner)
                      && (facts.kind !== 'runtimeFacts' || await context.isCurrent());
                  },
                });
              }, attribution, signal)).catch((error: unknown) => {
                logger.warn('[DAEMON RUN] Protected owner metadata publication failed', { sessionId, kind: facts.kind,
                  error: serializeAxiosErrorForLog(error) });
                return isPluginError(error) ? error : false;
              });
              protectedOwnerPublications.set(tracked, publication);
              void publication.then(() => {
                if (protectedOwnerPublications.get(tracked) === publication) protectedOwnerPublications.delete(tracked);
              });
              return publication;
            };
            if (operation.ownerRuntimeFacts) {
              // Only its person's own device can save the Role of such a Session, so nothing is published here.
              if (operation.ownerRuntimeFacts.sessionRoles && tracked.scopedSessionRequester && operation.request.sessionId === sessionId) {
                await forgetStartRole(tracked);
                return { ok: true as const, result: { kind: 'session.open.attestation' as const, status: 'recorded' as const } };
              }
              const opened = tracked.agentRuntimeDaemonServiceSessionOpenAttestation;
              const mayPublish = tracked.hostedSession && operation.request.sessionId === sessionId
                && opened?.request.sessionId === sessionId && !opened.refusal && !opened.failure;
              if (mayPublish) {
                const publication = await enqueueOwnerPublication({ kind: 'runtimeFacts', facts: operation.ownerRuntimeFacts });
                if (publication === true || (typeof publication === 'object' && 'modelIntent' in publication)) {
                  if (operation.ownerRuntimeFacts.usageLimitRecovery?.kind === 'set') {
                    void params.getApiMachineForSessions()?.restoreSessionAccountUsageLimitRecovery(sessionId).catch((error) => {
                      logger.warn('[DAEMON RUN] A saved usage-limit wait is not scheduled yet; the next start schedules it', {
                        sessionId, error: serializeAxiosErrorForLog(error) });
                    });
                  }
                  return { ok: true as const, result: { kind: 'session.open.attestation' as const, status: 'recorded' as const,
                    ...(publication !== true && publication.modelIntent ? { modelIntent: publication.modelIntent } : {}) } };
                }
                if (isPluginError(publication)) {
                  return { ok: false as const, error: { code: publication.code, message: publication.message } };
                }
              }
              return { ok: false as const, error: {
                code: 'agent_runtime_daemon_service_owner_runtime_publication_failed',
                message: 'Owner runtime facts could not be persisted',
              } };
            }
            let openPublication: ReturnType<typeof enqueueOwnerPublication> | undefined;
            let admittedBinding: typeof tracked.admittedProviderBindingMetadata;
            const attestation =
              await recordTrackedRunnerAgentSessionOpenAttestation({
                tracked,
                retainedAgent,
                runner,
                phase: operation.phase,
                ...(operation.failure ? { failure: operation.failure } : {}),
                request: operation.request,
                providerSessionId: operation.providerSessionId,
                ...(operation.replacesProviderSessionId ? { replacesProviderSessionId: operation.replacesProviderSessionId } : {}),
                ...(operation.openedRuntimeDescriptor ? { openedRuntimeDescriptor: operation.openedRuntimeDescriptor } : {}),
                onRecorded: (recorded, openedRuntimeDescriptor) => {
                  if (operation.phase === 'commit') {
                    sessionRunnerRespawnManager.observeAgentOpened(sessionId);
                    admittedBinding = tracked.admittedProviderBindingMetadata;
                    // A later identity commit repeats no start. Seal the facts of this commit in one owner update.
                    const start = !operation.awaitProviderSessionIdPersistence
                      && tracked.requesterSessionRuntimeContext?.bootstrap.accountEncryptionMode === 'e2ee' ? {
                        machineId: params.machineId, hostPid: runner.pid,
                        hostProcessStartTimeMs: runner.processStartTimeMs, startedAtMs: Date.now(),
                        attachMetadataIdentityPolicy: tracked.spawnOptions?.attachMetadataIdentityPolicy ?? null,
                        reportedMetadata: tracked.happySessionMetadataFromLocalWebhook,
                      } : undefined;
                    const providerSessionId = recorded.request.kind === 'create' || operation.replacesProviderSessionId ? recorded.providerSessionId : null;
                    const identity = tracked.hostedSession && !tracked.scopedSessionRequester && (openedRuntimeDescriptor || providerSessionId !== null)
                      ? {
                        providerSessionId,
                        ...(operation.replacesProviderSessionId ? { replacesProviderSessionId: operation.replacesProviderSessionId } : {}),
                        ...(openedRuntimeDescriptor ? { openedRuntimeDescriptor } : {}),
                        ...(operation.nativeExternalTranscriptSource
                          ? { nativeExternalTranscriptSource: operation.nativeExternalTranscriptSource } : {}),
                      } : undefined;
                    if (start || identity || admittedBinding) {
                      openPublication = enqueueOwnerPublication({ kind: 'open', start, identity, providerBinding: admittedBinding });
                    }
                  }
                  sessionLiveWorkProducer.notifySessionChanged(sessionId);
                },
              });
            const sealed = attestation && (admittedBinding || operation.awaitProviderSessionIdPersistence)
              ? await openPublication : undefined;
            const opened = typeof sealed === 'object' && 'identityPersisted' in sealed ? sealed : undefined;
            if (attestation && admittedBinding) {
              if (!opened) {
                return { ok: false as const, error: isPluginError(sealed)
                  ? { code: sealed.code, message: sealed.message }
                  : { code: 'agent_runtime_daemon_service_provider_binding_persistence_failed',
                    message: 'The admitted Provider binding could not be persisted' } };
              }
              tracked.admittedProviderBindingMetadata = undefined;
            }
            if (attestation && operation.awaitProviderSessionIdPersistence) {
              if (!opened?.identityPersisted) {
                return { ok: false as const, error: isPluginError(sealed)
                  ? { code: sealed.code, message: sealed.message }
                  : { code: 'agent_runtime_daemon_service_provider_session_id_persistence_failed',
                    message: 'Provider Session identity could not be persisted' } };
              }
            }
            return attestation
              ? {
                  ok: true as const,
                  result: {
                    kind: 'session.open.attestation' as const,
                    status:
                      request.operation.phase === 'prepare'
                        ? ('accepted' as const)
                        : ('recorded' as const),
                  },
                }
              : {
                  ok: false as const,
                  error: {
                    code: 'agent_runtime_daemon_service_session_open_attestation_unavailable',
                    message:
                      'Runner Agent session-open attestation could not be recorded',
                  },
                };
          }
          if (request.operation.kind === 'provider_managed.purpose.resolve'
            || request.operation.kind === 'provider_managed.binding.open'
            || request.operation.kind === 'provider_managed.binding.read'
            || request.operation.kind === 'provider_managed.binding.close') {
            const operation = request.operation;
            const unavailable = (cause?: unknown) => ({ ok: false as const,
              error: { code: 'provider_endpoint_unavailable', message: 'provider_endpoint_unavailable',
                ...(cause === undefined ? {} : { failureCause: projectActionFailureCauseV1(cause) }),
              } });
            const tracked = trackedSession;
            if (!tracked || tracked.happySessionId !== sessionId
              || !isCurrentTrackedSession(params.trackedSessionsByKey, tracked)) return unavailable();
            try {
              if (operation.kind === 'provider_managed.binding.close') {
                const binding = providerBrokerBindingReleaseById.get(operation.bindingId);
                if (!binding?.readManagedBinding || binding.sessionId !== sessionId) return unavailable();
                await binding.cleanup();
                providerBrokerBindingReleaseById.delete(operation.bindingId);
                return { ok: true as const, result: { kind: 'provider_managed.binding.closed' as const, status: 'closed' as const } };
              }
              const signal = context.signal ?? shutdownCancellationDomains.daemonWorkSignal;
              if (operation.kind === 'provider_managed.purpose.resolve') {
                const account = await resolveAttachedProviderAccount(sessionId, tracked, operation.expectedAccountSettingsScopeKey, signal);
                try {
                  if (!account.resolveManagedPurposeBindingIntent) return unavailable();
                  const binding = await account.resolveManagedPurposeBindingIntent({
                    purpose: operation.purpose, target: operation.target, serviceRefs: operation.serviceRefs, signal,
                  });
                  if (!binding) return unavailable();
                  const refusal = await account.readCurrentnessRefusal();
                  if (refusal) throw account.refuse(refusal);
                  return { ok: true as const, result: { kind: 'provider_managed.purpose' as const, binding } };
                } finally { await account.release(); }
              }
              const proof = managedRunBindingProof(operation);
              const existing = operation.kind === 'provider_managed.binding.read' && operation.bindingId
                ? providerBrokerBindingReleaseById.get(operation.bindingId) : undefined;
              // An existing handle is cleanup-only custody for this exact proof.
              // A missing handle (daemon replacement) may re-admit only the
              // original source/target and current accepted Run occurrence.
              if (existing && (existing.sessionId !== sessionId || !existing.readManagedBinding)) return unavailable();
              const result = existing
                ? await existing.readManagedBinding?.(proof, signal)
                : await openAttachedManagedRunBinding({ sessionId, tracked, proof, signal });
              return result ? { ok: true as const, result } : unavailable();
            } catch (error) {
              const providerError = ProviderErrorV1Schema.safeParse(error);
              return providerError.success ? { ok: false as const,
                error: { code: providerError.data.code, message: providerError.data.code,
                  ...(providerError.data.failureCause ? { failureCause: providerError.data.failureCause } : {}),
                } } : unavailable(error);
            }
          }
          if (request.operation.kind === 'provider_broker.refusal.read') {
            const turnId = request.operation.turnId;
            const evidence = trackedSession?.teamCredentialBrokerEvidence;
            if (!evidence) {
              recordSessionBrokerApplicationEvidenceRead({ sessionId, turnId, pid: runner.pid,
                processStartTimeMs: runner.processStartTimeMs, outcome: 'miss',
                reason: 'no_evidence' });
            }
            return { ok: true as const, result: { kind: 'provider_broker.refusal' as const,
              ...(await evidence?.readFailureEvidence(turnId) ?? { denial: null }) } };
          }
          if (request.operation.kind === 'provider_broker.binding.open') {
            const tracked = trackedSession;
            const operation = request.operation;
            // One admission, two binding owners (`PLAN.md` §2.3): an
            // Execution Run that selected its own model carries its own
            // accepted Team and route, and is admitted on them, never on
            // its parent Session's binding, which a later parent edit may
            // change. A Session, or a Run that selected nothing and so
            // inherits, is admitted on the Session's accepted Home binding.
            // The Home authorizes either one at open and per request.
            const carriesRunSelection =
              operation.teamId !== undefined ||
              operation.deliveryMode !== undefined;
            // A Run materializes for its own Agent, never its parent
            // Session's retained one; a Session never names another.
            const consumerAgentId =
              operation.consumer?.kind === 'execution_run'
                ? (operation.agentId ?? null)
                : operation.agentId === undefined
                  ? retainedAgent.agentId
                  : null;
            const openTeamBinding = params.openTeamCredentialProviderBinding;
            if (
              !tracked ||
              !openTeamBinding ||
              consumerAgentId === null
            ) {
              throw new SessionTeamCredentialLaunchUnavailableError();
            }
            let opened;
            const timing = { sessionId };
            let finishRequesterCustody: ReturnType<typeof startSessionLaunchPhase> | undefined =
              startSessionLaunchPhase('team_binding_requester_custody', timing);
            try {
              const signal = context.signal ?? new AbortController().signal;
              // With Restricted access the person's sign-in isn't here; the start their Home signed reads this Session's own Team model.
              const scoped = carriesRunSelection ? undefined : tracked.scopedSessionRequester;
              const signedStart = scoped?.start && scoped.start.binding.sealsRequesterSignIn !== true ? await readScopedSessionHomeAuthority({
                token: params.credentials.token, serverId: params.serverId, serverHttpBaseUrl: params.serverBaseUrl }, scoped) : null;
              const signedReads = signedStart ? createScopedSessionTeamModelReads({ authority: signedStart.authority,
                token: params.credentials.token, sessionId }) : undefined;
              opened = await (signedReads ? withSessionProcessContext : withSessionAccountContext)(sessionId, async requester => {
                finishRequesterCustody?.('completed');
                finishRequesterCustody = undefined;
                const result = await withSessionAccountHome(requester, async () => {
                  const binding = await (async (): Promise<Readonly<{
                    teamId: string;
                    deliveryMode: TeamCredentialProviderModelSelectionV1['deliveryMode'];
                    expectedResourceRevision: number;
                    nativeDelivery?: TeamCredentialProviderModelSelectionV1['nativeDelivery'];
                  }> | null> => {
                    if (carriesRunSelection) {
                      return operation.consumer?.kind === 'execution_run'
                        && operation.teamId !== undefined && operation.deliveryMode !== undefined
                        ? { teamId: operation.teamId, deliveryMode: operation.deliveryMode,
                            expectedResourceRevision: operation.expectedResourceRevision } : null;
                    }
                    // A new materialization is a natural admission boundary.
                    // Consume Home's accepted source, not the launch-time copy.
                    const teamBinding = await measureSessionLaunchPhase('team_binding_accepted_selection', timing, async () => signedReads
                      ? await signedReads.readRecorded(signal)
                      : (await fetchSessionByIdCompat({ reason: 'session-control', sessionId,
                        token: requester?.bootstrap.credentials.token ?? params.credentials.token, signal }))?.acceptedTeamCredentialBinding);
                    if (teamBinding?.slot.kind !== 'provider_model'
                      || teamBinding.resourceId !== operation.resourceId) return null;
                    // A warm Session runner can retain the previous revision across a reopen.
                    // Home's accepted binding supplies the revision for the fresh broker open.
                    const canRefreshRevision = operation.consumer?.kind !== 'execution_run'
                      && teamBinding.deliveryMode === 'brokered'
                      && operation.expectedResourceRevision < teamBinding.expectedResourceRevision;
                    if (teamBinding.expectedResourceRevision !== operation.expectedResourceRevision && !canRefreshRevision) return null;
                    const launched = tracked.spawnOptions?.teamCredentialBindings?.find(candidate =>
                      candidate.slot.kind === 'provider_model' && candidate.resourceId === operation.resourceId);
                    const selection = teamBinding.providerModelSelection ?? tracked.spawnOptions?.modelSelection?.ref
                      ?? (launched?.resourceId ? launched.providerModelSelection : undefined);
                    const teamId = teamBinding.teamId ?? tracked.spawnOptions?.primaryTeamId;
                    if (typeof teamId !== 'string'
                      || selection?.agentTargetKey !== operation.agentTargetKey
                      || (teamBinding.deliveryMode !== 'brokered' && selection.modelId !== operation.modelId)) return null;
                    return { teamId, deliveryMode: teamBinding.deliveryMode, expectedResourceRevision: teamBinding.expectedResourceRevision,
                      ...(teamBinding.nativeDelivery ? { nativeDelivery: teamBinding.nativeDelivery } : {}) };
                  })();
                  if (!binding) throw new SessionTeamCredentialLaunchUnavailableError();
                  const placedBroker = binding.deliveryMode === 'brokered'
                    && operation.consumer?.kind !== 'execution_run' && sessionAgentRunsInManagedTarget(tracked);
                  const providerTarget = placedBroker ? tracked.sessionProviderTarget : undefined;
                  if (placedBroker && !providerTarget) throw new SessionTeamCredentialLaunchUnavailableError('provider_endpoint_unavailable', 'consumer_endpoint');
                  return await openTeamBinding({
                  sessionId,
                  teamId: binding.teamId,
                  resourceId: operation.resourceId,
                  expectedResourceRevision: binding.expectedResourceRevision,
                  deliveryMode: binding.deliveryMode,
                  ...(binding.nativeDelivery ? { nativeDelivery: binding.nativeDelivery } : {}),
                  agentId: consumerAgentId,
                  agentTargetKey: operation.agentTargetKey,
                  modelId: operation.modelId,
                  ...(tracked.scopedSessionRequester && !carriesRunSelection && binding.deliveryMode === 'direct'
                    ? { lentDirectMaterial: tracked.lentTeamModelMaterial ?? null } : {}),
                  ...(signedReads ? { homeDomainAction: signedReads.homeDomainAction, brokerAuthority: signedReads.brokerAuthority } : {}),
                  ...(providerTarget ? { exposeEndpoint: input => exposeManagedTargetProviderConsumer({ ...input, target: providerTarget }) } : {}),
                  ...(operation.consumer?.kind === 'execution_run' ? {} : (() => {
                    const sessionEvidence = () => tracked.teamCredentialBrokerEvidence ??= createSessionBrokerApplicationEvidence({
                      sessionId, pid: runner.pid, processStartTimeMs: runner.processStartTimeMs,
                      readActiveTurnId: () => tracked.activeTurnId ?? null,
                      isCurrent: () => isCurrentTrackedSession(params.trackedSessionsByKey, tracked),
                    });
                    return {
                      beginBrokerRequest: () => {
                        const recordOutcome = sessionEvidence().beginRequest();
                        return (denial: Parameters<typeof recordOutcome>[0]) => {
                          // Home moved the resource past this binding's pinned
                          // revision; only a new binding can serve the Session.
                          if (denial?.reasonCode === 'resource_changed') sessionBrokeredTeamEndpointCurrentness.set(tracked, 'not_current');
                          recordOutcome(denial);
                        };
                      },
                      observeBrokerCarrierFailure: (read: () => Promise<import('@/daemon/peer/iroh/machineCarrier').MachineCarrierFailureDiagnostic | undefined>) =>
                        sessionEvidence().observeCarrierFailure(read),
                    };
                  })()),
                  ...(operation.consumer
                    ? { consumer: operation.consumer }
                    : {}),
                  ...(requester ? { providerSettingsOperationContext: requester.bootstrap.savedSecretOperationContext } : {}),
                  signal,
                  });
                });
                try {
                  const registry = requester?.connectedServiceRuntimeRegistry ?? connectedServiceRuntimeRegistry;
                  const target = operation.consumer?.kind !== 'execution_run' && result.memberNativeConfig?.length
                    ? registry.getBySessionId(sessionId)
                    : null;
                  const material = target?.agentLaunchMaterials;
                  const descriptor = target?.pid === tracked.pid && material?.memberIdentity
                    ? await getConnectedServiceStateSharingDescriptor(consumerAgentId)
                    : null;
                  await measureSessionLaunchPhase('team_binding_publish_currentness', timing, () =>
                    (signedReads ? assertSessionProcessCurrent : assertSessionAccountCurrent)(sessionId, requester, undefined, signal));
                  if (target && material && descriptor) {
                    const projected = projectMemberProviderNativeHome({ material, descriptor, memberNativeConfig: result.memberNativeConfig });
                    if (projected !== material && !registry.replaceAgentLaunchMaterials(target, projected)) {
                      throw new SessionTeamCredentialLaunchUnavailableError();
                    }
                  }
                  return result;
                } catch (error) {
                  await result.cleanup().catch(() => logger.warn('[DAEMON RUN] Team provider binding cleanup failed'));
                  throw error;
                }
              }, undefined, signal);
            } catch (error) {
              finishRequesterCustody?.('failed');
              if (error instanceof LentConnectedAccountsRefusedError) {
                return { ok: false as const, error: { code: error.code, message: error.message } };
              }
              const providerError = ProviderErrorV1Schema.safeParse(error);
              if (providerError.success) {
                return {
                  ok: false as const,
                  error: {
                    code: providerError.data.code,
                    message: providerError.data.code,
                    ...(providerError.data.failureCause ? { failureCause: providerError.data.failureCause } : {}),
                  },
                };
              }
              if (error instanceof TeamCredentialDirectMaterialOperationError) {
                const teamCredentialCode =
                  TeamCredentialErrorCodeV1Schema.safeParse(error.code);
                if (teamCredentialCode.success) {
                  return {
                    ok: false as const,
                    error: {
                      code: teamCredentialCode.data,
                      message: teamCredentialCode.data,
                      failureCause: projectActionFailureCauseV1(error),
                    },
                  };
                }
              }
              throw error;
            }
            const bindingId =
              request.operation.consumer?.kind === 'execution_run'
                ? randomUUID()
                : null;
            const unregisterCleanup = registerSessionSpawnResourceCleanup({
              trackingKey: tracked.trackingKey,
              label: operation.kind,
              spawnResourceCleanupByKey: params.spawnResourceCleanupByKey,
              isCurrentOwner: () =>
                isCurrentTrackedSession(params.trackedSessionsByKey, tracked),
              cleanup: async () => {
                await opened.cleanup();
                if (bindingId)
                  providerBrokerBindingReleaseById.delete(bindingId);
              },
            });
            if (!unregisterCleanup) {
              await opened.cleanup();
              throw new SessionTeamCredentialLaunchUnavailableError();
            }
            // This daemon now holds the Session's endpoint; read only for a brokered binding.
            if (!bindingId) sessionBrokeredTeamEndpointCurrentness.set(tracked, 'current');
            if (bindingId)
              providerBrokerBindingReleaseById.set(bindingId, {
                sessionId,
                cleanup: async () => {
                  await opened.cleanup();
                  unregisterCleanup();
                },
              });
            return AgentRuntimeDaemonServiceResponseV1Schema.parse({
              ok: true as const,
              result: {
                kind: 'provider_broker.binding' as const,
                status: 'opened' as const,
                providerBinding: opened.providerBinding,
                environmentOverlay: opened.environmentOverlay,
                additionalRedactionValues: opened.additionalRedactionValues,
                ...(bindingId ? { bindingId } : {}),
              },
            });
          }
          if (request.operation.kind === 'provider_broker.binding.close') {
            const binding = providerBrokerBindingReleaseById.get(
              request.operation.bindingId,
            );
            if (!binding || binding.sessionId !== sessionId || binding.readManagedBinding) {
              return {
                ok: false as const,
                error: {
                  code: 'provider_broker_binding_not_current',
                  message: 'Team credential Provider binding is not current',
                },
              };
            }
            await binding.cleanup();
            providerBrokerBindingReleaseById.delete(
              request.operation.bindingId,
            );
            return {
              ok: true as const,
              result: {
                kind: 'provider_broker.binding.closed' as const,
                status: 'closed' as const,
              },
            };
          }
          const pluginServiceOperation =
            RunnerDaemonPluginServiceOperationV1Schema.safeParse(
              request.operation,
            );
          if (pluginServiceOperation.success) {
            try {
              return {
                ok: true as const,
                result: await runnerDaemonPluginServicesHost.dispatch({
                  sessionId,
                  ...(trackedSession ? { trackedSession } : {}),
                  runner,
                  retainedAgent,
                  ...(executionRunSnapshotId ? { executionRunSnapshotId, runnerRetainedAgent: context.retainedAgent } : {}),
                  operation: pluginServiceOperation.data,
                  ...(context.signal
                    ? {
                        signal: context.signal,
                      }
                    : {}),
                }),
              };
            } catch (error) {
              const operation = pluginServiceOperation.data;
              const failure = projectRunnerDaemonPluginServicesFailure(error,
                operation.kind === 'plugin_services.prepare_v1' ? 'dispatch' : undefined,
                operation.kind === 'plugin_services.prepare_v1' && operation.providerTransition
                  ? { preserveProviderError: true } : undefined);
              if (failure.cause) {
                logger.warnLocalFile(JSON.stringify({
                  kind: pluginServiceOperation.data.kind === 'plugin_services.prepare_v1'
                    ? 'runner_plugin_services_prepare_refused' : 'runner_plugin_services_dispatch_refused',
                  operation: pluginServiceOperation.data.kind,
                  ...projectRunnerDaemonPluginServicesFailureDiagnostic(error),
                }));
              }
              return {
                ok: false as const,
                error: failure,
              };
            }
          }
          const facetOperation =
            RunnerAgentDaemonFacetOperationV1Schema.safeParse(
              request.operation,
            );
          if (facetOperation.success) {
            try {
              if (isActivatedExecutionRunFactoryBinding(retainedAgent)) {
                throw new PluginError({ code: 'agent_runtime_daemon_facet_unavailable' });
              }
              return {
                ok: true as const,
                result: await runnerAgentDaemonFacetService.dispatch({
                  sessionId,
                  runner,
                  retainedAgent,
                  operation: facetOperation.data,
                  ...(context.signal
                    ? {
                        signal: context.signal,
                      }
                    : {}),
                }),
              };
            } catch (error) {
              const candidateCode = isPluginError(error)
                ? error.code
                : error &&
                    typeof error === 'object' &&
                    typeof Reflect.get(error, 'code') === 'string'
                  ? Reflect.get(error, 'code')
                  : error instanceof Error
                    ? error.message
                    : '';
              const code =
                typeof candidateCode === 'string' &&
                /^[a-z][a-z0-9_]{0,127}$/u.test(candidateCode)
                  ? candidateCode
                  : 'agent_runtime_daemon_facet_unavailable';
              return {
                ok: false as const,
                error: {
                  code,
                  message: 'Runner Agent daemon-owned facet is unavailable',
                },
              };
            }
          }
          if (
            request.operation.kind === 'turn_contributions.resolve' ||
            request.operation.kind === 'model_transition.authorize' ||
            request.operation.kind === 'session.input.admit'
          ) {
            // Run contributions use the exact admission already held by the snapshot.
            if (!(request.operation.kind === 'turn_contributions.resolve' && runSnapshot)
              && (await authorizeRunnerAgentNewTurn({ retainedAgent })).status !== 'admitted') {
              return {
                ok: false as const,
                error: {
                  code: 'agent_runtime_daemon_service_generation_not_current',
                  message: 'Runner Agent generation is not current',
                },
              };
            }
            if (request.operation.kind === 'session.input.admit') {
              const admissionRequest = request.operation.request;
              const admission =
                admissionRequest.sessionId !== sessionId
                  ? {
                      status: 'rejected' as const,
                      code: 'session_input_source_authority_mismatch' as const,
                    }
                  : admissionRequest.targetMachineId !== params.machineId
                    ? {
                        status: 'rejected' as const,
                        code: 'session_input_source_authority_mismatch' as const,
                      }
                    : ((await params
                        .getApiMachineForSessions()
                        ?.enqueueSessionPendingByMachine(
                          admissionRequest,
                          context.signal
                            ? { signal: context.signal }
                            : undefined,
                        )) ?? rejectUnavailableSessionInputV1('session.input.daemon_control_machine_client'));
              return {
                ok: true as const,
                result: {
                  kind: 'session.input.admission' as const,
                  status: 'resolved' as const,
                  admission,
                },
              };
            }
            let releaseLease: (() => Promise<void>) | undefined;
            try {
              // An advisory registry can precede development-root restoration.
              // Ordinary composition uses the executable lease before attesting the retained Agent.
              const lease = runSnapshot ? { ...runSnapshot.snapshot.runtimeRegistryLease, release: async () => {} }
                : request.operation.kind === 'turn_contributions.resolve' && request.operation.request.kind === 'composition'
                  ? await acquireExecutableAuthoritativePluginRuntimeRegistryLease({
                      happyHomeDir: configuration.happyHomeDir, controller: pluginRuntimeController, signal: context.signal,
                    })
                  : await acquireDaemonPluginRuntimeRegistryLease();
              releaseLease = lease.release;
              if (request.operation.kind === 'model_transition.authorize') {
                const tracked = findTrackedSessionByHappySessionId(
                  params.trackedSessionsByKey.values(),
                  sessionId,
                );
                const authorization =
                  AgentRuntimeDaemonModelTransitionAuthorizationResultV1Schema.parse(
                    await authorizeDaemonSessionModelTransitionProviderTarget({
                      trackedAgentId:
                        resolveTrackedSessionCatalogAgentId(tracked),
                      trackedSelection:
                        tracked?.spawnOptions?.modelSelection?.ref ?? null,
                      trackedSessionBindingMetadata:
                        tracked?.spawnOptions?.providerBindingMetadataV1 ??
                        null,
                      requestAgentId: retainedAgent.agentId,
                      requestedSelection: request.operation.selection,
                      authorizeProviderTarget: authority =>
                        withSessionAccountContext(sessionId, requester => {
                          const savedSecretOperationContext = requester
                            ? withLentProvider(requester.bootstrap.savedSecretOperationContext, tracked) : undefined;
                          if (savedSecretOperationContext) assertLentProvider(savedSecretOperationContext, tracked, authority.input.selection.providerConnectionId);
                          return authorizeSessionModelTransitionProviderTargetWithLease({
                            sessionId,
                            machineId: params.machineId,
                            agentId: authority.agentId,
                            agentTargetKey: authority.agentTargetKey,
                            signal: context.signal,
                            lease,
                            savedSecretOperationContext,
                            ...(requester ? { readModelProjection: createRequesterLaunchModelProjectionReader(requester, undefined, savedSecretOperationContext) } : {}),
                            input: authority.input,
                          });
                        }, undefined, context.signal),
                    }),
                  );
                return {
                  ok: true as const,
                  result: {
                    kind: 'model_transition' as const,
                    status: 'authorized' as const,
                    authorization,
                  },
                };
              }
              const operationRequest = request.operation.request;
              if (operationRequest.kind === 'lifecycleHook') {
                return { ok: true as const, result: { kind: 'turn_contributions' as const, status: 'resolved' as const,
                  contributions: AgentRuntimeDaemonTurnContributionsResultV1Schema.parse({ kind: 'lifecycleHook',
                    result: await dispatchPluginHookEvent({ runtimeRegistry: lease.registry, event: operationRequest.event }),
                  }) } };
              }
              const attribution = trackedSession?.requesterWorkAttributionV1 ?? trackedSession?.spawnOptions?.requesterWorkAttributionV1;
              const withRunnerSessionRequester = async <T>(
                operate: (requester: TargetHookSessionRequester | null) => Promise<T>,
                settings: 'eager' | 'onDemand' = 'eager',
              ) => keepsAccountContentClosed(trackedSession, params.externalActionAccountId) ? await operate(null) :
                await withSessionAccountContext(sessionId, async requester => {
                  if (requester) return await operate({
                    sessionId, account: requester.bootstrap.savedSecretOperationContext,
                    attribution: requester.bootstrap.attribution, homeServerIdentityId: requester.bootstrap.homeServerIdentityId,
                    bootstrap: requester.bootstrap,
                  });
                  // The daemon created this Session with its present sign-in, and nothing runs isolated here. Its
                  // registration already proved the Machine's custodian, so the Machine isn't read for every Turn.
                  const ownerRead = trackedSession?.committedLaunchOwnerRead;
                  const host = ownerRead?.session.id === sessionId && ownerRead.token === params.credentials.token
                    && params.agentIsolation?.read()?.enabled === false
                    && normalizeServerHttpBaseUrl(ownerRead.serverHttpBaseUrl) === normalizeServerHttpBaseUrl(params.serverBaseUrl)
                    ? await captureFreshAgentIsolationAccountSource(context.signal ?? shutdownCancellationDomains.daemonWorkSignal) : undefined;
                  const origin = host?.origin ?? await params.resolveCurrentMachineExecutionOriginContext?.(context.signal);
                  const homeServerIdentityId = origin?.serverIdentityId ?? null;
                  const custody = await readOrdinaryRequesterSessionAccountCustodyForHost({
                    ...(host && ownerRead ? { captured: { session: ownerRead.session, homeServerIdentityId: host.origin.serverIdentityId,
                      hostAccountAgent: host.hostAccountAgent } } : {}),
                    happyHomeDir: configuration.happyHomeDir, serverId: params.requesterSessionCustodyServerId ?? params.serverId,
                    serverHttpBaseUrl: params.serverBaseUrl, sessionId, machineId: params.machineId, hostHomeServerIdentityId: homeServerIdentityId,
                    sessionCustodianAccountId: params.externalActionAccountId, credentials: params.credentials,
                    admittedSessionOwnerRead: trackedSession?.committedLaunchOwnerRead,
                    attribution, isCurrent: () => context.isCurrent(), signal: context.signal,
                  });
                  if (!custody) return await operate(null);
                  const account = await captureOrdinaryAccountOperationContext(custody, context.signal, settings);
                  try {
                    return await operate({ sessionId, account, attribution: custody.attribution, homeServerIdentityId });
                  } finally {
                    account.withdrawCatalog();
                  }
                }, attribution, context.signal);
              if (operationRequest.kind === 'composition') {
                const retainedDeclaration = runSnapshot ? undefined
                  : await lease.registry.attestRetainedRunnerAgentServiceBinding?.({
                    binding: retainedAgent,
                    runnerSnapshotIdentity: runner.snapshotIdentity,
                  });
                const provenance = retainedDeclaration?.manifestAuthority === 'bundled_first_party'
                  ? 'first_party' : 'external';
                const agentCatalogEntry = retainedDeclaration
                  ? projectManifestAgentContribution({
                    definition: retainedDeclaration.declaredAgent,
                    pluginId: retainedAgent.pluginId,
                    admittedAgentId: retainedAgent.agentId,
                    provenance,
                    source: { kind: provenance === 'first_party' ? 'bundled' : 'package' },
                    systemTools: retainedDeclaration.manifest.contributes.systemTools,
                    hostAccess: retainedDeclaration.manifest.hostAccess,
                  }).catalogEntry
                  : runSnapshot?.snapshot.runtimeRegistry.contributes.catalogEntriesById[retainedAgent.agentId];
                const composition = await withRunnerSessionRequester(requester => {
                  // Runs may use the parent Runner without inheriting the parent Account.
                  const runRequester = runSnapshot?.nativeRequester?.requester;
                  const sessionRequester = !runSnapshot || (requester && runRequester
                    && isDeepStrictEqual(runRequester, { ...requester.attribution, serverId: requester.homeServerIdentityId }))
                    ? requester ?? undefined : undefined;
                  return resolveAgentCompositionThroughRuntimeRegistry(
                    lease.registry,
                    {
                      sessionId,
                      sessionRequester,
                      agentId: retainedAgent.agentId,
                      agentCatalogEntry: agentCatalogEntry ?? null,
                      runtimeFamily: operationRequest.runtimeFamily,
                      ...(operationRequest.machineId
                        ? {
                            machineId: operationRequest.machineId,
                          }
                        : {}),
                      ...(operationRequest.featureIds
                        ? {
                            featureIds: operationRequest.featureIds,
                          }
                        : {}),
                      ...(context.signal ? { signal: context.signal } : {}),
                    },
                  );
                }, 'onDemand');
                return {
                  ok: true as const,
                  result: {
                    kind: 'turn_contributions' as const,
                    status: 'resolved' as const,
                    contributions:
                      AgentRuntimeDaemonTurnContributionsResultV1Schema.parse({
                        kind: 'composition' as const,
                        ...composition,
                      }),
                  },
                };
              }
              if (operationRequest.kind === 'prompt') {
                let optionalPromptAssetsUnavailable = false;
                const promptAssetBlocks =
                  await lease.registry.resolvePromptAssetBlocks({
                    agentId: retainedAgent.agentId,
                    onOptionalUnavailable: () => { optionalPromptAssetsUnavailable = true; },
                    ...(context.signal ? { signal: context.signal } : {}),
                    sessionId,
                    ...(operationRequest.selectedAsset
                      ? {
                          selectedAsset: operationRequest.selectedAsset,
                        }
                      : {}),
                    ...(operationRequest.machineId
                      ? {
                          machineId: operationRequest.machineId,
                        }
                      : {}),
                    ...(operationRequest.featureIds
                      ? {
                          featureIds: operationRequest.featureIds,
                        }
                      : {}),
                    ...(operationRequest.excludePluginIds
                      ? {
                          excludePluginIds: operationRequest.excludePluginIds,
                        }
                      : {}),
                  });
                return {
                  ok: true as const,
                  result: {
                    kind: 'turn_contributions' as const,
                    status: 'resolved' as const,
                    contributions:
                      AgentRuntimeDaemonTurnContributionsResultV1Schema.parse({
                        kind: 'prompt' as const,
                        promptAssetBlocks,
                        ...(optionalPromptAssetsUnavailable ? { optionalPromptAssetsUnavailable: true } : {}),
                        toolPromptContributions:
                          resolvePluginToolPromptContributionsThroughRuntimeRegistry(
                            lease.registry,
                            operationRequest.excludePluginIds
                              ? {
                                  excludePluginIds:
                                    operationRequest.excludePluginIds,
                                }
                              : undefined,
                          ).map(
                            ({ pluginId: _pluginId, ...contribution }) =>
                              contribution,
                          ),
                      }),
                  },
                };
              }
              if (operationRequest.kind === 'composerReference') {
                const references = lease.registry.composerReferences;
                if (!references) {
                  throw new PluginError({
                    code: 'composer_reference_unavailable',
                    message: 'Composer references are unavailable',
                  });
                }
                const resolution = await references.resolve({
                  reference: operationRequest.reference,
                  candidateId: operationRequest.candidateId,
                  sessionId,
                  signal: context.signal ?? new AbortController().signal,
                });
                return {
                  ok: true as const,
                  result: {
                    kind: 'turn_contributions' as const,
                    status: 'resolved' as const,
                    contributions:
                      AgentRuntimeDaemonTurnContributionsResultV1Schema.parse({
                        kind: 'composerReference' as const,
                        resolution,
                      }),
                  },
                };
              }
              if (operationRequest.kind === 'composerAttachment') {
                if (operationRequest.request.sessionId !== sessionId) {
                  throw new PluginError({
                    code: 'composer_attachment_session_mismatch',
                    message:
                      'Composer attachment resolution session does not match the authenticated Runner session',
                  });
                }
                const attachments = lease.registry.composerAttachments;
                if (!attachments) {
                  throw new PluginError({
                    code: 'composer_attachment_unavailable',
                    message: 'Composer attachments are unavailable',
                  });
                }
                if (!attachments.isDeclared(operationRequest.attachment)) {
                  throw new PluginError({
                    code: 'composer_attachment_unavailable',
                    message: `Composer attachment '${operationRequest.attachment.pluginId}/${operationRequest.attachment.localId}' is unavailable`,
                  });
                }
                const result = attachments.requires({
                  attachment: operationRequest.attachment,
                  phase: 'resolveForDispatch',
                })
                  ? await (async () => {
                      if (
                        !(await attachments.supports({
                          attachment: operationRequest.attachment,
                          phase: 'resolveForDispatch',
                        }))
                      ) {
                        throw new PluginError({
                          code: 'composer_attachment_callback_unavailable',
                          message: `Composer attachment '${operationRequest.attachment.pluginId}/${operationRequest.attachment.localId}' does not provide 'resolveForDispatch'`,
                        });
                      }
                      return await withRunnerSessionRequester(async requester => {
                        if (!requester) throw new PluginError({ code: 'plugin_action_caller_unavailable',
                          message: 'The admitted Session requester Account is unavailable' });
                        return await attachments.resolveForDispatch({
                          attachment: operationRequest.attachment,
                          request: operationRequest.request, requesterAccount: requester.account,
                          signal: context.signal ?? new AbortController().signal,
                        });
                      });
                    })()
                  : Object.freeze({
                      attachments: Object.freeze(
                        operationRequest.request.attachments.map((attachment) =>
                          Object.freeze({
                            instanceId: attachment.instanceId,
                            status: 'ready' as const,
                          }),
                        ),
                      ),
                    });
                return {
                  ok: true as const,
                  result: {
                    kind: 'turn_contributions' as const,
                    status: 'resolved' as const,
                    contributions:
                      AgentRuntimeDaemonTurnContributionsResultV1Schema.parse({
                        kind: 'composerAttachment' as const,
                        result,
                      }),
                  },
                };
              }
              if (operationRequest.kind === 'composerAttachmentAccepted') {
                if (operationRequest.event.sessionId !== sessionId) {
                  throw new PluginError({
                    code: 'composer_attachment_session_mismatch',
                    message:
                      'Composer attachment acceptance session does not match the authenticated Runner session',
                  });
                }
                const attachments = lease.registry.composerAttachments;
                if (!attachments) {
                  throw new PluginError({
                    code: 'composer_attachment_unavailable',
                    message: 'Composer attachments are unavailable',
                  });
                }
                if (!attachments.isDeclared(operationRequest.attachment)) {
                  throw new PluginError({
                    code: 'composer_attachment_unavailable',
                    message: `Composer attachment '${operationRequest.attachment.pluginId}/${operationRequest.attachment.localId}' is unavailable`,
                  });
                }
                if (
                  attachments.requires({
                    attachment: operationRequest.attachment,
                    phase: 'afterMessageAccepted',
                  })
                ) {
                  if (
                    !(await attachments.supports({
                      attachment: operationRequest.attachment,
                      phase: 'afterMessageAccepted',
                    }))
                  ) {
                    throw new PluginError({
                      code: 'composer_attachment_callback_unavailable',
                      message: `Composer attachment '${operationRequest.attachment.pluginId}/${operationRequest.attachment.localId}' does not provide 'afterMessageAccepted'`,
                    });
                  }
                  await attachments.afterMessageAccepted({
                    attachment: operationRequest.attachment,
                    event: operationRequest.event,
                    signal: context.signal ?? new AbortController().signal,
                  });
                }
                return {
                  ok: true as const,
                  result: {
                    kind: 'turn_contributions' as const,
                    status: 'resolved' as const,
                    contributions:
                      AgentRuntimeDaemonTurnContributionsResultV1Schema.parse({
                        kind: 'composerAttachmentAccepted' as const,
                      }),
                  },
                };
              }
              if (operationRequest.kind === 'settleComposerStagedMedia') {
                await settleComposerStagedMediaAdmissionV1({
                  outcome: operationRequest.outcome,
                  settlement: operationRequest.settlement,
                  stageStore: createActiveDaemonComposerMediaStageStore({
                    machineId: params.machineId,
                  }),
                  logger,
                });
                return {
                  ok: true as const,
                  result: {
                    kind: 'turn_contributions' as const,
                    status: 'resolved' as const,
                    contributions:
                      AgentRuntimeDaemonTurnContributionsResultV1Schema.parse({
                        kind: 'settleComposerStagedMedia' as const,
                      }),
                  },
                };
              }
              let payload: Readonly<Record<string, unknown>>;
              if (operationRequest.kind === 'transformSessionInput') {
                const signal = context.signal ?? new AbortController().signal;
                const transformed =
                  await transformSessionInputThroughRuntimeRegistry(
                    lease.registry,
                    operationRequest.payload,
                    { signal },
                  );
                const sourceMeta = operationRequest.payload.meta;
                const sourceMetaRecord =
                  sourceMeta &&
                  typeof sourceMeta === 'object' &&
                  !Array.isArray(sourceMeta)
                    ? (sourceMeta as Record<string, unknown>)
                    : {};
                const transformedMeta = transformed.meta;
                const transformedMetaRecord =
                  transformedMeta &&
                  typeof transformedMeta === 'object' &&
                  !Array.isArray(transformedMeta)
                    ? (transformedMeta as Record<string, unknown>)
                    : null;
                const preservedMeta =
                  preserveComposerAttachmentSelectionAcrossSessionInputTransformV1(
                    {
                      sourceMeta: sourceMetaRecord,
                      transformedMeta: transformedMetaRecord,
                    },
                  );
                const sourceRefRead =
                  readComposerSourceRefAndStripPrivateMetaField(
                    sourceMetaRecord,
                  );
                if (!preservedMeta) {
                  if (
                    transformedMetaRecord &&
                    Object.prototype.hasOwnProperty.call(
                      transformedMetaRecord,
                      COMPOSER_SOURCE_REF_PRIVATE_META_FIELD_V1,
                    )
                  ) {
                    payload = Object.freeze({
                      ...transformed,
                      meta: stripComposerSourceRefPrivateMetaField(
                        transformedMetaRecord,
                      ),
                    });
                  } else {
                    payload = transformed;
                  }
                } else {
                  const meta =
                    stripComposerSourceRefPrivateMetaField(preservedMeta);
                  const sourceComposerRef = sourceRefRead.sourceComposerRef;
                  const selected = validateSessionStructuredInputIngressV1({
                    meta,
                  });
                  if (selected.length === 0) {
                    payload =
                      meta === transformedMetaRecord
                        ? transformed
                        : Object.freeze({ ...transformed, meta });
                  } else {
                    if (operationRequest.payload.sessionId !== sessionId) {
                      throw new PluginError({
                        code: 'composer_attachment_session_mismatch',
                        message:
                          'Composer attachment preparation session does not match the authenticated Runner session',
                      });
                    }
                    const attachments = lease.registry.composerAttachments;
                    if (!attachments) {
                      throw new PluginError({
                        code: 'composer_attachment_unavailable',
                        message: 'Composer attachments are unavailable',
                      });
                    }
                    const preparedDraftAttachments =
                      await prepareComposerAttachmentDraftsForSendV1({
                        attachments,
                        sessionId,
                        messageLocalId: operationRequest.payload.localId,
                        drafts: selected,
                        signal,
                      });
                    const messageLocalId =
                      typeof operationRequest.payload.localId === 'string'
                        ? operationRequest.payload.localId.trim()
                        : '';
                    if (!messageLocalId) {
                      throw new PluginError({
                        code: 'composer_attachment_request_invalid',
                        message:
                          'Composer attachment finalization requires the canonical Message local identity',
                      });
                    }
                    const tracked = findTrackedSessionByHappySessionId(
                      params.trackedSessionsByKey.values(),
                      sessionId,
                    );
                    const workingDirectory = tracked?.spawnOptions?.directory;
                    const finalization =
                      await finalizeComposerStagedMediaToSession({
                        sessionId,
                        messageLocalId,
                        workingDirectory:
                          typeof workingDirectory === 'string'
                            ? workingDirectory
                            : '',
                        executionTarget: {
                          serverId: params.serverId,
                          machineId: params.machineId,
                        },
                        stageStore: createActiveDaemonComposerMediaStageStore({
                          machineId: params.machineId,
                        }),
                        meta,
                        attachments: preparedDraftAttachments,
                        ...(sourceComposerRef ? { sourceComposerRef } : {}),
                        logger,
                      });
                    try {
                      const preparedComposerAttachments = attachments.admit({
                        phase: 'prepared',
                        attachments: finalization.attachments,
                      });
                      const {
                        [COMPOSER_STAGED_MEDIA_ADMISSION_SETTLEMENT_FIELD]:
                          _discardedSettlement,
                        ...transformedWithoutSettlement
                      } = transformed;
                      payload = Object.freeze({
                        ...transformedWithoutSettlement,
                        meta: finalization.meta,
                        preparedComposerAttachments,
                        ...(finalization.releaseIntents.length > 0
                          ? {
                              [COMPOSER_STAGED_MEDIA_ADMISSION_SETTLEMENT_FIELD]:
                                {
                                  v: 1,
                                  releaseIntents: finalization.releaseIntents,
                                  createdWorkspaceRelativePaths:
                                    finalization.createdWorkspaceRelativePaths,
                                  workingDirectory,
                                },
                            }
                          : {}),
                      });
                    } catch (error) {
                      if (
                        typeof workingDirectory === 'string' &&
                        workingDirectory.trim().length > 0
                      ) {
                        await garbageCollectUncommittedSessionMedia({
                          workingDirectory,
                          candidateWorkspaceRelativePaths:
                            finalization.createdWorkspaceRelativePaths,
                          reason: 'failed_durable_write',
                          logger,
                        });
                      }
                      throw error;
                    }
                  }
                }
              } else if (operationRequest.kind === 'transformAgentRequest') {
                const rawRequest = operationRequest.payload.request;
                if (
                  !rawRequest ||
                  typeof rawRequest !== 'object' ||
                  Array.isArray(rawRequest)
                ) {
                  throw new PluginError({
                    code: 'agent_request_transform_invalid',
                    message:
                      'Agent request transformation requires a raw ACP request object',
                  });
                }
                payload = await transformAgentRequestThroughRuntimeRegistry(
                  lease.registry,
                  Object.freeze({
                    sessionId,
                    agentId: retainedAgent.agentId,
                    runtimeFamily: 'acpSession',
                    method: 'session/prompt',
                    request: rawRequest,
                    timestampMs: Date.now(),
                  }),
                  context.signal ? { signal: context.signal } : undefined,
                );
              } else {
                payload =
                  await transformAgentContextThroughPluginRuntimeRegistry(
                    lease.registry,
                    operationRequest.payload,
                    context.signal ? { signal: context.signal } : undefined,
                  );
              }
              return {
                ok: true as const,
                result: {
                  kind: 'turn_contributions' as const,
                  status: 'resolved' as const,
                  contributions:
                    AgentRuntimeDaemonTurnContributionsResultV1Schema.parse({
                      kind: operationRequest.kind,
                      payload,
                    }),
                },
              };
            } catch (error) {
              return { ok: false as const, error: projectRunnerDaemonPluginServicesFailure(
                error, releaseLease ? 'dispatch' : 'registry_acquisition',
              ) };
            } finally {
              await releaseLease?.();
            }
          }
          const authority = {
            sessionId,
            pluginId: retainedAgent.pluginId,
          };
          if (request.operation.kind === 'managed_server.endpoint.read.claim') {
            const claimed =
              managedServiceEndpointReadOwner?.claim({
                requestId: request.operation.requestId,
                projectionToken: request.operation.projectionToken,
                sessionId: authority.sessionId,
                pluginId: authority.pluginId,
              }) === true;
            return {
              ok: true as const,
              result: {
                kind: 'managed_server.endpoint.read' as const,
                status: claimed
                  ? ('claimed' as const)
                  : ('unavailable' as const),
                requestId: request.operation.requestId,
              },
            };
          }
          if (request.operation.kind === 'managed_server.secret.read') {
            const operation = request.operation;
            // A password saved on this computer opens its server for the computer's own Account only.
            // Anybody else attaches without one, and that server says whether it needs it.
            const forAnotherAccount = runSnapshot?.nativeRequester !== undefined
              ? runSnapshot.nativeRequester?.requester.accountId !== params.externalActionAccountId
              : trackedSession !== undefined && isAnotherAccountsSession(trackedSession, params.externalActionAccountId ?? null);
            const resolved = await withRetainedRunnerAgentServiceBinding(
              retainedAgent,
              runner.snapshotIdentity,
              async attested => await resolveRunnerManagedServiceDeclaredSecret({
                paths: resolvePluginStorePaths({
                  happyHomeDir: configuration.happyHomeDir,
                }),
                attested,
                forAnotherAccount,
                request: {
                  phase: operation.phase,
                  secretId: operation.secretId,
                  canonicalOrigin: operation.canonicalOrigin,
                  ...(operation.expectedRevision
                    ? { expectedRevision: operation.expectedRevision }
                    : {}),
                },
                ...(context.signal ? { signal: context.signal } : {}),
              }),
            );
            return AgentRuntimeDaemonServiceResponseV1Schema.parse({
              ok: true as const,
              result: {
                kind: 'managed_server.secret' as const,
                requestId: request.operation.requestId,
                ...resolved,
              },
            });
          }
          if (
            request.operation.kind === 'managed_server.supervision.authorize'
          ) {
            const operation = request.operation;
            const managedProviderAuthority = request.operation.operationClaimId
              ? await runnerDaemonPluginServicesHost.readManagedProviderSupervisionAuthority(
                  {
                    sessionId,
                    runner,
                    retainedAgent,
                    contributionId: request.operation.contributionId,
                    operationClaimId: request.operation.operationClaimId,
                    serverId: request.operation.serverId,
                  },
                )
              : null;
            if (!managedProviderAuthority) {
              try {
                await runnerDaemonPluginServicesHost.authorizeManagedAgentServiceSupervision({
                  sessionId, runner, retainedAgent, invocationId: operation.operationClaimId ?? '',
                  ...(executionRunSnapshotId ? { executionRunSnapshotId, runnerRetainedAgent: context.retainedAgent } : {}),
                  ...(context.signal ? { signal: context.signal } : {}),
                });
              } catch (error) {
                return { ok: false as const, error: projectRunnerDaemonPluginServicesFailure(error, 'dispatch') };
              }
            }
            if (
              managedProviderAuthority &&
              !managedProviderAuthority.expectedLaunch
            ) {
              throw new PluginError({
                code: 'plugin_managed_server_launch_denied',
                message:
                  'Managed Provider server launch has no exact operation-input authority',
              });
            }
            const authorization = managedProviderAuthority
              ? await authorizeRunnerManagedProviderServerSupervision({
                  paths: resolvePluginStorePaths({
                    happyHomeDir: configuration.happyHomeDir,
                  }),
                  sessionId,
                  request: {
                    ...request.operation,
                    sourceCustody:
                      managedProviderAuthority.bootstrap.scope.sourceCustody,
                  },
                  bootstrap: managedProviderAuthority.bootstrap,
                  expectedLaunch: managedProviderAuthority.expectedLaunch!,
                })
              : await withRetainedRunnerAgentServiceBinding(
                retainedAgent,
                runner.snapshotIdentity,
                async attested => await authorizeRunnerManagedServiceSupervision({
                  attested,
                  happyHomeDir: configuration.happyHomeDir,
                  processEnv: params.processEnv ?? process.env,
                  ...(!executionRunSnapshotId && context.invocationContext.agentCliLaunch
                    ? { agentCliLaunch: context.invocationContext.agentCliLaunch }
                    : {}),
                  request: {
                    ...operation,
                    sourceCustody: retainedAgent.sourceCustody,
                  },
                  ...(context.signal ? { signal: context.signal } : {}),
                }),
              );
            return AgentRuntimeDaemonServiceResponseV1Schema.parse({
              ok: true as const,
              result: {
                kind: 'managed_server.supervision' as const,
                status: 'authorized' as const,
                launch: authorization.launch,
              },
            });
          }
          if (request.operation.kind === 'managed_server.endpoint.publish') {
            const projection = request.operation.projection;
            const managedProviderAuthority = projection.operationClaimId
              ? await runnerDaemonPluginServicesHost.readManagedProviderSupervisionAuthority(
                  {
                    sessionId,
                    runner,
                    retainedAgent,
                    contributionId: projection.contributionId,
                    operationClaimId: projection.operationClaimId,
                  },
                )
              : null;
            const managedProviderBootstrap =
              managedProviderAuthority?.bootstrap ?? null;
            const isExactAgentContribution =
              projection.contributionId ===
              resolveAgentContributionQualifiedId({
                pluginId: retainedAgent.pluginId,
                localId: retainedAgent.localAgentId,
              });
            if (
              (!managedProviderBootstrap && !isExactAgentContribution) ||
              (managedProviderBootstrap &&
                projection.pluginId !== managedProviderBootstrap.scope.pluginId)
            ) {
              return {
                ok: true as const,
                result: {
                  kind: 'managed_server.endpoint' as const,
                  status: 'unavailable' as const,
                },
              };
            }
            const result =
              await executeRunnerManagedServiceEndpointProjectionBridgeOperation(
                {
                  authority: managedProviderBootstrap
                    ? {
                        sessionId: managedProviderBootstrap.scope.sessionId,
                        pluginId: managedProviderBootstrap.scope.pluginId,
                      }
                    : authority,
                  operation: {
                    kind: 'managed_server_endpoint_publish',
                    projection: request.operation.projection,
                  },
                  owner: managedServiceDurabilityOwner!,
                },
              );
            if (result.kind !== 'managed_server_endpoint_published') {
              throw new Error(
                'Managed server endpoint publish returned the wrong result',
              );
            }
            return {
              ok: true as const,
              result: {
                kind: 'managed_server.endpoint' as const,
                status: 'published' as const,
                projectionToken: result.projectionToken,
              },
            };
          }
          if (request.operation.kind === 'managed_server.endpoint.release') {
            const result =
              await executeRunnerManagedServiceEndpointProjectionBridgeOperation(
                {
                  authority: {
                    sessionId: authority.sessionId,
                    pluginId: request.operation.pluginId,
                  },
                  operation: {
                    kind: 'managed_server_endpoint_release',
                    instanceId: request.operation.instanceId,
                    projectionToken: request.operation.projectionToken,
                  },
                  owner: managedServiceDurabilityOwner!,
                },
              );
            if (result.kind !== 'managed_server_endpoint_released') {
              throw new Error(
                'Managed server endpoint release returned the wrong result',
              );
            }
            return {
              ok: true as const,
              result: {
                kind: 'managed_server.endpoint' as const,
                status: 'released' as const,
                released: result.released,
              },
            };
          }
          if (request.operation.kind !== 'managed_server.endpoint.resolve') {
            return {
              ok: true as const,
              result: {
                kind: 'managed_server.endpoint' as const,
                status: 'unavailable' as const,
              },
            };
          }
          const projection =
            await managedServiceDurabilityOwner!.resolveEndpointProjection({
              pluginId: authority.pluginId,
              sessionId: authority.sessionId,
              selector: request.operation.selector,
            });
          return projection && projection.custodyOwner === 'sessionRunner'
            ? {
                ok: true as const,
                result: {
                  kind: 'managed_server.endpoint' as const,
                  status: 'resolved' as const,
                  projection,
                },
              }
            : {
                ok: true as const,
                result: {
                  kind: 'managed_server.endpoint' as const,
                  status: 'unavailable' as const,
                },
              };
        },
      },
      recordAgentRuntimeDaemonServiceAdmission: async (tracked, admission) => {
        const sessionId = normalizeOptionalString(tracked.happySessionId);
        if (!sessionId) return false;
        return await updateSessionMarkerActiveTurn({
          trackingKey: tracked.trackingKey,
          sessionId,
          activeTurnId: admission.turnId,
          agentRuntimeDaemonServiceActiveAdmission: admission,
        });
      },
      clearAgentRuntimeDaemonServiceAdmission: async (tracked, admission) => {
        const sessionId = normalizeOptionalString(tracked.happySessionId);
        if (!sessionId) return false;
        return await updateSessionMarkerActiveTurn({
          trackingKey: tracked.trackingKey,
          sessionId,
          activeTurnId: tracked.activeTurnId ?? null,
          expectedAgentRuntimeDaemonServiceActiveAdmission: admission,
        });
      },
      foregroundAgentRuntimeAdmission,
      resolveSimulatorPreview: () => devicesRole()?.simulatorPreviewRoutes ?? null,
      connectedAccountRequestAuth: {
        authenticate: connectedAccountRequestAuthRegistry.authenticate,
        lookupRequestAuth: async (input) => {
          return await connectedAccountRequestAuthService.lookupRequestAuth(
            input,
          );
        },
        refreshAfterAuthFailure: async (input) => {
          return await connectedAccountRequestAuthService.refreshAfterAuthFailure(
            input,
          );
        },
        reportQuotaFailure: async (input) => {
          return await connectedAccountRequestAuthService.reportQuotaFailure(
            input,
          );
        },
      },
      handleSessionConnectedServiceAuthSwitch: async (input, signal) => {
        return await withSessionAccountContext(input.sessionId, async (accountContext) => {
          const sessionCredentials =
            accountContext?.bootstrap.credentials ?? params.credentials;
          const sessionApi = accountContext?.api ?? params.api;
          const readSessionSettings = () =>
            accountContext
              ? accountContext.readAccountSettingsSnapshot().settings
              : (getActiveAccountSettingsSnapshot()?.settings ?? null);
          return await withSessionAccountHome(accountContext, async () => {
            const interruptedOriginId =
              Array.from(params.trackedSessionsByKey.values())
                .find((tracked) => tracked.happySessionId === input.sessionId)
                ?.activeTurnId?.trim() || null;
            const settingsRefresh = accountContext
              ? (await accountContext.refreshAccountSettings(
                  input.accountSettingsVersionHint,
                ))
                ? { ok: true as const }
                : {
                    ok: false as const,
                    error: new Error('requester_account_settings_unavailable'),
                  }
              : await refreshAccountSettingsForDaemonRequest({
                  credentials: sessionCredentials,
                  accountSettingsVersionHint: input.accountSettingsVersionHint,
                });
            if (accountContext && !settingsRefresh.ok)
              throw settingsRefresh.error;
            let diagnostics:
              | SessionConnectedServiceAuthSwitchDiagnostics
              | undefined;
            if (!settingsRefresh.ok) {
              logger.warn(
                '[DAEMON RUN] Account settings freshness refresh failed before connected-service auth switch',
                serializeAxiosErrorForLog(settingsRefresh.error),
              );
              diagnostics = {
                accountSettingsFreshness: {
                  requestedVersion:
                    typeof input.accountSettingsVersionHint === 'number'
                      ? input.accountSettingsVersionHint
                      : null,
                  status: 'failed',
                  error: toConnectedServiceAuthSwitchDiagnosticError(
                    settingsRefresh.error,
                  ),
                },
              };
            } else if (typeof input.accountSettingsVersionHint === 'number') {
              diagnostics = {
                accountSettingsFreshness: {
                  requestedVersion: input.accountSettingsVersionHint,
                  status: 'succeeded',
                },
              };
            }

            let endedWait = null as SessionUsageLimitRecoveryV1 | null;
            // Manual auth switch routes through the FSM (reachability
            // gate at respawn, binding persistence, hot-apply-in-place when eligible).
            const result = await switchSessionConnectedServiceAuth({
              core: connectedServiceSessionAuthSwitchCore,
              getChildren: () => Array.from(params.trackedSessionsByKey.values()),
              sessionLaunchActivity: spawnRequestCoalescer,
              resolveInactiveSession: async ({ sessionId }) => {
                await assertSessionAccountCurrent(sessionId, accountContext);
                return await resolveInactiveConnectedServiceSessionContext({
                  token: sessionCredentials.token,
                  credentials: sessionCredentials,
                  sessionId,
                  currentMachineId: params.machineId,
                });
              },
              api: sessionApi,
              qualifiedConnectedAccountApi:
                accountContext?.qualifiedConnectedAccountApi ??
                qualifiedConnectedAccountApi,
              resolveContinuity: async ({
                tracked,
                sessionId,
                agentId,
                serviceId,
                previous,
                next,
                previousBindings,
                normalizedBindings,
                connectedServiceMaterializationIdentityV1,
                vendorResumeId,
                runtimeAuthSelection,
                persistedSessionMetadata: inactivePersistedSessionMetadata,
                failedFirstLaunch,
                cwd: inactiveCwd,
                candidatePersistedSessionFile:
                  inactiveCandidatePersistedSessionFile,
              }) => {
                const persistedSessionMetadata = tracked
                  ? await readPersistedConnectedServiceSwitchSessionMetadata(
                      sessionId,
                    )
                  : inactivePersistedSessionMetadata ?? null;
                const continuityContext =
                  resolveTrackedConnectedServiceSwitchContinuityContext({
                    agentId,
                    baseDir:
                      accountContext?.connectedServicesMaterializationBaseDir ??
                      params.connectedServicesMaterializationBaseDir,
                    tracked,
                    persistedSessionMetadata,
                    connectedServiceMaterializationIdentityV1,
                    vendorResumeId,
                    runtimeAuthSelection,
                    cwd: inactiveCwd,
                    candidatePersistedSessionFile:
                      inactiveCandidatePersistedSessionFile ?? null,
                  });
                return await resolveSessionConnectedServiceSwitchContinuity({
                  failedFirstLaunch,
                  sessionId,
                  agentId,
                  serviceId,
                  previousBinding: previous,
                  nextBinding: next,
                  tracked,
                  connectedServiceMaterializationIdentityV1:
                    continuityContext.connectedServiceMaterializationIdentityV1,
                  vendorResumeId: continuityContext.vendorResumeId,
                  fromBindingsRaw: tracked
                    ? (resolveTrackedConnectedServiceBindingsRaw(tracked) ??
                      previousBindings)
                    : previousBindings,
                  toBindings: normalizedBindings,
                  accountSettings: readSessionSettings(),
                  targetMaterializedRoot:
                    continuityContext.targetMaterializedRoot,
                  targetMaterializedEnv: continuityContext.targetMaterializedEnv,
                  cwd: continuityContext.cwd,
                  runtimeDescriptorV1: continuityContext.runtimeDescriptorV1,
                  candidatePersistedSessionFile:
                    continuityContext.candidatePersistedSessionFile,
                  ...(runtimeAuthSelection === undefined
                    ? {}
                    : { runtimeAuthSelection }),
                });
              },
              materializeRuntimeAuthSelection: async (materializerInput) => {
                return await materializeSessionConnectedServiceRuntimeAuthSelection(
                  {
                    credentials: sessionCredentials,
                    api: sessionApi,
                    activeServerDir:
                      accountContext?.activeServerDir ??
                      configuration.activeServerDir,
                    baseDir: accountContext?.connectedServicesMaterializationBaseDir ?? params.connectedServicesMaterializationBaseDir,
                    connectedAccountsOwner: accountContext?.connectedAccountsOwner,
                    activatePurposeBindings: accountContext?.activatePurposeBindings ?? params.activatePurposeBindings,
                    validateGroupMutationCurrentness: group => validateConnectedServiceGroupMutationCurrentness(group, materializerInput.sessionId),
                    input: materializerInput,
                    accountSettings: readSessionSettings(),
                    processEnv: params.processEnv,
                    allowNativeAccountState: accountContext === null,
                    ...(accountContext ? { accountPluginSettingsSource: createRequesterPluginSettingsSource({
                      bootstrap: accountContext.bootstrap,
                      isCurrent: async () => { await assertSessionAccountCurrent(materializerInput.sessionId, accountContext); return true; },
                    }) } : {}),
                  },
                );
              },
              restartSession: async (tracked) => {
                const serviceIds = Object.keys(
                  input.bindings.bindingsByServiceId,
                );
                const primaryServiceId = serviceIds[0] ?? '';
                const primaryBinding = primaryServiceId
                  ? input.bindings.bindingsByServiceId[primaryServiceId]
                  : null;
                const primaryGeneration = primaryServiceId
                  ? input.expectedGroupGenerationByServiceId?.[primaryServiceId]
                  : undefined;
                const restartSignalDelayMs = resolvePositiveIntEnv(
                  params.processEnv
                    .HAPPIER_CONNECTED_SERVICES_AUTH_SWITCH_RESTART_SIGNAL_DELAY_MS,
                  250,
                  { min: 0, max: 5_000 },
                );
                // Manual restart-resume fallback (hot-apply ineligible) is gated
                // through deferral and spawn-time reachability.
                return await requestConnectedServiceRestartWithDeferral({
                  sessionId: input.sessionId,
                  tracked,
                  source: 'manual',
                  policy: 'defer_until_turn_boundary',
                  signal,
                  target: normalizeSwitchTarget({
                    serviceId: primaryServiceId,
                    profileId:
                      primaryBinding?.source === 'connected'
                        ? primaryBinding.profileId
                        : '',
                    groupId:
                      primaryBinding?.source === 'connected' &&
                      primaryBinding.selection === 'group'
                        ? primaryBinding.groupId
                        : '',
                    generation:
                      typeof primaryGeneration === 'number' &&
                      Number.isFinite(primaryGeneration)
                        ? Math.max(0, Math.trunc(primaryGeneration))
                        : 0,
                  }),
                  restartSignalDelayMs,
                  restartDiagnostic: buildManualSwitchRestartDiagnostic({
                    sessionId: input.sessionId,
                    agentId: input.agentId,
                    bindings: input.bindings,
                  }),
                  onSignalFailureLogMessage:
                    '[DAEMON RUN] Failed to restart connected-service auth-switched session',
                });
              },
              persistSessionBindings: async ({
                sessionId,
                normalizedBindings,
                connectedServiceMaterializationIdentityV1,
                restoredUsageLimitWait,
              }) => {
                await assertSessionAccountCurrent(sessionId, accountContext);
                const tracked = findTrackedSessionByHappySessionId(
                  params.trackedSessionsByKey.values(),
                  sessionId,
                );
                const bindingIntents =
                  selectConnectedServiceCredentialBindingIntentsForPersist({
                    normalizedBindings,
                    next: input.teamCredentialBindings,
                    previous: input.previousTeamCredentialBindings,
                  });
                const persisted = await persistSessionConnectedServiceBindings({
                  token: sessionCredentials.token,
                  credentials: sessionCredentials,
                  sessionId,
                  normalizedBindings,
                  ...(restoredUsageLimitWait ? { restoredUsageLimitWait } : {}),
                  ...(bindingIntents.intents
                    ? { teamCredentialBindings: bindingIntents.intents }
                    : {}),
                  ...(bindingIntents.isNext && input.teamVisibilityGrantConsent
                    ? {
                        teamVisibilityGrantConsent:
                          input.teamVisibilityGrantConsent,
                      }
                    : {}),
                  connectedServiceMaterializationIdentityV1:
                    connectedServiceMaterializationIdentityV1 === undefined
                      ? resolveConnectedServiceMaterializationIdentityFromTrackedSession(
                          tracked,
                        )
                      : connectedServiceMaterializationIdentityV1,
                });
                endedWait ??= persisted.endedUsageLimitWait;
                return persisted;
              },
              continueAfterRuntimeAuthSwitch:
                createConnectedServiceContinuationHandler({
                  credentials: sessionCredentials,
                  isCurrent: async () => {
                    await assertSessionAccountCurrent(
                      input.sessionId,
                      accountContext,
                    );
                    return true;
                  },
                  interruptedOriginId,
                  resumePromptMode: await resolveContinuationResumePromptMode({
                    readAccountSettings: readSessionSettings,
                  }),
                  customResumePrompt: readContinuationCustomResumePrompt(
                    readSessionSettings(),
                  ),
                  pendingQueueDeliveryTiming: readSessionSettings()?.sessionPendingQueueDeliveryTiming,
                  resolveInterruption: ({ sessionId, action, switchReason }) =>
                    resolveConnectedServiceContinuationInterruptionForSwitch({
                      sessionId,
                      interruptedSessionId: input.sessionId,
                      action,
                      switchReason,
                      turnDeferralQueue: connectedServiceTurnDeferralQueue,
                    }),
                }),
              recoverAfterRuntimeAuthSwitch:
                createSelectionPostSwitchRecoveryHandler(),
              verifyProviderAccountAdoption: async (verificationInput) => {
                const result =
                  await verifySessionConnectedServiceAccountAdoption(
                    verificationInput,
                  );
                recordRuntimeAccountIdentityFromVerification({
                  quotaCoordinator: accountContext
                    ? (accountContext.connectedServiceQuotasCoordinator ?? null)
                    : params.getConnectedServiceQuotasCoordinator(),
                  verificationInput,
                  result,
                  observedAtMs: Date.now(),
                });
                return result;
              },
              hotApply: createSessionConnectedServiceAuthHotApply({
                runtimeRegistry: connectedServiceRuntimeRegistry,
                validateGroupMutationCurrentness: (currentness) =>
                  validateConnectedServiceGroupMutationCurrentness(
                    currentness,
                    input.sessionId,
                  ),
              }),
              registerHotApplyTargets: registerHotApplyRuntimeTarget,
              emitSessionEvent: async (sessionId, event) => {
                await commitConnectedServiceAccountSwitchSessionEventWithNotification(
                  {
                    sessionId,
                    event,
                    logContext: 'manual',
                    reasonFallback: 'manual',
                  },
                );
              },
              request: input,
            });
            if (result.ok && endedWait) await endUsageLimitWaitOfReplacedAccount(input.sessionId, endedWait.runtimeAuthRecoveryAttemptId);
            const resultWithDiagnostics =
              attachConnectedServiceAuthSwitchDiagnostics(result, diagnostics);
            logConnectedServiceAuthSwitchResult({
              sessionId: input.sessionId,
              agentId: input.agentId,
              serviceIds: Object.keys(input.bindings.bindingsByServiceId),
              result: resultWithDiagnostics,
            });
            return SessionConnectedServiceAuthSwitchReceiptSchema.parse(resultWithDiagnostics);
          });
        });
      },
      handleSessionConnectedServiceRuntimeAuthRefresh,
      handleSessionRunnerRestart,
      handleSessionRunnerRestartAll: async (request) => {
        return await restartAllSessionRunnersOnCurrentRuntime({
          shouldContinue: () => !isRuntimePublicationQuiescing(),
          mode: request.mode,
          reason: request.reason,
          dryRun: request.dryRun === true,
          currentIdentity: resolveCurrentSessionRunnerLaunchIdentity(),
          resolveCurrentIdentity: resolveCurrentSessionRunnerLaunchIdentity,
          trackedSessions: Array.from(params.trackedSessionsByKey.values()),
          requestRestart: requestSessionRunnerVersionRuntimeRefresh,
          readNativeRuntimeActivity: readSessionRunnerNativeRuntimeActivity,
          resolveActivityDisabledReason:
            resolveSessionRunnerActivity,
          resolveAgentRuntimeCurrentness:
            resolveTrackedRunnerRuntimeCurrentness,
          refreshTrackedSessionRuntimeSnapshot:
            refreshTrackedSessionRuntimeSnapshotForPlannedRestart,
        });
      },
      handleSessionRunnerStatusGet: async (request) => {
        return await resolveSessionRunnerStatus({
          sessionId: request.sessionId,
        });
      },
      handleSessionRunnerStatusV2Get: async (request) => {
        return await resolveSessionRunnerStatusV2({
          sessionId: request.sessionId,
        });
      },
      // `happier attach` on a Holder-PTY Session: the Session's own RPC, served by the process
      // holding its holder connection. The Session RPC router selects the transport.
      handleSessionAgentTerminal: async ({ sessionId, op, request }, signal) =>
        await withSessionAccountContext(sessionId, async accountContext =>
          await withSessionAccountHome(accountContext, async () => {
            const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
            await assertSessionAccountCurrent(sessionId, accountContext);
            return await callSessionRpc({ token: credentials.token, sessionId,
              method: `${sessionId}:${SESSION_AGENT_TERMINAL_OPS[op]}`, request, timeoutMs: null, signal,
              ...deferSessionRpcEncryption({ reason: 'session-control', credentials, idOrPrefix: sessionId, signal }) });
          }), undefined, signal),
      handleConnectedServiceRuntimeAuthFailure:
        runConnectedServiceRuntimeAuthFailureRecovery,
      handleConnectedServiceUsageLimitWaitResumeCancel: async (input) =>
        await runtimeAuthRecoveryScheduler.cancelExact(input),
      completeModelSourceRuntimeAuthFailure: ({ sessionId, runtimeIssueFingerprint }) => {
        const refusal = readModelSourceRefusal(sessionId);
        if (!refusal || refusal.reported) return null;
        refusal.reported = true;
        return { ...refusal.classification, runtimeIssueFingerprint };
      },
      authorizeConnectedServiceRuntimeAuthFailure: async ({ sessionId, classification, requestedSwitch }) =>
        !requestedSwitch && await leaveRefusedCloudAccount({ sessionId, classification }) ? { status: 'account_left' }
        : await authorizeConnectedServiceRuntimeAuthFailureSource({
          getChildren: () => Array.from(params.trackedSessionsByKey.values()),
          sessionId,
          classification,
          ...(requestedSwitch ? { requestedSwitch } : {}),
          withOrdinarySourceResolvers: authorize =>
            withSessionAccountContext(sessionId, accountContext =>
              withSessionAccountHome(accountContext, () => authorize({
                resolveInactiveSession: async ({ sessionId: inactiveSessionId }) => {
                  await assertSessionAccountCurrent(inactiveSessionId, accountContext);
                  const credentials = accountContext?.bootstrap.credentials ?? params.credentials;
                  return await resolveInactiveConnectedServiceSessionContext({
                    token: credentials.token,
                    credentials,
                    sessionId: inactiveSessionId,
                    currentMachineId: params.machineId,
                  });
                },
                resolveRegisteredRuntimeAuthFailureSource: resolveRegisteredRuntimeAuthFailureSourceForSession,
                resolveCurrentRuntimeAuthFailureSource: resolveCurrentRuntimeAuthFailureSourceForSession,
                resolveProviderQualifiedRuntimeAuthFailureSource: resolveProviderQualifiedRuntimeAuthFailureSourceForSession,
                resolvePinnedTeamPoolSourceMetadata: id => resolvePinnedTeamPoolSourceMetadata(accountContext, id),
              })),
            ),
        }),
      resolveConnectedServiceRuntimeAuthResumePromptMode: async ({
        sessionId,
        classification,
        explicit,
      }) => {
        return await withSessionAccountContext(sessionId, async (accountContext) => {
          // Scheduler intents are sanitized at load, so the key is canonical here; a
          // stale unparseable key degrades to the caller's explicit/standard prompt mode.
          const serviceKey = readBuiltInLegacyConnectedAccountServiceKeyIngress(
            classification.serviceId,
          );
          if (!serviceKey) return explicit ?? 'standard';
          return await resolveContinuationResumePromptMode({
            serviceId: serviceKey,
            groupId: classification.groupId,
            explicit,
            readAccountSettings: accountContext
              ? () => accountContext.readAccountSettingsSnapshot().settings
              : undefined,
            loadGroupPolicy: classification.groupId
              ? async () =>
                  (
                    await readQualifiedConnectedServiceAuthGroup({
                      sessionId,
                      serviceId: serviceKey,
                      groupId: classification.groupId!,
                    })
                  )?.policy ?? null
              : undefined,
          });
        });
      },
      runtimeAuthRecoveryScheduler,
      handleConnectedServiceTurnLifecycle: async (input) => {
        const lifecycleObservedAtMs = Date.now();
        let pendingSourceCutover =
          pendingRequestAuthSourceCutoverBySessionId.get(input.sessionId) ??
          null;
        if (
          pendingSourceCutover &&
          retirePendingRequestAuthSourceCutoverForCurrentSuccessor(
            pendingSourceCutover,
          )
        ) {
          pendingSourceCutover = null;
        }
        if (pendingSourceCutover && input.event === 'prompt_or_steer') {
          if (!input.requestedAction || input.activeTurnId === undefined) {
            return CONNECTED_SERVICE_TURN_LIFECYCLE_SOURCE_CUTOVER_BLOCK;
          }
          if (input.activeTurnId === null) {
            const idleCustody = await applyTrackedSessionTurnLifecycle({
              trackedSessions: params.trackedSessionsByKey.values(),
              sessionId: input.sessionId,
              event: input.event,
              activeTurnIdWitness: null,
            });
            if (idleCustody.status === 'recorded') {
              connectedServiceTurnDeferralQueue.recordTurnLifecycleEvent({
                sessionId: input.sessionId,
                event: input.event,
                activeTurnIdWitness: null,
              });
              await requestPendingRequestAuthSourceCutoverAtBoundary(
                pendingSourceCutover,
              );
            }
            return CONNECTED_SERVICE_TURN_LIFECYCLE_SOURCE_CUTOVER_BLOCK;
          }
          const isLiveSteer =
            input.requestedAction.kind === 'steer_if_active' ||
            input.requestedAction.kind === 'steer_now';
          const retainedActiveTurnId =
            normalizeOptionalString(
              pendingSourceCutover.tracked.activeTurnId,
            ) ||
            normalizeOptionalString(
              pendingSourceCutover.tracked.reattachedInterruptedTurnId,
            );
          if (!isLiveSteer || retainedActiveTurnId !== input.activeTurnId) {
            return CONNECTED_SERVICE_TURN_LIFECYCLE_SOURCE_CUTOVER_BLOCK;
          }
        }
        const pendingBegin = { sessionId: input.sessionId };
        if (input.turnId && (input.event === 'prompt_or_steer' || input.event === 'task_started')) pendingTurnBegins.add(pendingBegin);
        try {
          const turnCustody = await applyTrackedSessionTurnLifecycle({
            trackedSessions: params.trackedSessionsByKey.values(),
            sessionId: input.sessionId,
            event: input.event,
            ...(input.turnId ? { turnId: input.turnId } : {}),
            ...(pendingSourceCutover &&
            input.event === 'prompt_or_steer' &&
            input.activeTurnId !== undefined
              ? {
                  activeTurnIdWitness: input.activeTurnId,
                }
              : {}),
          });
          const acceptsDownstreamLifecycle =
            turnCustody.status === 'recorded' ||
            turnCustody.status === 'ignored_missing_exact_turn';
          if (!acceptsDownstreamLifecycle || controlRuntimeResourcesDisposed) {
            return connectedServiceTurnLifecycleContinue(turnCustody);
          }
          const runtimeTargetAtAcceptance =
            connectedServiceRuntimeRegistry.getBySessionId(input.sessionId) ??
            null;
          if (input.event === 'task_started' && input.turnId) {
            const refusal = readModelSourceRefusal(input.sessionId);
            // Any other turn than the message's own or its repeat is a new message: every account may be tried for it.
            if (refusal && refusal.turnId !== null && refusal.turnId !== input.turnId) {
              Object.assign(refusal, { triedProfileIds: new Set<string>(), resetsAtMs: null, usedUp: false });
            }
            if (refusal) refusal.turnId = input.turnId;
          }
          // Legacy transcript observations still feed downstream recovery, but
          // only accepted exact turn custody may change foreground activity.
          if (turnCustody.status === 'recorded') {
            connectedServiceTurnDeferralQueue.recordTurnLifecycleEvent({
              sessionId: input.sessionId,
              event: input.event,
            });
          }
          // Exact marker custody is the control response boundary. Provider proof settles
          // downstream so it cannot strand the runner's lifecycle acknowledgement.
          void Promise.resolve()
            .then(async () => {
              if (
                controlRuntimeResourcesDisposed ||
                (runtimeTargetAtAcceptance !== null &&
                  !isCurrentRuntimeGenerationTarget(runtimeTargetAtAcceptance))
              ) {
                return;
              }
              if (
                isProviderActivityTurnLifecycleEvent(
                  input.event,
                  input.terminalStatus,
                )
              ) {
                if (turnCustody.status === 'recorded') {
                  await temporaryThrottleScheduler.recordTurnLifecycle({
                    sessionId: input.sessionId,
                    event: input.event,
                    terminalStatus: input.terminalStatus,
                    observedAtMs: lifecycleObservedAtMs,
                  });
                }
                const providerOutcome = runtimeTargetAtAcceptance
                  ? await verifyProviderActivityOutcome({
                      target: runtimeTargetAtAcceptance,
                      reportedSelectionsEnvRaw:
                        input.connectedServiceSelectionsEnvRaw,
                      event:
                        input.event === 'task_started'
                          ? 'task_started'
                          : 'assistant_message_end',
                      providerAnswered: input.providerAnswered,
                    }).catch(() => ({
                      status: 'unavailable' as const,
                      reason: 'provider_outcome_verification_failed',
                    }))
                  : { status: 'unsupported' as const };
                if (
                  controlRuntimeResourcesDisposed ||
                  (runtimeTargetAtAcceptance !== null &&
                    !isCurrentRuntimeGenerationTarget(runtimeTargetAtAcceptance))
                ) {
                  return;
                }
                // A finished turn answers for the account the pool had moved to.
                const answeredTurn = input.event === 'assistant_message_end' && input.terminalStatus !== 'failed' && turnCustody.status === 'recorded'
                  ? findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), input.sessionId) : null;
                const continuedOn = input.providerAnswered && answeredTurn ? modelSourceRefusals.get(answeredTurn)?.continuedOn : null;
                // A turn without the provider's answer, such as a local command, leaves the recovery waiting for one.
                if (answeredTurn && (input.providerAnswered || !modelSourceRefusals.get(answeredTurn)?.continuedOn)) modelSourceRefusals.delete(answeredTurn);
                await recordConnectedServiceContinuationProviderActivity({
                  sessionId: input.sessionId,
                  observedAtMs: lifecycleObservedAtMs,
                  ...(input.providerAnswered ? { providerAnswered: true } : {}),
                  ...(continuedOn ? { providerOutcomeTargets: [
                      ...(providerOutcome.status === 'verified' ? providerOutcome.targets : []), continuedOn] }
                    : providerOutcome.status === 'unsupported'
                    ? {}
                    : {
                        providerOutcomeTargets:
                          providerOutcome.status === 'verified'
                            ? providerOutcome.targets
                            : [],
                      }),
                });
              }
            })
            .catch((error) => {
              logger.debug(
                '[DAEMON RUN] Connected-service turn lifecycle downstream settlement failed after custody (non-fatal)',
                {
                  sessionId: input.sessionId,
                  event: input.event,
                  error: serializeAxiosErrorForLog(error),
                },
              );
            });
          if (
            pendingSourceCutover &&
            turnCustody.status === 'recorded' &&
            (input.event === 'assistant_message_end' ||
              input.event === 'turn_cancelled')
          ) {
            await requestPendingRequestAuthSourceCutoverAtBoundary(
              pendingSourceCutover,
            );
          }
          return connectedServiceTurnLifecycleContinue(turnCustody);
        } finally {
          pendingTurnBegins.delete(pendingBegin);
        }
      },
      handleConnectedServiceQuotaRecoveryCreditConsume: consumeInstalledRecoveryCredit,
      handleProviderAccountUsageSnapshot: async (input) => {
        const snapshot = normalizeAcquiredProviderAccountUsageSnapshot(input.snapshot, {
          kind: 'acquired', acquiredAtMs: Date.now(),
        });
        const accountContext = await resolveSessionAccountContext(
          input.sessionId,
        );
        let releaseAfterReceipt = true;
        try {
          await assertSessionAccountCurrent(input.sessionId, accountContext);
          return await withSessionAccountHome(accountContext, async () => {
            let claimedSource: typeof input.source | null = input.source;
            if (
              input.sourceProviderAccountId === undefined &&
              claimedSource?.bindingKind === 'group_member' &&
              snapshot.accountSubject.kind === 'providerSubject'
            ) {
              const groupSource = claimedSource;
              claimedSource = await resolveProviderAccountUsageSourceProfile({
                source: groupSource,
                providerAccountId: snapshot.accountSubject.id,
                providerOrganizationId: snapshot.recordKey.quotaScope === 'organization'
                  ? snapshot.recordKey.quotaScopeId ?? null : null,
                getCurrentGroup: async () => {
                  await assertSessionAccountCurrent(
                    input.sessionId,
                    accountContext,
                  );
                  const group = await readQualifiedConnectedServiceAuthGroup({
                    serviceId: groupSource.serviceId,
                    groupId: groupSource.groupId,
                    sessionId: input.sessionId,
                  });
                  return group
                    ? {
                        generation: group.generation,
                        members: group.members.filter(isOwnedQualifiedConnectedAccountGroupMemberV4).map((member) => ({
                          profileId: member.connectedAccountId,
                        })),
                      }
                    : null;
                },
                resolveProviderAccountIdentity: async (profileId) => {
                  const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(groupSource.serviceId);
                  if (!service) return null;
                  const material = await readQualifiedConnectedAccountCredentialMaterial({
                    credentials: accountContext?.bootstrap.credentials ?? params.credentials,
                    account: { service, accountId: profileId },
                    requestPurpose: 'connected-accounts:auth-group',
                    getAccountEncryptionMode: (signal) => resolveConnectedServiceAccountMode(accountContext?.api ?? params.api, { signal }),
                  });
                  return material ? readQualifiedConnectedAccountCredentialIdentity(material) : null;
                },
              });
            }
            const capturedClaimedSource = claimedSource;
            const sourceUsageIdentity = capturedClaimedSource
              ? await resolveConnectedAccountUsageIdentity(capturedClaimedSource.serviceId) : null;
            const runtimeSourceIdentityRequested = Boolean(capturedClaimedSource
              && input.deriveCredentialFingerprintFromSource === true && input.credentialFingerprint === undefined
              && snapshot.source === 'runtimeSignal' && snapshot.accountSubject.kind === 'provisionalLocalSubject');
            const usageRuntimeBindings = connectedServiceRuntimeRegistry.getBySessionId(input.sessionId)?.activeBindings ?? [];
            let runtimeSourcePersistenceTarget: QualifiedProviderAccountUsagePersistenceTarget | null = null;
            const shouldResolveSourceCredential =
              capturedClaimedSource && !runtimeSourceIdentityRequested &&
              (input.deriveCredentialFingerprintFromSource === true ||
                input.credentialFingerprint !== undefined);
            const sourceForCredential = shouldResolveSourceCredential
              ? capturedClaimedSource
              : null;
            const sourceCredentialLegacyServiceId = sourceForCredential
              ? resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
                  sourceForCredential.serviceId,
                )
              : null;
            const sourceCredentialResolution =
              sourceForCredential && sourceCredentialLegacyServiceId
                ? await resolveConnectedServiceCredentialResolutions({
                    credentials:
                      accountContext?.bootstrap.credentials ?? params.credentials,
                    api: accountContext?.api ?? params.api,
                    bindings: [
                      {
                        serviceId: sourceCredentialLegacyServiceId,
                        profileId: sourceForCredential.profileId,
                      },
                    ],
                  }).then(
                    (byServiceId) =>
                      byServiceId.get(sourceCredentialLegacyServiceId) ?? null,
                  )
                : null;
            const sourceCredentialRecord =
              sourceCredentialResolution?.revisionSemantics === 'revisioned'
                ? sourceCredentialResolution.record
                : null;
            const credentialFingerprint = runtimeSourceIdentityRequested ? undefined :
              capturedClaimedSource &&
              input.deriveCredentialFingerprintFromSource === true &&
              input.credentialFingerprint === undefined
                ? sourceCredentialRecord?.kind === 'oauth'
                  ? computeConnectedServiceAccessTokenFingerprint(
                      sourceCredentialRecord.oauth.accessToken,
                    )
                  : null
                : input.credentialFingerprint;
            const result = await recordProviderAccountUsageSnapshotForSession({
              getChildren: () => Array.from(params.trackedSessionsByKey.values()),
              store:
                accountContext?.providerAccountUsageStore ??
                providerAccountUsageStore,
              persistence: accountContext
                ? accountContext.providerAccountUsagePersistence
                : providerAccountUsagePersistence,
              ...(capturedClaimedSource
                ? { observation: { sources: [capturedClaimedSource] as const } }
                : {}),
              credentialFingerprint,
              sourceProviderAccountId: input.sourceProviderAccountId,
              requiresProviderOrganizationId: sourceUsageIdentity?.requiredContext === 'organization',
              verifyCredentialFingerprint: async (candidate) => {
                const serviceId = ConnectedAccountServiceKeySchema.safeParse(
                  readBuiltInLegacyConnectedAccountServiceKeyIngress(
                    candidate.serviceId,
                  ),
                );
                const claimedServiceId =
                  readBuiltInLegacyConnectedAccountServiceKeyIngress(
                    capturedClaimedSource?.serviceId,
                  );
                if (!serviceId.success) return false;
                if (
                  claimedServiceId !== serviceId.data ||
                  capturedClaimedSource?.profileId !== candidate.profileId ||
                  sourceCredentialResolution?.revisionSemantics !== 'revisioned'
                ) {
                  return false;
                }
                const record = sourceCredentialResolution.record;
                return matchesCurrentQuotaObservationCredential({
                  ...candidate,
                  credential: record?.kind === 'oauth' ? {
                    providerAccountId: record.oauth.providerAccountId,
                    providerOrganizationId: sourceCredentialResolution.providerOrganizationId ?? null,
                    credentialFingerprint: computeConnectedServiceAccessTokenFingerprint(record.oauth.accessToken),
                  } : null,
                });
              },
              resolveAuthoritativeSource: async (source) => resolveProviderAccountUsageAuthoritativeSource({ source, activeBindings: usageRuntimeBindings }),
              ...(runtimeSourceIdentityRequested ? { resolveRuntimeSourceIdentity: async (source: ConnectedServiceUsageSourceV1) => {
                const binding = usageRuntimeBindings.find(candidate => candidate.serviceId === source.serviceId);
                const service = resolveQualifiedConnectedAccountServiceForIngressServiceId(source.serviceId);
                if (!service || !binding?.credentialRevision) return null;
                const material = await readQualifiedConnectedAccountCredentialMaterial({
                  credentials: accountContext?.bootstrap.credentials ?? params.credentials,
                  account: { service, accountId: source.profileId }, requestPurpose: 'connected-accounts:usage-persistence',
                  getAccountEncryptionMode: (signal) => resolveConnectedServiceAccountMode(accountContext?.api ?? params.api, { signal }),
                });
                // Native samples have no identity proof: use only the credential already materialized for this runtime.
                if (!material || material.snapshot.credentialRevision !== binding.credentialRevision) return null;
                const identity = buildProviderAccountUsageIdentityFromQualifiedAccount({
                  ref: material.snapshot.ref, providerIdentity: material.snapshot.metadata.providerIdentity,
                  providerOrganizationId: material.snapshot.metadata.providerIdentity?.organizationId,
                  usageIdentity: sourceUsageIdentity ?? undefined,
                });
                runtimeSourcePersistenceTarget = buildProviderAccountUsagePersistenceTargetFromQualifiedCredential({ source, snapshot: material.snapshot });
                return identity;
              } } : {}),
              resolvePersistenceTargets: async (targetInput) => runtimeSourcePersistenceTarget
                ? [runtimeSourcePersistenceTarget] : await resolveQualifiedProviderAccountUsagePersistenceTargets(targetInput),
              publishRecordId: publishConfirmedProviderAccountUsageRecord(accountContext),
              sessionId: input.sessionId,
              snapshot,
            });
            const qualifiedUsageSource = 'qualifiedSource' in result ? result.qualifiedSource ?? null : null;
            const verifiedLocalSource = 'verifiedLocalSource' in result ? result.verifiedLocalSource ?? null : null;
            const verifiedSourceProviderAccountId = 'sourceProviderAccountId' in result ? result.sourceProviderAccountId ?? null : null;
            // Transport custody ends at the canonical recorder and persistence scheduler.
            // Policy fanout and recovery proof are downstream settlement and cannot delay receipt.
            void Promise.resolve()
              .then(async () => {
                await assertSessionAccountCurrent(
                  input.sessionId,
                  accountContext,
                );
                let sourceIsExactlyCurrent = runtimeSourcePersistenceTarget !== null;
                let quotaProof: Readonly<{
                  sessionId: string;
                  proofKind: 'quota_probe_fresh';
                  serviceId: ConnectedAccountServiceKey;
                  profileId: string;
                  groupId: string | null;
                  groupGeneration: number | null;
                  credentialRevision: ConnectedServiceCredentialRevisionV1 | null;
                  observedAtMs: number;
                }> | null = null;
                if (
                  isProviderAccountUsageStoreMutationAccepted(result) &&
                  (verifiedLocalSource || qualifiedUsageSource) &&
                  credentialFingerprint
                ) {
                  const source = verifiedLocalSource ?? qualifiedUsageSource!;
                  const observedProviderAccountId = verifiedSourceProviderAccountId
                    ?? (snapshot.accountSubject.kind === 'providerSubject' ? snapshot.accountSubject.id : null);
                  const serviceId = ConnectedAccountServiceKeySchema.safeParse(
                    readBuiltInLegacyConnectedAccountServiceKeyIngress(
                      source.serviceId,
                    ),
                  );
                  const legacyServiceId = serviceId.success
                    ? resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
                        serviceId.data,
                      )
                    : null;
                  const claimedServiceId =
                    readBuiltInLegacyConnectedAccountServiceKeyIngress(
                      capturedClaimedSource?.serviceId,
                    );
                  const coordinator = accountContext
                    ? accountContext.connectedServiceQuotasCoordinator
                    : params.getConnectedServiceQuotasCoordinator();
                  const projection = legacyServiceId
                    ? projectProviderAccountUsageSnapshotToConnectedServiceQuotaSnapshotV1(
                        {
                          snapshot,
                          source,
                        },
                      )
                    : null;
                  const projected = projection && verifiedSourceProviderAccountId
                    ? { ...projection, activeAccountId: verifiedSourceProviderAccountId }
                    : projection;
                  const credentialResolution =
                    serviceId.success &&
                    claimedServiceId === serviceId.data &&
                    capturedClaimedSource?.profileId === source.profileId
                      ? sourceCredentialResolution
                      : null;
                  const credential = credentialResolution?.record ?? null;
                  sourceIsExactlyCurrent = credentialResolution?.revisionSemantics === 'revisioned'
                    && matchesCurrentQuotaObservationCredential({
                      providerAccountId: observedProviderAccountId ?? '',
                      providerOrganizationId: snapshot.recordKey.quotaScope === 'organization'
                        ? snapshot.recordKey.quotaScopeId ?? null : null,
                      credentialFingerprint,
                      credential: credential?.kind === 'oauth' ? {
                        providerAccountId: credential.oauth.providerAccountId,
                        providerOrganizationId: credentialResolution.providerOrganizationId ?? null,
                        credentialFingerprint: computeConnectedServiceAccessTokenFingerprint(credential.oauth.accessToken),
                      } : null,
                    });
                  if (
                    serviceId.success &&
                    legacyServiceId &&
                    coordinator &&
                    projected &&
                    credentialResolution &&
                    credential?.kind === 'oauth' &&
                    sourceIsExactlyCurrent
                  ) {
                    const groupId =
                      source.bindingKind === 'group_member'
                        ? (source.groupId ?? null)
                        : null;
                    const groupGeneration =
                      source.bindingKind === 'group_member'
                        ? (source.groupGeneration ?? null)
                        : null;
                    if (verifiedLocalSource) {
                      coordinator.recordRuntimeProfileSnapshot({
                        serviceId: serviceId.data,
                        profileId: source.profileId,
                        snapshot: { ...projected, serviceId: legacyServiceId },
                        verifiedCredentialFingerprint: credentialFingerprint,
                      });
                    }
                    const proof = coordinator.resolveQuotaProbeFreshProof({
                      serviceId: legacyServiceId,
                      profileId: source.profileId,
                      expectedAppliedIdentity: {
                        serviceId: legacyServiceId,
                        profileId: source.profileId,
                        groupId,
                        groupGeneration,
                        providerAccountId: credential.oauth.providerAccountId,
                        materialFingerprint:
                          computeConnectedServiceAccessTokenFingerprint(
                            credential.oauth.accessToken,
                          ),
                      },
                      snapshotAppliedIdentity: {
                        serviceId: legacyServiceId,
                        profileId: source.profileId,
                        groupId,
                        groupGeneration,
                        providerAccountId: observedProviderAccountId ?? '',
                        materialFingerprint: credentialFingerprint,
                      },
                      snapshot: projected,
                    });
                    if (proof.status === 'proof') {
                      quotaProof = {
                        sessionId: input.sessionId,
                        proofKind: proof.proofKind,
                        serviceId: serviceId.data,
                        profileId: source.profileId,
                        groupId,
                        groupGeneration,
                        credentialRevision:
                          credentialResolution.credentialRevision,
                        observedAtMs: snapshot.observedAtMs,
                      };
                    }
                  }
                }
                if (
                  sourceIsExactlyCurrent &&
                  isProviderAccountUsageStoreMutationAccepted(result) &&
                  'recordId' in result &&
                  qualifiedUsageSource &&
                  qualifiedUsageSource.bindingKind === 'group_member' &&
                  qualifiedUsageSource.groupId &&
                  qualifiedUsageSource.groupGeneration !== undefined
                ) {
                  const snapshot = (
                    accountContext?.providerAccountUsageStore ??
                    providerAccountUsageStore
                  ).resolveRecordId(result.recordId);
                  if (snapshot) {
                    await assertSessionAccountCurrent(
                      input.sessionId,
                      accountContext,
                    );
                    await (
                      accountContext
                        ? accountContext.connectedServiceQuotasCoordinator
                        : params.getConnectedServiceQuotasCoordinator()
                    )?.handleAccountUsageChanged?.({
                      sessionId: input.sessionId,
                      serviceId: qualifiedUsageSource.serviceId,
                      profileId: qualifiedUsageSource.profileId,
                      groupId: qualifiedUsageSource.groupId,
                      groupGeneration: qualifiedUsageSource.groupGeneration,
                      recordId: result.recordId,
                      snapshot,
                      source:
                        input.policyDisposition === 'evidence_only'
                          ? 'evidence_only'
                          : 'in_band',
                    });
                  }
                }
                if (quotaProof) {
                  await runtimeAuthRecoveryScheduler
                    .markProviderOutcomeProofByIdentity(quotaProof)
                    .catch(() => []);
                }
              })
              .finally(() => releaseSessionAccountContext(accountContext))
              .catch((error) => {
                logger.debug(
                  '[DAEMON RUN] Provider account-usage downstream settlement failed after custody (non-fatal)',
                  {
                    error: serializeAxiosErrorForLog(error),
                  },
                );
              });
            releaseAfterReceipt = false;
            return result;
          });
        } finally {
          if (releaseAfterReceipt) await releaseSessionAccountContext(accountContext);
        }
      },
      handleProviderAccountUsageAdoption: async (input) => {
        return await withSessionAccountContext(input.sessionId, async (accountContext) => {
          await assertSessionAccountCurrent(input.sessionId, accountContext);
          return await withSessionAccountHome(accountContext, () =>
            recordProviderAccountUsageAdoptionForSession({
              getChildren: () => Array.from(params.trackedSessionsByKey.values()),
              store:
                accountContext?.providerAccountUsageStore ??
                providerAccountUsageStore,
              persistence: accountContext
                ? accountContext.providerAccountUsagePersistence
                : providerAccountUsagePersistence,
              resolvePersistenceTargets:
                resolveQualifiedProviderAccountUsagePersistenceTargets,
              publishRecordId: publishConfirmedProviderAccountUsageRecord(accountContext),
              sessionId: input.sessionId,
              adoption: input.adoption,
            }),
          );
        });
      },
      controlToken,
      // Execution-run bridge endpoints accept only the scoped run-materialize capability token.
      verifyRunMaterializeToken: (provided) =>
        isValidConnectedServiceRunMaterializeToken(provided, controlToken),
      readAppliedSessionConnectedServices: async (input) => {
        const startedAt = performance.now();
        let phaseStartedAt = startedAt;
        let phase = 'tracked_runner';
        const recordPhase = (completedPhase: string): void => {
          const now = performance.now();
          logger.info('[DAEMON RUN] Applied parent selection phase', {
            phase: completedPhase, runnerPid: input.runnerPid, initialEmpty: input.initialEmpty === true,
            durationMs: Math.round(now - phaseStartedAt), elapsedMs: Math.round(now - startedAt),
          });
          phaseStartedAt = now;
        };
        recordPhase('entered');
        const resolveTracked = () => trackedSessionsForProcess(params.trackedSessionsByKey, input.runnerPid)
          .find(candidate => candidate.happySessionId === input.sessionId)
          ?? findTrackedSessionByRunnerPid(params.trackedSessionsByKey, input.runnerPid);
        const tracked = resolveTracked();
        if (!tracked || tracked.happySessionId !== input.sessionId
          || resolveTrackedSessionRuntimeAgentId(tracked) !== input.agentId) return { status: 'unavailable' };
        try {
          phase = 'account_context';
          return await withSessionProcessContext(input.sessionId, async (accountContext) => {
            recordPhase(phase);
            phase = 'account_currentness_before_presence';
            await assertSessionProcessCurrent(input.sessionId, accountContext);
            recordPhase(phase);
            phase = 'runner_presence';
            if (!await isSessionRunnerActiveInDaemon({ sessionId: input.sessionId, trackedSessions: [tracked] })) {
              recordPhase(phase);
              return { status: 'unavailable' as const };
            }
            recordPhase(phase);
            phase = 'account_currentness_after_presence';
            await assertSessionProcessCurrent(input.sessionId, accountContext);
            recordPhase(phase);
            if (resolveTracked() !== tracked) return { status: 'unavailable' as const };
            return await withSessionAccountHome(accountContext, async () => {
              // The runner invokes this only once, after its accepted open proves
              // there are no applied CS accounts or selection environment. Later
              // reads never recreate a target invalidated by a partial hot apply.
              if (input.initialEmpty && !connectedServiceRuntimeRegistry.getSessionTarget(tracked.pid, input.sessionId, tracked.trackingKey)) {
                connectedServiceRuntimeRegistry.registerTarget({
                  pid: tracked.pid, sessionId: input.sessionId, agentId: input.agentId, spawnTrackingKey: tracked.trackingKey,
                  sessionDirectory: tracked.spawnOptions?.directory,
                  connectedServicesBindingsRaw: { v: 2, bindingsByServiceId: {} },
                  connectedServiceSelectionsEnv: {},
                  ...(tracked.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: tracked.requesterWorkAttributionV1 } : {}),
                });
              }
              // A daemon restart drops that registration. The saved start alone can be out of date: a live
              // account change is saved to the Home before it reaches the Agent, so both must name none.
              const readRegistered = () => connectedServiceRuntimeRegistry.getSessionTarget(tracked.pid, input.sessionId, tracked.trackingKey);
              // A guest whose Account stays closed here can't change accounts while the Session runs, so what they lent
              // at its start is the whole answer. A start without that list lent none.
              const lentOnly = keepsAccountContentClosed(tracked, params.externalActionAccountId);
              if (!readRegistered() && lentOnly && tracked.spawnOptions) {
                return connectedServiceRuntimeRegistry.projectAppliedBindings(
                  omitAccountsReplacedAtStart(tracked, tracked.spawnOptions.connectedServices ?? { v: 2, bindingsByServiceId: {} }));
              }
              if (!readRegistered() && !lentOnly
                && namesNoConnectedAccounts(omitAccountsReplacedAtStart(tracked, resolveTrackedConnectedServiceBindingsRaw(tracked)))) {
                const saved = await readPersistedConnectedServiceSwitchSessionMetadata(input.sessionId);
                if (resolveTracked() !== tracked) return { status: 'unavailable' as const };
                if (!readRegistered() && namesNoConnectedAccounts(omitAccountsReplacedAtStart(tracked, saved?.connectedServices))) {
                  return { status: 'applied' as const, connectedServices: { v: 2 as const, bindingsByServiceId: {} } };
                }
              }
              return connectedServiceRuntimeRegistry.readAppliedSessionBindings(input, tracked);
            });
          });
        } catch {
          logger.info('[DAEMON RUN] Applied parent selection unavailable', {
            phase, runnerPid: input.runnerPid, initialEmpty: input.initialEmpty === true,
            elapsedMs: Math.round(performance.now() - startedAt),
          });
          return { status: 'unavailable' };
        }
      },
      materializeConnectedServicesForExecutionRun:
        executionRunConnectedServicesBridge.materialize,
      readBroughtAgentsForExecutionRun: executionRunConnectedServicesBridge.readBroughtAgents,
      recoverConnectedServicesRejectedStartForExecutionRun:
        executionRunConnectedServicesBridge.recoverRejectedStart,
      recoverConnectedServiceRuntimeFailureForExecutionRun:
        executionRunConnectedServicesBridge.recoverRuntimeFailure,
      completeConnectedServiceRuntimeTurnForExecutionRun:
        executionRunConnectedServicesBridge.completeRuntimeTurn,
      refreshConnectedServiceRuntimeAuthForExecutionRun:
        executionRunConnectedServicesBridge.refreshRuntimeAuth,
      checkConnectedServicesGenerationForExecutionRun: async ({
        runId,
        runnerPid,
        registration,
      }) => {
        const lent = executionRunConnectedServicesBridge.readLentRunCurrent({ runId, runnerPid });
        if (lent !== null) return { ok: true as const, current: lent };
        let target =
          connectedServiceRuntimeRegistry.getRunTargetByRunKey(runId);
        if (!target && registration) {
          await reattestRunningExecutionRunConnectedServices({
            markers: listExecutionRunMarkersForRehydration,
            runId,
            runnerPid,
            registration,
            adopt: executionRunConnectedServicesBridge.adoptLiveMaterialization,
            proveRunnerLive: async (marker) => {
              if (marker.happySessionId === null) return false;
              const tracked = trackedSessionsForProcess(params.trackedSessionsByKey, marker.pid)
                .find(candidate => candidate.happySessionId === marker.happySessionId);
              if (!tracked)
                return false;
              return await isSessionRunnerActiveInDaemon({
                sessionId: marker.happySessionId,
                trackedSessions: [tracked],
              });
            },
          }).catch(() => false);
          const readopted = executionRunConnectedServicesBridge.readLentRunCurrent({ runId, runnerPid });
          if (readopted !== null) return { ok: true as const, current: readopted };
          target = connectedServiceRuntimeRegistry.getRunTargetByRunKey(runId);
        }
        if (
          !target ||
          target.pid !== runnerPid ||
          target.materializationKey !== runId
        ) {
          return { ok: true as const, current: false };
        }
        const admittedTarget = target;
        const sessionId = admittedTarget.sessionId;
        const owner = sessionId === null
          ? await captureExecutionRunConnectedServicesRunnerIdentity({ runnerPid, runId }) : null;
        if (owner && 'failureCause' in owner) return { ok: false as const, failureCause: owner.failureCause };
        if (sessionId === null && !owner?.isCurrent()) return { ok: true as const, current: false };
        let operationEntered = false;
        try {
          return await executionRunAccountAccess.withContext(sessionId, async (accountContext) => {
            operationEntered = true;
            let result: Awaited<ReturnType<typeof readExecutionRunConnectedServiceGenerationCurrent>>;
            try {
              await executionRunAccountAccess.assertCurrent(sessionId, accountContext);
              result = await withSessionAccountHome(accountContext, () =>
                readExecutionRunConnectedServiceGenerationCurrent({ runId, target: admittedTarget,
                  api: createSpawnBindingAccountApi({ token: accountContext?.bootstrap.credentials.token ?? params.credentials.token,
                    ...(accountContext ? { api: accountContext.qualifiedConnectedAccountApi } : {}) }) }));
              await executionRunAccountAccess.assertCurrent(sessionId, accountContext);
            } catch {
              return { ok: true as const, current: false };
            }
            const currentTarget =
              connectedServiceRuntimeRegistry.getRunTargetByRunKey(runId);
            if (
              currentTarget !== target ||
              currentTarget.pid !== runnerPid ||
              currentTarget.materializationKey !== runId
            ) {
              return { ok: true as const, current: false };
            }
            return result;
          }, undefined, undefined, owner?.requesterSessionBootstrap);
        } catch (error) {
          if (operationEntered) throw error;
          return { ok: true as const, current: false };
        }
      },
      releaseConnectedServicesForExecutionRun:
        executionRunConnectedServicesBridge.release,
    });
  foregroundAgentRuntimeHttpPort = controlPort;
  connectedAccountRequestAuthHttpPort = controlPort;
  params.onConnectedAccountRequestAuthHttpPortReady?.(controlPort);
  const reattachedAuthorityRefreshes = await Promise.allSettled(
    [...params.trackedSessionsByKey.values()]
      .filter(
        (tracked) =>
          tracked.reattachedFromDiskMarker === true &&
          Boolean(
            normalizeOptionalString(tracked.happySessionId) &&
            tracked.agentRuntimeDaemonServiceAuthorityFilePath,
          ),
      )
      .map(async (tracked) => {
        const sessionId = normalizeOptionalString(tracked.happySessionId);
        if (!sessionId) return;
        await refreshTrackedRunnerAgentAuthority(
          tracked,
          sessionId,
          controlPort,
        );
      }),
  );
  for (const outcome of reattachedAuthorityRefreshes) {
    if (outcome.status === 'rejected') {
      logger.debug(
        '[DAEMON RUN] Reattached Runner Agent authority refresh failed closed',
        outcome.reason,
      );
    }
  }
  await rehydrateLiveExecutionRunTargets({
    markers: listExecutionRunMarkersForRehydration,
    adopt: executionRunConnectedServicesBridge.adoptLiveMaterialization,
    cleanupTerminal:
      executionRunConnectedServicesBridge.cleanupTerminalMaterialization,
    clearTerminalCleanupReceipt:
      clearExecutionRunConnectedServicesCleanupReceipt,
    proveRunnerLive: async (marker) => {
      if (marker.happySessionId === null) return false;
      const tracked = trackedSessionsForProcess(params.trackedSessionsByKey, marker.pid)
        .find(candidate => candidate.happySessionId === marker.happySessionId);
      if (!tracked)
        return false;
      return await isSessionRunnerActiveInDaemon({
        sessionId: marker.happySessionId,
        trackedSessions: [tracked],
      });
    },
  }).catch((error) => {
    logger.debug(
      '[DAEMON RUN] Passive execution-run target re-registration failed (non-fatal)',
      error,
    );
  });
  const reattachedRuntimeTargets: Array<ReturnType<typeof connectedServiceRuntimeRegistry.listTargets>[number]> = [];
  const reconcileInitialRuntimeTargets = () => Promise.allSettled(
    reattachedRuntimeTargets.map(target => reconcileObservedSessionGenerations(
      target, shutdownCancellationDomains.daemonWorkSignal, { catchUp: true, reconcileDirectCredentialProjection: false },
    )),
  );
  let initialRuntimeTargetGenerationReconciliation = reconcileInitialRuntimeTargets();
  // startDaemon invokes this only after installing requester runtime custody.
  const initializeReattachedSessions = async (): Promise<void> => {
    const signal = shutdownCancellationDomains.daemonWorkSignal;
    if (signal.aborted) return;
    await registerTrackedConnectedServiceRuntimeTargets(signal);
    if (signal.aborted) return;
    await recoverReattachedAgentRequestAuth(signal);
    if (signal.aborted) return;
    reattachedRuntimeTargets.push(...connectedServiceRuntimeRegistry.listTargets()
      .filter(target => !connectedServiceRuntimeRegistry.isRunTarget(target)));
    initialRuntimeTargetGenerationReconciliation = reconcileInitialRuntimeTargets();
    void initialRuntimeTargetGenerationReconciliation.then((outcomes) => {
      for (const outcome of outcomes) {
        if (outcome.status === 'rejected') {
          logger.debug(
            '[DAEMON RUN] Failed to reconcile connected-service provider adoption after daemon replacement',
            {
              error: serializeAxiosErrorForLog(outcome.reason),
            },
          );
        }
      }
    });
  };
  let reattachedCredentialProjectionReconciliation: Promise<void> | null = null;
  const reconcileReattachedConnectedServiceCredentialProjection =
    (): Promise<void> => {
      if (reattachedCredentialProjectionReconciliation) {
        return reattachedCredentialProjectionReconciliation;
      }
      reattachedCredentialProjectionReconciliation = (async () => {
        const initialReconciliationOutcomes =
          await initialRuntimeTargetGenerationReconciliation;
        const currentTargets = reattachedRuntimeTargets.flatMap((target) => {
          const current = resolveCurrentRuntimeGenerationTarget(target);
          return current && ownedConnectedServiceRuntimeRegistry.isSessionTarget(current) ? [current] : [];
        });
        if (currentTargets.length === 0) return;
        const projectionSnapshot =
          await fetchConnectedServiceProjectionSnapshot();
        await reconcileDirectCredentialProjectionForTargets(
          projectionSnapshot,
          currentTargets,
          'passive_projection',
        );
        if (latestConnectedServiceProjectionSnapshot !== projectionSnapshot)
          return;
        for (const [index, target] of reattachedRuntimeTargets.entries()) {
          if (initialReconciliationOutcomes[index]?.status !== 'fulfilled') {
            continue;
          }
          if (
            resolveCurrentRuntimeGenerationTarget(target)
          ) {
            stampRuntimeTargetReconciledProjection(target, projectionSnapshot);
          }
        }
      })();
      return reattachedCredentialProjectionReconciliation;
    };
  const stopControlServerWithConnectedServiceDeferralCleanup =
    async (): Promise<void> => {
      await runControlRuntimeShutdownPhases([
        ['control_server_stop', stopControlServer],
      ]);
    };

  const reconcileConnectedServicesProjection = async (
    notification: ConnectedServicesProjectionNotification,
  ): Promise<void> => {
    notification.signal.throwIfAborted();
    const projectionSnapshot = parseConnectedServiceProjectionSnapshot({
      connectedServicesV2: notification.connectedServicesV2,
      connectedServiceCredentialRevisionsV1:
        notification.connectedServiceCredentialRevisionsV1,
    });
    notification.signal.throwIfAborted();
    await publishObservedConnectedServiceProjectionThenApply({
      projection: projectionSnapshot,
      publishObserved: replaceConnectedServiceProjectionSnapshot,
      applyToRuntime: async () => {
        const catchUp = notification.source === 'reconnect' || notification.source === 'startup' || notification.source === 'cursor-gone';
        if (catchUp && !notification.quotaRefreshOnly) {
          await registerTrackedConnectedServiceRuntimeTargets(notification.signal, projectionSnapshot);
          notification.signal.throwIfAborted();
        }
        const changedServiceIds = notification.connectedServiceRefs === undefined
          ? null
          : new Set(notification.connectedServiceRefs.map(buildQualifiedPluginContributionKey));
        const affectedTargets = ownedConnectedServiceRuntimeRegistry.listTargets().filter((target) => (
          changedServiceIds === null
          || parseConnectedServiceBindingSelections(target.connectedServicesBindingsRaw)
            .some((selection) => changedServiceIds.has(selection.serviceId))
          || target.activeBindings.some((binding) => changedServiceIds.has(binding.serviceId))
        ));
        await Promise.all(
          affectedTargets.map(async (target) => {
            const live = notification.executionAuthority === 'runtime_recovery';
            if (!notification.quotaRefreshOnly && (live || catchUp)) {
              await reconcileObservedSessionGenerations(target, notification.signal, {
                changedServiceIds, live, catchUp,
              });
              return;
            }
            await scheduleRuntimeTargetGenerationReconciliation(target);
          }),
        );
        notification.signal.throwIfAborted();
        await reconcileDirectCredentialProjectionForTargets(
          projectionSnapshot,
          affectedTargets.filter((target) =>
            connectedServiceRuntimeRegistry.isRunTarget(target),
          ),
          notification.executionAuthority,
          notification.signal,
        );
        notification.signal.throwIfAborted();
      },
    });
  };
  processActionOwnerAdapters = createProcessActionOwnerAdapters({
    readServiceTargets: () => pluginRuntimeController.getState().activeRegistry?.projectManagedServices.readResourceTargets() ?? [],
    readBrowsers: () => devicesBrowserResources()?.readResourceTargets?.() ?? [],
    startService: localServicesRuntime.launcherRoutes.startTarget,
    getBrowserAdapter: () => devicesBrowserResources()?.adapter ?? null,
    refreshInventory: localServicesRuntime.refreshInventoryNow,
    terminateDetectedService: localServicesRuntime.terminateDetectedService,
  });
  const executeGuardLeftBehindAction = createGuardLeftBehindActionExecutor({
    readContext: async signal => {
      const currentApi = params.getApiMachineForSessions();
      if (isRuntimePublicationQuiescing() || !currentApi || !externalActionInstallationIdentity || !externalActionAccountId) return null;
      const readSignal = signal ?? new AbortController().signal;
      const runtime = await currentApi.resolveInstalledAccountObservationRuntime(readSignal);
      const origin = await params.resolveCurrentMachineExecutionOriginContext?.(readSignal);
      if (!runtime || runtime.serverId !== params.serverId || runtime.machineId !== params.machineId
        || runtime.accountId !== externalActionAccountId || !sameStoredCredentials(runtime.credentials, params.credentials)
        || !origin || origin.machineId !== params.machineId) return null;
      const verifyCurrent = async () => {
        const installation = readInstallationIdentityIfExistsSync();
        const freshOrigin = await params.resolveCurrentMachineExecutionOriginContext?.(readSignal);
        return !isRuntimePublicationQuiescing() && !readSignal.aborted && params.getApiMachineForSessions() === currentApi
          && Boolean(await runtime.isCurrent?.())
          && installation?.installationId === externalActionInstallationIdentity.installationId
          && Buffer.from(installation.privateKey).equals(Buffer.from(externalActionInstallationIdentity.privateKey))
          && freshOrigin?.machineId === params.machineId && freshOrigin.serverIdentityId === origin.serverIdentityId;
      };
      if (!await verifyCurrent()) return null;
      return { authority: 'account_automation', surface: 'rpc', actionCaller: { kind: 'host' },
        serverId: params.serverId, serverIdentityId: origin.serverIdentityId, runtimeAccountId: runtime.accountId,
        actionRequestId: randomUUID(), defaultSessionMachineId: params.machineId,
        externalActionTarget: { kind: 'machine', machineId: params.machineId },
        machineAdmission: { actorAccountId: runtime.accountId, custodianAccountId: externalActionAccountId,
          machineId: params.machineId, installationId: externalActionInstallationIdentity.installationId,
          role: 'manage', encryptionMode: currentApi.getMachineEncryptionMode() },
        verifyMachineAdmissionCurrent: verifyCurrent, ...(signal ? { signal } : {}) };
    },
    getExecutor: context => {
      const operationId = context.operationAcceptance?.actionId === 'machines.processes.leftBehind.cleanUp'
        ? context.operationAcceptance.operationId : null;
      return createExternalActionExecutor(params.credentials, undefined, undefined, undefined, undefined,
        operationId && context.signal && context.operationOwnerUpdate
          ? { hostActionApprovalLifetime: { operationId, signal: context.signal } } : undefined);
    },
    observeExecution: async request => {
      const currentApi = params.getApiMachineForSessions();
      if (!currentApi) return { ok: false, errorCode: 'scope-retired', error: 'scope-retired' };
      return await currentApi.observeActionExecution(request);
    },
  });
  const readPublishedTerminalHostAttachment = observePublishedTerminalHostAttachments({
    happyHomeDir: configuration.happyHomeDir, signal: shutdownCancellationDomains.daemonWorkSignal,
    onUnavailable: error => logger.debug('[TERM] Terminal attachment membership observation unavailable', error),
  });
  const runnerMove: Parameters<typeof endRunnersWithoutTheirSignIn>[0] = {
    isShuttingDown: isRuntimePublicationQuiescing,
    restart: () => ({
      currentIdentity: resolveCurrentSessionRunnerLaunchIdentity(),
      resolveCurrentIdentity: resolveCurrentSessionRunnerLaunchIdentity,
      trackedSessions: Array.from(params.trackedSessionsByKey.values()),
      requestRestart: requestSessionRunnerVersionRuntimeRefresh,
      readNativeRuntimeActivity: readSessionRunnerNativeRuntimeActivity,
      resolveActivityDisabledReason: resolveSessionRunnerActivity,
      resolveAgentRuntimeCurrentness: resolveTrackedRunnerRuntimeCurrentness,
      refreshTrackedSessionRuntimeSnapshot: refreshTrackedSessionRuntimeSnapshotForPlannedRestart,
    }),
    liveWork: sessionLiveWorkProducer,
    logDebug: (message, payload) => logger.debug(message, payload),
    logWarn: (message, payload) => logger.warn(message, payload),
  };
  return {
    executeGuardLeftBehindAction,
    readRequesterNativeOfferedModel,
    multiProviderPoolLaunch,
    withSessionConfigOptionEnvironment,
    readSessionConnectedServiceAuthOptions,
    withSessionAccountContext,
    async materializeSessionProcessEnvironment(input: SessionConnectedAccountProcessEnvironmentInput) {
      const context = await resolveSessionAccountContext(input.sessionId);
      try {
        const accountId = context?.bootstrap.attribution.accountId ?? readPreviewAccountIdFromToken(params.credentials.token);
        if (accountId !== input.requesterAccountId) throw new PluginError({ code: 'credential_unavailable',
          message: 'Requester Session credential bindings are unavailable', retryable: false });
        await assertSessionAccountCurrent(input.sessionId, context);
        const runtime = context ? { owner: context.connectedAccountsOwner,
          readSessionPurposeBindingSnapshot: context.readSessionPurposeBindingSnapshot } : params.sessionConnectedAccountProcessRuntime;
        const registry = pluginRuntimeController.getState().activeRegistry;
        const declarations = registry ? resolveSystemToolLaunchPurposeDeclarations(registry.contributes) : [];
        return await materializeSessionConnectedAccountProcessEnvironment({ ...input, runtime, declarations,
          readSessionBindings: async () => {
            const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), input.sessionId);
            let raw: unknown;
            if (tracked?.spawnOptions || tracked?.happySessionMetadataFromLocalWebhook) {
              raw = resolveTrackedConnectedServiceBindingsRaw(tracked);
            } else {
              const credentials = context?.bootstrap.credentials ?? params.credentials;
              const persisted = await withSessionAccountHome(context, () => resolvePersistedConnectedServiceSwitchSessionState({
                token: credentials.token, credentials, sessionId: input.sessionId }));
              if (!persisted.metadata) return null;
              raw = persisted.metadata.connectedServices;
            }
            const parsed = ConnectedServiceBindingsV2IngressSchema.safeParse(raw ?? { v: 2, bindingsByServiceId: {} });
            return parsed.success ? parsed.data : null;
          } });
      } finally { await releaseSessionAccountContext(context); }
    },
    resolveExecutionRunLiveBrokerAuthority,
    sessionLiveWorkProducer,
    sessionLaunchActivity: spawnRequestCoalescer,
    dispatchSessionFollowOccurrence,
    processActionOwnerAdapters,
    readManagedServiceCurrentLogPaths: () => managedServiceDurabilityOwner!.getCurrentLogPaths(),
    retireEndedRunnerOwnedState: reason => retireEndedRunnerOwnedState(reason),
    retireSessionRunnerOwnedManagedServices,
    requestManagedServiceRecovery: () => managedServiceDurabilityOwner?.requestRecovery(),
    guardSources: {
      readIdleSessionHost: sessionHostPlacement.readIdleHost,
      readBrowsers: () => devicesBrowserResources()?.readResourceTargets?.() ?? [],
      readServices: (signal?: AbortSignal) => localServicesRuntime.refreshInventoryNow({ stage: 'native', signal }),
      readServiceTargets: () => pluginRuntimeController.getState().activeRegistry?.projectManagedServices.readResourceTargets() ?? [],
    },
    processOwnershipRuntime,
    processLeftBehindPass,
    ownerRemainder,
    processActionLifecycle: createSessionProcessActionLifecycle({
      trackedSessionsByKey: params.trackedSessionsByKey,
      markStopRequested: sessionRunnerRespawnManager.markStopRequested,
      registerPhysicalStopEffect: disconnectedTerminalHostResumeLifecycle.registerPhysicalStopEffect,
      endWaitingStart: reportGivenUpStart,
      prepareStopIntent: async (sessionId, execution, stopIntent) => {
        const actionContext = execution.actionContext;
        const requesterAction = readRequesterAccountActionContext(actionContext?.externalActionExecutionAuthorization);
        if (actionContext?.externalActionExecutionAuthorization && !requesterAction) {
          throw new Error('Process Stop requester custody unavailable');
        }
        // A Machine Action admits the native effect, while a Session hold requires Session mutation authority.
        const lifecycleControl = stopIntent === 'lifecycle_control' || requesterAction !== null;
        await withSessionProcessContext(sessionId, async (requester) => {
          const credentials = requesterAction?.credentials ?? requester?.bootstrap.credentials ?? params.credentials;
          const serverHttpBaseUrl = requesterAction?.serverHttpBaseUrl ?? requester?.bootstrap.serverHttpBaseUrl ?? params.serverBaseUrl;
          const verifyCurrent = async () => {
            if (execution.signal?.aborted || requesterAction && !await requesterAction.isCurrent()) return false;
            await assertSessionProcessCurrent(sessionId, requester);
            return true;
          };
          await runWithServerHttpBaseUrl(serverHttpBaseUrl, async () => {
            if (!await verifyCurrent()) throw new Error('Process Stop requester retired');
            const installation = requesterAction ? undefined : readInstallationIdentityIfExistsSync();
            const resolveAuthorizationHeaders = (request: Parameters<NonNullable<Parameters<typeof updateSessionMetadataWithRetry>[0]['resolveAuthorizationHeaders']>>[0]) => {
              const result = resolveExternalActionServerRequestHeaders({ context: actionContext,
                effectActionId: actionContext?.externalActionExecutionAuthorization?.binding.actionId ?? 'machines.processes.kill',
                ...request, daemonToken: credentials.token,
                serverIdentityId: requesterAction?.authorization.binding.serverIdentityId ?? params.serverId,
                ...(installation ? { privateKey: installation.privateKey, installationId: installation.installationId } : {}),
              });
              if (!result.ok) throw new Error('Process Stop metadata authorization unavailable');
              return result.headers;
            };
            // The process root selects an exact Session inside a Machine Action. Read that Session
            // with the admitted requester's Account custody when no Stop metadata will be written.
            const rawSession = await fetchSessionByIdCompat({ reason: 'session-control', token: credentials.token, sessionId,
              ...(requesterAction ? {} : { resolveAuthorizationHeaders }), ...(execution.signal ? { signal: execution.signal } : {}),
            });
            if (!rawSession || rawSession.id !== sessionId) throw new Error('Exact process Stop Session unavailable');
            const intent = resolveSessionExplicitControlIntent({ rawSession, actionContext,
              ...(lifecycleControl ? { admittedSessionCaller: execution.rpcContext?.sessionActionOrigin?.caller } : {}),
            });
            if (intent === 'unauthorized' || intent === 'self_stop_forbidden') throw new Error('Process Stop caller is not the admitted Session manager');
            const accountEncryptionCurrentness = rawSession.metadataLayoutVersion === 1 || !lifecycleControl
              ? await fetchAccountEncryptionCurrentness({ credentials, token: credentials.token,
                  ...(requesterAction ? {} : { authorizationHeaders: resolveAuthorizationHeaders({ method: 'GET', path: '/v1/account/encryption/currentness' }) }),
                  ...(execution.signal ? { signal: execution.signal } : {}),
                })
              : undefined;
            const owner = resolveSessionOwningMachineId({ credentials, rawSession,
              ...(accountEncryptionCurrentness ? { accountEncryptionMode: accountEncryptionCurrentness.mode } : {}) });
            if (!owner.ok || owner.machineId !== params.machineId) throw new Error('Process Stop Session Machine changed');
            if (lifecycleControl) return;
            await recordSessionStopIntent({ credentials, sessionId, rawSession,
              actionContext, stopIntent, requestId: actionContext?.actionRequestId ?? undefined, resolveAuthorizationHeaders, accountEncryptionCurrentness,
              currentness: { verifyCurrent }, ...(execution.signal ? { signal: execution.signal } : {}),
            });
          });
        });
      },
      // Process Actions exercise host custody, not the custodian's Account
      // recovery/history mutations performed by the ordinary Stop API wrapper.
      stopSession: async (sessionId, options, physicalEffect) => {
        logger.infoFile('[DAEMON STOP] Received Stop', { event: 'session_stop_received', sessionId,
          ...sessionStopRequestDiagnostics(options) });
        return await disconnectedTerminalHostResumeLifecycle.runStop(sessionId,
          async () => ({ stopResult: await stopSessionCore(sessionId, options) }), physicalEffect);
      },
    }),
    managedMachinePolicyAdapter,
    ...(externalActionIngressOwner ? { externalActionIngressOwner } : {}),
    // Machine RPC (including inactive Goal resume) carries a newly admitted
    // caller intent, just like the local control server. Automatic recovery
    // keeps the Stop-fenced internal entry points above.
    spawnSession,
    // Retained input authorization identifies its original; it is not a fresh
    // person's Resume intent and cannot clear an explicit Stop.
    spawnSessionForInternalResume,
    stopSession,
    stopRequesterSessionForHandoff: async (sessionId, expectedSpawnNonce) => {
      const candidates = [...params.trackedSessionsByKey.values()].filter(tracked => tracked.happySessionId === sessionId);
      if (candidates.length === 0) return await isSessionAlreadyRunning(sessionId) ? 'failed' : 'already_inactive';
      if (candidates.length !== 1) return 'failed';
      const tracked = candidates[0]!;
      if (tracked.spawnOptions?.spawnNonce !== expectedSpawnNonce) return 'failed';
      const result = await stopSessionCore(sessionId, {
        expectedTrackedRunner: { tracked, sessionRunnerPid: tracked.sessionRunnerPid,
          processStartTimeMs: tracked.processStartTimeMs, processCommandHash: tracked.processCommandHash },
        beforeSignalExactTrackedRunner: () => {
          sessionRunnerRespawnManager.markStopRequested(sessionId,
            { reason: 'daemon_stop_session', requestedAtMs: Date.now() });
        },
      });
      return result.status === 'stopped' ? 'stopped' : 'failed';
    },
    isSessionAlreadyRunning,
    isSessionRespawnPending: (sessionId) => sessionRunnerRespawnManager.hasPendingRespawn(sessionId),
    isSessionAgentKept: (sessionId) => sparedHeldAgents.isKept(sessionId),
    hasPendingRunnerRestarts: () => versionRuntimeRefreshAttemptHandoff.hasPending()
      || params.connectedServicesRestartRequestedSessions.size > 0
      || sessionRunnerRespawnManager.hasPendingTerminalSettlements()
      || sessionRunnerRespawnManager.hasPendingIntendedRestarts(),
    restartStaleSessionRunnersAfterDaemonStart: () => restartStaleRunnersAfterDaemonStart({ ...runnerMove,
      accountKeyReceived: params.accountKeyReceived, readSettings }),
    endRunnersWithoutTheirSignIn: readFullAccess => endRunnersWithoutTheirSignIn(runnerMove, readFullAccess),
    sessionRunnerStatus: {
      get: resolveSessionRunnerStatus,
      getV2: resolveSessionRunnerStatusV2,
    },
    onChildExited,
    releaseExitedForegroundOwners: () => foregroundAgentRuntimeAdmission.releaseExitedForegroundOwners(),
    onTrackedSessionHealthy: async (tracked: TrackedSession): Promise<void> => {
      await superviseTrackedOptionalTerminalPresentation({
        tracked,
        readAttachment: readPublishedTerminalHostAttachment,
        happyHomeDir: configuration.happyHomeDir,
        isCurrent: () =>
          isCurrentTrackedSession(params.trackedSessionsByKey, tracked) &&
          !isRuntimePublicationQuiescing() &&
          typeof tracked.stopRequestedAtMs !== 'number' &&
          tracked.reportMarkerCustody?.retiring !== true,
        loadTerminalHostAdapters: async () =>
          (await params.loadTerminalHostAdapters?.()) ?? {},
        retireExactTerminalControlServiceability: async ({
          sessionId,
          attachmentInfo,
          terminalMode,
        }) =>
          await retireTerminalControlServiceabilityForCurrentAccount({
            sessionId,
            attachmentId: attachmentInfo.attachmentId,
            terminalMode,
          }),
      });
    },
    controlPort,
    controlToken,
    daemonWorkSignal: shutdownCancellationDomains.daemonWorkSignal,
    stopControlServer: stopControlServerWithConnectedServiceDeferralCleanup,
    initializeReattachedSessions,
    activateRuntimeAuthRecoveryAfterStatePublication: () => {
      if (isRuntimePublicationQuiescing()) return;
      runtimeAuthRecoveryScheduler.hydrate();
      temporaryThrottleScheduler.resumeUsageLimitWaits();
    },
    // K2: FSM-routed proactive quota pre-turn switch coordinator (consumed by the quotas
    // coordinator via startDaemonRuntimeBootstrap — replaces the old raw-signal coordinator).
    connectedServiceAuthGroupPreTurnSwitchCoordinator,
    connectedServicePredictiveSwitchGuard,
    consumeCommittedAuthGroupGeneration,
    cancelConnectedServiceRuntimeAuthRecovery: async ({
      sessionId,
      attemptId,
    }) =>
      await runtimeAuthRecoveryScheduler.cancelExact({ sessionId, attemptId }),
    checkRuntimeAuthUsageLimitRecovery: async (input) => {
      runtimeAuthRecoveryScheduler.wakePendingVisibleEventDrain(input.sessionId);
      return await checkRuntimeAuthUsageLimitRecovery({ scheduler: runtimeAuthRecoveryScheduler, ...input });
    },
    settleLostRuntimeAuthUsageLimitWait: settleLostSessionRuntimeAuthUsageLimitWait,
    // The same fact that starts this runner with only its Session key.
    ownsProtectedSessionUsageLimitRecovery: sessionId => {
      const tracked = findTrackedSessionByHappySessionId(params.trackedSessionsByKey.values(), sessionId);
      return Boolean(tracked?.hostedSession && tracked.reportMarkerCustody?.retiring !== true
        && tracked.requesterSessionRuntimeContext?.bootstrap.accountEncryptionMode === 'e2ee');
    },
    wakeRuntimeAuthRecoveryPresentation: sessionId => runtimeAuthRecoveryScheduler.wakePendingVisibleEventDrain(sessionId),
    retryTemporaryThrottleNow: async ({ sessionId }) =>
      await temporaryThrottleScheduler.wake({ sessionId, reason: 'manual' }),
    readTemporaryThrottleRecovery: (sessionId: string) =>
      temporaryThrottleScheduler.read(sessionId),
    cancelTemporaryThrottleRecovery: async (
      input: Parameters<
        ConnectedServiceTemporaryThrottleRetryScheduler['cancelWaiting']
      >[0],
    ) => await temporaryThrottleScheduler.cancelWaiting(input),
    restoreReattachedSessionTargetRelays: () => sparedHeldAgents.restoreRelays(params.trackedSessionsByKey.values()),
    reconcileReattachedConnectedServiceCredentialProjection,
    reconcileConnectedServicesProjection,
    awaitAgentSessionOpen: async (input) =>
      await awaitTrackedRunnerAgentSessionOpen({
        getTrackedSessions: () =>
          Array.from(params.trackedSessionsByKey.values()),
        subscribeChanges: listener => sessionLiveWorkProducer.subscribe(listener, input.sessionId),
        ...input,
        readStartupFailure: trackedSession => readStartupFailure({ sessionId: input.sessionId, trackedSession }),
      }),
    setSessionHostIdleWarmth: async (enabled: boolean, canAllocate: () => boolean) => {
      if (!shutdownCancellationDomains.daemonWorkSignal.aborted) {
        await sessionHostPlacement.setIdleWarmth(enabled, canAllocate);
      }
    },
    // Daemon shutdown ends every intent hold, so it never waits on an open New Session.
    prestartSessionHost: async (signal) => {
      // The first spawn's engine resolution imports this; load it now (it stays loaded either way).
      void import('@/agent/runtime/registry/engineRegistry/resolution')
        .then(({ preloadEngineRuntimeCore }) => preloadEngineRuntimeCore())
        .catch((error: unknown) => {
          // The spawn imports the same module itself; a failed preload only loses the head start.
          logger.warn('[DAEMON RUN] Engine runtime core preload failed', { error: error instanceof Error ? error.message : String(error) });
        });
      await sessionHostPlacement.prestart(AbortSignal.any([signal, shutdownCancellationDomains.daemonWorkSignal]));
    },
    installExternalSessionHostOperations: (operations) =>
      externalSessionHostOperationOwner.install({
        followOperation: operations.followOperation && {
          execute: request => withSessionAccountContext(request.sessionId, context =>
            withSessionAccountHome(context, () => operations.followOperation!.execute({
              ...request,
              accountContext: context ? {
                credentials: context.bootstrap.credentials,
                pluginSettingsSource: createRequesterPluginSettingsSource({ bootstrap: context.bootstrap, signal: request.options.signal }),
                serverId: context.bootstrap.attribution.serverId,
                activeServerDir: context.activeServerDir,
              } : undefined,
            })), undefined, request.options.signal),
        },
        followTargetOperation: operations.followTargetOperation && {
          execute: request => withSessionAccountContext(request.sessionId, context =>
            withSessionAccountHome(context, () => operations.followTargetOperation!.execute({
              ...request,
              accountContext: context ? {
                credentials: context.bootstrap.credentials,
                pluginSettingsSource: createRequesterPluginSettingsSource({ bootstrap: context.bootstrap, signal: request.signal }),
                serverId: context.bootstrap.attribution.serverId,
                homeServerIdentityId: context.bootstrap.homeServerIdentityId,
                activeServerDir: context.activeServerDir,
              } : undefined,
            })), undefined, request.signal),
        },
      }),
    readMaterializedStateObservationBinding: (sessionId) =>
      readTrackedSessionMaterializedStateObservationBinding(params.trackedSessionsByKey.values(), sessionId),
    providerAccountUsageStore,
    resolveProviderAccountUsageStore: providerAccountUsageStores.forAccount,
    // Provider account-usage persistence pauses a key after repeated write
    // failures and retains its last payload. Reconnect is the only signal that
    // the failure cause is gone, so the daemon connectivity lifecycle resubmits
    // the retained material through the scheduler's existing flush.
    flushProviderAccountUsagePersistence: async (timeoutMs: number) =>
      await flushProviderAccountUsagePersistenceForTrackedSessions({
        ownedScheduler: providerAccountUsagePersistence,
        trackedSessions: [...params.trackedSessionsByKey.keys()].map((trackingKey) => ({
          happySessionId: resolveCanonicalTrackedSessionId(trackingKey) || null,
        })),
        withSessionAccountContext,
        timeoutMs,
      }),
    // K2: the single runtime quota-snapshot store shared by the reactive coordinator, the
    // proactive pre-turn coordinator, and (via bootstrap) the quotas coordinator + in-band
    // recorder — so the proactive selection sees the same probed snapshots (matches the
    // single-store design of the monolithic reference).
    connectedServiceRuntimeQuotaSnapshots,
    connectedAccountProviderRequestAuth: {
      lookupRequestAuth: connectedAccountRequestAuthService.lookupRequestAuth,
      refreshAfterAuthFailure: connectedAccountRequestAuthService.refreshAfterAuthFailure,
      reportQuotaFailure: connectedAccountRequestAuthService.reportQuotaFailure,
    },
    ...(params.resolveManagedPurposeBindingIntentSelection && params.activatePurposeBindings ? {
      connectedAccountUsage: {
        resolveSelection: params.resolveManagedPurposeBindingIntentSelection,
        activatePurposeBindings: params.activatePurposeBindings,
        lookupRequestAuth: connectedAccountRequestAuthService.lookupRequestAuth,
      },
    } : {}),
    createAgentCatalogObservation: (
      infrastructure: Pick<
        Parameters<typeof createAgentProviderCatalogObservationService>[0],
        'client' | 'scheduler'
      >,
    ) =>
      createAgentProviderCatalogObservationService({
        ...infrastructure,
        readBindingObservation: params.readBindingObservation ?? (async () => null),
        activatePurposeBindings:
          params.activatePurposeBindings ??
          (() => {
            throw new Error(
              'connected_account_purpose_binding_owner_unavailable',
            );
          }),
        requestAuth: {
          lookupRequestAuth: async (input) => {
            return await connectedAccountRequestAuthService.lookupRequestAuth(
              input,
            );
          },
          refreshAfterAuthFailure: async (input) => {
            return await connectedAccountRequestAuthService.refreshAfterAuthFailure(
              input,
            );
          },
        },
        createRedactionLease: () =>
          createProviderRedactionLease({ values: [] }),
      }),
    // The devices role owns the browser; while it is off there is nothing to refresh or purge.
    refreshBrowserRouteOwners: async () => { await devicesRole()?.browser.refreshRouteOwners(); },
    // BRW-6: daemon-side on-disk browser storage purge entrypoints. The daemon's
    // session-deleted signal and logout transition drive these to remove session/ephemeral
    // profile + partition bytes (fail-closed; failed purge marks the profile unusable).
    purgeBrowserStorageForSessionDeleted: async sessionId => { await devicesRole()?.browser.purgeForSessionDeleted(sessionId); },
    purgeBrowserStorageForLogout: async () => { await devicesRole()?.browser.purgeForLogout(); },
  };
}
