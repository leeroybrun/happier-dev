import type { AccountEnvelopeRepairCandidatesV1 } from '@happier-dev/protocol/account/profile';
import type { PluginUiArtifactDigestV1 } from '@happier-dev/protocol/plugins/ui';
import { loadAccountSettings } from '@/sync/domains/state/accountSettingsPersistence';
import { loadAccountProfile } from '@/sync/domains/state/accountProfilePersistence';
import { resolveHomeDisplayLabel } from '@/components/settings/server/homeDisplayName';
import {
    dispatchKvFeedChanges,
    hasPushedSelfContainedAccountSettingsCursor,
    hasPushedSelfContainedKvCursor,
} from '@/sync/engine/socket/kvUpdateDispatcher';
import { buildSessionOrganizationLabelKey } from '@/sync/domains/session/organization/keys';
import { readNavigationPlacementPreferences, readNavigationSurfacePlacements, readPhonePinnedBotSessionIds } from '@/sync/domains/settings/navigationPlacement';
import { readAppRailArrival } from '@/sync/domains/state/appRailArrivalsUiState';
import { readSessionOrganizationWorkspaceLabel } from '@/sync/domains/session/organization/viewState';
import { requireSessionOrganizationMutationScope, writeSessionOrganizationWorkspaceLabels } from '@/sync/ops/sessionOrganization';
import { registerSyncRuntime } from './sync';
import {
    hydrateAuthoringMemoryProjection as hydrateCanonicalAuthoringMemoryProjection,
    hydrateLocalSyncState,
    hydrateWarmCachesForServer,
} from './localHydration';
import { ViewDemandSync, type PeripheralFeed } from './engine/viewDemandSync';
import { isLaunchUsable, whenLaunchUsable } from '@/boot/launchCurtain';
import { readCurrentRouteAddress } from '@/components/appShell/workspace/currentRouteLocation';
import { isHomeInventoryDemandOnlyDestination } from '@/components/appShell/workspace/workspaceRoutes';
import { readAutomationCatalogDemand, readAutomationRunHistoryDemand, readAutomationDefinitionDetailsDemand, retainAutomationDefinitionDetailsDemand } from './domains/automations/automationReadDemand';
import { markWorkflowRunIdsDeferred, readWorkflowRunReadDemand } from './domains/workflows/workflowRunReadDemand';
import { workflowRunStoreKey } from './store/domains/workflowRuns';
import type { ArtifactSavedByV1 } from '@happier-dev/protocol/artifacts/artifactBinaryV1';
import { tryDeriveArtifactStoredKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { SESSION_MESSAGES_PAGE_SIZE, type SessionMessageV1, type SessionMessagesPageV1 } from '@happier-dev/protocol/sessions/messages/sessionMessagesPageV1';
import { REQUESTER_SIGN_IN_RENEWAL_CHANGE_PREFIX_V1 } from '@happier-dev/protocol/deployments/machineSessionSecretGrantV1';
import { MACHINE_RECIPIENT_ACCESS_CHANGE_KIND_V1, isMachineProjectionChangeKindV1, readAccountSettingsVersionChangeV1, readTeamChangeTargetsV1, readDeploymentSavedCheckChangeTargetsV1, TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1, type PushedAccountChangesPageV1 } from '@happier-dev/protocol/changes';
import { MACHINE_PRESETS_ACCOUNT_CHANGE_ENTITY_ID_V1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetV1';
import { readTaskResourceChangeEntityIdV1 } from '@happier-dev/protocol/todos/taskResourceV1';
import { repairTeamLabelEnvelopes } from './ops/teams/teamLabelEnvelopes';
import { repairTeamResourceEnvelopes } from './ops/teams/resourceEnvelopeRepairs';
import { projectSessionMetadataForWire } from '@happier-dev/protocol/sessions/metadata/terminalMetadata';
import { parsePermissionIntentAlias, resolvePermissionIntentFromSessionMetadata } from '@happier-dev/agents';
import { applyComposerControlAcknowledgementV1, projectComposerOptionsInputV1 } from '@happier-dev/protocol/embed';
import { evaluateApiTokenGrantV1, type ApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { readSessionPresentationAgentId } from '@/sync/domains/session/presentation/readSessionPresentationAgentId';
import { EMPTY_PROJECT_AUTHORING_SESSION_INPUTS } from '@/sync/store/domains/projectAuthoringSessions';
import { readProviderAccountUsageChangeScopeV1, readProviderAccountUsageDayChangeV1 } from '@happier-dev/protocol/changes/providerAccountUsage';
import { readDeploymentAccountChangeV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import {
    publishConsumedAccountSettingsChange,
    publishHomeAccountChange,
    publishHomeAccountChangeWake,
    publishSessionRecordHistorySocketUpdate,
    projectContiguousPushedAccountChangesPage,
    readHomeAccountReadRevision,
    readPushedChangesPageForAccountCatchUp,
    subscribeHomeAccountChange,
    subscribeHomeCredentialChange,
} from '@/sync/runtime/orchestration/homeAccountChange';
import { refreshWorkflowRunsByIds } from '@/sync/engine/workflows/refreshWorkflowRun';
import { refreshUiActionAutomationsFromChangesV1 } from '@/sync/ops/actions/actionAutomations';
import { invalidateMachinePoolProjection } from '@/sync/engine/machines/machinePoolProjection';
import { publishMachineContributionRegistryProjectionRefresh } from '@/sync/ops/machineContributionRegistryProjectionRevision';
import { invalidateSavedSecretCatalogProjection } from '@/sync/engine/settings/savedSecretCatalogEngine';
import { publishSessionSupporterAskSignal } from './domains/session/realtime/sessionSupporterAskSignal';
import { readSessionMetadataLayoutVersion } from './engine/sessions/parsePlainSessionPayload';
import { SessionMetadataUpgradeDiscovery, changesRequireSessionMetadataUpgradeDiscovery, socketRequiresSessionMetadataUpgradeDiscovery } from './engine/sessions/metadataUpgradeDiscovery';
import { shouldInferSessionLifecycleFromTranscript } from './engine/sessions/taskLifecycle';
import Constants from 'expo-constants';
import { t } from '@/text';
import {
    deriveLinkFromHostedMetadata,
    readExternalSessionOperationState,
} from '@happier-dev/agents';
import {
    apiSocket,
    type ApiSocketStatus,
} from '@/sync/api/session/apiSocket';
import { lendAccountEncryptionObservation, readAccountEncryptionObservationBinding,
    type AccountEncryptionObservationBinding } from '@/sync/http/accountEncryptionObservationBinding';
import { getConcurrentAccountEncryptionObservationBinding } from '@/sync/runtime/orchestration/concurrentSessionCache';
import { createConfiguredSocketRequest } from '@/sync/engine/socket/configuredSocketTransport';
import { emitSessionReadCursorUpdateWithServerScope, type SessionReadCursorUpdateAck } from '@/sync/api/session/emitSessionReadCursorUpdateWithServerScope';
import { ensureSessionRuntimeForPendingInput } from '@/sync/ops';
import {
    TokenStorage,
    areCredentialsEqual,
    isLegacyAuthCredentials,
    isTokenOnlyAuthCredentials,
    readAccountE2eeCustody,
    type AuthCredentials,
} from '@/auth/storage/tokenStorage';
import { scheduleCreatedAccountPqEnrollment } from '@/auth/flows/scheduleCreatedAccountPqEnrollment';
import { readScopedAccountEncryption, readScopedAccountEncryptionIdentity, resolveScopedAccountEncryption, resolveSessionContentReader, type SessionContentReader } from '@/sync/encryption/scopedAccountEncryption';
import { Encryption, captureEncryptionGenerationCurrentness } from '@/sync/encryption/encryption';
import { encodeBase64 } from '@/encryption/base64';
import { getRandomBytes } from '@/platform/cryptoRandom';
import {
    fetchAccountEncryptionCurrentness,
    fetchBorrowedAccountEncryptionCurrentness,
    invalidateAccountEncryptionModeCache,
    invalidateAccountEncryptionModeCacheForChanges,
} from '@/sync/api/account/apiAccountEncryptionMode';
import { getPendingQueueWakeResumeOptions } from '@/sync/domains/pending/pendingQueueWake';
import { hasUncommittedLocalOutboundProjection } from '@/sync/store/domains/pending';
import { normalizeNonEmptyString } from '@/utils/strings/normalizeNonEmptyString';
import {
    clearSessionMessageDerivedCachesForServerScopeReset,
    storage,
} from './domains/state/storage';

import type { ApiEphemeralActivityUpdate, ApiUpdateContainer } from './api/types/apiTypes';
import { applySessionListLatestMessage, prepareSessionListLatestMessageUpdate, isSessionListLatestMessageDemandCurrent,
    replaceSessionListLatestMessageViewport } from './runtime/sessionListLatestMessage';
import { readSessionBatchForAuthority } from './runtime/orchestration/serverScopedRpc/readSessionBatchForAuthority';
import {
    Session,
    Machine,
    type PendingMessage,
} from './domains/state/storageTypes';
import { MetadataSchema, type AgentState, type Metadata } from '@happier-dev/session-core/state';
import { InvalidateSync, SupersededOperationError } from '@/utils/sessions/sync';
import { createScopedBatchResolutionSingleFlight } from '@/sync/runtime/orchestration/serverScopedRpc/scopedResolutionSingleFlight';
import { isLegacyHomeAccountToken } from '@/auth/context/credentialAuthority';
import { isSameAuthBearerSignIn, resolveAuthCredentialsScopeKey } from '@/auth/storage/resolveAuthCredentialsScopeKey';
import { captureSessionReactionAccountLifetime } from '@/sync/api/session/sessionMessageReactions';
import { PauseController } from '@/utils/timing/pauseController';
import { userRequestLeaseOwner } from '@/sync/runtime/connectivity/userRequestLease';
import { consumeActionOperationSnapshotPush } from '@/sync/domains/actionOperations/consumeActionOperationSnapshotPush';
import { getActionOperation } from '@/sync/ops/actionOperations';
import { actionOperationPresentationCoordinator } from '@/components/inbox/actionOperations/actionOperationPresentationRuntime';
import {
    assertServerReachabilityAuthenticated,
    invalidateAllServerReachabilitySupervisors,
    recheckPlainHttpHomesOnReturn,
    isServerReachabilityNetworkAllowed,
    setServerReachabilityNetworkAllowed,
    stopServerReachabilitySupervisors,
} from '@/sync/runtime/connectivity/serverReachabilitySupervisorPool';
import {
    acquireEndpointSupervisor,
    getEndpointSupervisorForServer,
} from '@/sync/runtime/connectivity/endpointSupervisorPool';
import { bindEndpointConnectivityStateToRealtimeStore } from '@/sync/runtime/connectivity/bindManagedConnectionStateToRealtimeStore';
import { applyInitialAppStateConnectivityGate } from '@/sync/runtime/connectivity/appStateConnectivityGate';
import {
    createNotAuthenticatedError,
    isTerminalAuthError,
} from '@/sync/runtime/connectivity/authErrors';
import { bindSocketErrorToRealtimeStore } from '@/sync/runtime/connectivity/bindSocketErrorToRealtimeStore';
import { isTransientConnectivityError, RetryableServerResponseError, shouldRetryError } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { isAccountModeDowngradeUnverifiedError, isSocketIoAckTimeoutError, projectAccountEncryptionIdentity } from '@happier-dev/sync-client';
import { readServerFetchWriteTimeoutMs } from '@/sync/runtime/connectivity/serverReachabilityTuning';
import {
    loadSyncTuning,
    type SyncTuning,
} from '@/sync/runtime/syncTuning';
import {
    acknowledgeTranscriptGap,
    clearResolvedStaleTranscriptMessageIds,
    clearDeferredTranscriptStateForSession,
    createDeferredTranscriptState,
    hasStaleTranscriptMarkers,
    markDeferredTranscriptRemoteSeq,
    markTranscriptDeferred,
    markTranscriptGap,
    markTranscriptStale,
    readDeferredTranscriptDurableSeq,
    readTranscriptGap,
    readStaleTranscriptMessageIds,
    readStaleTranscriptMessageSeqs,
    readStaleTranscriptMinSeq,
    type DeferredTranscriptMarker,
    type DeferredTranscriptState,
} from '@/sync/domains/session/realtime/deferredTranscriptState';
import {
    clearDeferredSessionStateHydration,
    createDeferredSessionStateHydrationState,
    hasDeferredSessionStateHydration,
    markSessionStateHydrationDeferred,
    type DeferredSessionStateHydrationState,
} from '@/sync/domains/session/realtime/deferredSessionStateHydration';
import { buildSessionListRenderableFromSession } from '@/sync/domains/session/listing/sessionListRenderable';
import { sessionAddressKey, normalizeSessionAddress, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { SessionListRenderableSession } from '@/sync/domains/session/listing/sessionListRenderable';
import { captureSessionListRetirementFence, wasSessionRetiredSinceFence } from '@/sync/store/domains/sessions';
import { createSessionReadObservation, reconcileSessionSnapshotMembership,
    type SessionSnapshotObservation } from '@/sync/engine/sessions/snapshotMembership';
import { refreshSessionListProjection, type SessionReadInFlightEntry } from '@/sync/engine/sessions/listProjectionRead';
import type { OrdinarySessionListLifecycle } from '@/sync/domains/session/listing/ordinarySessionListHomeState';
import {
    resolveOrdinarySessionListCoverage,
    areSessionListHomeObservationsEqual,
    type SessionListHomeObservationPhase,
} from '@/sync/domains/session/listing/sessionListHomeObservation';
import { classifySessionListFailure, type SessionListFailure } from '@/sync/domains/session/listing/sessionListFailure';
import { createSessionSystemRecordRepository, type SessionSystemRecordRepository } from '@/sync/domains/sessionSystemRecords/repository';
import { projectSessionSystemRecordFetchFailure, projectSessionSystemRecordHydrationFailure, type SessionSystemRecordFetchResult } from '@/sync/domains/sessionSystemRecords/transport';
import { invalidateSessionSystemRecordsFromChanges, invalidateSessionSystemRecordsFromTargets, isSessionSystemRecordChangeKind } from '@/sync/domains/sessionSystemRecords/changeWatch';
import type { SessionStoredContentContext } from '@happier-dev/sync-client';
import {
    buildSessionOrganizationProjection,
    buildSessionOrganizationServerKey,
} from '@/sync/domains/session/organization';
import { removeAuthoritativelyDeletedSessionListTagsForAccount } from '@/components/sessions/shell/search/useSessionListViewFilters';
import { createSessionListOrganizationSnapshotRequest } from '@/sync/engine/sessions/sessionListOrganizationSnapshotRequest';
import { socketApplyFrame } from '@/sync/engine/sessions/socketApplyFrame';
import { settleReceivedSessionMessages } from '@/sync/engine/sessions/sessionMessageMaterializationBarrier';
import {
    fetchAndApplySessionFolderAssignments,
    fetchAndApplySessionOrganizationSnapshot,
} from '@/sync/ops/sessionOrganization';
import {
    type EnsureSessionVisibleForRouteResult,
    type SessionRouteHydrationRetryCause,
    createAvailableSessionRouteResult,
    createMissingSessionRouteResult,
    createRetryableSessionRouteResult,
    createAwaitingPushSessionRouteResult,
    readTerminalSessionRouteMissingCause,
    readRetryableSessionRouteCause,
} from '@/sync/domains/session/sessionRouteHydrationState';
import {
    createHostedSystemSessionEnsurer,
    type EnsureHostedSystemSessionInput,
    type HostedSystemSessionEnsureResult,
} from '@/sync/domains/session/hostedSystemSession';
import { hasAuthoritativeSessionRouteData, hasCurrentSessionTurnsProjection, isHydratedSessionCurrentForListState } from '@/sync/domains/session/hasAuthoritativeSessionRouteData';
import { SESSION_LIST_DOCUMENT_ADMISSION, admitOpenedSessionListAgentState, admitOpenedSessionListDisplayMetadata } from '@/sync/domains/session/sessionDocumentAdmission';
import {
    emitSyncPerformanceSummaryToConsole,
    installSyncPerformanceTelemetryGlobal,
    syncPerformanceTelemetry,
} from '@/sync/runtime/syncPerformanceTelemetry';
import {
    createJsThreadLagTelemetry,
    type JsThreadLagTelemetry,
} from '@/sync/runtime/performance/jsThreadLagTelemetry';
import {
    installSyncReliabilityTelemetryGlobal,
    syncReliabilityTelemetry,
} from '@/sync/runtime/syncReliabilityTelemetry';
import {
    computeSessionMessagesPaginationUpdateFromPage,
    type SessionMessagesPaginationState,
} from '@/sync/runtime/sessionMessagesPagination';
import {
    applyTailDiscontinuityOlderPage,
    applyTailDiscontinuityOpaqueOlderPage,
    applyTailDiscontinuityOpaqueForwardPage,
    openTailDiscontinuityFromSnapshot,
    openTailDiscontinuityFromOpaqueSnapshot,
    type SessionMessagesTailDiscontinuity,
} from '@/sync/runtime/sessionMessagesTailDiscontinuity';
import { makeExternalSessionHistoricalImportLocalId } from '@happier-dev/protocol/sessions/external/historicalImportIdentity';
import {
    createInactiveSessionMessagesWindowState,
    resetSessionMessagesWindowForLiveTail,
    resetSessionMessagesWindowForSessionSwitch,
    type SessionMessagesWindowState,
} from '@/sync/runtime/sessionMessagesWindowState';
import { ActivityUpdateAccumulator, type ActivityUpdateFlushOptions } from '@/sync/engine/activity/activityUpdateAccumulator';
import { readSessionFullPublicationUpdatedAt, sessionRuntimeObservations, type SessionPublicationSource } from '@/sync/domains/session/sessionRuntimeObservation';
import type { MachineActivityUpdate } from '@/sync/domains/machines/machineActivity';
import { randomUUID } from '@/platform/randomUUID';
import { projectUsageSessionMessageTimingV1 } from '@happier-dev/protocol/usage/usageWorkEvidence';
import {
    Platform,
    AppState,
} from 'react-native';
import type {
    ManagedEndpointSupervisor,
    ManagedEndpointSupervisorState,
} from '@happier-dev/connection-supervisor';
import { isDesktopHost } from '@/utils/platform/desktopHost';
import { resolveSentFrom } from './domains/messages/sentFrom';
import {
    NormalizedMessage,
    normalizeRawMessage,
    RawRecord,
} from '@happier-dev/session-core/raw';
import {
    applySettings,
    type AccountSettingsWriteDelta,
    type Settings,
    settingsDefaults,
    settingsParse,
    SUPPORTED_SCHEMA_VERSION,
} from './domains/settings/settings';
import {
    assertUiSessionEncryptionModeAllowed,
    resolveUiClientEncryptionRequirement,
} from './domains/settings/clientEncryptionRequirement';
import {
    Profile,
    profileDefaults,
} from './domains/profiles/profile';
import {
    loadSessionMaterializedMaxSeqById,
    saveSessionMaterializedMaxSeqById,
    loadChangesCursor,
    loadExternalSessionTailCursor,
    pruneStaleInstanceChangesCursors,
    saveExternalSessionTailCursor,
    type ChangesCursorScope,
} from './domains/state/persistence';
import {
    loadPendingAccountSettings,
    savePendingAccountSettings,
} from './domains/state/accountSettingsPersistence';
import { listPendingOutboxSessionIds } from './domains/state/pendingOutboxPersistence';
import {
    deletePersistedSessionViewport,
    readPersistedSessionViewport,
    upsertPersistedSessionViewport,
} from './domains/state/sessionViewportPersistence';
import { machineProcessesStore } from './domains/machines/processes/machineProcessesStore';
import { machineResourceStore } from './domains/machines/resources/machineResourceStore';
import { formatAccountDisplayName } from './domains/account/formatAccountDisplayName';
import {
    captureActiveServerAccountScopeCurrentness,
    captureActiveServerAccountScopeLifetime,
    getActiveServerAccountScope,
    retireActiveServerAccountScopeLifetime,
    activateLocalAccountPresentation,
    selectActiveServerAccountScopeForServer,
} from './domains/scope/activeServerAccountScope';
import {
    areServerAccountScopesEqual,
    createServerAccountScope,
    serverAccountScopeKeySuffix,
    type ServerAccountScope,
    type ServerAccountScopeLifetime,
} from './domains/scope/serverAccountScope';
import {
    areAccountSettingsScopesEqual,
    createAccountSettingsScope,
    type AccountSettingsScope,
} from './domains/settings/scope/accountSettingsScope';
import { loadProfile as loadPersistedProfile } from './domains/state/profilePersistence';
import {
    clearWarmCacheAccountScope,
    loadCoveredSessionListQueryWarmCacheEntry,
    loadMachineDisplayWarmCacheEntries,
    loadSessionListWarmCacheEntries,
    peekSessionListWarmCacheEntries,
    preparePluginUiProjectionWarmCacheEntries,
    resolveWarmCacheAccountScope,
    saveCoveredSessionListQueryWarmCacheEntry,
    SessionListQueryCoverageRowsSchema,
    setWarmCacheAccountScope,
    splitSessionListQueryCoverageRows,
    type SessionListQueryCoverageProjection,
    type SessionListQueryCoverageRows,
} from './domains/state/warmCachePersistence';
import { yieldToEventLoop } from '@/sync/encryption/cryptoBatchYield';
import {
    buildSessionListCacheEntriesFromRenderables,
    buildSessionListCacheEntryFromRenderable,
    buildSessionListRenderableFromCacheEntry,
} from './domains/state/warmCacheAdapters';
import { buildMachineDisplayCacheEntryFromRenderable, readWarmMachineDisplays } from './domains/state/machineDisplayWarmCacheAdapters';
import {
    initializeTracking,
    tracking,
} from '@/track';
import { applyCrashReportsOptOut, captureExceptionIfEnabled } from '@/utils/system/sentry';
import { parseToken } from '@/utils/auth/parseToken';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { retireNativeRuntimeFetchConnections } from '@/utils/system/runtimeFetch';
import { hydrateSessionMetadataForHome } from './engine/sessions/sessionRealtimeMetadataHydration';
import { getActiveServerCertificateEndpoint, getActiveServerHomeCarrier, getActiveServerSnapshot } from './domains/server/serverRuntime';
import {
    areServerProfileIdentifiersEquivalent,
    getServerProfileById,
    getServerProfileLegacyServerIds,
    resolveServerProfileScopeIdForIdentifier,
} from './domains/server/serverProfiles';
import { migratePendingNotificationActionScopes } from './domains/pending/pendingNotificationAction';
import { migratePendingNotificationNavScopes } from './domains/pending/pendingNotificationNav';
import { migratePendingSetupIntentScopes } from './domains/pending/pendingSetupIntent';
import { migratePendingTerminalConnectScopes } from './domains/pending/pendingTerminalConnect';
import type { SettingsAnalyticsSource } from '@/track/settingsAnalytics/types';
import { log } from '@/log';
import { scmStatusSync } from '@/scm/scmStatusSync';
import { ingestWorkspaceMutationMessages } from '@/scm/refresh/workspaceMutationIngestionRuntime';
import { projectManager } from './runtime/orchestration/projectManager';
import { voiceHooks } from '@/voice/context/voiceHooks';
import { isTimestampAfterVoiceSessionAttemptStart } from '@/voice/session/voiceSessionStore';
import type { Message, TranscriptOlderPageLoadResult } from '@happier-dev/session-core/messages';
import { isRecoveredHistoryTranscriptObservation, type TranscriptMessageMetadataUpdate } from '@happier-dev/session-core/messages';
import { EncryptionCache } from './encryption/encryptionCache';
import type { SessionEncryption } from './encryption/sessionEncryption';
import { createSessionEncryptionUnavailableError } from './encryption/sessionEncryptionUnavailableError';
import { createScopedSessionEncryptionSource } from './runtime/orchestration/serverScopedRpc/resolveScopedSessionDataKey';
import { nowServerMs } from './runtime/time';
import {
    createAccountSettingsFailedStatus,
    createAccountSettingsIdleStatus,
    createAccountSettingsRetryingStatus,
    createAccountSettingsSyncedStatus,
} from './domains/settings/accountSettingsSyncStatus';
import { stripLocalOnlyAccountSettings } from './domains/settings/localOnlyAccountSettings';
import {
    clearSessionViewingActivationsForServerScopeReset,
    getCurrentViewingSessionId,
} from './domains/session/readState/sessionManualUnreadHold';
import {
    clearSessionSurfaceVisibilityForServerScopeReset,
    getFocusedSessionAddress,
    getRouteAnchorSessionAddress,
    getSessionSurfaceVisibilitySnapshot,
    getVisibleSessionListSurfaces,
    getVisibleSessionSurfaces,
    isSessionListRowVisible,
    isSessionSurfaceVisible,
} from './domains/session/sessionSurfaceVisibility';
import { getSessionListScrollActive, publishSessionListScrollActivity } from './domains/session/listing/sessionListScrollActivity';
import { clearMountedSessionRealtimeScmConsumerScopes } from './runtime/sessionRealtimeScmConsumers';
import { resolveSessionLiveConsumption, resolveSessionScmMutationSignal } from './runtime/sessionLiveConsumption';
import { resolveAgentIdFromFlavor } from '@/agents/catalog/catalog';
import type { ResumeCapabilityOptions } from '@/agents/runtime/resumeCapabilities';
import {
    catchUpTranscriptSourceWindow,
    readInitialTranscriptSourceWindow,
} from '@happier-dev/agents';
import { readBuiltInExternalSessionTranscriptInitialDirection } from '@happier-dev/protocol/sessions/external/sourceCatalog';
import { SessionViewerProjectionV1Schema } from '@happier-dev/protocol/sessions/personal/viewer';
import { isSessionPersonallyTrackedForViewer } from './domains/session/readState/sessionViewer';
import { updateSessionMetadataWithRetry as updateSessionMetadataWithRetryRpc, type SessionMetadataUpdateRequest, type SessionMetadataTeamCredentialBinding, type UpdateMetadataAck } from './domains/session/metadata/updateSessionMetadataWithRetry';
import type { ArtifactBodyInput, ArtifactHeader, DecryptedArtifact } from './domains/artifacts/artifactTypes';
import type {
    AutomationDefinition,
    AutomationDefinitionRun,
    AutomationDefinitionUnavailableRow,
} from './domains/automations/automationTypes';
import { getUserProfiles } from './api/social/apiFriends';
import {
    clearAutomationRunHistory,
    deleteAutomationDefinition,
    getAutomationDefinition,
    getAutomationRunDetail,
    getAutomationSettings,
    isAutomationApiErrorCode,
    replaceAutomationDefinitionAssignments,
    updateAutomationSettings,
    type AutomationRequestContext,
} from './api/automations/apiAutomations';
import { kvBulkGet } from './api/account/apiKv';
import { FeedItem } from './domains/social/feedTypes';
import { UserProfile } from './domains/social/friendTypes';
import {
    buildLocalOutboundPendingUserMessage,
    buildOutgoingUserTextRecord,
    OutgoingUserTextRecordSchema,
    withSealedGitIdentity,
} from './domains/messages/outgoingUserMessage';
import { HappyError } from '@/utils/errors/errors';
import {
    dbgSettings,
    isSettingsSyncDebugEnabled,
    summarizeSettings,
    summarizeSettingsDelta,
    warnSettings,
} from './domains/settings/debugSettings';
import {
    decryptSecretValueWithKeys,
    encryptSecretString,
    sealSecretsDeep,
} from './encryption/secretSettings';
import { resolveSettingsSecretsKeySet } from './encryption/resolveSettingsSecretsKeySet';
import { didControlReturnToMobile } from './domains/session/control/controlledByUserTransitions';
import { submitSessionUserMessage } from './domains/session/input/submitSessionUserMessage';
import { submitUiSessionMessage } from './ops/actions/submitSessionMessage';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { shouldDelegatePendingActivationToDaemon } from './domains/session/input/pendingActivationWakeDecision';
import {
    assertCanSendUserMessageToSession,
    canSendUserMessageToSession,
    SESSION_MESSAGE_SEND_NOT_RESUMABLE_ERROR_CODE,
} from './domains/session/input/sessionMessageSendEligibility';
import type {
    DirectMessageSubmitResult,
    SessionMessageCallerSurface,
    SessionMessageHostAdmissionOrigin,
    SessionSubmitPort,
    SubmitSessionOutboundHandoff,
    SubmitSessionUserMessageResult,
    SubmitPersistence,
} from './domains/session/input/types';
import type { SessionMessageDirectBypassReason } from './domains/session/control/submitMode';
import { getPermissionModeOverrideForSpawn } from './domains/permissions/permissionModeOverride';
import type { SavedSecret } from './domains/settings/savedSecretTypes';
import type { PermissionMode } from './domains/permissions/permissionTypes';
import { ACCOUNT_SETTINGS_QUIET_FLUSH_DELAY_MS, scheduleDebouncedPendingSettingsFlush } from './engine/pending/pendingSettings';
import {
    applySettingsLocalDelta,
    requireOneShotAccountSettingsMutationApplied,
    syncSettings as syncSettingsEngine,
    type OneShotAccountSettingsPreparedCommitResult,
    type OneShotAccountSettingsMutationResult,
    type SyncSettingsParams,
} from './engine/settings/syncSettings';
import type { AccountSettingsUpgradeOpening } from './engine/settings/accountSettingsUpgradeOpening';
import { removeCommittedPendingSettings } from './engine/settings/writeback/accountSettingsRawDeltaMerge';
import { isAccountSettingsDocumentRefused } from './engine/settings/writeback/postAccountSettingsV2';
import {
    prepareAccountSettingsForDaemonSpawn as prepareAccountSettingsForDaemonSpawnEngine,
    type PreparedAccountSettingsForDaemonSpawn,
} from './engine/settings/prepareAccountSettingsForDaemonSpawn';
import { assertAccountSettingsRehydratedVersion } from './engine/settings/accountSettingsRehydration';
import { registerAccountSettingsDaemonSpawnPreparation } from './ops/accountSettingsDaemonSpawnPreparation';
import { ensurePurchasesConfiguredAtLaunch, readNativeStoreBillingReference, supportsNativeStorePurchases } from './engine/purchases/syncPurchases';
import { getAccountPlanEntry, invalidateAccountPlan, loadAccountPlan, retireAccountPlan } from './domains/plans/accountPlanResource';
import { retireLeavingSessions } from './domains/session/retention/leavingSessionsResource';
import { readServerEnabledBit } from '@happier-dev/protocol/features/serverEnabledBit';
import { fetchChanges, fetchCurrentChangesCursor } from './api/session/apiChanges';
import { InitialChangesCursor } from './runtime/orchestration/initialChangesCursor';
import {
    publishActivePluginCollectionUiQueryChanges,
    captureActivePluginCollectionUiQueryReset,
} from './api/plugins/data/queryPluginCollectionUiQuery';
import {
    createActivePluginAccountAvailabilityProjectionHydrator,
} from './api/plugins/availability/pluginAvailabilityProjection';
import {
    clearPluginAccountAvailabilityProjection,
} from './domains/plugins/availability/projection';
import { refreshPluginAccountAvailabilityProjection } from './domains/plugins/availability/refreshProjection';
import {
    publishActiveScopedPluginSettingsChanges,
    captureActiveScopedPluginSettingsChangeReset,
} from './domains/plugins/settings/scopedPluginSettingsChangeWatch';
import {
    resolveWebSyncClientIdentity,
    type WebSyncClientIdentity,
} from '@/sync/runtime/webSyncClientIdentity';
import { decideChangesCursorCheckpoint } from '@/sync/runtime/orchestration/changesCursorCheckpoint';
import { verifyChangesCursorMaterializationProofs } from '@/sync/runtime/orchestration/cursorMaterializationDetector';
import {
    evaluateSafeCursorLagTripwire,
    rememberBlockedCursorLag,
    type SafeCursorLagTripwireState,
} from '@/sync/runtime/orchestration/safeCursorLagTripwire';
import { runWithInFlightDedupe } from '@/sync/runtime/orchestration/runWithInFlightDedupe';
import { createTaskLimiter, runTasksWithLimit } from '@/sync/runtime/orchestration/runTasksWithLimit';
import { decideMessageCatchUpPolicy } from '@/sync/runtime/orchestration/messageCatchUpPolicy';
import { applyMessageCatchUpDecision } from '@/sync/runtime/orchestration/applyMessageCatchUpDecision';
import { isMachineHiddenError } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcPool';
import { isRunningSessionConversation, readOutsideConversationAfter, readOutsideConversationPage, readSessionConversationLink } from '@/sync/ops/runningSessionConversation';
import { readExternalSessionLink, type ExternalSessionLink } from '@/sync/domains/session/external/readExternalSessionLink';
import {
    deriveExternalSessionObservedProgress,
    updateMetadataWithObservedExternalSessionProgress,
    updateMetadataWithViewedExternalSessionProgress,
} from '@/sync/domains/session/external/externalSessionAttentionMetadata';
import { normalizeExternalSessionTranscriptMessages } from '@/sync/runtime/external/normalizeExternalSessionTranscriptMessages';
import {
    createExternalSessionTranscriptLiveSourceKeyFromLink,
    externalSessionTranscriptAuthorityKey,
    readExternalSessionTranscriptStorageState,
    resolveExternalSessionTranscriptAuthority,
    type ExternalSessionTranscriptAuthority,
} from '@/sync/runtime/external/externalSessionTranscriptAuthority';
import { filterExternalSessionTranscriptAuthorityMessages } from '@/sync/runtime/external/filterExternalSessionTranscriptAuthorityMessages';
import { placeLiveAgentAnswers } from '@/sync/runtime/external/placeLiveAgentAnswers';
import { isMachineReachable, resolveMachineReachability } from '@/sync/domains/machines/reachability/machineReachability';
import { canOwnerStartSession, isSessionSubmitMachineReachable } from '@/sync/domains/session/input/syncBackedSubmitPort';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { readMachineInventoryRowReadiness, readObservedMachineDaemonStateVersion, resolveServerScopedMachineInventory } from '@/sync/domains/machines/resolveServerScopedMachines';
import { readStoredSessionRawRecord } from '@/sync/runtime/readStoredSessionContent';
import {
    persistSessionTranscriptMessage as persistSessionTranscriptMessageAtOwner,
    type PersistSessionTranscriptMessageInput,
} from '@happier-dev/session-core/messages';
import { isVoiceTranscriptHistorySession } from '@/voice/persistence/voiceTranscriptHistorySession';
import { resolveServerIdForSessionIdFromLocalCache } from '@/sync/runtime/orchestration/serverScopedRpc/resolveServerIdForSessionIdFromLocalCache';
import { resolvePreferredServerIdForSessionId } from '@/sync/runtime/orchestration/serverScopedRpc/resolvePreferredServerIdForSessionId';
import { emitSessionMetadataUpdateWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/emitSessionMetadataUpdateWithServerScope';
import { createOperationAccountCurrentnessSource, fetchSessionByIdWithServerScope, throwForFailedSessionHydration } from '@/sync/runtime/orchestration/serverScopedRpc/fetchSessionByIdWithServerScope';
import { createSessionRouteReader } from '@/sync/engine/sessions/routeReader';
import { runWithHomeCredentialRequestSignal } from '@/sync/runtime/orchestration/serverScopedRpc/serverAccountScopeRequestGuard';
import { readSessionListRowForServerId } from '@/sync/domains/session/listing/sessionListRowStateLookup';
import {
    captureServerRequestAuthorityForServerAccountScope,
    type ServerAccountRequestAuthority,
    createServerRequestForResolvedServerScope,
    createServerRequestForServerAccountScope,
    createServerRequestWithServerScope,
    runWithServerRequestAuthorityForServerAccountScope,
} from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { resolveServerAccountRequestContext } from '@/sync/runtime/orchestration/serverScopedRpc/resolveServerAccountRequestContext';
import tweetnacl from 'tweetnacl';
import type { TransferableSessionKey } from '@/sync/encryption/readTransferableSessionDataKey';
import { readSessionSnapshotForAuthority, readSessionSnapshotsForAuthority, SessionSnapshotReadError, readSessionEncryptionContextsForAuthority, ensureSessionDisplayProjectionsForRead } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { sessionRpcWithPreferredSessionScope } from '@/sync/runtime/orchestration/serverScopedRpc/sessionRpcWithPreferredSessionScope';
import { sessionRpcWithServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc';
import type { ExactSessionMachineTargetIdentity } from '@/sync/ops/sessionMachineTarget';
import { isRunningOutsideHome, waitForRunningSessionContent } from '@/sync/ops/runningSessionFollow';
import {
    externalSessionTranscriptReadAfterRequiresResyncV1,
    machineExternalSessionLinkEnsure,
    machineExternalSessionTranscriptRefreshReadAfter,
} from '@/sync/ops/machineExternalSessions';
import {
    createArtifactViaApi,
    createArtifactWithHeaderViaApi,
    fetchAndApplyArtifactsList,
    fetchAndApplyArtifactBodies,
    fetchAndApplyArtifactChanges,
    fetchArtifactWithBodyFromApi,
    fetchArtifactBinaryFromApi,
    fetchArtifactHtmlPreviewFromApi,
    fetchArtifactForViewFromApi,
    handleDeleteArtifactSocketUpdate,
    handleNewArtifactSocketUpdate,
    handleUpdateArtifactSocketUpdate,
    updateArtifactWithHeaderViaApi,
    type ArtifactDataKeyCache,
    type ArtifactViewRead,
} from './engine/artifacts/syncArtifacts';
import { runWithServerAccountScopeRequestGuard } from './runtime/orchestration/serverScopedRpc/serverAccountScopeRequestGuard';
import { artifactInventorySelectionOptions, doesArtifactInventorySelectionCover, isApprovalSessionInventorySelection, isApprovalStateInventorySelection, isArtifactInventoryLoaded, type ArtifactInventoryReadWindow, type ArtifactInventorySelection } from './domains/artifacts/artifactInventory';
import { selectArtifactInventoryRows } from './store/domains/artifactInventoryIndex';
import { EMPTY_WORKFLOW_TRIGGER_CHANGES } from './store/domains/automations';
import { createThemeProfileArtifactAdapter } from '@/theme/profiles/themeProfileArtifactAdapter';
import { createThemeProfileLibrary, createThemeProfileSourceAdapter, readThemeProfileCardRedo, retainThemeProfileCardRedo,
    type ThemeProfileCardRedo, type ThemeProfileLibraryContext, type ThemeProfileLibraryWithRead, type ThemeProfileSourceAdapter, type ThemeProfileUndoState } from '@/theme/profiles/themeProfileLibrary';
import type { ArtifactIdScopeV1 } from '@happier-dev/protocol/artifacts/idScope';
import { THEME_ARTIFACT_KIND } from '@happier-dev/protocol/account/settings/themeProfileArtifact';
import { readThemeProfileReferenceSelection } from '@/theme/profiles/themeProfilePersistence';
import { readPluginThemeList } from '@/theme/profiles/pluginThemeCatalog';
import { projectPluginThemeLibraryEntries, projectPluginThemeProfileDocument } from '@/theme/profiles/themeProfilePresentation';
import { publishArtifactDeletion } from './ops/actions/artifactDeletionPublication';
import { mergeAbortSignals } from '@/utils/runtime/abortSignals';
import { fetchAndApplyFeed, handleNewFeedPostUpdate, handleRelationshipUpdatedSocketUpdate, handleTodoKvBatchUpdate } from './engine/social/syncFeed';
import { fetchAndApplyFriends } from './engine/social/syncFriends';
import {
    fetchAndApplyProfile,
    handleUpdateAccountSocketUpdate,
    schedulePushTokenReconciliation,
} from './engine/account/syncAccount';
import { buildUpdatedMachineFromSocketUpdate, fetchAndApplyMachines, type MachineDataKeyCacheEntry, type MachineInventorySelectionMode } from './engine/machines/syncMachines';
import { retainOfflineMachineDaemonStateDemand } from './engine/machines/offlineMachineDaemonStateDemand';
import { createCapturedServerReadTransport } from './runtime/orchestration/serverScopedRpc/capturedServerReadTransport';
import {
    fetchAndApplyAutomationRuns,
    fetchAndApplyAutomations,
    refreshDemandedAutomationRunWindows,
    type AutomationRefreshOptions,
} from './engine/automations/syncAutomations';
import { createPendingQueueRequest } from './engine/pending/createPendingQueueRequest';
import { createAutomationDefinitionFromDetail, markAutomationDefinitionContentUnavailable } from './domains/automations/automationDefinitionProjection';
import {
    createAutomationRunDetailPrivateContentCurrentnessUnavailable,
    inspectAutomationRunDetailPrivateContent,
    type AutomationRunDetailRouteInspection,
} from './domains/automations/automationRunDetailInspection';
import {
    createPluginEventAutomationPrivateDetailReader,
    readHealthCheckMonitorPlacementEditSeed,
    type HealthCheckMonitorPlacementEditSeed,
    type PluginEventAutomationEditSeed,
    type PluginEventAutomationStoredContentAccess,
} from './domains/automations/pluginEventAutomationEditSeed';
import { applyTodoSocketUpdates as applyTodoSocketUpdatesEngine, fetchTodos as fetchTodosEngine } from './engine/todos/syncTodos';
import { fetchAndApplyAccountPets } from './domains/pets/syncAccountPets';
import { placeSessionListRows, readSessionListRowPlacementFacts } from './domains/session/listing/sessionListRowPlacement';
import type { AccountPetMetadata, AccountPetLibraryStatus } from './domains/pets/accountPetLibraryTypes';
import {
    isRowLevelSessionChangeHint,
    planSyncActionsFromChanges,
    type PlannedSessionTranscriptRepair,
    plannedChangesAffectSessionListQuery,
    plannedSessionListRowMembershipFacets,
    plannedChangesAffectProfileCatalog,
    plannedArtifactKinds,
    plannedReviewCommentChanges,
    plannedReviewChangeScopes,
    plannedChangesAffectMachineResources,
    plannedChangesAffectTeamSharedResources,
    plannedChangesAffectManagedMachineInventory,
    plannedChangesAffectWorkflowTriggers,
    plannedChangesAffectWorkflowDefinitions,
    plannedChangesAffectWorkflowPluginSources,
    plannedChangesAffectAutomationRuns,
    plannedWorkflowDefinitionAutomationIds,
    plannedChangesAffectUsageQuery,
    plannedChangesAffectUsageAccounting,
    plannedSessionReadinessChanges,
    plannedSessionFollowSourceIds,
    type PlannedChangeActions,
} from './runtime/orchestration/changesPlanner';
import { applyPlannedChangeActions } from './runtime/orchestration/changesApplier';
import { runSocketReconnectCatchUpViaChanges } from './runtime/orchestration/socketReconnectViaChanges';
import {
    SessionDraftRuntimeHydrationGate,
    materializeVisibleExistingSessionDraft,
    materializeSessionDraftSocketWake,
    parseSessionDraftSocketWake,
} from './runtime/orchestration/sessionDraftSyncRuntime';
import { socketEmitWithAckFallback } from './engine/socket/socketEmitWithAckFallback';
import { publishPermissionModeToMetadata as publishPermissionModeToMetadataEngine } from './state/permissionModePublish';
import { publishAcpSessionModeOverrideToMetadata as publishAcpSessionModeOverrideToMetadataEngine } from './state/acpSessionModeOverridePublish';
import type { HomeCarrier } from '@/sync/runtime/homeCarrier';
import type { ResolvedServerScopedTransport } from '@/sync/runtime/orchestration/serverScopedRpc/resolveServerScopedTransport';
import { isRpcMethodNotFoundResult, RPC_ERROR_CODES, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import type { SessionCloudTranscriptObservationResultV1 } from '@happier-dev/protocol/sessions/messages/transcriptObservationV1';
import { sessionUsesCloudRuntime } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor-compat';
import { isRpcMethodNotAvailableError, isRpcMethodNotFoundError, readRpcErrorCode } from '@/sync/runtime/rpcErrors';
import { MessageAckResponseSchema, type MessageAckResponse } from '@happier-dev/protocol/updates';
import { resolveRuntimeFeatureDecisionOrThrow } from '@/sync/domains/features/featureDecisionInputs';
import { fetchAccountEncryptionMode } from '@/sync/api/account/apiAccountEncryptionMode';
import { createApiSessionDraftsTransport } from '@/sync/api/account/apiSessionDrafts';
import { createSessionDraftCipher, type SessionDraftContext } from '@/sync/encryption/sessionDraftEncryption';
import { createAuthoringMemoryCipher } from '@/sync/encryption/authoringMemoryEncryption';
import { resolveAccountScopedStorageContext } from '@/sync/encryption/accountStorageContext';
import { createApiProjectAccountRowsTransport, createUiProjectAccountRowsCodec } from '@/sync/api/account/apiProjectAccountRows';
import { createProjectAccountRowsSync } from '@/sync/engine/projects/projectAccountRowsSync';
import type { WorkspaceRefAccountMutation } from '@/sync/domains/workspaces/workspaceRefs';
import { createApiAuthoringMemoryTransport } from '@/sync/api/account/apiAuthoringMemory';
import { createAuthoringMemorySync, type AuthoringMemoryDelta } from '@/sync/engine/authoringMemory/authoringMemorySync';
import {
    markAccountSettingsHeadUnverified,
    readAccountSettingsChangedKeysForVersion,
    readRetainedAccountSettingsRawSnapshot,
    readRetainedAccountSettingsRaw,
} from '@/sync/engine/settings/accountSettingsRawSnapshot';
import { loadAuthoringMemoryProjection, saveAuthoringMemoryProjection } from '@/sync/domains/state/authoringMemoryPersistence';
import {
    configureSessionDraftRepository,
    ensureSessionDraftAddressesHydrated,
    ensureSessionDraftRepositoryHydrated,
    materializeExactSessionDraft,
    materializeExactSessionDraftWithScopedRuntime,
    retryPendingSessionDrafts,
} from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import type { SessionDraftAddressV2 } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import { runWithSessionDraftRepositoryScopedRuntime } from '@/sync/ops/sessionDrafts/runWithSessionDraftRepositoryScopedRuntime';
import { migrateLegacySessionDrafts } from '@/sync/domains/input/drafts/sessionDraftLegacyMigration';
import { removeRunnerCreatorCustodyForRemovedDraft } from '@/sync/domains/ephemeralRunner/runnerCreatorDraftRemoval';
import { publishMountedDiscussionChanges } from '@/sync/domains/discussions/discussionChangeWatch';
import { SESSION_USER_MESSAGE_DELIVERY_INTENT_META_KEY } from '@happier-dev/protocol/sessions/messages/sessionMessageMeta';
import { decideExternalSessionTranscriptRefreshApplicationV1, ExternalSessionRefreshCursorV1Schema, externalSessionTranscriptRefreshBindingsEqualV1, shouldResyncExternalSessionTranscriptReadAfterV1, type ExternalSessionTranscriptInvalidationV1 } from '@happier-dev/protocol/sessions/external/secureRefreshV1';
import { ExternalSessionOperationSharedPresentationV1Schema } from '@happier-dev/protocol/sessions/external/operationV1';
import { readPendingLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { hasRawComposerAttachmentSelectionV1, type HappierStructuredInputV1, type RawIngressStructuredInputV1 } from '@happier-dev/protocol/runtime/input/structuredInputV1';
import { SessionUserMessageSendResponseSchema } from '@happier-dev/protocol/sessions/userMessageRpc';
import type { PendingDeliveryBlockedReason } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { PendingResetStartSetInputV1Schema, type PendingRequestedActionV1, type PendingResetStartBindingV1, type PendingResetStartSetInputV1, type PendingResetStartSetResultV1 } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import type { ParticipantRecipientV1 } from '@happier-dev/protocol/messages/structured/participantMessageV1';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import type { ExternalSessionTranscriptRawMessageV1 } from '@happier-dev/protocol/sessions/external/daemonRpcV1';
import type { ExternalSessionsRpcErrorCode } from '@happier-dev/protocol/sessions/external/rpcErrorCodes';
import type { SessionSentSecretsUpdateV1 } from '@happier-dev/cli-common/sessionMetadata';
import type { SessionMetadataInactiveModelIntentExpectationV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { mayHaveRetainedPreviewEnrollmentV1, type AutomationDefinitionDetail, type AutomationV3ClearRunHistoryResponse, type AutomationV3RunListResponse, type AutomationV3Settings } from '@happier-dev/protocol/automations/automationApiV3';
import type { AccountSettingMutationV1 } from '@happier-dev/protocol/account/settings/accountSettingMutationV1';
import type { ProviderBoundModelRef } from '@happier-dev/protocol/providers/model-selection';
import { abortServerFetches, createServerFetchAtEndpoint, createServerFetchForActiveServer, StaleServerGenerationError, type ServerFetch, type ServerFetchOptions, type ServerResponseRequest } from './http/client';
import { isEmbedWindowContext } from '@/embed/isEmbedWindowContext';
import { clearEmbedMemoryStorage } from '@/sync/domains/state/persistenceStorage';
import { clearEmbedBrowserRecords } from '@/sync/domains/state/browserRecordStorage';
import { fetchEmbedSessionApprovalArtifacts } from '@/sync/domains/artifacts/embedSessionApprovalArtifacts';
import type { ComposerOptionsInputV1 } from '@happier-dev/protocol/embed';
import { createSessionAttachmentTransferRouting, type SessionAttachmentTransferContext } from '@/sync/domains/transfers/runtime/transferRuntime/families/sessionAttachmentTransfers';
import { isSessionContentReadable, readSessionContentAvailability } from '@/sync/domains/session/encryptedContentAvailability';
import { buildFailedHydrationUnavailableRenderablePatch } from './engine/sessions/sessionSnapshot';
import {
    buildUpdatedSessionFromSocketUpdate,
    fetchAndApplySessions,
    fetchAndApplyMessages,
    fetchAndApplyNewerMessages,
    fetchAndApplyOlderMessages,
    handleDeleteSessionSocketUpdate,
    handleNewMessageSocketUpdate,
} from './engine/sessions/syncSessions';
import {
    advanceOrdinarySessionListFrontier,
    EMPTY_ORDINARY_SESSION_LIST_FRONTIER,
    isOrdinarySessionListFrontierExhausted,
    resolveOrdinarySessionListContinuation,
    type OrdinarySessionListFrontier,
} from './engine/sessions/ordinarySessionListFrontier';
import {
    clearTargetWindowRequestEpochs,
    fetchAndApplyTargetWindowMessages,
} from './engine/sessions/fetchAndApplyTargetWindowMessages';
import { fetchAndApplyTranscriptRepair } from './engine/sessions/fetchAndApplyTranscriptRepair';
import { normalizeSessionId } from './domains/session/normalizeSessionId';
import { fetchAndApplySessionResultPreview } from './engine/sessions/fetchAndApplySessionResultPreview';
import {
    SessionMessagePageDecryptionError,
    SessionMessagePageResponseError,
    type SessionMessagesEncryption,
} from './engine/sessions/sessionMessagesPagePipeline';
import type { SessionTranscriptLoadIssue } from './store/domains/transcriptLoading';
import { fetchUserMessageHistoryPage, type FetchUserMessageHistoryPageResult } from './engine/sessions/fetchUserMessageHistoryPage';
import {
    createSessionTranscriptRetentionController,
    type HydratedContentRetention,
    type SessionTranscriptRetentionController,
} from './engine/sessions/sessionTranscriptRetention';
import { socketTranscriptStreamSegmentAssembler } from './engine/socket/socketTranscriptStreamSegmentAssembler';
import {
    readMountedSessionTranscriptConsumerSessionIdsForRetention,
    subscribeSessionTranscriptConsumerReleases,
} from './runtime/sessionRealtimeTranscriptConsumers';
import { resolveSessionMessageRouteId } from '@happier-dev/session-core/messages';
import { isSessionMessageRevisionHeld } from '@happier-dev/session-core/transcript';
import { readTranscriptIndex } from '@happier-dev/session-core/reducer';
import { resolveSessionListQueryPageDemand, type CompleteSessionListQueryCoverage, type SessionListQueryPageRequest } from './domains/session/listing/sessionListQueryController';
import { resolveSessionListQueryRowMembership } from './domains/session/listing/sessionListQuerySelection';
import { readMachineControlTargetForSession } from '@/sync/ops/sessionMachineTarget';
import { readSessionOwnerMetadataView, SESSION_OWNER_METADATA_PROJECTION } from './domains/session/readSessionOwnerMetadataView';
import { buildSessionOwnerMetadataUnavailableShell, projectSessionLayout1OwnerMetadata, readSessionLayout1OwnerMetadata } from './engine/sessions/readSessionLayout1OwnerProjection';
import { fetchAndApplySessionById, isSessionTeamAuthenticationRefusalCode } from './engine/sessions/sessionById';
import { buildSessionListQueryRequestBody, fetchSessionListPageCompat, looksLikeCurrentV2SessionNotFound404 } from './engine/sessions/sessionHttpCompat';
import { HOME_PERSONAL_SESSION_LIST_QUERY, readOrdinaryPart, SessionListPageOneRead } from './engine/sessions/sessionListPageOneRead';
import { readSessionListQueryReadEpoch } from './domains/session/listing/sessionListQueryInvalidation';
import { SESSION_LIST_PAGE_DEFAULT_LIMIT, supportsSessionListOrdinaryActiveRows, supportsSessionListOrdinaryPageV1, type SessionListQueryV1 } from '@happier-dev/protocol/sessions/listing/query';
import { getForkedTranscriptSnapshotCached, readForkedTranscriptLineage } from './domains/sessionFork/forkedTranscriptSnapshot';
import {
    computeForkedTranscriptHasMoreOlder,
    resolveNextForkedTranscriptLoadOlderRequest,
} from './domains/sessionFork/forkedTranscriptPaging';
import {
    assertPendingMessageProjectionTransportableV2,
    assertValidPendingMessageId,
    blockPendingDeliveryV2,
    deleteDiscardedPendingMessageV2,
    deletePendingMessageV2,
    dismissPendingDeliveryV2,
    discardPendingMessageV2,
    enqueuePendingMessageV2,
    type PendingMessageEnqueueResultV2,
    fetchAndApplyPendingMessagesV2,
    markPendingDeliveryHandledV2,
    reorderPendingMessagesV2,
    replayPersistedPendingOutboxForSession,
    resolvePendingMessageProjectionLocalIdV2,
    resolvePendingMutationIdentity,
    sendPendingDeliveryAsNewV2,
    retryPendingOutboxOperationV2,
    setPendingMessageSendState,
    restoreDiscardedPendingMessageV2,
    updatePendingMessageV2,
    type PendingMessageComposerAdmissionAcceptedFactV1,
    type PendingSnapshotReadBinding,
    updatePendingRequestedActionV2,
} from './engine/pending/pendingQueueV2';
import {
    isPendingOutboxProjectionForIdentity,
    pendingOutboxProjectionIdentityKey,
} from './engine/pending/pendingOutboxProjectionIdentity';
import {
    resolvePendingInputServerWireMode,
    shouldSchedulePendingOutboxTransportRetry,
    type PendingInputServerWireMode,
} from './engine/pending/pendingInputServerWireContract';
import {
    getServerFeaturesSnapshot,
    getCachedServerFeaturesSnapshot,
    expireServerFeaturesSnapshotForReconnect,
    refreshAuthenticatedServerFeaturesSnapshot,
    observePublicServerFeaturesFresh,
    primeServerFeaturesSnapshot,
    type ServerFeaturesSnapshot,
} from './api/capabilities/serverFeaturesClient';
import {
    dropSocketSessionWork,
    flushActivityUpdates as flushActivityUpdatesEngine,
    flushMachineActivityUpdates as flushMachineActivityUpdatesEngine,
    handleEphemeralSocketUpdate,
    handleTranscriptStreamSegmentSocketUpdate,
    handleUpdateContainer,
    handleSocketUpdate,
    parseEphemeralUpdate,
    parseUpdateContainer,
    type SocketSessionHydrationReason,
} from './engine/socket/socket';
import { isVersionSupported, MINIMUM_CLI_SESSION_USER_MESSAGE_RPC_VERSION } from '@/utils/system/versionUtils';
import { subscribeAppStateChange } from '@/utils/runtime/isRuntimeActive';

const SESSION_LIST_BACKGROUND_HYDRATION_SCROLL_SETTLE_MS = 180;


type LoadOlderMessagesOptions = Readonly<{
    limit?: number;
    authority?: ServerAccountRequestAuthority;
}>;

export type LoadTargetWindowMessagesTarget =
    | Readonly<{ kind: 'seq'; seq: number }>
    | Readonly<{ kind: 'route-message-id'; routeMessageId: string; seqHint: number }>;

export type LoadTargetWindowMessagesOptions = Readonly<{
    limit?: number;
    direction?: 'initial' | 'older' | 'newer';
    /** Continue this observed window without changing its route-target identity. */
    continuationWindowId?: string;
}>;

export type LoadTargetWindowMessagesResult = Readonly<{
    status: 'loaded' | 'not_found' | 'skipped_missing_session' | 'stale' | 'not_ready' | 'retryable_error';
    windowId: string;
    targetSeq: number;
    targetPresent: boolean;
    rawSeqs: readonly number[];
    appliedSeqs: readonly number[];
    olderCursor: number | null;
    newerCursor: number | null;
    hasMoreOlder: boolean | null;
    hasMoreNewer: boolean | null;
}>;

function isRetryableTargetWindowLoadError(error: unknown): boolean {
    return error instanceof SessionMessagePageDecryptionError
        || isTransientConnectivityError(error)
        || isSocketIoAckTimeoutError(error);
}

/**
 * Typed daemon answers that elapsed time cannot change: the Agent is unavailable,
 * it answered with a fault (for example session data it could not read), the
 * format is unsupported, or the request itself was invalid. They settle into the
 * visible read issue; existing Machine/authority changes or the person's Retry
 * invalidate the transcript again. `agent_timeout`, `machine_offline` and
 * `internal_error` keep the timed recovery unless the daemon marks them terminal.
 */
const SETTLED_EXTERNAL_TRANSCRIPT_ERROR_CODES: ReadonlySet<ExternalSessionsRpcErrorCode> = new Set<ExternalSessionsRpcErrorCode>([
    'agent_unavailable', 'agent_error', 'agent_format_unsupported', 'invalid_request',
]);

class ExternalSessionTranscriptRpcError extends Error {
    get retryable(): boolean {
        return this.terminalHint !== false && !SETTLED_EXTERNAL_TRANSCRIPT_ERROR_CODES.has(this.code);
    }

    readonly code: ExternalSessionsRpcErrorCode;
    private readonly terminalHint: boolean | undefined;

    constructor(failure: Readonly<{ errorCode: ExternalSessionsRpcErrorCode; error: string; retryable?: unknown }>) {
        super(failure.error);
        this.name = 'ExternalSessionTranscriptRpcError';
        this.code = failure.errorCode;
        // The daemon's optional hint can only make a failure terminal here; a
        // `retryable: true` Agent fault still settles (a person may retry it).
        this.terminalHint = failure.retryable === false ? false : undefined;
    }
}

function projectSessionTranscriptReadFailure(error: unknown): Extract<SessionTranscriptLoadIssue, { kind: 'read_failed' }> {
    if (error instanceof ExternalSessionTranscriptRpcError) {
        return { kind: 'read_failed', errorCode: error.code };
    }
    if (error instanceof SessionMessagePageResponseError) {
        return {
            kind: 'read_failed',
            errorCode: error.code,
            ...(error.status !== undefined ? { httpStatus: error.status } : {}),
        };
    }
    if (error instanceof SessionMessagePageDecryptionError) {
        return { kind: 'read_failed', errorCode: 'decryption_failed' };
    }
    const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        ? error.code
        : null;
    if (code === 'session_encryption_not_found' || code === 'scoped_session_encryption_unavailable') {
        return { kind: 'read_failed', errorCode: code };
    }
    const rpcErrorCode = readRpcErrorCode(error);
    if (rpcErrorCode) {
        return { kind: 'read_failed', errorCode: 'rpc_error', causeCode: rpcErrorCode };
    }
    if (error instanceof HappyError && error.status !== undefined) {
        return {
            kind: 'read_failed',
            errorCode: 'http_error',
            httpStatus: error.status,
            ...(code ? { causeCode: code } : {}),
        };
    }
    if (isTransientConnectivityError(error)) {
        return { kind: 'read_failed', errorCode: 'network_error' };
    }
    if (code) {
        return { kind: 'read_failed', errorCode: 'request_failed', causeCode: code };
    }
    return { kind: 'read_failed', errorCode: 'internal_error' };
}

function logSessionTranscriptReadFailure(sessionId: string, error: unknown, issue: SessionTranscriptLoadIssue): void {
    const stage = error instanceof SessionMessagePageResponseError
        ? error.stage
        : error instanceof SessionMessagePageDecryptionError
            ? 'decrypt'
            : error && typeof error === 'object' && 'code' in error
                && (error.code === 'session_encryption_not_found' || error.code === 'scoped_session_encryption_unavailable')
                ? 'reader'
                : 'fetch_messages';
    const cause = error instanceof SessionMessagePageResponseError || error instanceof SessionMessagePageDecryptionError
        ? error.cause
        : undefined;
    const details = error instanceof Error ? `${error.name}: ${error.message}` : `non-Error ${typeof error}`;
    const causeDetails = cause instanceof Error ? ` cause=${cause.name}: ${cause.message}` : '';
    log.log(`Transcript read failed for ${sessionId}: stage=${stage} code=${issue.kind === 'read_failed' ? issue.errorCode : issue.kind}`
        + `${issue.kind === 'read_failed' && issue.httpStatus !== undefined ? ` httpStatus=${issue.httpStatus}` : ''}`
        + `${issue.kind === 'read_failed' && issue.causeCode ? ` causeCode=${issue.causeCode}` : ''}`
        + ` error=${details}${causeDetails}`);
}

function createSessionMessageSubmitFailureError(
    result: Pick<SubmitSessionUserMessageResult, 'errorCode' | 'errorMessage' | 'errorDetail' | 'wakeFailureReceipt'>,
    fallbackMessage: string,
): Error {
    const { errorCode, errorMessage, errorDetail, wakeFailureReceipt } = result;
    const resolvedMessage = errorCode === 'action-conflict'
        ? t('session.pendingMessages.errors.actionConflict')
        : errorMessage ?? fallbackMessage;
    if (!errorCode) return new Error(resolvedMessage);
    return Object.assign(new Error(resolvedMessage, {
        cause: { ok: false, errorCode, error: resolvedMessage },
    }), { code: errorCode, ...(wakeFailureReceipt ? { details: wakeFailureReceipt } : errorDetail ? { details: { errorDetail } } : {}) });
}

type SyncSocketSessionHydrationReason = SocketSessionHydrationReason;

/**
 * The Session-reader source a pending owner hands its sealers. The mounted Sync's Account
 * owner answers synchronously; a captured Account authority hydrates the Session's reader
 * on demand (`createScopedSessionEncryptionSource`).
 */
type PendingQueueOwnerEncryption = Readonly<{
    getSessionEncryption: (sessionId: string) => SessionEncryption | null | Promise<SessionEncryption | null>;
}>;

type PendingQueueOwner = Readonly<{
    readBinding?: PendingSnapshotReadBinding;
    outboxScope: ServerAccountScope;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    isCurrent: () => boolean | Promise<boolean>;
    encryption: PendingQueueOwnerEncryption | null;
    wakeProofCredentials?: AuthCredentials | null;
    release: () => Promise<void>;
}>;

function resolveSessionMessagesPageSize(options?: LoadOlderMessagesOptions): number {
    const optionLimit = options?.limit;
    if (typeof optionLimit === 'number' && Number.isFinite(optionLimit)) {
        return Math.max(1, Math.trunc(optionLimit));
    }
    return SESSION_MESSAGES_PAGE_SIZE;
}

export type SessionViewportSource = 'default' | 'observed';

export type SessionViewportAnchorKind = 'message' | 'toolGroup' | 'item';

export type SessionViewportAnchorSnapshot = Readonly<{
    kind: SessionViewportAnchorKind;
    messageId?: string | null;
    itemId: string;
    itemOffsetPx: number;
    capturedAtMs: number;
    seq?: number | null;
}>;

export type SessionViewportSnapshot = Readonly<{
    isPinned: boolean;
    offsetY: number;
    anchor?: SessionViewportAnchorSnapshot | null;
    lastUpdatedAt: number;
    source: SessionViewportSource;
}>;

export type SessionViewportChangeState = Readonly<{
    isPinned: boolean;
    /** Omitted/non-finite means the detached position is not yet known. */
    offsetY?: number;
    shouldRestoreViewport?: boolean;
    shouldPersistViewport?: boolean;
    anchor?: SessionViewportAnchorSnapshot | null;
}>;

function isSessionViewportAnchorKind(value: unknown): value is SessionViewportAnchorKind {
    return value === 'message' || value === 'toolGroup' || value === 'item';
}

function sanitizeSessionViewportAnchor(value: unknown): SessionViewportAnchorSnapshot | null {
    if (!value || typeof value !== 'object') return null;
    const candidate = value as Partial<Record<keyof SessionViewportAnchorSnapshot, unknown>>;
    if (!isSessionViewportAnchorKind(candidate.kind)) return null;
    if (typeof candidate.itemId !== 'string') return null;
    const itemId = candidate.itemId.trim();
    if (!itemId) return null;
    const messageId = candidate.messageId;
    if (messageId != null && (typeof messageId !== 'string' || !messageId.trim())) return null;
    const seq = typeof candidate.seq === 'number' && Number.isFinite(candidate.seq)
        ? Math.trunc(candidate.seq)
        : null;
    if (typeof candidate.itemOffsetPx !== 'number' || !Number.isFinite(candidate.itemOffsetPx)) return null;
    if (typeof candidate.capturedAtMs !== 'number' || !Number.isFinite(candidate.capturedAtMs) || candidate.capturedAtMs < 0) return null;

    return {
        kind: candidate.kind,
        ...(typeof messageId === 'string' ? { messageId: messageId.trim() } : {}),
        ...(seq != null ? { seq } : {}),
        itemId,
        itemOffsetPx: candidate.itemOffsetPx,
        capturedAtMs: candidate.capturedAtMs,
    };
}

type SessionMessagesScope = 'main' | 'sidechain';

export type SyncMessageTransport = Readonly<{
    emitWithAck: <T = unknown>(event: string, payload: unknown, opts?: { timeoutMs?: number | null }) => Promise<T>;
    send: (event: string, payload: unknown) => unknown;
}>;

function createDefaultMessageTransport(): SyncMessageTransport {
    return {
        emitWithAck: <T>(event: string, payload: unknown, opts?: { timeoutMs?: number | null }) =>
            apiSocket.emitWithAck<T>(event, payload, opts),
        send: (event: string, payload: unknown) => apiSocket.send(event, payload),
    };
}

/** A settled definition read; the rows it could not read stay named beside the ones it loaded. */
function availableAutomationDefinitionRead(unavailableAutomations: readonly AutomationDefinitionUnavailableRow[]) {
    return unavailableAutomations.length > 0 ? { kind: 'available' as const, unavailableAutomations } : { kind: 'available' as const };
}

function shouldRetrySyncInvalidation(error: unknown): boolean {
    if (error instanceof ExternalSessionTranscriptRpcError && !error.retryable) return false;
    return shouldRetryError(error);
}

function classifyRouteHydrationErrorCause(error: unknown): SessionRouteHydrationRetryCause {
    return isTransientConnectivityError(error) ? 'server_unavailable' : 'unknown';
}

function isServerSwitchAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === 'ServerFetchAbortedForServerSwitchError';
}

function buildSessionByIdHydrationInFlightKey(sessionId: string, serverId?: string): string {
    return `${String(serverId ?? '').trim()}\n${sessionId}`;
}

function isFallbackSafeSessionUserMessageRpcError(error: unknown): boolean {
    // Fallback here is compatibility with older daemons / preview CLIs that may expose
    // the active-session send surface under a different method set or during reconnect churn.
    // A parsed runtime result is a target decision, not a transport failure; its error prose
    // must not reopen the legacy writer.
    if (error instanceof HappyError && typeof error.code === 'string' && error.code.trim().length > 0) {
        return false;
    }
    if (isRpcMethodNotAvailableError(error) || readRpcErrorCode(error) === RPC_ERROR_CODES.METHOD_NOT_FOUND) {
        return true;
    }

    if (isTransientConnectivityError(error)) {
        return true;
    }

    const errorMessage = error instanceof Error ? error.message : String(error ?? '');
    return errorMessage === 'Method not found';
}

function canUseSessionUserMessageRuntimeRpc(
    session: Session | null | undefined,
): boolean {
    const metadata = session ? readSessionOwnerMetadataView(session) : null;
    const cliVersion = typeof metadata?.version === 'string'
        ? metadata.version.trim()
        : '';
    if (cliVersion.length === 0) {
        return true;
    }
    return isVersionSupported(cliVersion, MINIMUM_CLI_SESSION_USER_MESSAGE_RPC_VERSION);
}

function composerAttachmentRuntimeRequiredError(): HappyError {
    return new HappyError(
        'Composer attachments require the active-session runtime',
        false,
        {
            kind: 'server',
            code: 'session_user_message_composer_attachments_runtime_required',
        },
    );
}

function readExternalSessionLinkFromSession(
    session: Session | null | undefined,
): ExternalSessionLink | null {
    return session ? readSessionConversationLink(storage.getState(), session) : null;
}

function ensureSessionRuntimeAfterCommittedPrompt(params: Readonly<{
    sessionId: string;
    session: Session;
    seq: number;
    tag: string;
    serverId?: string | null;
    accountLifetime?: ServerAccountScopeLifetime;
}>): void {
    if (params.accountLifetime && !params.accountLifetime.isCurrent()) return;
    const controlTarget = params.accountLifetime
        ? null
        : readMachineControlTargetForSession(params.sessionId);
    const metadata = readSessionOwnerMetadataView(params.session);
    const machineId = params.accountLifetime
        ? normalizeNonEmptyString(metadata?.machineId)
        : normalizeNonEmptyString(controlTarget?.machineId) ?? normalizeNonEmptyString(metadata?.machineId);
    const directory = params.accountLifetime
        ? normalizeNonEmptyString(metadata?.path)
        : normalizeNonEmptyString(controlTarget?.basePath) ?? normalizeNonEmptyString(metadata?.path);
    if (!machineId || !directory) return;

    const resumeOptions = getPendingQueueWakeResumeOptions({
        sessionId: params.sessionId,
        session: params.session,
        resumeCapabilityOptions: params.accountLifetime
            ? {}
            : { accountSettings: storage.getState().settings },
        resumeTargetOverride: { machineId, directory },
    });
    if (!resumeOptions) return;
    if (params.accountLifetime && !params.accountLifetime.isCurrent()) return;

    fireAndForget(
        ensureSessionRuntimeForPendingInput({
            ...resumeOptions,
            initialTranscriptAfterSeq: Math.max(0, params.seq - 1),
            ...(params.serverId ? { serverId: params.serverId } : {}),
            ...(params.accountLifetime ? { accountLifetime: params.accountLifetime } : {}),
        }),
        { tag: params.tag },
    );
}

function normalizeScopedServerId(value: unknown): string | undefined {
    const serverId = String(value ?? '').trim();
    return serverId || undefined;
}

function isKnownServerId(serverId: string, activeServerId: string | undefined): boolean {
    return areServerProfileIdentifiersEquivalent(serverId, activeServerId) || getServerProfileById(serverId) !== null;
}

function resolveMessageRouteHydrationServerId(
    sessionId: string,
    explicitServerIdRaw: unknown,
    appliedServerIdRaw?: unknown,
): string | undefined {
    // A live Sync owns a prepared Home independently of profile selection.
    // Only cold callers with no prepared target retain the selected-Home
    // fallback needed before Sync has applied its first connection.
    const activeServerId = normalizeScopedServerId(appliedServerIdRaw)
        ?? normalizeScopedServerId(getActiveServerSnapshot().serverId);
    const explicitServerId = normalizeScopedServerId(explicitServerIdRaw);
    if (explicitServerId) {
        return explicitServerId;
    }

    const cachedServerId = normalizeScopedServerId(resolveServerIdForSessionIdFromLocalCache(sessionId));
    if (cachedServerId && isKnownServerId(cachedServerId, activeServerId)) {
        return cachedServerId;
    }

    return activeServerId;
}

/**
 * The locally known Session row for one exact Home, or `null`.
 *
 * Exact equality is required rather than profile-identifier equivalence because
 * the pending owner uses this row as the Home's own Session facts: a row that
 * does not name this exact Home cannot stand in for it.
 */
function readExactServerScopedSession(sessionId: string, serverId: string): Session | null {
    const session = storage.getState().sessions[sessionId];
    if (!session || session.id !== sessionId) return null;
    return session.serverId && session.serverId === serverId ? session : null;
}

export type SendPendingMessageNowResult =
    | Readonly<{
        type: 'committed';
        persistence: Extract<SubmitPersistence, 'transcript_committed' | 'provider_direct'>;
        providerAcceptancePending?: boolean;
    }>
    | Readonly<{ type: 'retry_scheduled' }>;

export type SendPendingMessageNowDeliveryIntent =
    | 'steer_now'
    | 'interrupt_and_send';

type PendingQueueOwnerOptions = Readonly<{
    serverId?: string | null;
    accountLifetime?: ServerAccountScopeLifetime;
}>;

function sanitizePendingMessageMetaForExplicitSubmit(rawRecord: unknown): Record<string, unknown> | undefined {
    const parsed = OutgoingUserTextRecordSchema.safeParse(rawRecord);
    if (!parsed.success) {
        return undefined;
    }
    const meta = parsed.data.meta;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
        return undefined;
    }

    const sanitized = { ...(meta as Record<string, unknown>) };
    delete sanitized[SESSION_USER_MESSAGE_DELIVERY_INTENT_META_KEY];
    return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

/** A no-ack send waits this long for a stale endpoint verdict, then sends and keeps its retry. */
const USER_SEND_NO_ACK_AUTH_PROBE_WAIT_MS = 750;

async function waitForEndpointProbeToSettle(
    supervisor: ManagedEndpointSupervisor,
    timeoutMs: number,
): Promise<ManagedEndpointSupervisorState> {
    const current = supervisor.getState();
    if (current.phase !== 'connecting' || timeoutMs <= 0) {
        return current;
    }

    return await new Promise<ManagedEndpointSupervisorState>((resolve) => {
        let unsubscribe: (() => void) | null = null;
        let timeout: ReturnType<typeof setTimeout> | null = null;
        let cleanupBeforeSubscribeReturned = false;
        const cleanup = (): void => {
            if (timeout) {
                clearTimeout(timeout);
                timeout = null;
            }
            if (unsubscribe) {
                unsubscribe();
                unsubscribe = null;
                return;
            }
            cleanupBeforeSubscribeReturned = true;
        };

        timeout = setTimeout(() => {
            cleanup();
            resolve(supervisor.getState());
        }, Math.max(0, timeoutMs));

        unsubscribe = supervisor.subscribe((state) => {
            if (state.phase === 'connecting') {
                return;
            }
            cleanup();
            resolve(state);
        });
        if (cleanupBeforeSubscribeReturned && unsubscribe) {
            unsubscribe();
            unsubscribe = null;
        }
    });
}

function readOptionalSessionMetadataString(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

type FetchSessionsOptions = Readonly<{
    discoverMetadataUpgrades?: boolean;
    refreshOrganization?: true;
    awaitSessionListHydration?: boolean;
    requiredHydrationSessionIds?: ReadonlyArray<string>;
    prioritizeSessionIds?: ReadonlyArray<string>;
    mode?: 'replace' | 'append';
}>;

type FetchSessionsResult = Awaited<ReturnType<typeof fetchAndApplySessions>>;

function canShareFetchSessionsInFlight(options?: FetchSessionsOptions): boolean {
    return options?.awaitSessionListHydration !== true
        && (options?.requiredHydrationSessionIds?.length ?? 0) === 0
        && (options?.prioritizeSessionIds?.length ?? 0) === 0
        && options?.mode !== 'append';
}

type SessionOrganizationSyncState = Pick<
    ReturnType<typeof storage.getState>,
    | 'sessionOrganizationSchemaVersionByServerId'
    | 'sessionOrganizationSnapshotVersionByServerId'
    | 'sessionOrganizationPinsBySessionKey'
    | 'sessionOrganizationFoldersByFolderKey'
    | 'sessionOrganizationFolderAssignmentsBySessionKey'
    | 'sessionOrganizationTagsByTagKey'
    | 'sessionOrganizationTagAssignmentsBySessionKey'
    | 'sessionOrganizationAttentionStandingsBySessionKey'
    | 'sessionOrganizationAppearancesBySessionKey'
    | 'sessionOrganizationSessionAppearancesSupportedByServerId'
    | 'sessionOrganizationOrderEntriesByScopeKey'
    | 'sessionOrganizationLabelsByLabelKey'
    | 'localSettings'
>;

/** Every personal pin a refresh hydrates: the Account's list and rail pins, then this device's phone-bar Bots. */
function resolvePinnedSessionIdsForServer(state: SessionOrganizationSyncState, serverId: string | null): string[] {
    const normalizedServerId = typeof serverId === 'string' && serverId.trim().length > 0 ? serverId.trim() : null;
    if (!normalizedServerId) return [];
    return [...buildSessionOrganizationProjection({
        schemaVersionByServerId: state.sessionOrganizationSchemaVersionByServerId,
        snapshotVersionByServerId: state.sessionOrganizationSnapshotVersionByServerId,
        pinsBySessionKey: state.sessionOrganizationPinsBySessionKey,
        foldersByFolderKey: state.sessionOrganizationFoldersByFolderKey,
        folderAssignmentsBySessionKey: state.sessionOrganizationFolderAssignmentsBySessionKey,
        tagsByTagKey: state.sessionOrganizationTagsByTagKey,
        tagAssignmentsBySessionKey: state.sessionOrganizationTagAssignmentsBySessionKey,
        attentionStandingsBySessionKey: state.sessionOrganizationAttentionStandingsBySessionKey,
        appearancesBySessionKey: state.sessionOrganizationAppearancesBySessionKey,
        sessionAppearancesSupportedByServerId: state.sessionOrganizationSessionAppearancesSupportedByServerId,
        orderEntriesByScopeKey: state.sessionOrganizationOrderEntriesByScopeKey,
        labelsByLabelKey: state.sessionOrganizationLabelsByLabelKey,
    }, normalizedServerId).orderedPinSessionIds,
    ...readPhonePinnedBotSessionIds(readNavigationSurfacePlacements(state.localSettings), normalizedServerId)];
}

type AckedOutboundUserMessageCommitInput = Readonly<{
    sessionId: string;
    localId: string | null;
    createdAt: number;
    rawRecord: RawRecord;
    ack: Readonly<{
        id: string;
        seq: number;
    }>;
    removePending?: boolean;
}>;

/**
 * Outcome of the changes-based resume catch-up.
 *
 * `refreshedByCatchUp` records which whole-list refreshes the catch-up already completed for this resume so the
 * resume tail does not issue the same full refresh a second time. Without it a foreground resume runs two
 * complete catch-up waves: the catch-up's own `invalidate.sessions`/`invalidate.machines`, and then the
 * socket-offline recovery block in `resumeSync`.
 */
type ResumeViaChangesOutcome = Readonly<{
    status: 'ok' | 'fallback' | 'aborted';
    refreshedByCatchUp: Readonly<{ sessions: boolean; machines: boolean; projectAccountRows: boolean }>;
}>;

export type SessionSystemRecordRuntime = Readonly<{
    scope: ServerAccountScope;
    request: ServerAccountRequestAuthority['request'];
    repository: SessionSystemRecordRepository;
    /**
     * The exact Session row the store holds for this address. The runtime reads it from
     * `storage.getState().sessions`, so this is the store projection, not the raw fetch payload.
     */
    session: Session;
    contentContext: SessionStoredContentContext | null;
    /** Read the exact current Session projection without trusting a same-id row from another Home. */
    readSession(): Session | null;
    /** Read the current canonical Session key context without rehydrating the Session. */
    readContentContext(): SessionStoredContentContext | null;
    isCurrent(): boolean;
}>;

type SessionRealtimeHomeScope = Readonly<{
    serverId: string;
    encryption: Encryption | null;
    credentials: AuthCredentials;
    isCurrent: () => boolean;
}>;

type HomeSessionMessageRefreshOptions = Readonly<{
    authority?: ServerAccountRequestAuthority;
    /** Captured exact-Account callers can read a Home other than the active Home. */
    scopeCurrentness?: () => boolean;
    /** Start the shared retry cycle without waiting for an unbounded background retry. */
    awaitQueue?: boolean;
    /** Best-effort readers wait for one attempt only; the queue keeps retrying behind them. */
    settleOnFirstAttempt?: boolean;
}>;

function throwForFailedSessionRouteHydration(result: EnsureSessionVisibleForRouteResult): void {
    if (result.kind === 'available') return;
    const errorCode = result.kind === 'awaiting_push'
        ? result.errorCode
        : result.errorCode ?? result.cause;
    throwForFailedSessionHydration({ ok: false, session: null, errorCode });
}

/** The Account inventories a launch reads once its destination is usable, unless a surface waits for one. */
export type AccountInventory = 'sessions' | 'machines' | 'projectRows' | 'authoringMemory';

class Sync {

        encryption: Encryption | null = null;
        serverID!: string;
        anonID!: string;
        private credentials: AuthCredentials | null = null;
        private appliedServerTarget: SyncServerTarget | null = null;
        /** The Home whose saved rows were shown before any connection existed. */
        private locallyHydratedTarget: SyncServerTarget | null = null;
        private embedSessionScope: (SyncEmbedSessionOptions & {
            /** The last control change this frame made. The Session's own options arrive with its owner metadata. */
            composerOptionsInput?: ComposerOptionsInputV1 | null;
            fullSnapshot?: Promise<'applied' | 'superseded' | 'stopped'>;
        } & Readonly<{
            request: ServerResponseRequest;
            controller: AbortController;
            approvalsSync: InvalidateSync;
        }>) | null = null;
        private embedFeaturesSnapshot: ServerFeaturesSnapshot = { status: 'unsupported', reason: 'endpoint_missing' };
        private readonly requestViaConfiguredSocket: ServerFetch = createConfiguredSocketRequest({
            readEmbedRequest: () => this.embedSessionScope?.request ?? null,
            isEmbedWindow: isEmbedWindowContext,
            socket: {
                request: (path, init, options) => apiSocket.request(path, init, options),
                getAccountEncryptionObservationBinding: credentials => apiSocket.getAccountEncryptionObservationBinding(credentials),
            },
        });
        private pauseController = new PauseController();
        private bootstrapPauseWaitController: AbortController | null = null;
        private userRequestLeaseOwner = userRequestLeaseOwner;
        private activeEndpointSupervisor: ManagedEndpointSupervisor | null = null;
      private syncTuning: SyncTuning = loadSyncTuning();
      private resumeInFlight: Promise<void> | null = null;
      private resumeWaitController: AbortController | null = null;
      private manualResumeGeneration = 0;
      private changesCatchUpQueuedAfterResume: number | 'unknown' | null = null;
      private pendingOutboxRearmInFlightByScope = new Map<string, Promise<void>>();
      private readonly usesPersistentDesktopSync = isDesktopHost();
      private isForeground = this.usesPersistentDesktopSync || AppState.currentState === 'active';
      public encryptionCache = new EncryptionCache();
      private sessionDraftSyncEnabled = false;
      private sessionDraftFlushSync: InvalidateSync | null = null;
      private sessionDraftSnapshotIncomplete = false;
      private sessionDraftSnapshotPasses = 0;
      private sessionDraftRepositoryConfiguredScope: ServerAccountScope | null = null;
      /**
       * The inputs the configured draft runtime (cipher, transport, flush retry) closes over. While
       * they are unchanged and still current, re-resolving the same Account mode keeps that runtime
       * and its cipher identity, so admitted Account drafts are not decrypted again.
       */
      private sessionDraftRepositoryConfiguration: Readonly<{
          credentials: AuthCredentials;
          accountMode: 'plain' | 'e2ee';
          syncEnabled: boolean;
          isCurrent: () => boolean;
      }> | null = null;
      private authoringMemoryRuntime: Promise<ReturnType<typeof createAuthoringMemorySync>> | null = null;
      private projectAccountRowsRuntime: Promise<ReturnType<typeof createProjectAccountRowsSync>> | null = null;
      private readonly sessionDraftRuntimeHydrationGate = new SessionDraftRuntimeHydrationGate();
      private readonly sessionDraftNewSessionHydrationGate = new SessionDraftRuntimeHydrationGate();
      private readonly sessionDraftCollectionObservers = new Set<object>();
      private readonly sessionDraftRuntimePreparationGate = new SessionDraftRuntimeHydrationGate();
      private readonly sessionSystemRecordRepositories = new Map<string, SessionSystemRecordRepository>();
    private sessionsSync: InvalidateSync;
    private sessionOrganizationRecovery: Readonly<{ target: SyncServerTarget }> | null = null;
    private metadataUpgradeDiscovery = new SessionMetadataUpgradeDiscovery();
    private teamLabelEnvelopeSync: InvalidateSync;
    private teamResourceEnvelopeSync: InvalidateSync;
    private bootstrapEnvelopeRepairProfile: {
        isCurrent: () => boolean;
        acceptsProfile: boolean;
        ready: Promise<unknown>;
        changes: Partial<Record<keyof AccountEnvelopeRepairCandidatesV1, true>>;
        candidates?: AccountEnvelopeRepairCandidatesV1;
    } | null = null;
    private pendingResourceEnvelopeRepair: { scope: ServerAccountScope; candidates: AccountEnvelopeRepairCandidatesV1 } | null | undefined;
    private fetchSessionsInFlight: {
        isCurrent: () => boolean;
        promise: Promise<FetchSessionsResult | undefined>;
    } | null = null;
    private fetchMoreSessionsInFlight: Promise<void> | null = null;
    private ordinarySessionListFrontier = EMPTY_ORDINARY_SESSION_LIST_FRONTIER;
    private latestOrdinarySessionListHeadRead: object | null = null;
    private sessionListScrollActiveUntilMs = 0;
    private sessionListScrollSettleTimer: ReturnType<typeof setTimeout> | null = null;
    private sessionListScrollIdleResolvers: Array<() => void> = [];
    private messagesSync = new Map<string, InvalidateSync & {
        stageInitialPage: (read: () => SessionMessagesPageV1 | undefined) => void;
    }>();
    private readonly sessionTranscriptReadControllers = new Map<string, Set<AbortController>>();
    private activeServerSessionIds = new Set<string>();
    private hasFetchedSessionsSnapshotForActiveServer = false;
    /** The cold load's one list read for both page-one memberships (ordinary and query). */
    private readonly sessionListPageOne = new SessionListPageOneRead();
    private serverScopeGeneration = 0;
    private appliedPendingQueueOwner: {
        binding: object;
        credentials: AuthCredentials | null;
        encryption: PendingQueueOwnerEncryption | null;
        owner: PendingQueueOwner;
    } | null = null;
    private sessionListSnapshotGeneration = 0;
    /** Full Session list reads started and not yet settled; a generation bump retires them. */
    private sessionListSnapshotReadsInFlight = 0;
    private bootstrapForegroundReady: Readonly<{ route: Promise<void>; base: Promise<void> }> | null = null;
    private readonly accountInventoryReaders = new Map<AccountInventory, number>();
    private readonly accountInventoryDemands = new Map<AccountInventory, { demanded: Promise<void>; admit: () => void }>();
    private readonly initialChangesCursor = new InitialChangesCursor();
    private pendingInitialChangesCursorPrefetch: AbortController | null = null;
    private managedTargetBackfillLifetime: ServerAccountScopeLifetime | null = null;
      private sessionByIdHydrationInFlight = new Map<string, SessionReadInFlightEntry>();
      private readonly hostedSystemSessionEnsurer = createHostedSystemSessionEnsurer({
          fetchAccountEncryptionCurrentness: (credentials, request) =>
              fetchAccountEncryptionCurrentness(credentials, { request }),
          randomBytes: getRandomBytes,
          request: (path, init, options) => this.requestViaConfiguredSocket(path, init, { ...options, includeAuth: false }),
          hydrate: (sessionId, authority) => this.ensureSessionVisibleForMessageRoute(sessionId, {
              forceRefresh: true,
              authority,
          }),
          isScopeCurrent: (scopeKey) => {
              const current = getActiveServerAccountScope();
              return Boolean(current && serverAccountScopeKeySuffix(current) === scopeKey);
          },
      });
      private sessionReceivedMessages = new Map<string, Map<string, number>>();
      // Tail-reset discontinuity walks (MAIN chain only) — see sessionMessagesTailDiscontinuity.ts.
      private sessionMessagesTailDiscontinuityBySessionId = new Map<string, SessionMessagesTailDiscontinuity>();
      private sessionMessagesWindowStateBySessionId = new Map<string, SessionMessagesWindowState>();
      private sessionMessagesBeforeSeqByKey = new Map<string, number>();
      private sessionMessagesHasMoreOlderByKey = new Map<string, boolean>();
      private sessionMessagesFetchLatestInFlightByKey = new Set<string>();
      private sessionMessagesFetchedLatestByKey = new Map<string, number>();
      private sessionMessagesLoadingOlderByKey = new Set<string>();
      private deferredMessagesFetchSessionIds = new Set<string>();
      private sessionMessagesLoadingNewerByKey = new Set<string>();
      private sessionMessagesPaginationSupportedByKey = new Map<string, boolean>();
      private externalSessionOlderCursorBySessionId = new Map<string, string | null>();
      private externalSessionHasMoreOlderBySessionId = new Map<string, boolean>();
      private externalSessionTailStateBySessionId = new Map<string, {
          cursor: string | null;
          readonly recoveryRequired: boolean;
          lastSourceMessageIds?: readonly string[];
      }>();
      private externalSessionTailCursorListenersBySessionId =
          new Map<string, Set<() => void>>();
      private transcriptAuthorityKeyBySessionId = new Map<string, string>();
      // A replacement outcome proves this exact authority is no longer readable.
      // This is only a currentness fence until session metadata resolves another authority.
      private externalSessionTranscriptFenceAuthorityKeyBySessionId = new Map<string, string>();
      private sessionViewport = new Map<string, SessionViewportSnapshot>();
      private deferredForwardLoadingSessions = new Set<string>();
      private sessionTranscriptRetention!: SessionTranscriptRetentionController;
      private artifactBodyRetention!: HydratedContentRetention;

      static retainArtifactBodies(sync: Sync, ids: readonly string[], lifetime: ServerAccountScopeLifetime): (() => void) | undefined {
          if (!lifetime.isCurrent()) return;
          const release = sync.artifactBodyRetention.retain(ids);
          const retirement = lifetime.onRetire(release);
          return () => { retirement.dispose(); release(); };
      }
      private sessionDataKeys = new Map<string, Uint8Array>(); // Store session data encryption keys internally
      private sessionDataKeyEnvelopes = new Map<string, string>(); // Track wrapped DEK envelopes so unchanged keys can be reused safely
      private machineDataKeys = new Map<string, MachineDataKeyCacheEntry>(); // Unwrapped machine data keys + the envelope each came from, so an unchanged envelope is never re-opened
      private machineRecipientChangeCursors = new Map<string, number>();
      private artifactDataKeys: ArtifactDataKeyCache = new Map(); // Unwrapped artifact data keys + the envelope each came from, so an unchanged envelope is never re-opened
      private artifactBodyHydrations = createScopedBatchResolutionSingleFlight<PromiseSettledResult<void>>();
    private settingsSync: InvalidateSync;
    /** Aborted when this Account is left, so the settings queue goes on with the next one. */
    private settingsLifetime = new AbortController();
    private settingsUpgradeOpening: AccountSettingsUpgradeOpening = { state: 'pending' };
    private profileSync: InvalidateSync;
    private machinesSync: InvalidateSync;
    private machineCensusValidator: { value: string; isCurrent(): boolean } | null = null;
    // Selection belongs to the incumbent invalidation queue; null demands discovery.
    private machineRefreshIds: Set<string> | null = null;
    private nativeUpdateSync: ViewDemandSync;
    private artifactsSync: InvalidateSync;
    // Exact repairs and mounted censuses are independent demands on this queue:
    // a narrow census does not cover an arbitrary changed Artifact id.
    private artifactRefreshIds = new Set<string>();
    /**
     * `load` is the scope's first acquisition (reset, bootstrap): a selection already acquired or being
     * read in this scope is not read again. `refresh` (resume, socket repair, failure) reads every census.
     */
    private artifactInventoryRefreshPending: false | 'load' | 'refresh' = 'load';
    /** Consumer selections admitted since the last run; refreshing one never re-reads another census. */
    private artifactInventoryRefreshTargets: (ArtifactInventorySelection | undefined)[] = [];
    /** Mounted surfaces whose census is still unknown; a run reads each only while it is still unknown. */
    private artifactInventoryLoadTargets: (ArtifactInventorySelection | undefined)[] = [];
    /**
     * Whole-inventory refreshes (snapshot repair, unknown changes) read only demanded selections.
     * A selection read after the latest one still holds current rows: changes by id are applied
     * regardless of consumers, so only a whole refresh it missed makes its remount re-read.
     */
    private artifactInventoryWholeRefreshes = 0;
    private artifactInventoryReadAfterWholeRefresh = new Map<string, Readonly<{
        selection: ArtifactInventorySelection | undefined; wholeRefreshes: number;
    }>>();
    /** Every unfinished acquisition (queued or a surface's explicit Retry), so no run starts a second one. */
    private artifactInventoryUnfinished = new Set<Readonly<{ generation: number; scope: ServerAccountScope | null; selection: ArtifactInventorySelection | undefined; signal?: AbortSignal }>>();
    private artifactInventoryConsumers = new Set<Readonly<{
        scope: ServerAccountScope;
        selection?: ArtifactInventorySelection;
        includeProvenance: boolean;
        onSettled?: (outcome: 'success' | 'failed') => void;
        window?: ArtifactInventoryReadWindow;
    }>>();
    private artifactInventoryRefreshes: readonly Readonly<{
        controller: AbortController; selection: ArtifactInventorySelection | undefined;
    }>[] = [];
    private friendsSync: ViewDemandSync;
    private feedSync: ViewDemandSync;
    private pendingMessageCommitRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
    private pendingOutboxOperationRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
    private todosSync: ViewDemandSync;
    private automationsSync: InvalidateSync;
    /** The credentials whose Automation list this Sync last read; wakes keep it current. */
    private automationsReadForCredentials: AuthCredentials | null = null;
    // Stronger demand survives status-only arrivals, awaits and the queue's retry.
    private automationCatalogRefreshPending = false;
    private automationRunRefreshPending = false;
    private pendingAutomationRunRefreshIds = new Set<string>();
    // Highest socket-observed automation cursor requested and applied, so a paired
    // /v2/changes page for the same cursor does not issue a duplicate GET /v3/automations.
    private automationRefreshRequestedCursor = 0;
    private automationFullRefreshRequestedCursor = 0;
    private automationSummariesAppliedCursor = 0;
    private automationRunsAppliedCursor = 0;
    private automationInFlightIncludesRuns = false;
    // Traversal identity is only an in-process write fence. The store owns the
    // corresponding acceptance check; this owner keeps the token alongside
    // each in-flight reader so an older response cannot overwrite it later.
    private automationDefinitionTraversalToken: number | null = null;
    private automationRunTraversalTokensByAutomationId = new Map<string, number>();
    private accountPetsSync: ViewDemandSync;
    private pluginAvailabilitySync: ViewDemandSync;
    private readonly pluginAvailabilityPresenters = new Map<symbol, string | undefined>();
    private pluginAvailabilityFullReads = 0;
    private readonly pluginAvailabilityProjectionHydrator =
        createActivePluginAccountAvailabilityProjectionHydrator();
    private activityAccumulator: ActivityUpdateAccumulator;
    private pendingSettings: Partial<Settings> = {};
    private pendingSettingsScope: AccountSettingsScope | null = null;
    private pendingSettingsFlushTimer: ReturnType<typeof setTimeout> | null = null;
    private pendingSettingsDirty = false;
    private sessionMaterializedMaxSeqById: Record<string, number> = {};
    private deferredTranscriptState: DeferredTranscriptState = createDeferredTranscriptState();
    private readonly activeDeferredRepairs = new WeakMap<Readonly<Record<string, number>>, () => boolean>();
    private deferredSessionStateHydrationState: DeferredSessionStateHydrationState = createDeferredSessionStateHydrationState();
    private notifiedReadySeqByAddressKey: Record<string, number> = {};
    private sessionMaterializedMaxSeqFlushTimer: ReturnType<typeof setTimeout> | null = null;
    private sessionMaterializedMaxSeqDirty = false;
    private nativeInactiveCheckpointTimer: ReturnType<typeof setTimeout> | null = null;
    private jsThreadLagTelemetry: JsThreadLagTelemetry | null = null;
	      private changesCursor: string | null = isEmbedWindowContext() ? null : loadChangesCursor(String(getActiveServerSnapshot().serverId ?? '').trim() || null);
        // Publication is an observation, not materialization proof. Retain only the
        // latest notified row per resource while its durable checkpoint is held.
        private publishedAccountChangeCursors = new Map<string, number>();
        private safeCursorLagState: SafeCursorLagTripwireState | null = null;
        /** Rows committed while connected carry their own socket wake; this connection's gap needs one. */
        private blockedCursorWakePublished: string | null = null;
        private webSyncClientIdentity: WebSyncClientIdentity | null = null;
	      private lastSocketDisconnectedAtMs: number | null = null;
      /** When the socket was lost, until one changes catch-up of the new connection has read what changed meanwhile. */
      private liveRevisionsMissedSinceMs: number | null = null;
      private lastSocketOfflineDurationMs: number | null = null;
      private socketOfflineCatchUpConsumedSessionIds = new Set<string>();
      private socketStatus: ApiSocketStatus = 'disconnected';
      /** A routine pause began with this socket connected and it has not been lost since. */
      private socketKeptWhileAway = false;
      private foregroundSocketVerification: AbortController | null = null;
      /** A changes wake arrived while not in the foreground and has not been caught up yet. */
      private changesCatchUpOwedWhileAway = false;
      private postSubscriptionChangesCatchUpPending = false;
      /** Machine key deliveries that met this device's 0.2 sign-in, until its exchange replaces it. */
      private machineContentRootDeliveriesAwaitingSignIn: Array<(credentials: AuthCredentials) => void> = [];
      /** Machine key deliveries that met an undecided Settings upgrade, until a later sync decides it. */
      private machineContentRootDeliveriesAwaitingUpgrade: Array<() => void> = [];
    private settingsSecretsKey: Uint8Array | null = null;
    private settingsSecretsReadKeys: readonly Uint8Array[] = [];
    private messageTransport: SyncMessageTransport = createDefaultMessageTransport();
    private updatesSubscribed = false;

    // Generic locking mechanism
    private recalculationLockCount = 0;
    private lastRecalculationTime = 0;
      /** The first online pass for this scope and each resumed connection share the same due read. */
      private sessionEnvelopeDueReadPending = true;
    private machinesRefreshInFlight: Promise<void> | null = null;
    private lastMachinesRefreshAt = 0;
    private fullMachinesReadInFlight: Promise<void> | null = null;

        constructor() {
        syncPerformanceTelemetry.configure({
            enabled: this.syncTuning.syncPerformanceTelemetryEnabled,
            slowThresholdMs: this.syncTuning.syncPerformanceTelemetrySlowThresholdMs,
            flushIntervalMs: this.syncTuning.syncPerformanceTelemetryFlushIntervalMs,
            emitSummary: emitSyncPerformanceSummaryToConsole,
        });
        installSyncPerformanceTelemetryGlobal(syncPerformanceTelemetry);
        installSyncReliabilityTelemetryGlobal(syncReliabilityTelemetry);
        if (!isEmbedWindowContext()) subscribeHomeAccountChange(event => {
            if (event.workflowTriggersAffect !== true
                || !selectActiveServerAccountScopeForServer(getActiveServerAccountScope(), event.serverId)) return;
            const activeWalk = this.getActiveFocusedAutomationWalk();
            if (activeWalk && (!event.changeKinds || event.changeKinds.includes('automation'))) {
                activeWalk.entry.stale = true;
            }
            // An open catalog already publishes Automation revision changes with its summary projection.
            if (this.automationCatalogRequested() && event.changeKinds?.every(kind => kind === 'automation')) return;
            storage.getState().invalidateFocusedAccountTriggerRead();
        }, { includeCatchUpPending: 'recovery' });
        if (!isEmbedWindowContext()) subscribeHomeAccountChange(event => {
            if (event.sessionSystemRecords !== undefined) {
                for (const repository of this.sessionSystemRecordRepositories.values()) {
                    if (!areServerProfileIdentifiersEquivalent(repository.scope.serverId, event.serverId)) continue;
                    invalidateSessionSystemRecordsFromTargets({ scope: repository.scope, repository, targets: event.sessionSystemRecords });
                    // Released/predecessor workflow transports have no addressed publisher.
                    if (event.changeKinds?.includes('session')) for (const sessionId of event.entityIds ?? []) {
                        repository.invalidateLegacyWorkflows({ serverId: event.serverId, sessionId });
                    }
                }
                return;
            }
            // A focused content-free wake starts the canonical feed read; it
            // does not identify a Session record or an access change. Repeated
            // unrelated wakes must not invalidate that read's admitted Board
            // on every arrival. The feed applier owns exact invalidation once
            // it answers; known access/record wakes still withdraw immediately.
            if (event.source === 'catch-up-pending' && event.changeKinds === undefined) return;
            // Detailed focused pages already invalidate their exact Session/share
            // ids. Advisory Home wakes and blocked catch-up have no such page:
            // revalidate observed records now, and leave hidden records stale for
            // their next subscriber, through the same repository refresh owner.
            if (event.feedPageConsumed === true && event.entityIds !== undefined && event.changeKinds !== undefined) return;
            if (event.changeKinds && !event.changeKinds.some(isSessionSystemRecordChangeKind)) return;
            for (const repository of this.sessionSystemRecordRepositories.values()) {
                if (!areServerProfileIdentifiersEquivalent(repository.scope.serverId, event.serverId)) continue;
                if (event.entityIds) {
                    for (const sessionId of event.entityIds) repository.invalidate({ serverId: event.serverId, sessionId });
                } else {
                    repository.invalidateAll();
                }
            }
        }, { includeCatchUpPending: true });
        if (!isEmbedWindowContext()) subscribeHomeAccountChange(event => {
            if (event.changeKinds && !event.changeKinds.some(isMachineProjectionChangeKindV1)) return;
            const state = storage.getState();
            for (const session of Object.values(state.sessions)) {
                if (!areServerProfileIdentifiersEquivalent(session.serverId, event.serverId)
                    || !((session.pendingCount ?? 0) > 0 || state.sessionPending[session.id]?.messages.length)
                    || !resolveSessionLiveConsumption(session.id, event.serverId).isFullContentConsumer) continue;
                // Holds depend on current guest AND controller grants, not pendingVersion.
                // Fence the old read through the same Pending snapshot lifecycle.
                fireAndForget(this.fetchPendingMessages(session.id, undefined, undefined, { invalidateSnapshot: true }), {
                    tag: 'Sync.accountChange.fetchPendingMessages',
                });
            }
        });
        // Organization keys and its version guard name the Home, while its content and version
        // are one Account's: retained, they would render for the next Account and reject its snapshot.
        if (!isEmbedWindowContext()) subscribeHomeCredentialChange((event, { accountLeft }) => {
            if (!accountLeft) return;
            const serverId = resolveServerProfileScopeIdForIdentifier(event.serverId);
            retireAccountPlan(serverId);
            retireLeavingSessions(serverId);
            // Without a connection no disconnect withdraws the saved rows shown at the start.
            const shown = this.locallyHydratedTarget;
            if (shown && !this.getAppliedTransportTarget() && areServerProfileIdentifiersEquivalent(shown.serverId, serverId)) {
                this.locallyHydratedTarget = null;
                this.resetServerScopedRuntimeState(shown);
                clearWarmCacheAccountScope();
            }
            const state = storage.getState();
            state.clearSessionOrganizationForServer(serverId);
            for (const key of Object.keys(state.sessionOrganizationSnapshotVersionByServerId)) {
                if (key !== serverId && areServerProfileIdentifiersEquivalent(key, serverId)) state.clearSessionOrganizationForServer(key);
            }
        });
        if (!isEmbedWindowContext()) subscribeHomeCredentialChange(({ serverId, credentials, previousCredentials }, { accountLeft }) => {
            if (credentials && previousCredentials
                && resolveAuthCredentialsScopeKey(credentials) === resolveAuthCredentialsScopeKey(previousCredentials)) return;
            for (const [key, repository] of this.sessionSystemRecordRepositories) {
                if (!areServerProfileIdentifiersEquivalent(repository.scope.serverId, serverId)) continue;
                repository.retire();
                this.sessionSystemRecordRepositories.delete(key);
            }
            if (this.isAppliedTransportServer(serverId)) {
                // Older direct configurations have no Account credential holder.
                const target = this.getAppliedTransportTarget();
                if (target && apiSocket.getPreparedAccountCredentials({
                    endpoint: target.serverUrl, serverId: target.serverId, generation: target.generation,
                }) === undefined) apiSocket.invalidateRequests('credentials-changed');
                if (previousCredentials && credentials && !accountLeft && isLegacyHomeAccountToken(previousCredentials.token)
                    && !isLegacyHomeAccountToken(credentials.token) && this.settingsUpgradeOpening.state !== 'ready') {
                    // This is the first accepted sign-in during a released bearer exchange. Queue Settings
                    // even if the opening read is still settling its old admission.
                    this.settingsSync.invalidate();
                }
                const waiting = this.machineContentRootDeliveriesAwaitingSignIn.splice(0);
                if (credentials && !accountLeft) for (const start of waiting) start(credentials);
            }
        });
        // Decrypted plaintext deliberately does NOT hang off the transcript-derived-cache
        // seam.
        //
        // That seam exists for memo caches whose entries root store objects — the
        // per-session message arrays in `sync/store/hooks.ts` keep a `SessionMessages`
        // entry alive through `sourceRef`s, so dropping the store entry without clearing
        // them frees nothing. A `DecryptedMessage` is a plain record and roots none of
        // that, so it never belonged to that concern.
        //
        // Registering it here conflated two lifetimes and cost far more than it saved:
        // bounded retention eviction (`evictSessionMessages`) fires the seam, so every
        // evicted transcript ALSO threw away plaintext whose validity had not changed —
        // the cache is keyed by `(messageId, ciphertext fingerprint)` and stays correct
        // across an eviction. Returning to the session then paid full decryption again.
        //
        // Measured on remote-dev 2026-08-18 (same defect, same wiring), returning to a
        // session parked past the retention grace: before, `toDecrypt 368, cached 0` —
        // 0% hit, 1574ms of decryption, 3685ms to first paint. After removing this
        // registration: `toDecrypt 0, cached 368` — 100% hit, 213ms, 1967ms to first
        // paint, on the identical scenario.
        //
        // The two lifetimes that genuinely invalidate plaintext still clear it, each at
        // its own owner: a session key change (`initializeSessionEncryption`) and session
        // deletion (`removeSessionEncryption`). Size is bounded by the cache's own
        // `maxMessageBytes` LRU budget. Nothing here needs a third opinion.
        if (!isEmbedWindowContext()) registerAccountSettingsDaemonSpawnPreparation(this.prepareAccountSettingsForDaemonSpawn);
        this.syncJsThreadLagTelemetryRuntime();
        // Bounded transcript retention: sweep is triggered by transcript-surface
        // unmounts (registry releases) and by sessions becoming visible — never polled.
        this.sessionTranscriptRetention = createSessionTranscriptRetentionController({
            readHydratedSessionIds: () => Object.keys(storage.getState().sessionMessages),
            readProtectedSessionIds: () => this.readTranscriptRetentionProtectedSessionIds(),
            readLastViewedAtBySessionId: () => storage.getState().sessionLastViewed,
            evictSessionTranscript: (sessionId) => this.evictSessionTranscript(sessionId),
            tuning: {
                recentKeepCount: this.syncTuning.sessionTranscriptRetentionRecentKeepCount,
                graceMs: this.syncTuning.sessionTranscriptRetentionGraceMs,
                sweepDebounceMs: this.syncTuning.sessionTranscriptRetentionSweepDebounceMs,
            },
        });
        this.artifactBodyRetention = this.sessionTranscriptRetention.registerSource({
            readHydratedIds: () => storage.getState().artifactRetainedContentIds,
            evict: ids => storage.getState().evictArtifactContent(ids),
        });
        storage.subscribe(() => this.artifactBodyRetention.scheduleSweep(), { artifactRetainedContentIds: true });
        subscribeSessionTranscriptConsumerReleases(() => {
            this.sessionTranscriptRetention.scheduleSweep();
        });
        fireAndForget(Promise.resolve().then(() => {
            if (isEmbedWindowContext()) return;
            const pruned = pruneStaleInstanceChangesCursors({
                nowMs: Date.now(),
                retentionMs: this.syncTuning.webSyncInstanceCursorRetentionMs,
                maxKeys: 500,
            });
            if (pruned > 0) {
                syncReliabilityTelemetry.record('sync.webInstanceCursor.reaped', { pruned });
            }
        }), { tag: 'Sync.pruneStaleInstanceChangesCursors' });
        dbgSettings('Sync.constructor: loaded pendingSettings', {
            pendingKeys: Object.keys(this.pendingSettings).sort(),
        });
        if (!isEmbedWindowContext()) applyInitialAppStateConnectivityGate({
            isForeground: this.isForeground,
            pauseController: this.pauseController,
            setNetworkAllowed: setServerReachabilityNetworkAllowed,
        });
        const onSuccess = () => {
            storage.getState().clearSyncError();
            storage.getState().setLastSyncAt(Date.now());
        };
        const onError = this.reportSyncError;
        const readPendingServerSettingsKeys = () => Object
            .keys(stripLocalOnlyAccountSettings(this.pendingSettings))
            .sort();
        const onSettingsSuccess = () => {
            const now = Date.now();
            storage.getState().clearSyncError();
            storage.getState().setLastSyncAt(now);
            storage.getState().setAccountSettingsSyncStatus(createAccountSettingsSyncedStatus(now));
        };
        const onSettingsError = (e: any) => {
            onError(e);
            storage.getState().setAccountSettingsSyncStatus(createAccountSettingsFailedStatus({
                error: e,
                pendingServerKeys: readPendingServerSettingsKeys(),
            }));
        };
        const onSettingsRetryFailure = (
            e: any,
            info: { failuresCount: number; nextDelayMs: number; nextRetryAt: number },
        ) => {
            const message = e instanceof Error ? e.message : String(e);
            const kind: 'auth' | 'config' | 'network' | 'server' | 'unknown' =
                e instanceof HappyError && e.kind ? e.kind : 'unknown';
            storage.getState().setSyncError({
                message,
                retryable: true,
                kind,
                at: Date.now(),
                serverId: this.serverID || undefined,
                failuresCount: info.failuresCount,
                nextRetryAt: info.nextRetryAt,
            });
            storage.getState().setAccountSettingsSyncStatus(createAccountSettingsRetryingStatus({
                error: e,
                retryInfo: info,
                pendingServerKeys: readPendingServerSettingsKeys(),
            }));
        };

          const onRetry = (info: { failuresCount: number; nextDelayMs: number; nextRetryAt: number }) => {
              const ex = storage.getState().syncError;
              if (!ex) return;
              storage.getState().setSyncError({ ...ex, failuresCount: info.failuresCount, nextRetryAt: info.nextRetryAt });
          };

            const pause = this.pauseController;
            const backoff = {
                minDelayMs: this.syncTuning.invalidateSyncBackoffMinDelayMs,
                maxDelayMs: this.syncTuning.invalidateSyncBackoffMaxDelayMs,
                maxFailureCount: 'infinite' as const,
            };
            const shouldRetry = shouldRetrySyncInvalidation;
            this.sessionsSync = new InvalidateSync(async () => {
                const existing = this.fetchSessionsInFlight;
                if (existing?.isCurrent()) {
                    await existing.promise;
                }
                await this.fetchSessions();
            }, { onError, onSuccess, onRetry, pause, backoff, shouldRetry });
            this.settingsSync = new InvalidateSync(this.syncSettings, {
                onError: onSettingsError,
                onSuccess: onSettingsSuccess,
                onRetryFailure: onSettingsRetryFailure,
                onRetry,
                pause,
                backoff,
                shouldRetry,
            });
            this.profileSync = new InvalidateSync(this.fetchProfile, { onError, onSuccess, onRetry, pause, backoff, shouldRetry });
            this.teamResourceEnvelopeSync = new InvalidateSync(async () => {
                const context = this.captureTeamEnvelopeRepairContext();
                const selected = this.pendingResourceEnvelopeRepair;
                this.pendingResourceEnvelopeRepair = undefined;
                if (!context?.encryption || (selected && !areServerAccountScopesEqual(selected.scope, context.scope))) return;
                try {
                    await repairTeamResourceEnvelopes({ ...context, encryption: context.encryption, artifactDataKeys: this.artifactDataKeys,
                        candidates: selected?.candidates });
                } catch (error) {
                    if (context.isCurrent() && this.pendingResourceEnvelopeRepair === undefined) {
                        this.pendingResourceEnvelopeRepair = selected;
                    }
                    throw error;
                }
            }, { pause, backoff, shouldRetry,
                onError: (error) => log.log(`Team resource envelope repair deferred: ${error instanceof Error ? error.message : 'unavailable'}`) });
            // A failed label census retries only labels. The resource owners do not
            // need to repeat a successful read to let labels recover.
            // It also writes the usage names a Team is owed, for a plain Account too.
            this.teamLabelEnvelopeSync = new InvalidateSync(async () => {
                const context = this.captureTeamEnvelopeRepairContext();
                if (context) await repairTeamLabelEnvelopes(context.scope);
            }, { pause, backoff, shouldRetry,
                onError: (error) => log.log(`Team label envelope repair deferred: ${error instanceof Error ? error.message : 'unavailable'}`) });
            this.machinesSync = new InvalidateSync(async () => {
                const ids = this.machineRefreshIds;
                const generation = this.serverScopeGeneration;
                this.machineRefreshIds = new Set();
                try { await this.fetchMachines(ids === null ? undefined : [...ids]); }
                catch (error) {
                    if (this.serverScopeGeneration === generation) this.selectMachineRefresh(ids === null ? undefined : [...ids]);
                    throw error;
                }
            }, { onError, onSuccess, onRetry, pause, backoff, shouldRetry });
            this.nativeUpdateSync = new ViewDemandSync(this.fetchNativeUpdate, { pause, backoff, shouldRetry });
            this.artifactsSync = new InvalidateSync(this.refreshArtifacts, { pause, backoff, shouldRetry });
            this.friendsSync = new ViewDemandSync(this.fetchFriends, { pause, backoff, shouldRetry });
            this.feedSync = new ViewDemandSync(this.fetchFeed, { pause, backoff, shouldRetry });
            this.todosSync = new ViewDemandSync(this.fetchTodos, { pause, backoff, shouldRetry });
            this.automationsSync = new InvalidateSync(this.fetchAutomations, { pause, backoff, shouldRetry });
            this.accountPetsSync = new ViewDemandSync(this.fetchAccountPets, { pause, backoff, shouldRetry });
            this.pluginAvailabilitySync = new ViewDemandSync(async () => {
                if (!await this.awaitBootstrapForegroundAcquisition() || !this.pluginAvailabilitySync.hasDemand()) return;
                const plugins = new Set(this.pluginAvailabilityPresenters.values());
                const complete = this.pluginAvailabilityFullReads > 0 || plugins.delete(undefined);
                await refreshPluginAccountAvailabilityProjection(this.pluginAvailabilityProjectionHydrator, {
                    onlyPending: true,
                    ...(complete ? {} : { pluginIds: [...plugins].filter(pluginId => pluginId !== undefined) }),
                });
            }, { pause, backoff, shouldRetry });

            this.activityAccumulator = new ActivityUpdateAccumulator(
                this.flushActivityUpdates.bind(this),
                this.syncTuning.activityUpdateDebounceMs,
                sessionRuntimeObservations,
            );

          const webDocument = Platform.OS === 'web' && !this.usesPersistentDesktopSync
              && typeof globalThis.document?.addEventListener === 'function' ? globalThis.document : undefined;
          // React Native Web mirrors visibilitychange in AppState. Let the document
          // own browser transitions, including hard boundaries AppState cannot express.
          if (!isEmbedWindowContext() && !webDocument) subscribeAppStateChange((nextAppState) => {
              // A desktop host never pauses: its socket and reachability stay up while the window
              // is hidden, so showing it again is not a resume boundary. What changed while hidden
              // already arrived on the socket; a socket lost meanwhile resumes on its reconnect.
              if (this.usesPersistentDesktopSync) {
                  this.clearNativeInactiveCheckpointTimer();
                  this.isForeground = true;
                  setServerReachabilityNetworkAllowed(true);
                  this.pauseController.resume();
                  return;
              }
              if (nextAppState === 'active') {
                  this.clearNativeInactiveCheckpointTimer();
                  syncPerformanceTelemetry.recordAppPhase('app-active');
                  log.log('📱 App became active');
                  this.resumeAfterForegroundTransition('Sync.resumeSync.app-foreground');
              } else {
                  if (nextAppState === 'background') syncPerformanceTelemetry.recordAppPhase('app-background');
                  log.log(`📱 App state changed to: ${nextAppState}`);
                  this.pauseForRoutineTransition();
                  if (nextAppState === 'inactive') {
                      this.scheduleNativeInactiveCheckpoint();
                  } else {
                      this.clearNativeInactiveCheckpointTimer();
                      this.flushBackgroundSyncCheckpointsNow();
                  }
              }
          });

          if (!isEmbedWindowContext() && webDocument) {
              const doc = webDocument;
              const pauseForWebHardBoundary = (tag: string, discardingDocument = false) => {
                  this.isForeground = false;
                  this.markNativeCryptoWorkerBackgroundQuiescent();
                  this.pauseController.pause();
                  this.flushBackgroundSyncCheckpointsNow();
                  this.userRequestLeaseOwner.crossHardBoundary(() => {
                      // The browser closes document-owned transports on discard, and
                      // the Iroh worker has its own pagehide release. A reconnectable
                      // disconnect here would publish state to the departing UI.
                      if (discardingDocument) return;
                      setServerReachabilityNetworkAllowed(false);
                      try {
                          this.disconnectSocketIntentionally();
                      } catch {
                          // ignore
                      }
                      fireAndForget(stopServerReachabilitySupervisors(), { tag });
                  });
              };
              const resumeForWebForeground = (tag: string) => {
                  if (!this.isForeground && doc.visibilityState === 'visible') {
                      this.resumeAfterForegroundTransition(tag);
                  }
              };
              const onVisibilityChange = () => {
                  if (doc.visibilityState !== 'hidden') {
                      resumeForWebForeground('Sync.resumeSync.visibility');
                  } else if (this.isForeground) {
                      this.pauseForRoutineTransition('Sync.stopServerReachabilitySupervisors.visibility');
                      this.flushBackgroundSyncCheckpointsNow();
                  }
              };
              const onPageHide = (event: PageTransitionEvent) => {
                  pauseForWebHardBoundary('Sync.stopServerReachabilitySupervisors.pagehide', !event.persisted);
              };
              const onPageShow = () => {
                  resumeForWebForeground('Sync.resumeSync.pageshow');
              };
              const onFreeze = () => {
                  pauseForWebHardBoundary('Sync.stopServerReachabilitySupervisors.freeze');
              };
              const onResume = () => {
                  resumeForWebForeground('Sync.resumeSync.page-lifecycle-resume');
              };
              try {
                  doc.addEventListener('visibilitychange', onVisibilityChange);
                  doc.addEventListener('freeze', onFreeze);
                  doc.addEventListener('resume', onResume);
              } catch {
                  // ignore
              }
              const eventTarget: Partial<Pick<Window, 'addEventListener'>> = globalThis;
              try {
                  eventTarget.addEventListener?.('pagehide', onPageHide);
                  eventTarget.addEventListener?.('pageshow', onPageShow);
              } catch {
                  // ignore
              }
              if ('wasDiscarded' in doc && doc.wasDiscarded === true) {
                  syncReliabilityTelemetry.recordCritical('sync.webPage.wasDiscarded', {
                      visibilityState: String(doc.visibilityState ?? ''),
                  });
                  if (doc.visibilityState === 'visible') {
                      this.resumeAfterForegroundTransition('Sync.resumeSync.document-was-discarded');
                  }
              }
              // Seed initial visibility state so a tab that starts hidden is treated as backgrounded immediately.
              try {
                  onVisibilityChange();
              } catch {
                  // ignore
              }
          }
      }

	      public getSyncTuning(): SyncTuning {
	          return this.syncTuning;
	      }

      private resolveSessionListScrollIdleWaiters(): void {
          const waiters = this.sessionListScrollIdleResolvers.splice(0, this.sessionListScrollIdleResolvers.length);
          for (const resolve of waiters) {
              resolve();
          }
      }

      private clearSessionListScrollActivity(): void {
          if (this.sessionListScrollSettleTimer) {
              clearTimeout(this.sessionListScrollSettleTimer);
              this.sessionListScrollSettleTimer = null;
          }
          publishSessionListScrollActivity(false);
          this.sessionListScrollActiveUntilMs = 0;
          this.resolveSessionListScrollIdleWaiters();
      }

      private scheduleSessionListScrollSettleTimer(delayMs: number): void {
          if (this.sessionListScrollSettleTimer) return;
          const safeDelayMs = Math.max(0, Math.trunc(delayMs));
          this.sessionListScrollSettleTimer = setTimeout(() => {
              this.sessionListScrollSettleTimer = null;
              const remainingMs = this.sessionListScrollActiveUntilMs - Date.now();
              if (remainingMs > 0) {
                  this.scheduleSessionListScrollSettleTimer(remainingMs);
                  return;
              }
              publishSessionListScrollActivity(false);
              this.resolveSessionListScrollIdleWaiters();
          }, safeDelayMs);
      }

      public markSessionListScrollActivity(): void {
          publishSessionListScrollActivity(true);
          this.sessionListScrollActiveUntilMs = Date.now() + SESSION_LIST_BACKGROUND_HYDRATION_SCROLL_SETTLE_MS;
          this.scheduleSessionListScrollSettleTimer(SESSION_LIST_BACKGROUND_HYDRATION_SCROLL_SETTLE_MS);
      }

      private waitForSessionListScrollIdle = async (): Promise<void> => {
          if (!getSessionListScrollActive()) return;
          await new Promise<void>((resolve) => {
              this.sessionListScrollIdleResolvers.push(resolve);
          });
      };

	      private readSocketOfflineDurationMs(): number {
	          if (this.lastSocketDisconnectedAtMs != null) {
	              return Math.max(0, Date.now() - this.lastSocketDisconnectedAtMs);
	          }
	          return Math.max(0, this.lastSocketOfflineDurationMs ?? 0);
	      }

	      private readSocketOfflineDurationMsForSession(sessionId: string): number {
	          const offlineForMs = this.readSocketOfflineDurationMs();
	          if (offlineForMs <= 0) return 0;
	          if (
	              this.lastSocketDisconnectedAtMs == null
	              && this.socketOfflineCatchUpConsumedSessionIds.has(sessionId)
	          ) {
	              return 0;
	          }
	          return offlineForMs;
	      }

      private connectSocketWithPostSubscriptionCatchUp(): void {
          if (this.socketStatus !== 'connected') {
              this.postSubscriptionChangesCatchUpPending = true;
          }
          apiSocket.connect();
      }

      private pauseForRoutineTransition(tag?: string): void {
          this.foregroundSocketVerification?.abort();
          this.foregroundSocketVerification = null;
          if (this.isForeground && this.socketStatus === 'connected') this.socketKeptWhileAway = true;
          this.isForeground = false;
          this.pauseController.pause();
          // Keep push live through a routine pause. A transport loss while away
          // performs the same teardown as a pause that starts without a connection.
          if (!this.socketKeptWhileAway) {
              this.userRequestLeaseOwner.deferRoutineTeardown(() => this.teardownRoutineConnectivity(tag));
          }
      }

      /** Routine (visibility) teardown: the socket and reachability stop; Machine presence and Account mode are kept. */
      private readonly teardownRoutineConnectivity = (tag = 'Sync.stopServerReachabilitySupervisors'): void => {
          this.markNativeCryptoWorkerBackgroundQuiescent();
          setServerReachabilityNetworkAllowed(false);
          try {
              this.disconnectSocketIntentionally({ visibilityPause: true });
          } catch {
              // ignore
          }
          fireAndForget(stopServerReachabilitySupervisors(), { tag });
      };

      private disconnectSocketIntentionally(options?: Readonly<{ preserveHttpRequests?: boolean; visibilityPause?: boolean }>): void {
          this.postSubscriptionChangesCatchUpPending = false;
          this.socketKeptWhileAway = false;
          this.socketStatus = 'disconnected';
          apiSocket.disconnect(options);
      }

      private resumeAfterForegroundTransition(tag: string): void {
          this.userRequestLeaseOwner.cancelDeferredRoutineTeardown();
          const socketStayedConnected = this.socketKeptWhileAway && this.socketStatus === 'connected';
          this.socketKeptWhileAway = false;
          this.isForeground = true;
          retireNativeRuntimeFetchConnections();
          this.resumeNativeCryptoWorkerDispatchAfterForeground(`${tag}.nativeCryptoWorkerQueue`);
          setServerReachabilityNetworkAllowed(true);
          // Before any request resumes: the address may belong to another machine on the network we woke up in.
          if (socketStayedConnected) fireAndForget(recheckPlainHttpHomesOnReturn(), { tag: `${tag}.plainHttpHome` });
          this.pauseController.resume();
          const changesOwed = this.changesCatchUpOwedWhileAway;
          this.changesCatchUpOwedWhileAway = false;
          if (socketStayedConnected) {
              if (Platform.OS === 'ios' || Platform.OS === 'android') {
                  const verification = new AbortController();
                  this.foregroundSocketVerification = verification;
                  apiSocket.connect({ verifyExisting: true, signal: verification.signal });
              }
              if (changesOwed) this.requestChangesCatchUp();
              return;
          }

          fireAndForget(invalidateAllServerReachabilitySupervisors(), { tag: `${tag}.reachability` });
          const resumeAlreadyRunning = this.resumeInFlight !== null;
          fireAndForget(this.resumeSync('app-foreground'), { tag });
          try {
              if (resumeAlreadyRunning) this.connectSocketWithPostSubscriptionCatchUp();
              else apiSocket.connect();
          } catch {
              // HTTP recovery can still run. The changes reader will arm a
              // post-subscription pass if it starts before the socket is back.
          }
      }

      private getSessionMessagesPageOptions(sessionId: string, authority?: ServerAccountRequestAuthority, scopedRead?: Readonly<{
          authority: ServerAccountRequestAuthority;
          serverId: string;
          encryption: SessionContentReader | null;
          isCurrent: () => boolean;
      }>, signal?: AbortSignal) {
          const embedScope = this.embedSessionScope;
          const encryption = scopedRead ? scopedRead.encryption : this.encryption;
          const generation = this.serverScopeGeneration;
          const lifetime = embedScope ? null : captureActiveServerAccountScopeCurrentness();
          const serverId = scopedRead?.serverId ?? embedScope?.endpointUrl ?? authority?.scope.serverId ?? resolvePreferredServerIdForSessionId(sessionId);
          const readSessionHome = () => normalizeScopedServerId(storage.getState().sessions[sessionId]?.serverId) ?? serverId;
          const sessionHome = scopedRead?.serverId ?? readSessionHome();
          const readTranscriptAuthorityKey = () => {
              const session = storage.getState().sessions[sessionId] ?? null;
              return session ? externalSessionTranscriptAuthorityKey(
                  this.resolveTranscriptAuthority(session, readExternalSessionLinkFromSession(session)),
              ) : null;
          };
          const transcriptAuthorityKey = readTranscriptAuthorityKey();
          const reactionAuthority = scopedRead?.authority ?? authority;
          const activeAccountScope = getActiveServerAccountScope();
          const reactionLifetime = embedScope ? null : reactionAuthority
              ? captureSessionReactionAccountLifetime(reactionAuthority.scope, reactionAuthority.context.credentials)
              : activeAccountScope && areServerProfileIdentifiersEquivalent(activeAccountScope.serverId, sessionHome)
                  ? captureSessionReactionAccountLifetime(activeAccountScope, this.credentials)
                  : null;
          const isCurrent = (): boolean => !signal?.aborted && generation === this.serverScopeGeneration
              && (!sessionHome || areServerProfileIdentifiersEquivalent(readSessionHome(), sessionHome))
              && (scopedRead ? scopedRead.isCurrent() : encryption === this.encryption
                  && (embedScope ? this.embedSessionScope === embedScope && embedScope.isCurrent() && sessionId === embedScope.scope.sessionId : lifetime?.isCurrent() === true))
              && readTranscriptAuthorityKey() === transcriptAuthorityKey
              && (!authority || this.isServerAccountSessionReadCurrent(authority, sessionId));
          return {
              isCurrent,
              reactionLifetime,
              signal,
              isHistoricalSessionDemandCurrent: () =>
                  isCurrent() && resolveSessionLiveConsumption(sessionId, sessionHome).isFullContentConsumer,
              applyMessageMetadata: (targetSessionId: string, metadataUpdates: readonly TranscriptMessageMetadataUpdate[]) => {
                  if (!isCurrent() || targetSessionId !== sessionId) return;
                  const session = storage.getState().sessions[sessionId] ?? null;
                  if (!session) return;
                  const link = readExternalSessionLinkFromSession(session);
                  const admittedUpdates = link
                      ? filterExternalSessionTranscriptAuthorityMessages(metadataUpdates, this.resolveTranscriptAuthority(session, link))
                      : metadataUpdates;
                  if (admittedUpdates.length > 0) storage.getState().applyMessages(sessionId, [], { metadataUpdates: admittedUpdates });
              },
              initialMessageDecryptBatchSize: this.syncTuning.initialMessageDecryptBatchSize,
              messageDecryptBatchSize: this.syncTuning.messageDecryptBatchSize,
              messageDecryptYieldDelayMs: this.syncTuning.messageDecryptYieldDelayMs,
              onContentAuthenticationFailure: (failedEncryption: SessionMessagesEncryption): void => {
                  if (!isCurrent()) return;
                  const session = storage.getState().sessions[sessionId];
                  if (!session || session.encryptionMode === 'plain') return;
                  if (scopedRead ? !areServerProfileIdentifiersEquivalent(session.serverId, serverId)
                      : serverId !== resolvePreferredServerIdForSessionId(sessionId)) return;
                  const currentEncryption = authority
                      ? this.getSessionMessagesEncryptionForAuthority(authority, sessionId)
                      : (scopedRead ? encryption : this.readSessionContentReader(this.encryption, serverId))?.getSessionEncryption(sessionId);
                  if (currentEncryption !== failedEncryption || session.encryptedContentAvailability === 'encrypted_content_unavailable'
                      || session.encryptedContentAvailability === 'update_required') return;
                  this.applySessions([{ ...session, encryptedContentAvailability: 'encrypted_content_unavailable' }], 'projection');
              },
          };
      }

      private syncJsThreadLagTelemetryRuntime(): void {
          if (!syncPerformanceTelemetry.isEnabled()) {
              this.stopJsThreadLagTelemetryRuntime();
              return;
          }
          if (!this.jsThreadLagTelemetry) {
              this.jsThreadLagTelemetry = createJsThreadLagTelemetry({
                  telemetry: syncPerformanceTelemetry,
                  sampleIntervalMs: this.syncTuning.jsThreadLagTelemetrySampleIntervalMs,
                  flushIntervalMs: this.syncTuning.syncPerformanceTelemetryFlushIntervalMs,
                  thresholdMs: this.syncTuning.jsThreadLagTelemetryThresholdMs,
                  maxSamples: this.syncTuning.jsThreadLagTelemetryMaxSamples,
              });
          }
          this.jsThreadLagTelemetry.start();
      }

      private stopJsThreadLagTelemetryRuntime(): void {
          const telemetry = this.jsThreadLagTelemetry;
          if (!telemetry) return;
          const summary = telemetry.snapshot();
          telemetry.stop();
          if (summary.count > 0 && syncPerformanceTelemetry.isEnabled()) {
              telemetry.flushSummary();
          }
          telemetry.reset();
      }

      private markNativeCryptoWorkerBackgroundQuiescent(): void {
          Encryption.markNativeCryptoWorkerQueueQuiescent({
              telemetryEnabled: this.syncTuning.nativeCryptoWorkerTelemetryEnabled,
          });
      }

      private resumeNativeCryptoWorkerDispatchAfterForeground(tag: string): void {
          const activeEncryption = this.encryption;
          fireAndForget(Encryption.markNativeCryptoWorkerQueueActive({
              telemetryEnabled: this.syncTuning.nativeCryptoWorkerTelemetryEnabled,
              capabilityStalenessMs: this.syncTuning.nativeCryptoWorkerCapabilityStalenessMs,
              revalidationTimeoutMs: this.syncTuning.nativeCryptoWorkerTimeoutMs,
              revalidateCapabilities: this.syncTuning.nativeCryptoWorkerMode === 'off' || !activeEncryption
                  ? undefined
                  : async () => {
                      await activeEncryption.warmNativeCryptoWorkerForDiagnostics();
                  },
          }), { tag });
      }

    private configureEncryptionRuntime(encryption: Encryption, accountId: string): void {
          const configuredServerId = this.getAppliedTransportTarget()?.serverId
              ?? String(getActiveServerSnapshot().serverId ?? '').trim();
          const serverId = configuredServerId || null;
          encryption.configureAesBatchConcurrencyLimit(this.syncTuning.encryptionAesBatchConcurrencyLimit);
          // Routing is NOT set here. It arrives with the instance: Encryption resolves it
          // from SyncTuning at construction, so every instance — active, server-scoped RPC,
          // concurrent server — runs the same configured routing. This call owns only the
          // active account's scope binding. Re-declaring routing here is what made this the
          // one configured instance and left every other one on the built-in 'off'.
          encryption.configureNativeCryptoWorker({
              scope: {
                  accountId,
                  serverId,
                  generation: 0,
              },
          });
          if (this.syncTuning.nativeCryptoWorkerMode !== 'off') {
              void encryption.warmNativeCryptoWorkerForDiagnostics();
          }
      }

      /**
       * Supplies an additional endpoint supervisor to `getActiveEndpointAuthSupervisors`. Production never calls
       * this (the live supervisor comes from `getProductionActiveEndpointSupervisor`); it exists so tests can drive
       * auth/connectivity classification. It deliberately does NOT arm a resume: the "endpoint came back online →
       * resume" trigger is owned by `bindEndpointConnectivityStateToRealtimeStore({ onEndpointOnline })` →
       * `resumeSync('server-reachable')`, which is the binding that actually runs in production.
       */
      public setActiveEndpointSupervisor(supervisor: ManagedEndpointSupervisor | null): void {
          this.activeEndpointSupervisor = supervisor;
      }

    setMessageTransport(transport: SyncMessageTransport): void {
        this.messageTransport = transport;
    }

    resetMessageTransport(): void {
        this.messageTransport = createDefaultMessageTransport();
    }

    private captureAppliedServerTarget(target?: SyncServerTarget): SyncServerTarget {
        const snapshot = target ?? getActiveServerSnapshot();
        return {
            serverId: String(snapshot.serverId ?? '').trim(),
            serverUrl: String(snapshot.serverUrl ?? '').trim(),
            generation: snapshot.generation,
            ...(target?.runtimeOrigin ? { runtimeOrigin: target.runtimeOrigin } : {}),
            ...(target?.carrier ? { carrier: target.carrier } : {}),
            ...(target?.homeCarrier !== undefined ? { homeCarrier: target.homeCarrier } : {}),
            ...(target?.certificateEndpoint ? { certificateEndpoint: target.certificateEndpoint } : {}),
        };
    }

    /**
     * The direct `apiSocket` is configured for this target, not the Home that is
     * currently staged in profile selection. Keep that distinction local to
     * Sync: connectionManager owns the public applied snapshot, while Sync
     * cannot import it without a cycle.
     */
    private getAppliedTransportTarget(): SyncServerTarget | null {
        const target = this.appliedServerTarget;
        if (!target || !target.serverId.trim() || !target.serverUrl.trim()) return null;
        const homeCarrier = getActiveServerHomeCarrier();
        if ((target.homeCarrier ?? null) === homeCarrier) return target;
        const published = getActiveServerSnapshot();
        // Fresh work may capture a new browser lease only within the applied
        // Home. Previously prepared work still requires its exact ApiSocket target.
        if (target.serverId === published.serverId && target.serverUrl === published.serverUrl
            && target.generation === published.generation) {
            return { ...target, carrier: published.carrier, runtimeOrigin: published.runtimeOrigin, homeCarrier };
        }
        return target;
    }

    /**
     * Terminal direct-transport errors belong to the immutable Sync target,
     * never to a Home that happens to be staged in selection. Exact outbox
     * callers pass their persisted scope explicitly.
     */
    private recordTerminalAuthSyncError(
        error: unknown,
        options?: Readonly<{ serverId?: string | null }>,
    ): void {
        const scopedServerId = String(options?.serverId ?? '').trim();
        const appliedServerId = String(this.getAppliedTransportTarget()?.serverId ?? '').trim();
        const serverId = scopedServerId || appliedServerId;
        storage.getState().setSyncError({
            message: error instanceof Error ? error.message : createNotAuthenticatedError().message,
            retryable: false,
            kind: 'auth',
            at: Date.now(),
            ...(serverId ? { serverId } : {}),
        });
    }

    /**
     * The focused switch already owns this prepared carrier. Feature refreshes
     * borrow it without taking a second lease, so a staged Home cannot replace
     * the bootstrap Home's feature request.
     */
    private createPreparedFeatureTransport(target: SyncServerTarget): ResolvedServerScopedTransport {
        return {
            canonicalServerUrl: target.serverUrl,
            runtimeOrigin: target.runtimeOrigin ?? target.serverUrl,
            carrier: target.carrier ?? 'https',
            ...(target.homeCarrier ? { homeCarrier: target.homeCarrier } : {}),
            ...(target.certificateEndpoint ? { certificateEndpoint: target.certificateEndpoint } : {}),
            release: async () => {},
        };
    }

    /**
     * Direct Sync HTTP is issued only through apiSocket's immutable prepared
     * configuration. The returned request remains safe to pass through an
     * asynchronous feature or storage decision: apiSocket refuses issuance
     * after a later Home has replaced that configuration.
     */
    private createAppliedTransportRequest(target: SyncServerTarget): ServerResponseRequest {
        if (this.embedSessionScope) return this.embedSessionScope.request;
        return apiSocket.createRequestForPreparedTarget({
            endpoint: target.serverUrl,
            serverId: target.serverId,
            generation: target.generation,
            ...(target.runtimeOrigin ? { runtimeOrigin: target.runtimeOrigin } : {}),
            ...(target.carrier ? { carrier: target.carrier } : {}),
            ...(target.homeCarrier !== undefined ? { homeCarrier: target.homeCarrier } : {}),
        });
    }

    private createAppliedReadTransport(target: SyncServerTarget | null = this.getAppliedTransportTarget()) {
        if (this.embedSessionScope || !target) return undefined;
        return apiSocket.createReadTransportForPreparedTarget({
            endpoint: target.serverUrl, serverId: target.serverId, generation: target.generation,
            ...(target.runtimeOrigin ? { runtimeOrigin: target.runtimeOrigin } : {}),
            ...(target.carrier ? { carrier: target.carrier } : {}),
            ...(target.homeCarrier !== undefined ? { homeCarrier: target.homeCarrier } : {}),
        });
    }

    private createAppliedSettingsRequestContext(
        settingsScope: AccountSettingsScope | null | undefined,
    ): SyncSettingsParams['requestContext'] {
        const target = this.getAppliedTransportTarget();
        if (
            !settingsScope
            || !target
            || !areServerProfileIdentifiersEquivalent(settingsScope.serverId, target.serverId)
        ) {
            return undefined;
        }
        return {
            scope: settingsScope,
            endpointUrl: target.serverUrl,
            request: this.createAppliedTransportRequest(target),
            readTransport: this.createAppliedReadTransport(target),
        };
    }

    /**
     * Sync's direct Automation calls are incumbent transport work. Pair the
     * already-configured socket request with the same target identity used for
     * capability decisions so neither can follow a staged Home.
     */
    private createAppliedAutomationRequestContext(
        target: SyncServerTarget | null = this.getAppliedTransportTarget(),
    ): AutomationRequestContext {
        if (!target) {
            throw new Error('Applied Home transport is not ready');
        }
        const request = this.createAppliedTransportRequest(target);
        const readTransport = this.createAppliedReadTransport(target)
            ?? (this.credentials && !this.embedSessionScope ? createCapturedServerReadTransport({
                serverId: target.serverId,
                credentials: this.credentials,
                prepared: {
                    endpointUrl: target.serverUrl,
                    ...(target.runtimeOrigin ? { runtimeOrigin: target.runtimeOrigin } : {}),
                    ...(target.carrier ? { carrier: target.carrier } : {}),
                    ...(target.homeCarrier !== undefined ? { homeCarrier: target.homeCarrier } : {}),
                    generation: target.generation,
                    request,
                },
            }) : undefined);
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        return {
            request,
            serverId: target.serverId,
            ...(readTransport ? { readTransport } : {}),
            ...(accountLifetime ? { accountLifetime } : {}),
        };
    }

    private createAppliedTransportScopeGuard(target: SyncServerTarget): () => boolean {
        const serverScopeGuard = this.createServerScopeGuard();
        return () => serverScopeGuard() && this.isAppliedTransportTargetCurrent(target);
    }

    private prepareAppliedAutomationExecution(): Readonly<{
        requestContext: AutomationRequestContext;
        shouldContinue: () => boolean;
    }> {
        const target = this.getAppliedTransportTarget();
        if (!target) {
            throw new Error('Applied Home transport is not ready');
        }
        return {
            requestContext: this.createAppliedAutomationRequestContext(target),
            shouldContinue: this.createAppliedTransportScopeGuard(target),
        };
    }

    private isAppliedTransportTargetCurrent(target: SyncServerTarget): boolean {
        const current = this.getAppliedTransportTarget();
        return current !== null
            && current.serverId === target.serverId
            && current.serverUrl === target.serverUrl
            && current.generation === target.generation;
    }

    private isAppliedTransportServer(serverId: string | null | undefined): boolean {
        const target = this.getAppliedTransportTarget();
        return Boolean(
            target
            && areServerProfileIdentifiersEquivalent(serverId, target.serverId),
        );
    }

    private getActiveEndpointTarget(): { serverId: string; serverUrl: string } | null {
        const activeServer = this.getAppliedTransportTarget();
        const serverId = String(activeServer?.serverId ?? '').trim();
        const serverUrl = String(activeServer?.serverUrl ?? '').trim();
        if (!serverId || !serverUrl) {
            return null;
        }
        return { serverId, serverUrl };
    }

    private getProductionActiveEndpointSupervisor(): ManagedEndpointSupervisor | null {
        const target = this.getActiveEndpointTarget();
        if (!target) {
            return null;
        }
        const { serverId, serverUrl } = target;
        return getEndpointSupervisorForServer({ serverId, serverUrl });
    }

    private getActiveEndpointAuthSupervisors(): ManagedEndpointSupervisor[] {
        return [
            this.activeEndpointSupervisor,
            this.getProductionActiveEndpointSupervisor(),
        ].filter((supervisor, index, supervisors): supervisor is ManagedEndpointSupervisor =>
            Boolean(supervisor) && supervisors.indexOf(supervisor) === index,
        );
    }

    private async assertActiveEndpointAuthenticated(options?: Readonly<{ forceProbe?: boolean }>): Promise<void> {
        const embedScope = this.embedSessionScope;
        if (embedScope) {
            if (!embedScope.isCurrent()) throw new StaleServerGenerationError();
            if (options?.forceProbe === true) {
                const response = await embedScope.request('/v2/cursor');
                if (response.status === 401) throw createNotAuthenticatedError();
            }
            if (this.embedSessionScope !== embedScope || !embedScope.isCurrent()) throw new StaleServerGenerationError();
            return;
        }
        if (isEmbedWindowContext()) throw new StaleServerGenerationError();
        const target = this.getActiveEndpointTarget();
        if (target) {
            assertServerReachabilityAuthenticated(target.serverUrl, this.credentials?.token ?? null);
        }

        const supervisors = this.getActiveEndpointAuthSupervisors();
        if (supervisors.some((supervisor) => supervisor.getState().phase === 'auth_failed')) {
            throw createNotAuthenticatedError();
        }
        if (options?.forceProbe !== true) {
            return;
        }

        const targetToAcquire = supervisors.length === 0 ? target : null;
        const acquiredHandle = targetToAcquire
            ? await acquireEndpointSupervisor({ serverId: targetToAcquire.serverId, endpoint: targetToAcquire.serverUrl })
            : null;

        try {
            const supervisorsToProbe = acquiredHandle ? [...supervisors, acquiredHandle.supervisor] : supervisors;
            for (const supervisor of supervisorsToProbe) {
                const current = supervisor.getState();
                if (current.phase === 'auth_failed') {
                    throw createNotAuthenticatedError();
                }
                if (current.phase === 'online') {
                    supervisor.invalidate();
                    const next = await waitForEndpointProbeToSettle(supervisor, USER_SEND_NO_ACK_AUTH_PROBE_WAIT_MS);
                    if (next.phase === 'auth_failed') {
                        throw createNotAuthenticatedError();
                    }
                    continue;
                }
                if (current.phase === 'connecting') {
                    const next = await waitForEndpointProbeToSettle(supervisor, USER_SEND_NO_ACK_AUTH_PROBE_WAIT_MS);
                    if (next.phase === 'auth_failed') {
                        throw createNotAuthenticatedError();
                    }
                }
            }
        } finally {
            if (acquiredHandle) {
                await acquiredHandle.release().catch(() => {});
            }
        }
    }

    private getWebSyncClientIdentity(): WebSyncClientIdentity | null {
        if (isEmbedWindowContext() || this.embedSessionScope) return null;
        if (Platform.OS !== 'web' || isDesktopHost()) return null;
        if (this.webSyncClientIdentity) return this.webSyncClientIdentity;
        this.webSyncClientIdentity = resolveWebSyncClientIdentity();
        return this.webSyncClientIdentity;
    }

    private buildCursorScopeForServerAccount(
        serverScopeRaw: string | null | undefined,
        accountIdRaw: string | null | undefined,
    ): ChangesCursorScope | null {
        if (this.embedSessionScope) return null;
        const scope = String(serverScopeRaw ?? '').trim();
        const accountId = String(accountIdRaw ?? '').trim();
        if (!scope || !accountId) return null;
        const identity = this.getWebSyncClientIdentity();
        if (!identity) return { serverScope: scope, accountId };
        return { serverScope: scope, accountId, instanceId: identity.instanceId };
    }

    private buildCursorScopeForServer(serverScopeRaw: string | null | undefined): ChangesCursorScope | null {
        return this.buildCursorScopeForServerAccount(serverScopeRaw, this.serverID);
    }

    private getChangesCursorScope(): ChangesCursorScope | null {
        return this.buildCursorScopeForServer(
            this.getAppliedTransportTarget()?.serverId
            ?? String(getActiveServerSnapshot().serverId ?? '').trim(),
        );
    }

    /** Capture the applied Account's feed baseline before starting a protected read. */
    readAppliedAccountChangesCursor(serverId: string, accountId: string): number | undefined {
        const current = this.getChangesCursorScope();
        if (!current || typeof current === 'string' || current.serverScope !== serverId
            || current.accountId !== accountId || this.changesCursor === null) return undefined;
        const cursor = Number(this.changesCursor);
        return Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : undefined;
    }

    private getExternalSessionCursorScope(sessionId: string): ChangesCursorScope | null {
        return this.buildCursorScopeForServer(
            this.getExternalSessionServerScope(sessionId)
            ?? this.getAppliedTransportTarget()?.serverId
            ?? String(getActiveServerSnapshot().serverId ?? '').trim(),
        );
    }

    private clearActiveAccountSettingsScope(): void {
        this.projectAccountRowsRuntime = null;
        storage.getState().clearProjectAccountRowsScope();
        this.authoringMemoryRuntime = null;
        storage.getState().resetAuthoringMemory();
        this.flushSessionMaterializedMaxSeqForCurrentScopeNow();
        this.pendingSettings = {};
        this.pendingSettingsScope = null;
        this.sessionMaterializedMaxSeqById = {};
        this.deferredTranscriptState = createDeferredTranscriptState();
        this.deferredSessionStateHydrationState = createDeferredSessionStateHydrationState();
        this.notifiedReadySeqByAddressKey = {};
        storage.getState().clearSettingsScope();
        storage.getState().clearProfileScope();
        storage.getState().clearSessionLocalStateScope();
        storage.getState().resetAccountSettingsSyncStatus();
    }

    private async activateAccountSettingsScope(accountId: string): Promise<AccountSettingsScope | null> {
        const serverId = this.getAppliedTransportTarget()?.serverId
            ?? String(getActiveServerSnapshot().serverId ?? '').trim();
        const scope = createAccountSettingsScope(serverId, accountId);
        if (!scope) {
            this.clearActiveAccountSettingsScope();
            return null;
        }

        if (!areAccountSettingsScopesEqual(this.pendingSettingsScope, scope)) {
            this.projectAccountRowsRuntime = null;
            this.authoringMemoryRuntime = null;
            storage.getState().resetAuthoringMemory();
            this.flushSessionMaterializedMaxSeqForCurrentScopeNow();
            storage.getState().resetAccountSettingsSyncStatus();
        }
        const legacyScopes = getServerProfileLegacyServerIds(serverId)
            .map((legacyServerId) => createAccountSettingsScope(legacyServerId, accountId))
            .filter((legacyScope): legacyScope is AccountSettingsScope => legacyScope !== null);
        migratePendingSetupIntentScopes(scope, legacyScopes);
        migratePendingTerminalConnectScopes(scope, legacyScopes);
        migratePendingNotificationActionScopes(scope, legacyScopes);
        migratePendingNotificationNavScopes(scope, legacyScopes);
        await storage.getState().activateSettingsScope(scope, legacyScopes);
        this.hydrateAuthoringMemoryProjection(scope);
        storage.getState().activateProfileScope(scope, legacyScopes);
        storage.getState().activateProjectAccountRowsScope(scope);
        storage.getState().activateSessionLocalStateScope(scope);
        this.pendingSettings = loadPendingAccountSettings(scope);
        this.pendingSettingsScope = scope;
        this.sessionMaterializedMaxSeqById = loadSessionMaterializedMaxSeqById(scope);
        this.deferredTranscriptState = createDeferredTranscriptState();
        this.deferredSessionStateHydrationState = createDeferredSessionStateHydrationState();
        this.notifiedReadySeqByAddressKey = {};
        this.sessionMaterializedMaxSeqDirty = false;
        dbgSettings('Sync.activateAccountSettingsScope: loaded pendingSettings', {
            scope,
            pendingKeys: Object.keys(this.pendingSettings).sort(),
        });
        return scope;
    }

    private parseAccountIdForSettingsScope(
        credentials: AuthCredentials,
        context: string,
    ): string | null {
        try {
            return parseToken(credentials.token);
        } catch (error) {
            this.clearActiveAccountSettingsScope();
            warnSettings('Sync.activateAccountSettingsScopeForCredentials: invalid token', {
                context,
                error: error instanceof Error ? error.message : 'Unknown error',
            });
            return null;
        }
    }

    private async activateAccountSettingsScopeForCredentials(credentials: AuthCredentials): Promise<AccountSettingsScope | null> {
        const accountId = this.parseAccountIdForSettingsScope(credentials, 'activate');
        return accountId ? this.activateAccountSettingsScope(accountId) : null;
    }

    private async configureSettingsSecretKeys(
        credentials: AuthCredentials,
        scope: AccountSettingsScope | null,
    ): Promise<void> {
        if (!scope) {
            this.settingsSecretsKey = null;
            this.settingsSecretsReadKeys = [];
            return;
        }
        try {
            const keySet = await resolveSettingsSecretsKeySet({ credentials, scope });
            this.settingsSecretsKey = keySet?.writeKey ?? null;
            this.settingsSecretsReadKeys = keySet?.readKeys ?? [];
        } catch {
            this.settingsSecretsKey = null;
            this.settingsSecretsReadKeys = [];
        }
    }

    private flushPendingSettingsForCurrentScopeNow(): void {
        if (this.pendingSettingsFlushTimer) {
            clearTimeout(this.pendingSettingsFlushTimer);
            this.pendingSettingsFlushTimer = null;
        }
        this.pendingSettingsDirty = false;
        if (!this.pendingSettingsScope) return;
        savePendingAccountSettings(this.pendingSettingsScope, this.pendingSettings);
    }

    private schedulePendingSettingsFlush = () => {
        scheduleDebouncedPendingSettingsFlush({
            getTimer: () => this.pendingSettingsFlushTimer,
            setTimer: (timer) => {
                this.pendingSettingsFlushTimer = timer;
            },
            markDirty: () => {
                this.pendingSettingsDirty = true;
            },
            consumeDirty: () => {
                if (!this.pendingSettingsDirty) {
                    return false;
                }
                this.pendingSettingsDirty = false;
                return true;
            },
            flush: () => {
                // Persist pending settings for crash/restart safety.
                if (this.pendingSettingsScope) {
                    savePendingAccountSettings(this.pendingSettingsScope, this.pendingSettings);
                }
                // Trigger server sync (can be retried later).
                this.settingsSync.invalidate();
            },
            delayMs: ACCOUNT_SETTINGS_QUIET_FLUSH_DELAY_MS,
        });
    };

    async create(credentials: AuthCredentials, encryption: Encryption | null, target?: SyncServerTarget, options?: SyncCreateOptions) {
        if (options && 'accountId' in options && options.scope.kind === 'embedSession') {
            const previousScope = this.embedSessionScope;
            const sameSessionScope = previousScope !== null
                && previousScope.scope.sessionId === options.scope.sessionId
                && previousScope.accountId === options.accountId
                && previousScope.endpointUrl === options.endpointUrl
                && previousScope.accountMode === options.accountMode;
            const renewalCursor = sameSessionScope && previousScope.approvalGranted === options.approvalGranted
                && storage.getState().isDataReady ? this.changesCursor : null;
            this.disposeEmbedSession({ preserveSessionState: sameSessionScope });
            if (Object.keys(storage.getState().sessions).some((sessionId) => sessionId !== options.scope.sessionId)) {
                storage.setState({ sessions: {}, projectAuthoringSessions: EMPTY_PROJECT_AUTHORING_SESSION_INPUTS, sessionMessages: {}, sessionUserMessageHistory: {}, sessionPending: {}, isDataReady: false, isSessionDraftsReady: false });
                this.sessionViewport.clear();
            }
            const controller = new AbortController();
            const endpointRequest = createServerFetchAtEndpoint({
                endpointUrl: options.endpointUrl, credentials, signal: controller.signal,
                isCurrent: () => this.embedSessionScope?.controller === controller && options.isCurrent(),
            });
            const sessionPath = encodeURIComponent(options.scope.sessionId);
            const embedOptions = options;
            const sync = this;
            function request(path: string, init?: RequestInit, requestOptions?: ServerFetchOptions): Promise<Response>;
            function request<T>(path: string, init: RequestInit | undefined, requestOptions: ServerFetchOptions | undefined, consumeResponse: (response: Response) => Promise<T>): Promise<T>;
            async function request<T>(path: string, init?: RequestInit, requestOptions?: ServerFetchOptions, consumeResponse?: (response: Response) => Promise<T>): Promise<Response | T> {
                const url = new URL(path, embedOptions.endpointUrl);
                const method = (init?.method ?? 'GET').toUpperCase();
                const read = method === 'GET';
                const permitted = url.origin === new URL(embedOptions.endpointUrl).origin && (
                    read && (url.pathname === '/v1/features' || url.pathname === '/v2/cursor'
                        || url.pathname === `/v2/sessions/${sessionPath}`
                        || url.pathname === `/v1/sessions/${sessionPath}/messages`
                        || url.pathname.startsWith(`/v2/sessions/${sessionPath}/messages/by-local-id/`)
                        || url.pathname === `/v1/sessions/${sessionPath}/turns`
                        || url.pathname === '/v2/changes' && url.searchParams.get('sessionId') === embedOptions.scope.sessionId)
                    || (url.pathname === `/v2/sessions/${sessionPath}/pending` || url.pathname.startsWith(`/v2/sessions/${sessionPath}/pending/`))
                    || method === 'POST' && /^\/v1\/actions\/[^/]+$/.test(url.pathname)
                );
                if (!permitted) throw new Error('Request is outside the embed Session corridor');
                const observe = (response: Response) => {
                    if (response.status === 401 && sync.embedSessionScope?.controller === controller && embedOptions.isCurrent()) embedOptions.onCredentialRejected?.();
                };
                if (consumeResponse) return await endpointRequest(path, init, requestOptions, async response => {
                    observe(response);
                    return await consumeResponse(response);
                });
                const response = await endpointRequest(path, init, requestOptions);
                observe(response);
                return response;
            }
            const scope = {
                ...options,
                controller,
                request,
                approvalsSync: new InvalidateSync(async () => {
                    if (this.embedSessionScope?.controller !== controller || !options.isCurrent()) return;
                    await this.refreshEmbedSessionApprovals();
                }, { pause: this.pauseController, onError: error => {
                    if (this.embedSessionScope?.controller === controller && options.isCurrent()) this.reportSyncError(error);
                } }),
            };
            this.embedSessionScope = scope;
            this.appliedServerTarget = { serverId: options.endpointUrl, serverUrl: options.endpointUrl, generation: this.serverScopeGeneration };
            this.credentials = credentials;
            this.encryption = encryption;
            this.serverID = options.accountId;
            this.anonID = '';
            this.changesCursor = renewalCursor;
            this.pauseController.resume();
            if (encryption) this.configureEncryptionRuntime(encryption, options.accountId);
            if (!this.updatesSubscribed) {
                this.subscribeToUpdates();
                this.updatesSubscribed = true;
            }
            this.postSubscriptionChangesCatchUpPending = true;
            apiSocket.initialize({ endpoint: options.endpointUrl, token: credentials.token,
                serverId: options.endpointUrl, generation: this.serverScopeGeneration,
                socketRole: { clientType: 'session-scoped', sessionId: options.scope.sessionId },
                request: scope.request, isCurrent: () => this.embedSessionScope === scope && options.isCurrent(),
                onCredentialRejected: () => { if (this.embedSessionScope === scope && options.isCurrent()) options.onCredentialRejected?.(); },
            }, encryption);
            if (renewalCursor !== null) {
                // Renew the authority and capability projection, then recover the disconnect
                // window through the existing cursor owner instead of bootstrapping history.
                await this.refreshEmbedSessionSnapshot({ detailOnly: true });
                if (this.embedSessionScope === scope && options.isCurrent()) await this.resumeSync('changes-catch-up');
            } else {
                await this.bootstrapSync();
            }
            return;
        }
        if (isEmbedWindowContext()) throw new Error('Embed sync requires a Session scope');
        this.disposeEmbedSession();
        const appliedServerTarget = this.captureAppliedServerTarget(target);
        const accountId = this.parseAccountIdForSettingsScope(credentials, 'create');
        if (!accountId) throw new Error('Invalid auth token');
        // The socket is already configured for this prepared target. Bind the
        // matching Sync authority before publishing its credentials or awaiting
        // any bootstrap helper, so no request can combine the former Home with
        // this Home's bearer.
        this.appliedServerTarget = appliedServerTarget;
        this.credentials = credentials;
        this.encryption = encryption;
        if (encryption) {
            this.configureEncryptionRuntime(encryption, accountId);
        }
        this.anonID = encryption?.anonID ?? '';
        this.serverID = accountId;
        if (this.anonID) {
            initializeTracking(this.anonID);
        }
        setWarmCacheAccountScope(this.serverID);
        this.hydrateWarmCachesForActiveServer({
            serverId: appliedServerTarget.serverId,
            accountId,
            preserveFetchedState: true,
        });
        const settingsScope = await this.activateAccountSettingsScope(accountId);
        this.changesCursor = loadChangesCursor(this.getChangesCursorScope());
        this.publishedAccountChangeCursors = new Map();
        await this.configureSettingsSecretKeys(credentials, settingsScope);
        this.syncJsThreadLagTelemetryRuntime();
        assertSyncServerTargetCurrent(appliedServerTarget);
        if (!this.readAccountAwaitingKeySetup(credentials, appliedServerTarget)) this.settingsUpgradeOpening.keySetupSettled = true;
        await this.#init();
        assertSyncServerTargetCurrent(appliedServerTarget);

        // UX: avoid blocking login forever if initial sync fetches hang/retry indefinitely.
        // We still kick off the sync work in #init(); this just bounds the time we block the login call.
        const initialAwaitTimeoutMs = 2500;
        await Promise.all([
            this.settingsSync.awaitQueue({ timeoutMs: initialAwaitTimeoutMs }),
            this.profileSync.awaitQueue({ timeoutMs: initialAwaitTimeoutMs }),
        ]);
        const features = refreshAuthenticatedServerFeaturesSnapshot({
            credentials,
            serverId: appliedServerTarget.serverId,
            scopedTransport: this.createPreparedFeatureTransport(appliedServerTarget),
        });
        fireAndForget(features, { tag: 'Sync.refreshAuthenticatedServerFeatures.create' });
        this.scheduleAppliedAccountPqEnrollment(credentials, appliedServerTarget, features);
    }

    /** Retire the exact frame authority before a replacement can issue requests. */
    public disposeEmbedSession(options?: Readonly<{ preserveSessionState?: boolean }>): void {
        const scope = this.embedSessionScope;
        if (!scope) return;
        this.bootstrapPauseWaitController?.abort();
        this.retirePendingInitialChangesCursorPrefetch();
        this.initialChangesCursor.reset();
        this.embedSessionScope = null;
        scope.approvalsSync.stop();
        scope.controller.abort('embed-session-retired');
        this.serverScopeGeneration += 1;
        this.userRequestLeaseOwner.crossHardBoundary(() => this.disconnectSocketIntentionally());
        apiSocket.disposeScopedAuthority();
        for (const hydration of this.sessionByIdHydrationInFlight.values()) hydration.invalidate();
        this.sessionByIdHydrationInFlight.clear();
        for (const unit of this.messagesSync.values()) unit.stop();
        this.messagesSync.clear();
        for (const timer of this.pendingMessageCommitRetryTimers.values()) clearTimeout(timer);
        for (const timer of this.pendingOutboxOperationRetryTimers.values()) clearTimeout(timer);
        this.pendingMessageCommitRetryTimers.clear();
        this.pendingOutboxOperationRetryTimers.clear();
        dropSocketSessionWork(scope.scope.sessionId);
        this.activityAccumulator.reset();
        for (const key of this.sessionDataKeys.values()) key.fill(0);
        this.sessionDataKeys.clear();
        this.sessionDataKeyEnvelopes.clear();
        this.encryption?.removeSessionEncryption(scope.scope.sessionId);
        this.encryptionCache.clearAll();
        this.encryption = null;
        this.credentials = { token: '' };
        this.serverID = '';
        this.appliedServerTarget = null;
        this.activeServerSessionIds.clear();
        this.changesCursor = null;
        this.resumeInFlight = null;
        this.changesCatchUpQueuedAfterResume = null;
        this.postSubscriptionChangesCatchUpPending = false;
        if (options?.preserveSessionState !== true) {
            clearEmbedMemoryStorage();
            clearEmbedBrowserRecords();
            this.resetSessionTranscriptState(scope.scope.sessionId);
            this.sessionViewport.clear();
            storage.setState({ sessions: {}, projectAuthoringSessions: EMPTY_PROJECT_AUTHORING_SESSION_INPUTS, sessionMessages: {}, sessionUserMessageHistory: {}, sessionPending: {}, isDataReady: false, isSessionDraftsReady: false });
        }
    }

    private async withSessionRequestLifetime<TResult>(
        signal: AbortSignal | undefined,
        operation: (signal: AbortSignal | undefined) => Promise<TResult>,
        requestScope?: ServerAccountScope,
    ): Promise<TResult> {
        const embed = this.embedSessionScope;
        if (embed) {
            const cancellation = mergeAbortSignals([embed.controller.signal, signal]);
            try { return await operation(cancellation.signal); }
            finally { cancellation.dispose(); }
        }
        const scope = requestScope ?? getActiveServerAccountScope();
        if (!scope) return await operation(signal);
        return await runWithServerAccountScopeRequestGuard({ scope, signal,
            isCurrent: this.createServerScopeGuard(), staleError: () => new StaleServerGenerationError(),
        }, async guard => {
            guard.check();
            return await operation(guard.signal);
        });
    }

    public getSessionAttachmentTransferContext(sessionId: string, options?:
        | Readonly<{ purpose: 'attachmentPreview' }>
        | Readonly<{ purpose: 'attachmentUpload'; target: ExactSessionMachineTargetIdentity }>
    ): SessionAttachmentTransferContext | undefined {
        const scope = this.embedSessionScope;
        if (!scope) {
            if (isEmbedWindowContext()) return undefined;
            const target = options?.purpose === 'attachmentUpload' ? options.target : null;
            if ((!target && options?.purpose !== 'attachmentPreview') || !this.credentials?.token) return undefined;
            if (target ? target.sessionId !== sessionId : !storage.getState().sessions[sessionId]) return undefined;
            const current = this.createServerScopeGuard();
            const lifetime = captureActiveServerAccountScopeCurrentness();
            const encryption = this.encryption;
            const isCurrent = () => current() && lifetime.isCurrent() && this.encryption === encryption;
            return { kind: 'sessionBound', sessionId, call: async <T>(method: string, request: unknown, signal?: AbortSignal | null): Promise<T> => {
                if (!isCurrent()) throw new StaleServerGenerationError();
                const transferRouting = createSessionAttachmentTransferRouting(sessionId, method);
                const response = await this.withSessionRequestLifetime(signal ?? undefined, ownedSignal => target
                    ? sessionRpcWithServerAccountScope<T, unknown>({ sessionId, scope: target, method, payload: request,
                        signal: ownedSignal, transferRouting })
                    : sessionRpcWithPreferredSessionScope<T, unknown>({ sessionId, method, payload: request,
                        signal: ownedSignal, transferRouting }), target ?? undefined);
                if (!isCurrent()) throw new StaleServerGenerationError();
                return response;
            } };
        }
        if (scope.scope.sessionId !== sessionId || !scope.isCurrent()) return undefined;
        if (options?.purpose === 'attachmentUpload'
            && (options.target.accountId !== scope.accountId
                || !areServerProfileIdentifiersEquivalent(options.target.serverId, scope.endpointUrl))) return undefined;
        return {
            kind: 'sessionBound', sessionId,
            call: async <T>(method: string, request: unknown, signal?: AbortSignal | null): Promise<T> => {
                if (this.embedSessionScope !== scope || !scope.isCurrent()) throw new StaleServerGenerationError();
                const response = await this.withSessionRequestLifetime(signal ?? undefined,
                    ownedSignal => apiSocket.sessionRPC<T, unknown>(sessionId, method, request, { signal: ownedSignal,
                        transferRouting: createSessionAttachmentTransferRouting(sessionId, method) }));
                if (this.embedSessionScope !== scope || !scope.isCurrent()) throw new StaleServerGenerationError();
                return response;
            },
        };
    }

    /** Read the already admitted exact scope; execution still rechecks the grant at ingress. */
    public canExecuteEmbedSessionAction(sessionId: string, actionId: string): boolean {
        const scope = this.embedSessionScope;
        return scope !== null && scope.isCurrent() && scope.scope.sessionId === sessionId
            && scope.composerOptionsGrant != null
            && evaluateApiTokenGrantV1({ grant: scope.composerOptionsGrant, actionId,
                target: { kind: 'session', sessionId } }).ok;
    }

    public getEmbedSessionRequestContext() {
        const scope = this.embedSessionScope;
        const credentials = this.credentials;
        if (!scope || !scope.isCurrent() || !credentials) return null;
        const revision = this.serverScopeGeneration;
        const isCurrent = () => this.embedSessionScope === scope && scope.isCurrent();
        return { serverId: scope.endpointUrl, accountId: scope.accountId, sessionId: scope.scope.sessionId,
            accountMode: scope.accountMode,
            credentials, request: scope.request,
            revision, isCurrent,
            onActionAcknowledged: (actionId: string, result: unknown) => {
                if (!isCurrent()) return;
                const session = storage.getState().sessions[scope.scope.sessionId];
                if (!session) return;
                const previous = session.composerOptionsInput ?? scope.composerOptionsInput ?? {};
                const next = applyComposerControlAcknowledgementV1({ sessionId: session.id, options: previous, actionId, result });
                if (next === previous) return;
                scope.composerOptionsInput = projectComposerOptionsInputV1(next, scope.composerOptionsGrant ?? null);
                this.applySessions([{ ...session, composerOptionsInput: scope.composerOptionsInput }], 'projection');
            },
            onRetire: (cancel: () => void) => {
                if (!isCurrent()) {
                    cancel();
                    return { dispose(): void {} };
                }
                scope.controller.signal.addEventListener('abort', cancel, { once: true });
                return { dispose: () => scope.controller.signal.removeEventListener('abort', cancel) };
            } };
    }

    private async refreshEmbedSessionSnapshot(options?: Readonly<{
        detailOnly?: boolean;
        followReplacement?: boolean;
        signal?: AbortSignal;
    }>): Promise<void> {
        const scope = this.embedSessionScope;
        if (!scope || !scope.isCurrent()) return;
        const shouldContinue = () => this.embedSessionScope === scope && scope.isCurrent()
            && !this.pauseController.isPaused() && !options?.signal?.aborted;
        if (!shouldContinue()) return;
        const sessionId = scope.scope.sessionId;
        const detailOnly = options?.detailOnly === true;
        const snapshot = (async () => {
            const hydration = await this.ensureSessionVisibleForMessageRoute(sessionId, {
                fresh: true, includeTurnsProjection: !detailOnly, hydrateMessages: false,
                scopeCurrentness: shouldContinue, signal: options?.signal,
            });
            if (!shouldContinue()) return 'stopped' as const;
            if (hydration.kind === 'awaiting_push') return 'superseded' as const;
            if (hydration.kind !== 'available') throw new Error(hydration.errorCode ?? 'Embed Session is unavailable');
            const session = storage.getState().sessions[sessionId];
            if (!detailOnly && session && isSessionContentReadable(readSessionContentAvailability(session))) {
                await this.getOrCreateMessagesSync(sessionId).invalidateAndAwait({ signal: options?.signal });
                if (!shouldContinue()) return 'stopped' as const;
                await this.fetchPendingMessages(sessionId);
            }
            return 'applied' as const;
        })();
        if (!detailOnly) scope.fullSnapshot = snapshot;

        let attempt = snapshot;
        for (;;) {
            const result = await attempt;
            if (!shouldContinue() || result === 'applied') return;
            // A cursor repair captures its base before replacing the detail read. Bootstrap
            // borrows that complete snapshot without reopening the old read or advancing the cursor.
            const replacement = options?.followReplacement ? scope.fullSnapshot : undefined;
            if (replacement && replacement !== attempt) {
                attempt = replacement;
                continue;
            }
            throw new Error(result === 'superseded' ? 'stale_response' : 'Embed Session snapshot was interrupted');
        }
    }

    private async refreshEmbedSessionApprovals(): Promise<void> {
        const scope = this.embedSessionScope;
        if (!scope || !scope.isCurrent()) return;
        const inventoryReadStartedWith = storage.getState().artifacts;
        const artifacts = scope.approvalGranted === true ? await fetchEmbedSessionApprovalArtifacts({
            request: scope.request,
            serverId: scope.endpointUrl,
            accountId: scope.accountId,
            sessionId: scope.scope.sessionId,
        }) : [];
        if (this.embedSessionScope !== scope || !scope.isCurrent()) return;
        storage.getState().applyArtifacts(
            artifacts,
            inventoryReadStartedWith,
            { approvalSessionIds: [scope.scope.sessionId] },
            'inventory',
        );
    }

    async restore(credentials: AuthCredentials, encryption: Encryption | null, target?: SyncServerTarget) {
        if (isEmbedWindowContext()) throw new Error('Embed sync requires a Session scope');
        const appliedServerTarget = this.captureAppliedServerTarget(target);
        const accountId = this.parseAccountIdForSettingsScope(credentials, 'restore');
        if (!accountId) throw new Error('Invalid auth token');
        this.appliedServerTarget = appliedServerTarget;
        this.credentials = credentials;
        this.encryption = encryption;
        // NOTE: No awaiting anything here, we're restoring from a disk (ie app restarted)
        if (encryption) {
            this.configureEncryptionRuntime(encryption, accountId);
        }
        this.anonID = encryption?.anonID ?? '';
        this.serverID = accountId;
        if (this.anonID) {
            initializeTracking(this.anonID);
        }
        setWarmCacheAccountScope(this.serverID);
        this.hydrateWarmCachesForActiveServer({
            serverId: appliedServerTarget.serverId,
            accountId,
            preserveFetchedState: true,
        });
        const settingsScope = await this.activateAccountSettingsScope(accountId);
        this.changesCursor = loadChangesCursor(this.getChangesCursorScope());
        this.publishedAccountChangeCursors = new Map();
        await this.configureSettingsSecretKeys(credentials, settingsScope);
        this.syncJsThreadLagTelemetryRuntime();
        assertSyncServerTargetCurrent(appliedServerTarget);
        if (!this.readAccountAwaitingKeySetup(credentials, appliedServerTarget)) this.settingsUpgradeOpening.keySetupSettled = true;
        await this.#init();
        assertSyncServerTargetCurrent(appliedServerTarget);
        const features = refreshAuthenticatedServerFeaturesSnapshot({
            credentials, serverId: appliedServerTarget.serverId,
            scopedTransport: this.createPreparedFeatureTransport(appliedServerTarget),
        });
        fireAndForget(features, { tag: 'Sync.refreshAuthenticatedServerFeatures.restore' });
        this.scheduleAppliedAccountPqEnrollment(credentials, appliedServerTarget, features);
    }

    /** The encrypted Account this device still has to give its post-quantum key. */
    private readAccountAwaitingKeySetup(credentials: AuthCredentials, target: SyncServerTarget) {
        if (!isLegacyAuthCredentials(credentials)
            || credentials.custody === 'historical' || credentials.recoveryLocator) return null;
        const identity = readScopedAccountEncryptionIdentity(target.serverId, credentials);
        return identity?.mode === 'e2ee' && !identity.signedXWingRecipient && !identity.rotatedContentKeyFingerprint ? identity : null;
    }

    private scheduleAppliedAccountPqEnrollment(
        credentials: AuthCredentials,
        appliedServerTarget: SyncServerTarget,
        features: ReturnType<typeof refreshAuthenticatedServerFeaturesSnapshot>,
    ): void {
        const opening = this.settingsUpgradeOpening;
        // Every way this setup ends lets the first Settings opening decide.
        const settle = () => {
            if (opening.keySetupSettled) return;
            opening.keySetupSettled = true;
            if (this.settingsUpgradeOpening === opening && opening.state === 'pending') this.settingsSync.invalidate();
        };
        const identity = this.readAccountAwaitingKeySetup(credentials, appliedServerTarget);
        if (!identity) return settle();
        const { serverId, serverUrl, runtimeOrigin, homeCarrier, certificateEndpoint } = appliedServerTarget;
        // A key-free socket observation can carry the verifier hint without the proof.
        const verifyExistingRecipient = identity.pqEnrollmentAvailable === true;

        const isScopeCurrent = this.createAppliedTransportScopeGuard(appliedServerTarget);
        const enrollmentCredentialScope = resolveAuthCredentialsScopeKey(credentials);
        const isCredentialCurrent = () => this.credentials != null
            && resolveAuthCredentialsScopeKey(this.credentials) === enrollmentCredentialScope;
        const schedule = (serverIdentityId: string | null | undefined) => {
            if (!serverIdentityId || !isScopeCurrent() || !isCredentialCurrent()) return;
            return scheduleCreatedAccountPqEnrollment({
                canonicalServerUrl: serverUrl, endpointUrl: serverUrl, serverId, serverIdentityId,
                ...(runtimeOrigin ? { runtimeOrigin } : {}),
                ...(homeCarrier ? { homeCarrier } : {}),
                ...(certificateEndpoint ? { certificateEndpoint } : {}),
                ...(verifyExistingRecipient ? { verifyExistingRecipient: true as const } : {}),
                isCurrent: () => isScopeCurrent() && isCredentialCurrent()
                    && getServerProfileById(serverId)?.serverIdentityId === serverIdentityId,
            }, credentials.token);
        };
        // The signed Features read can replace this transport by publishing the
        // exact Home descriptor, even when the stable Home identity is known.
        fireAndForget(features.then(snapshot => {
            if (!isFocusedSyncServerTargetCurrent(appliedServerTarget)) return;
            const pinnedHomeId = getServerProfileById(serverId)?.serverIdentityId;
            return schedule(snapshot.status === 'ready' ? snapshot.serverIdentityId ?? pinnedHomeId : pinnedHomeId);
        }).finally(settle), { tag: 'Sync.scheduleAppliedAccountPqEnrollment' });
    }

    /**
     * The local phase of restore: publish this Account/Home's persisted warm rows into
     * the store synchronously, before any carrier, socket or request exists.
     *
     * The warm cache is a local projection, so an unreachable Home (a failed Iroh
     * carrier, an offline network) must never stand between it and the list. Restore
     * and switch still call the same owner once their transport target is bound; the
     * `preserveFetchedState` guard keeps either call from overwriting fetched rows.
     */
    public hydrateLocalState(credentials: AuthCredentials, target?: SyncServerTarget): void {
        this.locallyHydratedTarget = target ?? getActiveServerSnapshot();
        hydrateLocalSyncState(credentials, target, {
            onAccountScopeSelected: (settingsScope) => {
                if (!areAccountSettingsScopesEqual(this.pendingSettingsScope, settingsScope)) {
                    this.authoringMemoryRuntime = null;
                    this.projectAccountRowsRuntime = null;
                    storage.getState().activateProjectAccountRowsScope(settingsScope);
                }
            },
            hasFetchedSessionsSnapshot: this.hasFetchedSessionsSnapshotForActiveServer,
        });
    }

    private hydrateWarmCachesForActiveServer(options?: Readonly<{
        serverId?: string;
        accountId?: string;
        preserveFetchedState?: boolean;
    }>): void {
        hydrateWarmCachesForServer({
            serverId: options?.serverId
                ?? this.getAppliedTransportTarget()?.serverId
                ?? String(getActiveServerSnapshot().serverId ?? '').trim(),
            accountId: options?.accountId,
            preserveFetchedState: options?.preserveFetchedState,
            hasFetchedSessionsSnapshot: this.hasFetchedSessionsSnapshotForActiveServer,
        });
    }

    /** Read only the already-bound exact-Home projection; this never acquires transport. */
    public readSessionSystemRecordObservation = (address: SessionAddress) => {
        for (const repository of this.sessionSystemRecordRepositories.values()) {
            if (!areServerProfileIdentifiersEquivalent(repository.scope.serverId, address.serverId)) continue;
            const authority = repository.readObservationAuthority(address);
            if (authority) return { ...authority, scope: repository.scope, session: address, repository };
        }
        return null;
    };

    /** Execute under one explicit Home/Account lease; no callback may retain request. */
    public withSessionSystemRecordRuntime = async <T>(
        address: SessionAddress,
        operation: (runtime: SessionSystemRecordRuntime) => Promise<T>,
        options?: Readonly<{ forceSessionRefresh?: boolean; fresh?: boolean }>,
    ): Promise<SessionSystemRecordFetchResult<T>> => {
        const sessionAddress = normalizeSessionAddress(address.serverId, address.sessionId);
        if (!sessionAddress) return { status: 'forbidden' };
        let credentialCurrent = true;
        const unsubscribeCredentialChange = subscribeHomeCredentialChange(({ serverId }) => {
            if (areServerProfileIdentifiersEquivalent(serverId, sessionAddress.serverId)) credentialCurrent = false;
        });
        let repositoryCurrent = () => true;
        const isCurrent = () => credentialCurrent && repositoryCurrent();
        let authority: ServerAccountRequestAuthority;
        try {
            authority = await captureServerRequestAuthorityForServerAccountScope({
                serverId: sessionAddress.serverId,
                activeRequest: this.requestViaConfiguredSocket,
            });
        } catch (error) {
            unsubscribeCredentialChange();
            return isCurrent() ? projectSessionSystemRecordFetchFailure(error) : { status: 'forbidden' };
        }
        try {
            if (!isCurrent() || !areServerProfileIdentifiersEquivalent(authority.scope.serverId, sessionAddress.serverId)) return { status: 'forbidden' };
            if (!authority.context.credentials) return { status: 'forbidden' };
            const sessionEncryption = authority.context.encryption;
            let readSessionEncryption = () => sessionEncryption?.getSessionEncryption(sessionAddress.sessionId) ?? null;
            // Reuse the canonical exact-Session hydration and its in-flight
            // coalescer. Several record observers must not each perform another
            // full Session read merely to obtain mode/access/key context.
            const hydrated = await this.ensureSessionVisibleForMessageRoute(sessionAddress.sessionId, {
                serverId: sessionAddress.serverId,
                forceRefresh: options?.forceSessionRefresh === true,
                fresh: options?.fresh === true,
                hydrateMessages: false,
                authority,
                scopeCurrentness: isCurrent,
                onHydratedSessionReader: reader => { readSessionEncryption = reader; },
            });
            if (!isCurrent()) return { status: 'forbidden' };
            if (hydrated.kind !== 'available') return projectSessionSystemRecordHydrationFailure(hydrated);
            const session = storage.getState().sessions[sessionAddress.sessionId] ?? null;
            if (!session || !areServerProfileIdentifiersEquivalent(session.serverId, sessionAddress.serverId)) return { status: 'invalid_response' };
            const key = serverAccountScopeKeySuffix(authority.scope);
            let repository = this.sessionSystemRecordRepositories.get(key);
            if (!repository) {
                repository = createSessionSystemRecordRepository({
                    scope: authority.scope,
                    request: createServerRequestForServerAccountScope({
                        scope: authority.scope,
                        activeRequest: this.requestViaConfiguredSocket,
                    }),
                    retryBackoff: {
                        minDelayMs: this.syncTuning.invalidateSyncBackoffMinDelayMs,
                        maxDelayMs: this.syncTuning.invalidateSyncBackoffMaxDelayMs,
                    },
                });
                this.sessionSystemRecordRepositories.set(key, repository);
            }
            repositoryCurrent = repository.isCurrent;
            if (!isCurrent()) return { status: 'forbidden' };
            const readSession = (): SessionSystemRecordRuntime['session'] | null => {
                if (!isCurrent()) return null;
                const current = storage.getState().sessions[sessionAddress.sessionId] ?? null;
                return current && areServerProfileIdentifiersEquivalent(current.serverId, sessionAddress.serverId)
                    ? current
                    : null;
            };
            const readContentContext = (): SessionStoredContentContext | null => {
                const current = readSession();
                if (!current) return null;
                if (current.encryptionMode === 'plain') return { mode: 'plain' };
                if (current.encryptionMode !== 'e2ee') return null;
                return {
                    mode: 'e2ee',
                    encryption: readSessionEncryption(),
                };
            };
            const contentContext = readContentContext();
            repository.retainObservationAuthority(sessionAddress, {
                readCapabilities: () => readSession()?.access?.capabilities ?? null,
                readContentContext,
                isCurrent,
            });
            const value = await operation({
                scope: authority.scope,
                request: async (path, init, options) => {
                    if (!isCurrent()) throw new Error('Session System Record scope retired');
                    return await authority.request(path, init, options);
                },
                repository,
                session,
                contentContext,
                readSession,
                readContentContext,
                isCurrent,
            });
            return isCurrent() ? { status: 'ok', value } : { status: 'forbidden' };
        } catch (error) {
            if (!isCurrent()) return { status: 'forbidden' };
            return projectSessionSystemRecordFetchFailure(error);
        } finally {
            unsubscribeCredentialChange();
            await authority.release();
        }
    };

    public reconfigureSessionDraftRepositoryForAccountMode(
        credentials: AuthCredentials,
        accountMode: 'plain' | 'e2ee',
    ): void {
        const scope = getActiveServerAccountScope();
        // A mode switch may carry new key material; a renewed bearer of the engine's sign-in is still its own.
        const engineCredentials = this.credentials;
        if (!scope || !engineCredentials || !isSameAuthBearerSignIn(credentials.token, engineCredentials.token)) {
            throw new Error('Session draft repository scope is unavailable');
        }
        const appliedTarget = this.getAppliedTransportTarget();
        const appliedTransportIsCurrent = appliedTarget
            ? this.createAppliedTransportScopeGuard(appliedTarget)
            : () => false;
        const draftEncryption = this.encryption;
        const isDraftScopeCurrent = () => appliedTransportIsCurrent()
            && this.credentials === engineCredentials
            && this.encryption === draftEncryption
            && areServerAccountScopesEqual(getActiveServerAccountScope(), scope);
        const configured = this.sessionDraftRepositoryConfiguration;
        if (configured && configured.credentials === credentials && configured.accountMode === accountMode
            && configured.syncEnabled === this.sessionDraftSyncEnabled && configured.isCurrent()) return;
        this.sessionDraftRepositoryConfiguration = { credentials, accountMode, syncEnabled: this.sessionDraftSyncEnabled, isCurrent: isDraftScopeCurrent };
        const draftRequest = createServerRequestForServerAccountScope({ scope, activeRequest: this.requestViaConfiguredSocket });
        const draftReadTransport = this.createAppliedReadTransport(appliedTarget);
        const readContext = (sessionId: string, resolvedMode?: 'plain' | 'e2ee', contextEncryption = draftEncryption): SessionDraftContext => {
            if (!isDraftScopeCurrent()) return null;
            const state = storage.getState();
            const retained = state.sessions[sessionId];
            const session = retained && areServerProfileIdentifiersEquivalent(retained.serverId, scope.serverId)
                ? retained
                : readSessionListRowForServerId(state.sessionListRowsByServerId, scope.serverId, sessionId);
            const mode = resolvedMode ?? session?.encryptionMode;
            if (!mode) return null;
            assertUiSessionEncryptionModeAllowed({
                mode,
                requirement: resolveUiClientEncryptionRequirement({ syncedSettings: state.settings, localSettings: state.settings }),
            });
            return mode === 'plain' ? { mode: 'plain' }
                : { mode: 'e2ee', encryption: contextEncryption?.getSessionEncryption(sessionId) ?? null };
        };
        this.sessionDraftFlushSync?.stop();
        const draftFlushSync = this.sessionDraftSyncEnabled ? new InvalidateSync(async () => {
            if (isDraftScopeCurrent()) await retryPendingSessionDrafts(scope);
        }, {
            pause: this.pauseController,
            backoff: {
                minDelayMs: this.syncTuning.invalidateSyncBackoffMinDelayMs,
                maxDelayMs: this.syncTuning.invalidateSyncBackoffMaxDelayMs,
                maxFailureCount: 'infinite',
            },
            shouldRetry: error => isDraftScopeCurrent() && shouldRetrySyncInvalidation(error),
        }) : null;
        this.sessionDraftFlushSync = draftFlushSync;
        configureSessionDraftRepository({
            scope,
            onFlushRetryRequested: error => {
                if (isDraftScopeCurrent() && (error === undefined || shouldRetrySyncInvalidation(error))) {
                    draftFlushSync?.invalidate();
                }
            },
            transport: this.sessionDraftSyncEnabled ? createApiSessionDraftsTransport({ request: draftRequest }) : undefined,
            cipher: createSessionDraftCipher({
                accountStorage: async usage => {
                    if (!isDraftScopeCurrent()) return null;
                    const account = await resolveAccountScopedStorageContext(credentials, {
                        usage, request: draftRequest, readTransport: draftReadTransport,
                        serverId: scope.serverId, encryption: draftEncryption,
                    });
                    return isDraftScopeCurrent() ? account : null;
                },
                getSessionContext: async (sessionId) => {
                    const context = readContext(sessionId);
                    if (context && (context.mode === 'plain' || context.encryption)) return context;
                    if (appliedTarget && isDraftScopeCurrent()) {
                        // Draft recovery needs the Session's mode and cipher, not
                        // its metadata, Agent state, transcript or full store entity.
                        const result = await fetchSessionByIdWithServerScope({
                            sessionId,
                            serverId: appliedTarget.serverId,
                            contentDemand: 'encryption-context',
                            activeCredentials: credentials,
                            activeEncryption: draftEncryption,
                            sessionDataKeys: this.sessionDataKeys,
                            sessionDataKeyEnvelopes: this.sessionDataKeyEnvelopes,
                            activeRequest: this.requestViaConfiguredSocket,
                            activeReadTransport: this.createAppliedReadTransport(appliedTarget),
                            applySessions: this.applySessions,
                            log,
                            isCurrent: isDraftScopeCurrent,
                        });
                        return result.ok ? readContext(sessionId, result.encryptionMode) : null;
                    }
                    return null;
                },
                withSessionContexts: async (sessionIds, operation) => {
                    const contexts = new Map<string, SessionDraftContext>();
                    const missing: string[] = [];
                    for (const sessionId of sessionIds) {
                        const context = readContext(sessionId);
                        if (context && (context.mode === 'plain' || context.encryption)) contexts.set(sessionId, context);
                        else missing.push(sessionId);
                    }
                    if (!missing.length || !appliedTarget || !isDraftScopeCurrent()) return await operation(contexts);
                    return await runWithServerRequestAuthorityForServerAccountScope({
                        scope, activeRequest: this.requestViaConfiguredSocket,
                    }, async authority => {
                        const currentness = createOperationAccountCurrentnessSource({ credentials,
                            request: authority.request, serverId: scope.serverId });
                        try {
                            const results = await readSessionEncryptionContextsForAuthority({
                                authority, sessionIds: missing,
                                sessionDataKeys: this.sessionDataKeys, sessionDataKeyEnvelopes: this.sessionDataKeyEnvelopes,
                                accountCurrentnessSource: currentness, isCurrent: isDraftScopeCurrent,
                            });
                            for (const [sessionId, result] of results) contexts.set(sessionId,
                                result.ok ? readContext(sessionId, result.encryptionMode, authority.context.encryption) : null);
                            const value = await operation(contexts);
                            await currentness.ensureCurrent();
                            return value;
                        } finally { currentness.dispose(); }
                    });
                },
                randomBytes: getRandomBytes,
            }),
            syncEnabled: this.sessionDraftSyncEnabled,
            onDraftRemoved: ({ scope: removedScope, document }) => (
                removeRunnerCreatorCustodyForRemovedDraft({ scope: removedScope, document })
            ),
        });
    }

    private prepareSessionDraftRepositoryRuntime(params: Readonly<{
        forceSnapshotHydration?: boolean;
    }> = {}): Promise<void> {
        const scope = getActiveServerAccountScope();
        const credentials = this.credentials;
        if (!scope || !credentials) return Promise.resolve();
        const capturedScope = scope;
        const capturedGeneration = this.serverScopeGeneration;
        const shouldContinue = () => (
            this.serverScopeGeneration === capturedGeneration
            && areServerAccountScopesEqual(getActiveServerAccountScope(), capturedScope)
        );
        return this.sessionDraftRuntimePreparationGate.run({
            scope: capturedScope,
            force: params.forceSnapshotHydration === true,
            hydrate: async () => {
                if (
                    params.forceSnapshotHydration === true
                    || !areServerAccountScopesEqual(this.sessionDraftRepositoryConfiguredScope, capturedScope)
                ) {
                    const syncDecision = await resolveRuntimeFeatureDecisionOrThrow({
                        featureId: 'sessions.drafts',
                        serverId: capturedScope.serverId,
                    });
                    const syncEnabled = syncDecision.state === 'enabled';
                    if (!shouldContinue()) return false;
                    this.sessionDraftSyncEnabled = syncEnabled;
                    if (syncEnabled) {
                        const mode = await fetchAccountEncryptionMode(credentials);
                        if (!shouldContinue()) return false;
                        this.reconfigureSessionDraftRepositoryForAccountMode(credentials, mode.mode);
                    } else {
                        this.sessionDraftRepositoryConfiguration = null;
                        configureSessionDraftRepository({ syncEnabled: false });
                    }
                    this.sessionDraftRepositoryConfiguredScope = capturedScope;
                }
                if (!shouldContinue()) return false;
                await migrateLegacySessionDrafts(capturedScope, shouldContinue);
                if (!shouldContinue()) return false;
                return true;
            },
        });
    }

    private async ensureSessionDraftRepositoryRuntimeReady(params: Readonly<{
        forceSnapshotHydration?: boolean;
        isCurrent?: () => boolean;
        addressKind?: 'newSession';
    }> = {}): Promise<void> {
        const scope = getActiveServerAccountScope();
        const generation = this.serverScopeGeneration;
        if (!scope) return;
        const isCurrent = () => generation === this.serverScopeGeneration
            && areServerAccountScopesEqual(getActiveServerAccountScope(), scope)
            && (params.isCurrent?.() ?? true);
        const hydrate = (gapOnly: boolean) => async () => {
            await this.prepareSessionDraftRepositoryRuntime(params);
            if (!isCurrent()) return false;
            this.sessionDraftSnapshotIncomplete = true;
            const complete = await ensureSessionDraftRepositoryHydrated(scope, { gapOnly, isCurrent });
            if (!isCurrent()) return false;
            this.sessionDraftSnapshotIncomplete = !complete;
            this.sessionDraftSnapshotPasses += 1;
            return true;
        };
        if (params.addressKind === 'newSession') {
            await this.sessionDraftNewSessionHydrationGate.run({
                scope,
                force: false,
                hydrate: async () => {
                    await this.prepareSessionDraftRepositoryRuntime();
                    return isCurrent() && await ensureSessionDraftRepositoryHydrated(scope, { addressKind: 'newSession', isCurrent });
                },
            });
            // An earlier explicit recovery may have a known gap. Repair that
            // gap by address without reopening the ordinary Account census.
            if (this.sessionDraftSnapshotIncomplete && isCurrent()) {
                await this.sessionDraftRuntimeHydrationGate.run({ scope, force: true, hydrate: hydrate(true) });
            }
            return;
        }
        const passesBefore = this.sessionDraftSnapshotPasses;
        await this.sessionDraftRuntimeHydrationGate.run({
            scope,
            force: params.forceSnapshotHydration === true,
            hydrate: hydrate(false),
        });
        // A finished census that could not open some Session contexts leaves a known
        // address gap. Later passes retry exactly those addresses; re-listing the
        // Account is reserved for explicit refresh and unknown gaps. A pass that
        // joined or ran a snapshot just now has nothing newer to retry.
        if (!this.sessionDraftSnapshotIncomplete || this.sessionDraftSnapshotPasses !== passesBefore || !isCurrent()) return;
        await this.sessionDraftRuntimeHydrationGate.run({ scope, force: true, hydrate: hydrate(true) });
    }

    /** The active New Session section owns its collection demand. */
    public observeSessionDraftCollection(scope: ServerAccountScope): () => void {
        if (!areServerAccountScopesEqual(getActiveServerAccountScope(), scope)) return () => {};
        const firstObserver = this.sessionDraftCollectionObservers.size === 0;
        const observer = {};
        this.sessionDraftCollectionObservers.add(observer);
        if (firstObserver) {
            const generation = this.serverScopeGeneration;
            const routeReady = this.bootstrapForegroundReady?.route ?? Promise.resolve();
            fireAndForget(routeReady.then(() => {
                if (generation !== this.serverScopeGeneration) return;
                return this.refreshSessionDraftRepositoryForSync({ observedOnly: true });
            }), { tag: 'Sync.observeSessionDraftCollection' });
        }
        return () => { this.sessionDraftCollectionObservers.delete(observer); };
    }

    /** Foreground editors prepare the repository and materialize their exact addresses. */
    public async prepareSessionDraftSurface(
        lifetime: ServerAccountScopeLifetime,
        addresses: readonly Extract<SessionDraftAddressV2, { kind: 'session' | 'newSession' }>[],
        options: Readonly<{ demand?: 'held'; isDemandCurrent?: () => boolean }> = {},
    ): Promise<boolean> {
        const scope = lifetime.scope;
        if (!lifetime.isCurrent() || options.isDemandCurrent?.() === false) return false;
        if (!areServerAccountScopesEqual(getActiveServerAccountScope(), scope)) {
            // Inactive Homes keep their existing invocation-owned authority;
            // never configure the active singleton for a background surface.
            try {
                await Promise.all(addresses.map(async address => {
                    if (address.kind === 'session') {
                        await this.materializeExistingSessionDraft(address.sessionId, lifetime);
                        return;
                    }
                    const profile = getServerProfileById(scope.serverId);
                    if (!profile) throw new Error('Session draft Home unavailable');
                    await runWithSessionDraftRepositoryScopedRuntime({
                        binding: lifetime,
                        activeRequest: createServerFetchAtEndpoint({ endpointUrl: profile.serverUrl, serverId: scope.serverId }),
                        operation: params => materializeExactSessionDraftWithScopedRuntime({ ...params, address }),
                    });
                }));
            } catch {
                log.log('[session-drafts] Scoped foreground hydration unavailable; retaining local drafts');
            }
            return lifetime.isCurrent();
        }
        const generation = this.serverScopeGeneration;
        const credentials = this.credentials;
        const isCurrent = () => lifetime.isCurrent() && (options.isDemandCurrent?.() ?? true)
            && credentials !== null && credentials === this.credentials
            && generation === this.serverScopeGeneration
            && areServerAccountScopesEqual(getActiveServerAccountScope(), scope);
        if (!isCurrent()) return false;
        try {
            await this.prepareSessionDraftRepositoryRuntime();
            if (!isCurrent()) return false;
            return await ensureSessionDraftAddressesHydrated(scope, addresses, options.demand, isCurrent);
        } catch {
            // Match Account hydration's locally durable fallback, without marking the whole list ready.
            log.log('[session-drafts] Foreground hydration unavailable; retaining local drafts');
            return isCurrent();
        }
    }

    private markSessionDraftsReady(): void {
        storage.setState(state => state.isSessionDraftsReady ? state : { isSessionDraftsReady: true });
    }

    private async refreshSessionDraftRepositoryForSync(params: Readonly<{
        forceSnapshotHydration?: boolean;
        observedOnly?: boolean;
    }> = {}): Promise<void> {
        const scope = getActiveServerAccountScope();
        const generation = this.serverScopeGeneration;
        const isCurrent = () => generation === this.serverScopeGeneration
            && areServerAccountScopesEqual(getActiveServerAccountScope(), scope)
            && (!params.observedOnly || this.sessionDraftCollectionObservers.size > 0);
        if (!scope || !isCurrent()) return;
        try {
            await this.ensureSessionDraftRepositoryRuntimeReady({
                ...params,
                isCurrent,
                addressKind: params.observedOnly ? 'newSession' : undefined,
            });
        } catch {
            // Drafts are locally durable and the hydration gate retries after a failed run.
            // A draft-only outage must not suppress already-loaded account projections.
            log.log('[session-drafts] Snapshot hydration unavailable; retaining local drafts and retrying on the next sync');
        }
        if (isCurrent()) this.markSessionDraftsReady();
    }

    private async rearmSessionDraftWrites(): Promise<void> {
        const generation = this.serverScopeGeneration;
        try {
            await this.prepareSessionDraftRepositoryRuntime();
            if (generation === this.serverScopeGeneration) this.sessionDraftFlushSync?.invalidateCoalesced();
        } catch {
            log.log('[session-drafts] Pending draft write recovery unavailable; retaining local drafts');
        }
    }

    private resetServerScopedRuntimeState = (targetToReset?: SyncServerTarget | null) => {
        this.settingsLifetime.abort();
        this.settingsLifetime = new AbortController();
        this.settingsUpgradeOpening = { state: 'pending' };
        this.machineContentRootDeliveriesAwaitingUpgrade = [];
        this.bootstrapPauseWaitController?.abort();
        this.retirePendingInitialChangesCursorPrefetch();
        this.bootstrapForegroundReady = null;
        for (const demand of this.accountInventoryDemands.values()) demand.admit();
        this.accountInventoryDemands.clear();
        this.bootstrapEnvelopeRepairProfile = null;
        this.pendingResourceEnvelopeRepair = undefined;
        this.appliedPendingQueueOwner = null;
        this.projectAccountRowsRuntime = null;
        storage.getState().clearProjectAccountRowsScope();
        this.credentials = { token: '' };
        this.authoringMemoryRuntime = null;
        storage.getState().resetAuthoringMemory();
        apiSocket.invalidateRequests('server-switch');
        this.automationRunTraversalTokensByAutomationId.clear();
        this.automationsReadForCredentials = null;
        this.automationCatalogRefreshPending = false;
        this.automationRunRefreshPending = false;
        this.pendingAutomationRunRefreshIds.clear();
        this.automationRefreshRequestedCursor = 0;
        this.automationFullRefreshRequestedCursor = 0;
        this.automationSummariesAppliedCursor = 0;
        this.automationRunsAppliedCursor = 0;
        this.automationInFlightIncludesRuns = false;
        this.changesCatchUpQueuedAfterResume = null;
        this.postSubscriptionChangesCatchUpPending = false;
        this.sessionEnvelopeDueReadPending = true;
        this.sessionDraftSyncEnabled = false;
        this.sessionDraftFlushSync?.stop();
        this.sessionDraftFlushSync = null;
        this.sessionDraftSnapshotIncomplete = false;
        this.sessionDraftRepositoryConfiguredScope = null;
        this.sessionDraftRepositoryConfiguration = null;
        this.sessionDraftRuntimeHydrationGate.reset();
        this.sessionDraftNewSessionHydrationGate.reset();
        this.sessionDraftCollectionObservers.clear();
        this.sessionDraftRuntimePreparationGate.reset();
        configureSessionDraftRepository({ syncEnabled: false });
        // The UI-sync generation fence is the sole shared Account retirement
        // boundary. Consumers receive synchronous owner-local cancellation
        // before this reset continues, while no consumer cleanup is awaited.
        this.pluginAvailabilityProjectionHydrator.reset();
        clearPluginAccountAvailabilityProjection();
        retireActiveServerAccountScopeLifetime();
        this.artifactBodyRetention.reset();
        retireAccountPlan(targetToReset?.serverId ?? this.getAppliedTransportTarget()?.serverId);
        retireLeavingSessions(targetToReset?.serverId ?? this.getAppliedTransportTarget()?.serverId);
        // Retire only the Home being reset: a finite operation captured for another
        // explicit Home must not be torn down by a focus switch.
        invalidateAccountEncryptionModeCache({
            reason: 'scope-reset',
            serverId: targetToReset?.serverId ?? this.getAppliedTransportTarget()?.serverId ?? null,
        });
        machineProcessesStore.reset();
        machineResourceStore.reset();
        // Session System Record repositories are qualified by their captured
        // Home/Account credential, not by whichever Home owns the focused
        // socket. Credential mutation retires the exact Home above; switching
        // or resetting the focused runtime must not tear down observations for
        // a different Home.
        this.stopJsThreadLagTelemetryRuntime();
        this.serverScopeGeneration += 1;
        this.flushPendingSettingsForCurrentScopeNow();
        this.clearActiveAccountSettingsScope();
        this.userRequestLeaseOwner.crossHardBoundary(() => this.disconnectSocketIntentionally());
        this.activityAccumulator.reset();

        for (const timer of this.pendingMessageCommitRetryTimers.values()) {
            clearTimeout(timer);
        }
        this.pendingMessageCommitRetryTimers.clear();
        for (const timer of this.pendingOutboxOperationRetryTimers.values()) {
            clearTimeout(timer);
        }
        this.pendingOutboxOperationRetryTimers.clear();

        for (const timer of this.messagesSync.values()) {
            timer.stop();
        }
        this.messagesSync.clear();
        this.sessionReceivedMessages.clear();
        this.sessionMessagesBeforeSeqByKey.clear();
        this.sessionMessagesHasMoreOlderByKey.clear();
        for (const sessionId of [...this.sessionMessagesTailDiscontinuityBySessionId.keys()]) {
            storage.getState().setSessionTailContiguousBoundary(sessionId, null);
        }
        this.sessionMessagesTailDiscontinuityBySessionId.clear();
        this.sessionMessagesFetchLatestInFlightByKey.clear();
        this.sessionMessagesFetchedLatestByKey.clear();
        this.sessionMessagesLoadingOlderByKey.clear();
        this.deferredMessagesFetchSessionIds.clear();
        this.sessionMessagesLoadingNewerByKey.clear();
        this.sessionMessagesPaginationSupportedByKey.clear();
        this.externalSessionOlderCursorBySessionId.clear();
        this.externalSessionHasMoreOlderBySessionId.clear();
        this.externalSessionTailStateBySessionId.clear();
        for (const listeners of this.externalSessionTailCursorListenersBySessionId.values()) {
            for (const listener of listeners) listener();
        }
        this.transcriptAuthorityKeyBySessionId.clear();
        this.externalSessionTranscriptFenceAuthorityKeyBySessionId.clear();
        for (const sessionId of Object.keys(storage.getState().sessionTranscriptLoadIssues)) {
            storage.getState().setSessionTranscriptLoadIssue(sessionId, null);
        }
        storage.setState({ sessionCloudTranscriptObservations: {} });
        this.sessionMessagesWindowStateBySessionId.clear();
        clearTargetWindowRequestEpochs();
        this.sessionViewport.clear();
        // Persisted records are scoped and survive; the next active scope rehydrates lazily.
        clearSessionMessageDerivedCachesForServerScopeReset();
        clearSessionSurfaceVisibilityForServerScopeReset();
        clearSessionViewingActivationsForServerScopeReset();
        clearMountedSessionRealtimeScmConsumerScopes();
        this.deferredForwardLoadingSessions.clear();
        this.activeServerSessionIds.clear();
        this.hasFetchedSessionsSnapshotForActiveServer = false;
        this.sessionListPageOne.clear();
        this.fetchMoreSessionsInFlight = null;
        this.ordinarySessionListFrontier = EMPTY_ORDINARY_SESSION_LIST_FRONTIER;
        this.latestOrdinarySessionListHeadRead = null;
        this.metadataUpgradeDiscovery = new SessionMetadataUpgradeDiscovery();
        this.clearSessionListScrollActivity();
        this.sessionDataKeys.clear();
        this.sessionDataKeyEnvelopes.clear();
        this.machineDataKeys.clear();
        this.machineRecipientChangeCursors.clear();
        this.machineRefreshIds = null;
        this.publishedAccountChangeCursors = new Map();
        this.artifactDataKeys.clear();
        this.artifactRefreshIds = new Set();
        this.artifactInventoryRefreshPending = 'load';
        this.artifactInventoryRefreshTargets = [];
        this.artifactInventoryLoadTargets = [];
        this.artifactInventoryReadAfterWholeRefresh.clear();
        this.artifactInventoryUnfinished.clear();

        this.lastSocketDisconnectedAtMs = null;
        this.liveRevisionsMissedSinceMs = null;
        this.lastSocketOfflineDurationMs = null;
        this.socketOfflineCatchUpConsumedSessionIds.clear();
        this.safeCursorLagState = null;
        this.blockedCursorWakePublished = null;
        this.webSyncClientIdentity = null;
        this.changesCursor = null;

        storage.getState().resetWorkflowTriggerSets();
        const activeServerIdForReset = String(
            targetToReset?.serverId ?? this.getAppliedTransportTarget()?.serverId ?? '',
        ).trim();
        // Reset removes the descriptor baseline used to detect registry changes.
        // The next restore must not reuse that Home's pre-disconnect projection.
        publishMachineContributionRegistryProjectionRefresh(activeServerIdForReset);
        const withoutActiveServerEntry = <T>(entries: Readonly<Record<string, T>>): Readonly<Record<string, T>> => {
            if (!activeServerIdForReset || !(activeServerIdForReset in entries)) return entries;
            const next = { ...entries };
            delete next[activeServerIdForReset];
            return next;
        };
        const withoutOutgoingHomeMachineEntries = <T>(entries: Readonly<Record<string, T>>): Readonly<Record<string, T>> => {
            if (!activeServerIdForReset) return entries;
            const outgoingKeys = Object.keys(entries).filter((serverId) => (
                areServerProfileIdentifiersEquivalent(serverId, activeServerIdForReset)
            ));
            if (outgoingKeys.length === 0) return entries;
            const next = { ...entries };
            for (const serverId of outgoingKeys) delete next[serverId];
            return next;
        };

        storage.setState((state) => ({
            ...state,
            profile: { ...profileDefaults },
            sessions: {},
            projectAuthoringSessions: EMPTY_PROJECT_AUTHORING_SESSION_INPUTS,
            concurrentSessionListCacheByServerId: (() => {
                if (!activeServerIdForReset) return state.concurrentSessionListCacheByServerId;
                if (!(activeServerIdForReset in state.concurrentSessionListCacheByServerId)) return state.concurrentSessionListCacheByServerId;
                const next = { ...state.concurrentSessionListCacheByServerId };
                delete next[activeServerIdForReset];
                return next;
            })(),
            sessionListRowsByServerId: withoutActiveServerEntry(
                state.sessionListRowsByServerId ?? {},
            ),
            sessionListBotRowsByServerId: withoutActiveServerEntry(state.sessionListBotRowsByServerId ?? {}),
            ordinarySessionListMembershipByServerId: withoutActiveServerEntry(
                state.ordinarySessionListMembershipByServerId ?? {},
            ),
            archivedSessionListMembershipByServerId: withoutActiveServerEntry(
                state.archivedSessionListMembershipByServerId ?? {},
            ),
            sessionListIndexByServerId: (() => {
                const previous = state.sessionListIndexByServerId ?? {};
                if (!activeServerIdForReset) return previous;
                if (!(activeServerIdForReset in previous)) return previous;
                const { [activeServerIdForReset]: _, ...rest } = previous;
                return rest;
            })(),
            machineListByServerId: withoutOutgoingHomeMachineEntries(state.machineListByServerId),
            machineRecordsByServerId: withoutOutgoingHomeMachineEntries(state.machineRecordsByServerId),
            machineListStatusByServerId: withoutOutgoingHomeMachineEntries(state.machineListStatusByServerId),
            machinePresenceByServerId: withoutOutgoingHomeMachineEntries(state.machinePresenceByServerId),
            sessionScmStatus: {},
            machines: {},
            machineDisplayById: {},
            machinePresenceById: {},
            sessionMessages: {},
            sessionUserMessageHistory: {},
            sessionMessagesHistoryStartLoaded: {},
            sessionPending: {},
            artifacts: {},
            artifactRetainedContentIds: new Set<string>(),
            artifactApprovalArtifactsBySessionId: {},
            artifactInventoryIndex: new Map(),
            artifactApprovalArtifactsByDiscussionId: {},
            artifactBrowserArtifacts: {},
            artifactPromptLibraryArtifacts: {},
            artifactWorkBoardArtifacts: {},
            artifactInboxEntries: {},
            artifactInboxOrder: [],
            artifactOpenApprovalEntries: {},
            artifactListedOpenApprovals: {},
            artifactDiscussionAttentionEntries: {},
            artifactIncompleteInboxArtifacts: {},
            artifactWorkflowPublicationArtifactsByRunId: {},
            artifactUnclassifiedWorkflowPublicationArtifacts: {},
            artifactSkillRevisions: {},
            artifactInventoryUnreadyCount: 0,
            artifactsLoaded: false,
            artifactBrowserLoaded: false,
            artifactInboxLoaded: false,
            artifactInboxPartial: false,
            artifactInventoryKindsLoaded: [],
            artifactInventoryKindsPartial: [],
            automations: {},
            workflowTriggerChanges: EMPTY_WORKFLOW_TRIGGER_CHANGES,
            automationDefinitionNextCursor: null,
            automationDefinitionWindowExtended: false,
            // The shared Run bodies and every window that references them are
            // retired together, so a new Account can never resolve a stale
            // private row through a window this reset forgot.
            workflowRunsById: {},
            workflowRunDetailsById: {},
            workflowRunReviewBuffers: new Map(),
            workflowRunListWindows: {},
            workflowRunInvocationsByRunId: {},
            automationRunIdsByAutomationId: {},
            automationRunNextCursorByAutomationId: {},
            automationRunTraversalsByAutomationId: {},
            friends: {},
            users: {},
            friendsLoaded: false,
            feedItems: [],
            feedHead: null,
            feedTail: null,
            feedHasMore: false,
            feedLoaded: false,
            todoState: null,
            todosLoaded: false,
            isDataReady: false,
            isSessionDraftsReady: false,
            socketStatus: 'disconnected',
            socketLastError: null,
            socketLastErrorAt: null,
            syncError: null,
            accountSettingsSyncStatus: createAccountSettingsIdleStatus(),
            lastSyncAt: null,
        }));
    };

    private retirePendingInitialChangesCursorPrefetch(
        controller: AbortController | null = this.pendingInitialChangesCursorPrefetch,
    ): void {
        if (!controller) return;
        controller.abort();
        if (this.pendingInitialChangesCursorPrefetch === controller) {
            this.pendingInitialChangesCursorPrefetch = null;
        }
        this.initialChangesCursor.retireOwner(controller);
    }

    /**
     * Start cold `GET /v2/cursor` in parallel with `resolveScopedAccountEncryption` so
     * `bootstrapSync` coalesces onto the already-captured baseline while preserving strict
     * `cursor <= snapshot` ordering for every entity (profile, settings, sessions, machines).
     */
    public prefetchInitialChangesCursor(
        credentials: AuthCredentials,
        target?: SyncServerTarget,
    ): () => void {
        if (isEmbedWindowContext() || this.embedSessionScope || this.pauseController.isPaused()) return () => {};
        let accountId: string | null = null;
        try {
            accountId = parseToken(credentials.token);
        } catch {
            return () => {};
        }
        if (!accountId) return () => {};

        const appliedTarget = this.captureAppliedServerTarget(target);
        if (!appliedTarget.serverId || !appliedTarget.serverUrl) return () => {};

        // Fail-closed for descriptor-backed Homes that have not yet published a verified
        // carrier/runtime origin (e.g. a direct call bypassing connectionManager).
        const profile = getServerProfileById(appliedTarget.serverId);
        const activeSnapshot = target ? null : getActiveServerSnapshot();
        const runtimeOrigin = appliedTarget.runtimeOrigin ?? activeSnapshot?.runtimeOrigin;
        const homeCarrier = appliedTarget.homeCarrier !== undefined
            ? appliedTarget.homeCarrier
            : (target ? null : getActiveServerHomeCarrier());
        if (profile?.homeConnectionDescriptor && !runtimeOrigin && !homeCarrier) {
            return () => {};
        }

        // Warm boot with a persisted cursor on disk does not need `/v2/cursor`.
        const cursorScope = this.buildCursorScopeForServerAccount(appliedTarget.serverId, accountId);
        if (cursorScope && loadChangesCursor(cursorScope) !== null) {
            return () => {};
        }

        const certificateEndpoint = target ? target.certificateEndpoint : getActiveServerCertificateEndpoint();
        const generation = this.serverScopeGeneration;
        const controller = new AbortController();
        this.retirePendingInitialChangesCursorPrefetch();
        this.pendingInitialChangesCursorPrefetch = controller;

        const isCurrent = (): boolean => {
            if (controller.signal.aborted) return false;
            if (this.serverScopeGeneration !== generation || this.embedSessionScope) return false;
            const current = getActiveServerSnapshot();
            return current.serverId === appliedTarget.serverId
                && current.serverUrl === appliedTarget.serverUrl
                && current.generation === appliedTarget.generation;
        };

        const endpointRequest = createServerFetchAtEndpoint({
            endpointUrl: appliedTarget.serverUrl,
            ...(runtimeOrigin ? { runtimeOrigin } : {}),
            ...(homeCarrier ? { homeCarrier } : {}),
            ...(certificateEndpoint ? { certificateEndpoint } : {}),
            serverId: appliedTarget.serverId,
            credentials,
            ...(target?.readPreparedCredentials ? { readCurrentCredentials: target.readPreparedCredentials } : {}),
            signal: controller.signal,
            isCurrent,
            superviseReachability: false,
        });
        const prefetchRequest: ServerFetch = (path, init, options) =>
            endpointRequest(path, init, { ...options, retry: 'none' });

        void this.initialChangesCursor.capture({
            serverId: appliedTarget.serverId,
            serverUrl: appliedTarget.serverUrl,
            accountId,
            credentials,
            currentCursor: null,
            request: prefetchRequest,
            isCurrent,
            owner: controller,
        }).finally(() => {
            if (this.pendingInitialChangesCursorPrefetch === controller) {
                this.pendingInitialChangesCursorPrefetch = null;
            }
        });

        return () => {
            this.retirePendingInitialChangesCursorPrefetch(controller);
        };
    }

    public async switchServer(credentials: AuthCredentials, target?: SyncServerTarget): Promise<void> {
        const encryptionTarget = target ?? getActiveServerSnapshot();
        assertSyncServerTargetCurrent(target);
        // Retire the outgoing Home before acquiring its replacement material:
        // a same-Home switch must not retire the owner it just acquired.
        this.resetServerScopedRuntimeState();
        const preparedCredentials = target?.readPreparedCredentials?.() ?? credentials;
        const cancelCursorPrefetch = this.prefetchInitialChangesCursor(preparedCredentials, target);
        try {
            const encryption = await resolveScopedAccountEncryption({
                serverId: encryptionTarget.serverId, serverUrl: encryptionTarget.serverUrl, credentials: preparedCredentials,
                onAdmission: target?.onHomeAdmission, seedSocketBootWitness: true,
            });

            assertSyncServerTargetCurrent(target);

            const targetServerId = String(target?.serverId ?? getActiveServerSnapshot().serverId ?? '').trim();
            // The incoming credential is a new authority decision for this exact Home. Withdraw any
            // retained private Pool rows before restore; the shared projection lifecycle rehydrates
            // them only after it captures and parses this credential's Account.
            if (targetServerId) storage.getState().clearMachinePoolsForServer(targetServerId);
            const installedCredentials = target?.readPreparedCredentials?.() ?? credentials;
            apiSocket.initialize(buildSyncSocketConfig(installedCredentials, target), encryption);
            await this.restore(installedCredentials, encryption, target);
        } catch (error) {
            cancelCursorPrefetch();
            throw error;
        }
    }

    public disconnectServer(): void {
        if (this.embedSessionScope) { this.disposeEmbedSession(); return; }
        this.retirePendingInitialChangesCursorPrefetch();
        this.initialChangesCursor.reset();
        const disconnectedTarget = this.getAppliedTransportTarget();
        this.appliedServerTarget = null;
        const serverId = disconnectedTarget?.serverId ?? '';
        this.resetServerScopedRuntimeState(disconnectedTarget);
        this.credentials = null;
        // Signed-out is a transient availability state, not evidence that this Account's last
        // known definitions disappeared. Keep them visible but inert until credential recovery.
        if (serverId) storage.getState().setMachinePoolListStatus(serverId, 'signedOut');
        clearWarmCacheAccountScope();
    }

    public acquireUserRequestLease(): () => void {
        return this.userRequestLeaseOwner.acquire();
    }

    /**
     * Encrypt a secret value into an encrypted-at-rest container.
     * Used for transient persistence (e.g. local drafts) where plaintext must never be stored.
     */
    public encryptSecretValue(value: string): import('./encryption/secretSettings').SecretString | null {
        const v = typeof value === 'string' ? value.trim() : '';
        if (!v) return null;
        if (!this.settingsSecretsKey) return null;
        return { _isSecretValue: true, encryptedValue: encryptSecretString(v, this.settingsSecretsKey) };
    }

    /**
     * Generic secret-string decryption helper for settings-like objects.
     * Prefer this over adding per-field helpers unless a field needs special handling.
     */
    public decryptSecretValue(input: import('./encryption/secretSettings').SecretString | null | undefined): string | null {
        if (input?.encryptedValue?.t === 'enc-v2') return this.encryption?.openStoredAccountSettingsSecret(input) ?? null;
        return decryptSecretValueWithKeys(input, this.settingsSecretsReadKeys);
    }

    async #init() {

        // Subscribe to updates
        if (!this.updatesSubscribed) {
            this.subscribeToUpdates();
            this.updatesSubscribed = true;
        }

        // Stored settings decide telemetry only once this device has read them from the Home;
        // until then analytics stays held and crash reports stay off (the server baseline decides).
        if (!this.embedSessionScope && storage.getState().settingsVersion !== null) {
            const currentSettings = storage.getState().settings;
            if (currentSettings.analyticsOptOut) {
                tracking?.optOut();
            } else {
                tracking?.optIn();
            }
            applyCrashReportsOptOut(currentSettings.crashReportsOptOut);
        }

        // Core admission and independent background queues share one bootstrap owner.
        fireAndForget(this.bootstrapSync(), { tag: 'Sync.bootstrapSync' });
        if (!this.embedSessionScope && supportsNativeStorePurchases()) {
            fireAndForget(this.configureStoreObserver(), { tag: 'Sync.configureStoreObserver' });
        }
    }


        /**
         * A Session open was requested: start its first transcript read now, while the destination
         * renders at transition priority, instead of after the view mounts. The view's visibility
         * joins it: `invalidateCoalesced` is a no-op while the read runs, and once it has landed the
         * catch-up policy reads again only for a newer known seq (`decideMessageCatchUpPolicy`).
         * A transcript already in memory is left to the visibility path.
         */
        onSessionOpenRequested = (sessionId: string, serverId?: string) => {
            if (this.embedSessionScope) return;
            const state = storage.getState();
            // This read goes to the held Session's Home, or to the active one for a row not held yet.
            // When that isn't the Home being opened, the route's own read fetches the transcript.
            const readsFrom = state.sessions[sessionId]?.serverId ?? getActiveServerSnapshot().serverId;
            if (serverId && !areServerProfileIdentifiersEquivalent(readsFrom, serverId)) return;
            if (state.sessionMessages[sessionId]?.isLoaded === true) return;
            this.ensureInitialSessionMessages(sessionId);
        };

        onSessionVisible = (sessionId: string, demand?: AbortSignal) => {
            if (this.embedSessionScope && (sessionId !== this.embedSessionScope.scope.sessionId || !this.embedSessionScope.isCurrent())) return;
            // Entering a Session presents its current state, not the state one frame behind.
            socketApplyFrame.flushNow();
            const session = storage.getState().sessions[sessionId];
            const address = normalizeSessionAddress(session?.serverId, sessionId);
            if (address) this.readSessionSystemRecordObservation(address)?.repository.refreshObserved({ session: address });
            if (demand) {
                if (!demand.aborted && !this.embedSessionScope && address && isSessionSurfaceVisible(sessionId, address.serverId)) {
                    const encryption = areServerProfileIdentifiersEquivalent(address.serverId, getActiveServerSnapshot().serverId)
                        ? this.encryption : readScopedAccountEncryption(address.serverId);
                    const reader = encryption?.getSessionEncryption(sessionId);
                    if (reader?.isOwnKeyRefreshOwed) {
                        fireAndForget(reader.refreshOwnKey(), { tag: 'Sync.onSessionVisible.ownerKeyRefresh' });
                    }
                }
                fireAndForget(this.observeCloudSessionTranscript(sessionId, demand), {
                    tag: 'Sync.onSessionVisible.cloudTranscript',
                });
            }
            // Opening a session grows the hydrated working set; bound it (coalesced sweep).
            this.sessionTranscriptRetention.scheduleSweep();
            const prevViewport = this.getSessionViewport(sessionId);
            if (prevViewport) {
                this.sessionViewport.set(sessionId, { ...prevViewport, lastUpdatedAt: Date.now() });
            } else {
                this.markSessionLiveTailIntent(sessionId);
            }
            this.repairStaleTranscriptIfNeeded(sessionId);
            if (hasDeferredSessionStateHydration(this.deferredSessionStateHydrationState, sessionId)) {
                fireAndForget(this.ensureSessionVisibleForMessageRoute(sessionId, { forceRefresh: true }), {
                    tag: 'Sync.onSessionVisible.deferredSessionStateHydration',
                });
            }
            this.replayDeferredMessagesFetch(sessionId);
            this.getOrCreateMessagesSync(sessionId).invalidateCoalesced();

            // Notify voice assistant about session visibility
            if (!this.embedSessionScope && session && address) {
                voiceHooks.onSessionFocus(
                    address,
                    readSessionOwnerMetadataView(session) ?? undefined,
                );
        }
    }

        materializeExistingSessionDraft = async (
            sessionId: string,
            accountLifetime: ServerAccountScopeLifetime,
            /** `held`: the Session is shown again; the replica this runtime read is current. */
            demand: 'read' | 'held' = 'read',
        ): Promise<void> => {
            if (!accountLifetime.isCurrent()) return;
            const capturedDraftScope = accountLifetime.scope;
            await materializeVisibleExistingSessionDraft({
                sessionId,
                capturedScope: capturedDraftScope,
                isCurrent: accountLifetime.isCurrent,
                materializeExact: async (scope, address) => {
                    if (!accountLifetime.isCurrent()) return;
                    if (this.embedSessionScope || isEmbedWindowContext()) {
                        const admitted = this.getEmbedSessionRequestContext();
                        if (!admitted || admitted.sessionId !== sessionId
                            || !areServerAccountScopesEqual(scope, {
                                serverId: admitted.serverId, accountId: admitted.accountId,
                            })) return;
                        // The frame has Session authority only. Its successor
                        // draft uses the incumbent local repository, never
                        // Account draft migration or remote materialization.
                        await ensureSessionDraftRepositoryHydrated(scope);
                        return;
                    }
                    if (areServerAccountScopesEqual(getActiveServerAccountScope(), scope)) {
                        await this.prepareSessionDraftRepositoryRuntime();
                        if (!accountLifetime.isCurrent()) return;
                        await materializeExactSessionDraft(scope, address, undefined, demand);
                        return;
                    }
                    await migrateLegacySessionDrafts(scope, accountLifetime.isCurrent);
                    if (!accountLifetime.isCurrent()) return;
                    await runWithSessionDraftRepositoryScopedRuntime({
                        binding: accountLifetime,
                        activeRequest: this.createSessionRequest(sessionId),
                        sessionId,
                        operation: async ({ scope, runtime, isCurrent, syncEnabled }) => {
                            if (syncEnabled) await materializeExactSessionDraftWithScopedRuntime({ scope, address, runtime, isCurrent });
                            else await ensureSessionDraftRepositoryHydrated(scope);
                        },
                    });
                },
            });
        }

        private observeCloudSessionTranscript = async (
            sessionId: string,
            demand: AbortSignal,
        ): Promise<void> => {
            if (this.embedSessionScope || demand.aborted) return;
            const session = storage.getState().sessions[sessionId];
            const address = normalizeSessionAddress(session?.serverId, sessionId);
            if (!session || !address) return;
            if (!sessionUsesCloudRuntime(readSessionOwnerMetadataView(session))) return;
            const isCurrent = this.createServerScopeGuard();
            const unavailable = { status: 'unavailable', code: 'target_unavailable' } as const;
            let observation: SessionCloudTranscriptObservationResultV1;
            try {
                const result = await this.withSessionRequestLifetime(demand, signal =>
                    sessionRpcWithPreferredSessionScope<SessionCloudTranscriptObservationResultV1, Record<string, never>>({
                        ...address,
                        method: SESSION_RPC_METHODS.SESSION_CLOUD_TRANSCRIPT_OBSERVE_V1,
                        payload: {}, signal,
                    }));
                observation = result?.status === 'observed' || result?.status === 'unsupported' || result?.status === 'unavailable'
                    ? result : unavailable;
            } catch (error) {
                if (error instanceof StaleServerGenerationError) return;
                const code = readRpcErrorCode(error);
                observation = code ? { status: 'unavailable', code } : unavailable;
            }
            if (demand.aborted || !isCurrent()) return;
            storage.getState().setSessionCloudTranscriptObservation(sessionId, observation);
        };

        refreshSessionMessages = async (
            sessionId: string,
            options?: HomeSessionMessageRefreshOptions & Readonly<{ cloudObservationDemand?: AbortSignal }>,
        ): Promise<void> => {
            const normalized = String(sessionId ?? '').trim();
            if (!normalized) return;
            const homeRefresh = this.refreshHomeSessionMessages(normalized, options);
            const demand = options?.cloudObservationDemand;
            if (!demand) return homeRefresh;
            await Promise.all([homeRefresh, this.observeCloudSessionTranscript(normalized, demand)]);
        };

        private refreshHomeSessionMessages = async (
            normalized: string,
            options?: HomeSessionMessageRefreshOptions,
        ): Promise<void> => {
            if (options?.authority) {
                const authority = options.authority;
                const cipherLifetime = captureEncryptionGenerationCurrentness(authority.context.encryption, authority.scope);
                const pageOptions = options.scopeCurrentness
                    ? this.getSessionMessagesPageOptions(normalized, undefined, {
                        authority,
                        serverId: authority.scope.serverId, encryption: authority.context.encryption,
                        isCurrent: () => options.scopeCurrentness?.() === true && cipherLifetime.isCurrent(),
                    })
                    : this.getSessionMessagesPageOptions(normalized, authority);
                const isCurrent = pageOptions.isCurrent;
                if (!isCurrent()) return;
                const session = storage.getState().sessions[normalized] ?? null;
                await fetchAndApplyMessages({
                    sessionId: normalized,
                    serverId: authority.scope.serverId,
                    sessionEncryptionMode: session?.encryptionMode === 'plain' ? 'plain' : 'e2ee',
                    getSessionEncryption: (id) =>
                        this.getSessionMessagesEncryptionForAuthority(authority, id),
                    // Account authority remains current after a local history
                    // clear, so the page also needs the carrier's local shell.
                    isSessionKnown: () => isCurrent(),
                    request: (path) => authority.request(path, { method: 'GET' }),
                    // This request is an isolated account-scoped read. Dedupe state is local so a
                    // response from a retired account cannot repopulate the active Sync caches.
                    sessionReceivedMessages: new Map(),
                    applyMessages: (sid, messages) => {
                        if (isCurrent()) {
                            this.applyMessages(sid, messages, { notifyVoice: false });
                        }
                    },
                    markMessagesLoaded: (sid) => {
                        if (isCurrent()) {
                            this.publishSessionMessagesHistoryStartCoverage(sid);
                            storage.getState().applyMessagesLoaded(sid);
                        }
                    },
                    onMessagesPage: (page) => {
                        if (isCurrent()) {
                            this.updateSessionMessagesPaginationFromPage(
                                normalized,
                                { scope: 'main' },
                                page,
                                { allowHasMoreInference: true, deferHistoryStartCoverage: true },
                            );
                        }
                    },
                    ...pageOptions,
                    log,
                });
                return;
            }
            const queue = this.getOrCreateMessagesSync(normalized);
            if (options?.awaitQueue === false) {
                queue.invalidate();
                return;
            }
            await queue.invalidateAndAwait({ settleOnFirstAttempt: options?.settleOnFirstAttempt });
        }

        refreshSessionForSubmit = async (
            sessionId: string,
            options?: Readonly<{
                serverId?: string | null;
                accountLifetime?: ServerAccountScopeLifetime;
            }>,
        ): Promise<Session | null> => {
            const normalized = String(sessionId ?? '').trim();
            if (!normalized) return null;
            const embedScope = this.embedSessionScope;
            if (embedScope) {
                if (normalized !== embedScope.scope.sessionId || !embedScope.isCurrent()) return null;
                await this.ensureSessionVisibleForMessageRoute(normalized, { forceRefresh: true, hydrateMessages: false });
                if (this.embedSessionScope !== embedScope || !embedScope.isCurrent()) return null;
                return storage.getState().sessions[normalized] ?? null;
            }
            if (isEmbedWindowContext()) return null;
            if (options?.accountLifetime) {
                const lifetime = options.accountLifetime;
                if (!lifetime.isCurrent()) return null;
                if (
                    options.serverId
                    && !areServerProfileIdentifiersEquivalent(options.serverId, lifetime.scope.serverId)
                ) return null;
                return await runWithServerRequestAuthorityForServerAccountScope({
                    scope: lifetime.scope,
                    activeRequest: this.createSessionRequest(normalized),
                }, async (authority) => {
                    const isCurrent = () => lifetime.isCurrent()
                        && areServerAccountScopesEqual(authority.scope, lifetime.scope);
                    if (!isCurrent()) return null;
                    const snapshot = await readSessionSnapshotForAuthority({
                        authority,
                        sessionId: normalized,
                        isCurrent,
                    });
                    if (!isCurrent()) return null;
                    if (
                        snapshot.session.serverId
                        && !areServerProfileIdentifiersEquivalent(
                            snapshot.session.serverId,
                            lifetime.scope.serverId,
                        )
                    ) return null;
                    return {
                        ...snapshot.session,
                        serverId: lifetime.scope.serverId,
                    };
                });
            }
            const serverId = typeof options?.serverId === 'string' && options.serverId.trim().length > 0
                ? options.serverId.trim()
                : undefined;
            await this.ensureSessionVisibleForMessageRoute(normalized, {
                forceRefresh: true,
                ...(serverId ? { serverId } : {}),
            });
            return storage.getState().sessions[normalized] ?? null;
        }

        /**
         * Hydrate a visible session by id for deep links / hard refreshes.
         *
         * @remarks
         * The sessions list is paginated and bounded. When the user deep-links directly into a session/message,
         * the active server snapshot may not include that session id yet, which causes message fetch to no-op.
         * This helper fetches `/v2/sessions/:id` and initializes encryption so messages can be loaded.
         */
        ensureHostedSystemSession = async (
            input: Pick<EnsureHostedSystemSessionInput, 'tag' | 'metadata'>,
        ): Promise<HostedSystemSessionEnsureResult> => {
            const activeServer = this.appliedServerTarget;
            const scope = getActiveServerAccountScope();
            const credentials = this.credentials;
            const encryption = this.encryption;
            if (
                !activeServer
                || !scope
                || !credentials
                || scope.accountId !== this.serverID
                || !areServerProfileIdentifiersEquivalent(scope.serverId, activeServer.serverId)
            ) {
                throw new Error('Hosted system session requires an initialized account scope');
            }
            const { isCapturedActiveServerCredentialAdmitted } = await import('@/sync/runtime/orchestration/connectionManager');
            const authority = await captureServerRequestAuthorityForServerAccountScope({
                scope,
                activeRequest: this.requestViaConfiguredSocket,
            });
            try {
                const capturedCredentials = authority.context.credentials;
                if (
                    !isCapturedActiveServerCredentialAdmitted(authority.scope.serverId, capturedCredentials, credentials)
                    || !areServerAccountScopesEqual(getActiveServerAccountScope(), scope)
                ) {
                    throw new Error('Hosted system session account authority changed');
                }
                return await this.hostedSystemSessionEnsurer.ensure({
                    ...input,
                    scopeKey: serverAccountScopeKeySuffix(scope),
                    homeIdentityId: getServerProfileById(activeServer.serverId)?.serverIdentityId,
                    credentials: capturedCredentials,
                    encryption,
                    serverBasis: {
                        serverId: activeServer.serverId,
                        generation: activeServer.generation,
                    },
                    authority,
                });
            } finally {
                await authority.release?.();
            }
        };

        ensureSessionVisibleForMessageRoute = async (
            sessionId: string,
            options?: Readonly<{
                forceRefresh?: boolean;
                /** Require a read started after this demand instead of joining an older hydration. */
                fresh?: boolean;
                signal?: AbortSignal;
                serverId?: string;
                includeTurnsProjection?: boolean;
                hydrateMessages?: boolean;
                scheduleSessionOpening?: Parameters<typeof fetchSessionByIdWithServerScope>[0]['scheduleSessionOpening'];
                /** Keep a wake reconciliation open until its queued messages have applied. */
                awaitMessageHydration?: boolean;
                authority?: ServerAccountRequestAuthority;
                accountCurrentnessSource?: ReturnType<typeof createOperationAccountCurrentnessSource>;
                /** Exact captured Account-scope currentness for a qualified caller. */
                scopeCurrentness?: () => boolean;
                /** Exact record observers use the reader initialized by a coalesced hydration. */
                onHydratedSessionReader?: (read: () => ReturnType<Encryption['getSessionEncryption']>) => void;
            }>,
        ): Promise<EnsureSessionVisibleForRouteResult> => {
            const normalized = String(sessionId ?? '').trim();
            if (!normalized) return createMissingSessionRouteResult('', undefined, 'not_found');
            const embedScope = this.embedSessionScope;
            if (embedScope && (normalized !== embedScope.scope.sessionId || !embedScope.isCurrent())) return createMissingSessionRouteResult(normalized, undefined, 'not_found');
            const forceRefresh = options?.forceRefresh === true || options?.fresh === true;

            const includeTurnsProjection = options?.includeTurnsProjection === true;

            const DEBUG_SESSION_HYDRATE =
                !embedScope && typeof globalThis !== 'undefined'
                && (
                    (globalThis as any).__HAPPIER_DEBUG_SESSION_HYDRATE__ === true
                    || (() => {
                        try {
                            return typeof localStorage !== 'undefined' && localStorage.getItem('happier.debug.sessionHydrate') === '1';
                        } catch {
                            return false;
                        }
                    })()
                );
            const appliedTransportTarget = this.getAppliedTransportTarget();
            const activeServerId = String(appliedTransportTarget?.serverId ?? '').trim();
            const preferredServerId = embedScope ? embedScope.endpointUrl : resolveMessageRouteHydrationServerId(
                normalized,
                options?.serverId,
                activeServerId || undefined,
            );
            if (preferredServerId && !isKnownServerId(preferredServerId, activeServerId || undefined)) {
                return createMissingSessionRouteResult(normalized, preferredServerId, 'not_found');
            }
            const prefersActiveServer = !preferredServerId || areServerProfileIdentifiersEquivalent(preferredServerId, activeServerId);
            // The full-row carrier is keyed by Session id and may retain another
            // Home's same-id row. Only this request's Home can supply prior state
            // or the admitted publication read back by the by-ID hydration owner.
            const readHydrationSession = (id: string): Session | null => {
                const session = storage.getState().sessions[id];
                return session && (!preferredServerId || areServerProfileIdentifiersEquivalent(session.serverId, preferredServerId))
                    ? session
                    : null;
            };

            // Fast-path when we already know the session exists on this server and the stored record is
            // already authoritatively hydrated (deep links can occur before the sessions snapshot bootstraps).
            const existingSession = readHydrationSession(normalized);
            const listRenderable = preferredServerId
                ? readSessionListRowForServerId(storage.getState().sessionListRowsByServerId, preferredServerId, normalized)
                : null;
            const isKnownOnRequestedServer = prefersActiveServer
                ? this.isSessionKnownOnActiveServer(normalized)
                : Boolean(preferredServerId && storage.getState().sessionListRowsByServerId[preferredServerId]?.[normalized]);
            // A shown list row, an open Session or its route may use the Account's key history from before a
            // new recovery key. The first list read of a sign-in may not, so its refusal does not answer them.
            const isDemanded = () => !embedScope && this.isSessionHydrationDemanded(normalized, preferredServerId);
            const refusedBeforeDemand = existingSession !== null && isDemanded()
                && readSessionContentAvailability(existingSession) === 'encrypted_access_needs_repair';
            if (!forceRefresh && isKnownOnRequestedServer && existingSession && !refusedBeforeDemand) {
                const encryptionMode: 'e2ee' | 'plain' = existingSession.encryptionMode === 'plain' ? 'plain' : 'e2ee';
                // The route read installs the Session key in the applied Account's material. A captured
                // authority for that same Account reads it there; another Home or Account brings its own.
                const capturedAuthority = options?.authority;
                const scopedEncryption = capturedAuthority
                    && !(prefersActiveServer && this.isServerAccountSessionAuthorityCurrent(capturedAuthority))
                    ? capturedAuthority.context.encryption
                    : prefersActiveServer ? this.encryption : readScopedAccountEncryption(preferredServerId!);
                const readSessionEncryption = () => this.readSessionContentReader(scopedEncryption, preferredServerId)?.getSessionEncryption(normalized) ?? null;
                const hasEncryption = encryptionMode === 'plain'
                    ? false
                    : Boolean(readSessionEncryption());
                const hasAuthoritativeSessionRouteState = hasAuthoritativeSessionRouteData(existingSession, { hasSessionEncryption: hasEncryption });
                if (DEBUG_SESSION_HYDRATE) {
                    log.log(`[sessionHydrate] fast-path check ${normalized} mode=${encryptionMode} hasEncryption=${hasEncryption} hasRouteState=${hasAuthoritativeSessionRouteState}`);
                }
                const needsTurnsProjection = includeTurnsProjection
                    && !hasCurrentSessionTurnsProjection(existingSession)
                    && isSessionContentReadable(readSessionContentAvailability(existingSession));
                const hasCurrentListState = !listRenderable
                    || isHydratedSessionCurrentForListState(existingSession, () => listRenderable,
                        readSessionFullPublicationUpdatedAt(existingSession));
                if (hasAuthoritativeSessionRouteState && hasCurrentListState && !needsTurnsProjection) {
                    if (DEBUG_SESSION_HYDRATE) {
                        log.log(`[sessionHydrate] fast-path hit ${normalized}`);
                    }
                    options?.onHydratedSessionReader?.(readSessionEncryption);
                    return createAvailableSessionRouteResult(
                        normalized,
                        String(existingSession.serverId ?? preferredServerId ?? '').trim() || undefined,
                    );
                }
            }

            // Sync might not be fully initialized yet (e.g. very early during app bootstrap).
            const credentials = options?.authority?.context.credentials ?? this.credentials;
            if (!credentials) {
                if (DEBUG_SESSION_HYDRATE) {
                    log.log(`[sessionHydrate] missing credentials for ${normalized}`);
                }
                return createRetryableSessionRouteResult(normalized, preferredServerId, 'unknown');
            }

            // Captured and applied readers of the same Home/credentials share
            // the existing acquisition; capturing authority is not new demand.
            const authorityScopeKey = resolveAuthCredentialsScopeKey(credentials);
            const initialTranscript = includeTurnsProjection && !existingSession && prefersActiveServer
                && !options?.authority && options?.hydrateMessages !== false && !embedScope
                // Linked transcripts acquire their own authority and cannot use the hosted prefetch.
                && !listRenderable?.metadata?.externalSessionV1
                && storage.getState().sessionMessages[normalized]?.isLoaded !== true ? 'main' : undefined;
            // A lean background read cannot satisfy an opened transcript's turn demand.
            const inFlightKey = `${buildSessionByIdHydrationInFlightKey(normalized, preferredServerId)}:${authorityScopeKey}:${includeTurnsProjection}`;
            const finishMessageHydration = async (result: EnsureSessionVisibleForRouteResult) => {
                if (result.kind === 'available' && !options?.authority && options?.hydrateMessages !== false) {
                    const messages = this.ensureInitialSessionMessages(normalized);
                    if (options?.awaitMessageHydration === true) await messages.awaitQueue();
                }
                return result;
            };
            // An opened transcript's read carries every fact a lean read asks for:
            // a lean demand for the same Session joins it instead of reading again.
            const existingRead = this.sessionByIdHydrationInFlight.get(inFlightKey)
                ?? (includeTurnsProjection ? undefined
                    : this.sessionByIdHydrationInFlight.get(`${buildSessionByIdHydrationInFlightKey(normalized, preferredServerId)}:${authorityScopeKey}:true`));
            const existing = existingRead?.kind === 'full' ? existingRead : undefined;
            if (existing && options?.fresh === true) {
                // Recovery owns a new read; a retired transport must not hold it.
                // The entry's currentness and identity-checked cleanup fence late results.
                existing.invalidate();
            }
            if (existing && options?.fresh !== true) {
                if (DEBUG_SESSION_HYDRATE) {
                    log.log(`[sessionHydrate] awaiting in-flight hydration for ${normalized}`);
                }
                const result = await existing.promise;
                if (result.kind === 'available' && options?.scopeCurrentness?.() !== false) {
                    options?.onHydratedSessionReader?.(existing.readSessionEncryption);
                }
                return options?.awaitMessageHydration === true ? finishMessageHydration(result) : result;
            }

            let hydrationCurrent = true;
            const hydrationController = new AbortController();
            const hydrationCancellation = mergeAbortSignals([hydrationController.signal, options?.signal]);
            const snapshotRead = createSessionReadObservation();
            const hydrationEncryption = this.encryption;
            const reader = createSessionRouteReader({ sessionId: normalized,
                accountId: options?.authority?.scope.accountId ?? this.serverID,
                serverId: embedScope ? null : preferredServerId,
                encryption: options?.authority ? options.authority.context.encryption : hydrationEncryption });
            const readSessionEncryption = reader.readSessionEncryption;
            const hydrationGeneration = this.serverScopeGeneration;
            const hasExplicitScopeCurrentness = options?.authority !== undefined
                && options.scopeCurrentness !== undefined;
            const hydrationLifetime = embedScope || options?.scopeCurrentness
                ? null
                : captureActiveServerAccountScopeCurrentness();
            const isHydrationScopeCurrent = (): boolean => (
                (embedScope ? this.embedSessionScope === embedScope && embedScope.isCurrent() : (options?.scopeCurrentness?.() ?? hydrationLifetime?.isCurrent() ?? false))
                && (hasExplicitScopeCurrentness || (
                    hydrationEncryption === this.encryption
                    && hydrationGeneration === this.serverScopeGeneration
                    && (
                        !options?.authority
                        || this.isServerAccountSessionAuthorityCurrent(options.authority)
                    )
                ))
            );
            const isHydrationCurrent = (): boolean => (
                hydrationCurrent && !hydrationCancellation.signal.aborted && isHydrationScopeCurrent()
            );
            // Consume only this new read's invalidation; a later hidden update
            // must remain deferred even when the current snapshot succeeds.
            const hadDeferredSessionState = hasDeferredSessionStateHydration(this.deferredSessionStateHydrationState, normalized);
            if (hadDeferredSessionState) {
                this.deferredSessionStateHydrationState = clearDeferredSessionStateHydration(
                    this.deferredSessionStateHydrationState,
                    normalized,
                );
            }
            const restoreDeferredSessionState = () => {
                // Transport cancellation preserves demand in the same scope. A retired
                // read or Account/Home must never requeue after its replacement settles.
                if (hadDeferredSessionState && hydrationCurrent && isHydrationScopeCurrent()) {
                    this.markSessionStateHydrationDeferred(normalized);
                }
            };
            const inFlight = (async () => {
                try {
                    if (DEBUG_SESSION_HYDRATE) {
                        log.log(`[sessionHydrate] fetching session by id ${normalized}`);
                    }
                    const result = await fetchSessionByIdWithServerScope({
                        sessionId: normalized,
                        serverId: preferredServerId,
                        activeCredentials: credentials,
                        ...(embedScope ? { sessionKey: embedScope.sessionKey ?? null,
                            composerOptionsInput: embedScope.composerOptionsInput ?? null,
                            composerOptionsGrant: embedScope.composerOptionsGrant ?? null,
                            accountMode: embedScope.accountMode } : {}),
                        activeEncryption: hydrationEncryption,
                        sessionDataKeys: this.sessionDataKeys,
                        sessionDataKeyEnvelopes: this.sessionDataKeyEnvelopes,
                        activeRequest: this.requestViaConfiguredSocket,
                        activeReadTransport: this.createAppliedReadTransport(appliedTransportTarget),
                        getExistingSession: readHydrationSession,
                        applySessions: this.applySessions,
                        log,
                        includeTurnsProjection,
                        initialTranscript,
                        fresh: options?.fresh,
                        scheduleSessionOpening: options?.scheduleSessionOpening,
                        authority: options?.authority,
                        onResolvedContext: reader.capture,
                        accountCurrentnessSource: options?.accountCurrentnessSource,
                        signal: hydrationCancellation.signal,
                        isCurrent: isHydrationCurrent,
                        isHistoricalSessionDemandCurrent: () => isHydrationCurrent() && isDemanded(),
                        onSessionObservation: snapshotRead.observe,
                    });
                    // Retirement can abort the physical read before it returns its stale
                    // response. Preserve the hydration owner's settled stale-result contract.
                    if (!isHydrationCurrent()) return createAwaitingPushSessionRouteResult(normalized, preferredServerId);
                    if (!result.ok) {
                        const code = typeof result.errorCode === 'string' ? result.errorCode : '';
                        if (code === 'stale_response') return createAwaitingPushSessionRouteResult(normalized, preferredServerId);
                        const missingCause = readTerminalSessionRouteMissingCause(code);
                        // Terminal errors should not spin forever in route hydration. Let the route render and fail closed.
                        if (missingCause) {
                            if (code === 'not_found') {
                                const serverId = preferredServerId || activeServerId || null;
                                this.retireLocalSession(normalized, serverId, {
                                    accountScope: embedScope ? null
                                        : options?.authority?.scope ?? createServerAccountScope(serverId, reader.accountId),
                                });
                            }
                            if (code === 'metadata_unavailable') {
                                // Record the owner's verdict on the retained row, as list hydration does;
                                // a row that still holds readable display keeps it.
                                const rowServerId = preferredServerId || activeServerId;
                                const patch = buildFailedHydrationUnavailableRenderablePatch({ id: normalized, documents: 'omitted' },
                                    readSessionListRowForServerId(storage.getState().sessionListRowsByServerId, rowServerId, normalized));
                                if (patch && rowServerId) storage.getState().applyServerScopedSessionListRowPatches(rowServerId, [patch]);
                            }
                            return { ...createMissingSessionRouteResult(normalized, preferredServerId, missingCause), errorCode: code,
                                ...(result.signInTeamId ? { signInTeamId: result.signInTeamId } : {}) };
                        }
                        return { ...createRetryableSessionRouteResult(
                            normalized,
                            preferredServerId,
                            readRetryableSessionRouteCause(code),
                        ), errorCode: code };
                    }

                    const hydratedServerId = String(result.session?.serverId ?? '').trim();
                    const hydratedSession = result.session;
                    const currentListRow = readSessionListRowForServerId(storage.getState().sessionListRowsByServerId,
                        hydratedServerId || preferredServerId || activeServerId, normalized);
                    if (!hasAuthoritativeSessionRouteData(hydratedSession, {
                        hasSessionEncryption: Boolean(readSessionEncryption()),
                    })) {
                        return createRetryableSessionRouteResult(normalized, hydratedServerId || preferredServerId, 'decrypting');
                    }
                    const observationCursor = snapshotRead.read()?.observationCursor;
                    if (hydratedSession && currentListRow
                        && !isHydratedSessionCurrentForListState(hydratedSession, () => currentListRow,
                            result.sessionPublicationUpdatedAt, { accountId: reader.accountId, cursor: observationCursor })) {
                        return createAwaitingPushSessionRouteResult(normalized, hydratedServerId || preferredServerId);
                    }
                    // The by-ID owner has installed keys in its captured Account reader.
                    // Readiness and coalesced borrowers use that same reader; focused
                    // Account material never acquires a foreign Home's Session keys.

                    if (!hydratedServerId || areServerProfileIdentifiersEquivalent(hydratedServerId, activeServerId)) {
                        this.activeServerSessionIds.add(normalized);
                    }
                    const observationAddress = normalizeSessionAddress(hydratedServerId || preferredServerId, normalized);
                    const publishedSession = readHydrationSession(normalized);
                    if (observationAddress && observationCursor !== undefined && publishedSession) {
                        sessionRuntimeObservations.recordServerObservation(observationAddress, observationCursor, publishedSession, reader.accountId);
                    }
                    const initialPage = result.initialMessagesPage;
                    if (initialPage && hydratedSession && storage.getState().sessionMessages[normalized]?.isLoaded !== true) {
                        this.getOrCreateMessagesSync(normalized).stageInitialPage(() => (
                            isHydrationCurrent() && readHydrationSession(normalized) === hydratedSession
                                ? initialPage : undefined
                        ));
                    }
                    // A newer metadata push can retire the rotation caller's read. The exact
                    // hydration that admits the same link releases its fence and queues the page.
                    const fencedAuthority = this.externalSessionTranscriptFenceAuthorityKeyBySessionId.get(normalized);
                    if (fencedAuthority && publishedSession
                        && (!options?.authority || this.isServerAccountSessionAuthorityCurrent(options.authority))
                        && fencedAuthority === externalSessionTranscriptAuthorityKey(
                            this.resolveTranscriptAuthority(publishedSession, readExternalSessionLinkFromSession(publishedSession)),
                        )) {
                        this.externalSessionTranscriptFenceAuthorityKeyBySessionId.delete(normalized);
                        this.getOrCreateMessagesSync(normalized).invalidate();
                    }
                    if (DEBUG_SESSION_HYDRATE) {
                        const hasEncryption = result.session?.encryptionMode === 'plain'
                            ? false
                            : Boolean(readSessionEncryption());
                        log.log(`[sessionHydrate] hydration ok ${normalized} hasEncryption=${hasEncryption}`);
                    }
                    return createAvailableSessionRouteResult(
                        normalized,
                        hydratedServerId || preferredServerId,
                    );
                } catch (err) {
                    if (isTerminalAuthError(err)) {
                        this.recordTerminalAuthSyncError(err, { serverId: preferredServerId });
                        return createMissingSessionRouteResult(normalized, preferredServerId, 'unauthorized');
                    }
                    log.log(`⚠️ ensureSessionVisibleForMessageRoute failed for ${normalized}: ${err instanceof Error ? err.message : 'unknown error'}`);
                    return { ...createRetryableSessionRouteResult(
                        normalized,
                        preferredServerId,
                        classifyRouteHydrationErrorCause(err),
                    ), ...(err instanceof HappyError && err.code ? { errorCode: err.code } : {}) };
                }
            })().then((result) => {
                if (result.kind !== 'available') restoreDeferredSessionState();
                return result;
            });

            const inFlightEntry = Object.freeze({
                kind: 'full' as const,
                sessionId: normalized,
                serverId: preferredServerId,
                initialTranscript: initialTranscript === 'main',
                get accountId() { return reader.accountId; },
                get encryption() { return reader.encryption; },
                isCurrent: isHydrationCurrent,
                promise: inFlight,
                readSessionEncryption,
                invalidate: () => {
                    restoreDeferredSessionState();
                    hydrationCurrent = false;
                    hydrationController.abort();
                    if (this.sessionByIdHydrationInFlight.get(inFlightKey) === inFlightEntry) {
                        this.sessionByIdHydrationInFlight.delete(inFlightKey);
                    }
                },
            });
            this.sessionByIdHydrationInFlight.set(inFlightKey, inFlightEntry);
            inFlight.finally(() => {
                hydrationCancellation.dispose();
                if (this.sessionByIdHydrationInFlight.get(inFlightKey) === inFlightEntry) {
                    this.sessionByIdHydrationInFlight.delete(inFlightKey);
                }
            });

            const result = await inFlight;
            if (result.kind === 'available' && options?.scopeCurrentness?.() !== false) {
                options?.onHydratedSessionReader?.(readSessionEncryption);
            }
            return finishMessageHydration(result);
        }

    private invalidateSessionByIdHydration = (sessionId: string): void => {
        const normalized = String(sessionId ?? '').trim();
        if (!normalized) return;
        this.activeServerSessionIds.delete(normalized);
        for (const [key, entry] of this.sessionByIdHydrationInFlight) {
            if (entry.sessionId !== normalized) continue;
            entry.invalidate();
            this.sessionByIdHydrationInFlight.delete(key);
        }
        this.sessionDataKeys.delete(normalized);
        this.sessionDataKeyEnvelopes.delete(normalized);
    };

    private isSessionListMemberOnHome(serverIdRaw: string, sessionId: string): boolean {
        const serverId = String(serverIdRaw ?? '').trim();
        if (!serverId) return false;
        const state = storage.getState();
        return (state.ordinarySessionListMembershipByServerId[serverId] ?? []).includes(sessionId)
            || (state.archivedSessionListMembershipByServerId[serverId] ?? []).includes(sessionId);
    }

    private refreshSessionListRowProjection = async (
        serverId: string,
        sessionId: string,
        suppliedCurrentnessSource?: ReturnType<typeof createOperationAccountCurrentnessSource>,
    ): Promise<void> => {
        const target = this.getAppliedTransportTarget();
        const credentials = this.credentials;
        const encryption = this.encryption;
        const generation = this.serverScopeGeneration;
        if (!target || !credentials || !areServerProfileIdentifiersEquivalent(serverId, target.serverId)) {
            throw new Error('Session projection AccountChange scope is unavailable');
        }
        await refreshSessionListProjection({
            serverId, sessionId, accountId: this.serverID,
            read: {
                activeCredentials: credentials,
                activeEncryption: encryption,
                sessionDataKeys: this.sessionDataKeys,
                sessionDataKeyEnvelopes: this.sessionDataKeyEnvelopes,
                activeRequest: this.createAppliedTransportRequest(target),
                activeReadTransport: this.createAppliedReadTransport(target),
                applySessions: this.applySessions,
            },
            pendingReads: this.sessionByIdHydrationInFlight,
            currentnessSource: suppliedCurrentnessSource,
            isScopeCurrent: () => this.serverScopeGeneration === generation && this.isAppliedTransportTargetCurrent(target)
                && this.credentials === credentials && this.encryption === encryption,
            retireSession: () => this.retireLocalSession(sessionId, serverId),
            deferHydration: () => this.markSessionStateHydrationDeferred(sessionId),
        });
    };

    /**
     * Listed row changes always reconcile the exact Session's access/currentness.
     * Offscreen rows use the canonical list projection without opening a Session key;
     * demanded rows keep their full hydration. Authoritative exact absence retires
     * the row, and failed projection reads hold the change cursor for a later retry.
     * Unreadable demanded rows retain the existing list-refresh repair.
     */
    /**
     * Recover only the Session facts the changes feed does not carry: `active`/`activeAt` arrive by
     * ephemeral. Re-reads the rows that are active now or were active locally; an incomplete active
     * page is unknown scope and asks the caller for the full list read.
     */
    private refreshSessionPresenceOnResume = async (opts: Readonly<{ shouldContinue: () => boolean }>): Promise<'complete' | 'needs-full'> => {
        const target = this.getAppliedTransportTarget();
        const credentials = this.credentials;
        if (!target || !credentials) return 'needs-full';
        // No row held here can have missed its presence: a cold launch's first connection reads nothing for it.
        if (Object.keys(storage.getState().sessionListRowsByServerId[target.serverId] ?? {}).length === 0) return 'complete';
        const page = await fetchSessionListPageCompat({
            request: this.createAppliedTransportRequest(target),
            token: credentials.token,
            sessionListPath: '/v2/sessions/active',
            cursor: null,
            limit: 500,
            allowLegacyV1Fallback: false,
        });
        if (!opts.shouldContinue()) return 'complete';
        if (page.hasNext) return 'needs-full';
        const rows = storage.getState().sessionListRowsByServerId[target.serverId] ?? {};
        const ids = new Set<string>(page.sessions.map(session => session.id).filter(id => rows[id] !== undefined));
        for (const [id, row] of Object.entries(rows)) if (row.active) ids.add(id);
        await this.refreshListedSessionRows(target.serverId, [...ids]);
        return 'complete';
    };

    private refreshListedSessionRows = async (
        serverId: string, sessionIds: readonly string[], changeCursors?: ReadonlyMap<string, number>,
    ): Promise<void> => {
        if (sessionIds.length === 0) return;
        const target = this.getAppliedTransportTarget();
        const credentials = this.credentials;
        if (!target || !credentials || !areServerProfileIdentifiersEquivalent(serverId, target.serverId)) {
            throw new Error('Session projection AccountChange scope is unavailable');
        }
        // Server-admitted list projections borrow the connected identity. Keep
        // one lazy exact source for demanded hydration or an unbound transport;
        // every borrower retains this pass's semantic invalidation fence.
        const accountCurrentnessSource = createOperationAccountCurrentnessSource({
            credentials, request: this.createAppliedTransportRequest(target), serverId,
        });
        const unreadable: string[] = [];
        try {
            const reads: Promise<void>[] = [];
            // Register the whole change set with the parts reader. Bound the
            // local opening work after the shared HTTP snapshot has arrived.
            const scheduleSessionOpening = createTaskLimiter(this.syncTuning.sessionListHydrationConcurrencyLimit);
            for (const sessionId of sessionIds) {
                if (!this.isSessionHydrationDemanded(sessionId, serverId)) {
                    const changeCursor = changeCursors?.get(sessionId);
                    if (changeCursor !== undefined) {
                        const address = normalizeSessionAddress(serverId, sessionId);
                        const observed = address ? sessionRuntimeObservations.read(address) : undefined;
                        const row = readSessionListRowForServerId(storage.getState().sessionListRowsByServerId, serverId, sessionId);
                        if (observed?.serverObservationAccountId === this.serverID
                            && (observed.exactListRowObservationCursor ?? -1) >= changeCursor
                            && row && readSessionListRowPlacementFacts(row)) continue;
                    }
                    reads.push(this.refreshSessionListRowProjection(serverId, sessionId, accountCurrentnessSource));
                } else {
                    reads.push(this.ensureSessionVisibleForMessageRoute(sessionId, {
                        forceRefresh: true,
                        hydrateMessages: false,
                        scheduleSessionOpening,
                        accountCurrentnessSource,
                        serverId,
                    }).then(result => {
                        if (result.kind !== 'available') unreadable.push(sessionId);
                    }));
                }
            }
            // Keep the finite witness alive for every admitted borrower, including
            // siblings still completing after a row fails. A failure still holds
            // the containing Account-change cursor for recovery.
            const outcomes = await Promise.allSettled(reads);
            for (const outcome of outcomes) if (outcome.status === 'rejected') throw outcome.reason;
        } finally { accountCurrentnessSource.dispose(); }
        // The batch-read rows carry the Home's membership facts: place them in the
        // ordinary corpus and every mounted list instead of re-reading a list.
        const unreadableIds = new Set(unreadable);
        placeSessionListRows({ serverId, sessionIds: sessionIds.filter(id => !unreadableIds.has(id)),
            ordinaryHasMorePages: this.readOrdinarySessionListLifecycle().frontier.hasNext });
        if (unreadable.length === 0) return;
        await this.fetchSessionListForCatchUp(unreadable, unreadable);
    };

    /** A mounted presenter borrows the report for the plugin it presents, or the full discovery report. */
    public acquirePluginAccountAvailability = (lifetime: ServerAccountScopeLifetime, pluginId?: string): (() => void) | undefined => {
        if (!lifetime.isCurrent()) return;
        const knownDemand = [...this.pluginAvailabilityPresenters.values()].includes(pluginId);
        const hadDemand = this.pluginAvailabilitySync.hasDemand();
        const presenter = Symbol();
        this.pluginAvailabilityPresenters.set(presenter, pluginId);
        const release = this.pluginAvailabilitySync.acquire();
        if (hadDemand && !knownDemand) this.pluginAvailabilitySync.invalidate();
        const withdraw = () => {
            this.pluginAvailabilityPresenters.delete(presenter);
            release();
        };
        const retirement = lifetime.onRetire(withdraw);
        return () => { retirement.dispose(); withdraw(); };
    };

    /** Imperative complete reads borrow the same queue as presented reads. */
    public ensurePluginAccountAvailability = async (signal?: AbortSignal): Promise<void> => {
        this.pluginAvailabilityFullReads += 1;
        try { await this.pluginAvailabilitySync.read(signal); }
        finally { this.pluginAvailabilityFullReads -= 1; }
    };

    /** An imperative exact read holds a named presenter, so it borrows the same queue as a mounted reader. */
    public ensureNamedPluginAccountAvailability = async (lifetime: ServerAccountScopeLifetime, pluginId: string): Promise<void> => {
        const release = this.acquirePluginAccountAvailability(lifetime, pluginId);
        if (!release) return;
        try { await this.pluginAvailabilitySync.read(); }
        finally { release(); }
    };

    /** Join the existing Availability queue after an authenticated declaration claim. */
    public refreshPluginAccountAvailability = async (pluginIds?: readonly string[]): Promise<void> => {
        if (pluginIds === undefined) this.pluginAvailabilityProjectionHydrator.requireFullRefresh();
        else this.pluginAvailabilityProjectionHydrator.requestPlugins(pluginIds);
        await this.ensurePluginAccountAvailability();
    };

    /** Content-addressed declaration bodies a consumer demands; the projection keeps identities only. */
    public readPluginAccountDeclarationBodies = (pluginId: string, digests: readonly PluginUiArtifactDigestV1[]) =>
        this.pluginAvailabilityProjectionHydrator.readDeclarationBodies(pluginId, digests);

    public readPluginEventDeclarationIntent = (scope: ServerAccountScope, pluginId: string) =>
        this.pluginAvailabilityProjectionHydrator.readEventDeclarationIntent(scope, pluginId);

    public readExactPluginMaterializations = (scope: ServerAccountScope, pluginId: string, signal: AbortSignal) =>
        this.pluginAvailabilityProjectionHydrator.readExactMaterializations(scope, pluginId, signal);

    public invalidateSessionListSnapshot =(serverId?: string | null): void => {
        // Membership or deletion changes need a fresh list even when no read was in flight.
        if (this.retireSessionListSnapshot(serverId) === 'idle') this.sessionsSync.invalidate();
    };

    /**
     * A row-level write the caller already applied (a read acknowledgement's viewer) only has to keep an
     * older in-flight list read from overwriting it. Bumping the generation retires that read; only a
     * retired read needs a replacement. With no read in flight the list is current, so no full refresh.
     */
    public retireSessionListSnapshot = (serverId?: string | null): 'other-home' | 'retired' | 'idle' => {
        if (serverId && !areServerProfileIdentifiersEquivalent(serverId, this.appliedServerTarget?.serverId)) return 'other-home';
        const hasCurrentReads = this.sessionListSnapshotReadsInFlight > 0;
        this.sessionListSnapshotGeneration += 1;
        this.sessionListSnapshotReadsInFlight = 0;
        this.fetchSessionsInFlight = null;
        if (!hasCurrentReads) return 'idle';
        this.sessionsSync.invalidate();
        return 'retired';
    };

    private invalidateDeletedSessionHydration = (sessionId: string): void => {
        this.invalidateSessionByIdHydration(sessionId);
        this.invalidateSessionListSnapshot();
    };

    private keepPendingMessageForRetryableCommitFailure(params: Readonly<{
        sessionId: string;
        localId: string;
        error: unknown;
    }>): boolean {
        if (isTerminalAuthError(params.error)) {
            return false;
        }

        this.schedulePendingMessageCommitRetry({
            sessionId: params.sessionId,
            localId: params.localId,
        });
        return true;
    }

    /**
     * A send the user started is a user request: it holds the lease up front, so a routine
     * background teardown reported mid-send waits for it to settle (userRequestLease).
     */
    async sendMessage(...args: Parameters<Sync['sendMessageWithinUserRequest']>): Promise<DirectMessageSubmitResult> {
        const releaseUserRequestLease = this.acquireUserRequestLease();
        try {
            return await this.sendMessageWithinUserRequest(...args);
        } finally {
            releaseUserRequestLease();
        }
    }

    private async sendMessageWithinUserRequest(
        sessionId: string,
        text: string,
        displayText?: string,
        metaOverrides?: Record<string, unknown>,
        options?: Readonly<{
            profileId?: string | null;
            localId?: string | null;
            hostAdmissionOrigin?: SessionMessageHostAdmissionOrigin;
            bypassPendingQueueReason?: SessionMessageDirectBypassReason;
            onLocalPendingProjectionCreated?: (event: Readonly<{ localId: string }>) => void;
            preserveExistingPendingProjection?: boolean;
            serverId?: string | null;
            accountLifetime?: ServerAccountScopeLifetime;
            session?: Session;
            /** The models this sender may run; the message runs on the first allowed one when needed. */
            allowedModels?: readonly ProviderBoundModelRef[] | null;
            allowedPermissionModes?: readonly PermissionMode[] | null;
            inheritSessionExecutionOptions?: boolean;
        }>
    ): Promise<DirectMessageSubmitResult> {
        // The send reads the Session from the store: publish socket updates still waiting for
        // their frame first, so it never builds on a frame-old snapshot.
        socketApplyFrame.flushNow();
        const embedScope = this.embedSessionScope;
        const exactAccountLifetime = options?.accountLifetime;
        const exactScopeError = () => Object.assign(
            new Error('Session Account authority is unavailable'),
            { code: 'session_account_scope_retired' },
        );
        const assertExactAccountCurrent = (): void => {
            if (embedScope && (this.embedSessionScope !== embedScope || !embedScope.isCurrent() || sessionId !== embedScope.scope.sessionId)) throw exactScopeError();
            if (exactAccountLifetime && !exactAccountLifetime.isCurrent()) throw exactScopeError();
        };
        const assertExactActiveTransport = (): void => {
            assertExactAccountCurrent();
            if (
                exactAccountLifetime
                && !areServerAccountScopesEqual(getActiveServerAccountScope(), exactAccountLifetime.scope)
            ) {
                throw Object.assign(
                    new Error('Exact Session direct transport is unavailable for this Home'),
                    { code: 'session_exact_transport_unavailable' },
                );
            }
        };
        assertExactAccountCurrent();
        if (
            exactAccountLifetime
            && options?.serverId
            && !areServerProfileIdentifiersEquivalent(options.serverId, exactAccountLifetime.scope.serverId)
        ) {
            throw exactScopeError();
        }
        if (exactAccountLifetime) assertExactActiveTransport();

        let session = exactAccountLifetime
            ? options?.session ?? null
            : storage.getState().sessions[sessionId] ?? null;
        if (
            exactAccountLifetime
            && (
                session?.id !== sessionId
                || !session.serverId
                || !areServerProfileIdentifiersEquivalent(session.serverId, exactAccountLifetime.scope.serverId)
            )
        ) {
            throw exactScopeError();
        }
        if (!session) {
            let hydration: EnsureSessionVisibleForRouteResult;
            try {
                hydration = await this.ensureSessionVisibleForMessageRoute(sessionId, { forceRefresh: true });
            } catch (error) {
                storage.getState().clearSessionOptimisticThinking(sessionId);
                throw error;
            }
            session = storage.getState().sessions[sessionId] ?? null;
            if (!session) {
                storage.getState().clearSessionOptimisticThinking(sessionId);
                throwForFailedSessionRouteHydration(hydration);
                throw new Error(`Session ${sessionId} not found in storage`);
            }
        }

        assertCanSendUserMessageToSession(session, {
            resumeCapabilityOptions: { accountSettings: storage.getState().settings },
        });

        this.markSessionLiveTailIntent(sessionId);
        storage.getState().markSessionOptimisticThinking(sessionId);

        const sessionEncryptionMode: 'e2ee' | 'plain' = session.encryptionMode === 'plain' ? 'plain' : 'e2ee';
        const currentSettings = storage.getState().settings;
        assertUiSessionEncryptionModeAllowed({
            mode: sessionEncryptionMode,
            requirement: resolveUiClientEncryptionRequirement({
                syncedSettings: currentSettings,
                localSettings: currentSettings,
            }),
        });

        try {
            // Read permission mode from session state
            const permissionMode = session.permissionMode || 'default';
            
            // Read model mode - default is agent-specific (Gemini needs an explicit default)
            const agentId = readSessionPresentationAgentId(session);
            const modelMode = session.modelMode;

            if (options?.localId != null && readPendingLocalId(options.localId) === null) {
                throw new Error('Pending localId must not be blank');
            }
            const requestedLocalId = readPendingLocalId(options?.localId) ?? '';
            const localId = requestedLocalId || randomUUID();
            const pendingMessageBeforeSend = (storage.getState().sessionPending[sessionId]?.messages ?? [])
                .find((message) => message.id === localId || message.localId === localId);
            if (pendingMessageBeforeSend?.pendingOutboxScope) {
                throw new Error('A durable pending operation already owns this local message');
            }
            const pendingMessageExistedBeforeSend = pendingMessageBeforeSend != null;
            const preserveExistingPendingProjection = options?.preserveExistingPendingProjection === true
                && pendingMessageBeforeSend != null;
            const removeLocallyOwnedPendingMessage = () => {
                // A server snapshot can take custody while the Socket ACK
                // is in flight. This send only owns its local projection.
                const pending = storage.getState().sessionPending[sessionId]?.messages
                    .find((message) => message.id === localId || message.localId === localId);
                if (pending?.source === 'server_pending') return;
                storage.getState().removePendingMessage(sessionId, localId);
            };
            const removePendingMessageCreatedForSend = () => {
                if (!pendingMessageExistedBeforeSend) removeLocallyOwnedPendingMessage();
            };

            const sentFrom = resolveSentFrom();
            const authored = buildOutgoingUserTextRecord({
                text,
                displayText,
                permissionMode,
                agentId,
                modelMode,
                settings: storage.getState().settings,
                session,
                metaOverrides,
                hostAdmissionOrigin: options?.hostAdmissionOrigin,
                sentFrom,
                allowedModels: options?.allowedModels,
                allowedPermissionModes: options?.allowedPermissionModes,
                inheritSessionExecutionOptions: options?.inheritSessionExecutionOptions,
            });
            // An embedded Session runs without the person's own Account.
            const content = withSealedGitIdentity(authored, { session, localId, settings: storage.getState().settings, waiting: pendingMessageBeforeSend?.rawRecord,
                accountId: embedScope ? null : getActiveServerAccountScope()?.accountId });
            const selectedComposerAttachment = hasRawComposerAttachmentSelectionV1(content.meta);
            const usageTimingV1 = projectUsageSessionMessageTimingV1({
                sessionId,
                message: { id: localId, localId, content },
            });

            assertExactActiveTransport();

            // Track this outbound user message in the local pending queue until it is committed.
            // This prevents “ghost” optimistic transcript items when the send fails, and it lets the UI
            // show a pending bubble while we await ACK / catch-up.
            const createdAt = pendingMessageBeforeSend?.createdAt ?? nowServerMs();
            if (!preserveExistingPendingProjection) {
                storage.getState().upsertPendingMessage(sessionId, buildLocalOutboundPendingUserMessage({
                    localId,
                    createdAt,
                    updatedAt: createdAt,
                    deliveryStatus: 'queued',
                    text,
                    displayText,
                    rawRecord: content,
                }));
                options?.onLocalPendingProjectionCreated?.({ localId });
            }
            const canUseActiveSessionRuntimeRpc = session.active === true
                && canUseSessionUserMessageRuntimeRpc(session);
            let runtimeRpcFallbackRequiresEnsure = false;
            if (selectedComposerAttachment && !canUseActiveSessionRuntimeRpc) {
                removePendingMessageCreatedForSend();
                throw composerAttachmentRuntimeRequiredError();
            }
            if (canUseActiveSessionRuntimeRpc) {
                try {
                        assertExactActiveTransport();
                        const rawResponse = await apiSocket.sessionRPC<unknown, {
                            text: string;
                            localId: string;
                            meta: Record<string, unknown>;
                        }>(
                            sessionId,
                            SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND,
                            {
                                text,
                                localId,
                                meta:
                                    content.meta && typeof content.meta === 'object' && !Array.isArray(content.meta)
                                        ? (content.meta as Record<string, unknown>)
                                        : {},
                            },
                            { timeoutMs: this.syncTuning.sessionRpcTimeoutMs },
                        );
                        const response = SessionUserMessageSendResponseSchema.safeParse(rawResponse);
                        if (
                            response.success
                            && response.data.ok === true
                            && exactAccountLifetime
                            && !exactAccountLifetime.isCurrent()
                        ) {
                            return { localId, persistence: 'provider_direct', providerAcceptancePending: true };
                        }
                        assertExactActiveTransport();
                        if (!response.success) {
                            throw new HappyError(
                                'Session message runtime returned an invalid acknowledgement',
                                false,
                                { kind: 'server', code: 'session_user_message_invalid_response' },
                            );
                        }
                        if (response.data.ok !== true) {
                            throw new HappyError(
                                response.data.error,
                                false,
                                { kind: 'server', code: response.data.errorCode },
                            );
                        }
                        if (preserveExistingPendingProjection) {
                            const existing = (storage.getState().sessionPending[sessionId]?.messages ?? [])
                                .find((message) => message.id === localId || message.localId === localId);
                            if (existing) {
                                storage.getState().upsertPendingMessage(sessionId, {
                                    ...existing,
                                    updatedAt: nowServerMs(),
                                    deliveryStatus: 'accepted',
                                    sendState: undefined,
                                });
                            }
                        } else {
                            storage.getState().upsertPendingMessage(sessionId, buildLocalOutboundPendingUserMessage({
                                localId,
                                createdAt,
                                updatedAt: nowServerMs(),
                                deliveryStatus: 'accepted',
                                text,
                                displayText,
                                rawRecord: content,
                            }));
                        }
                        return { localId, persistence: 'provider_direct', providerAcceptancePending: true };
                } catch (error) {
                        if (isSocketIoAckTimeoutError(error)) {
                            if (exactAccountLifetime) {
                                removePendingMessageCreatedForSend();
                                throw error;
                            }
                            if (preserveExistingPendingProjection) {
                                const existing = (storage.getState().sessionPending[sessionId]?.messages ?? [])
                                    .find((message) => message.id === localId || message.localId === localId);
                                if (existing) {
                                    storage.getState().upsertPendingMessage(sessionId, {
                                        ...existing,
                                        updatedAt: nowServerMs(),
                                        sendState: 'unconfirmed',
                                    });
                                }
                            } else {
                                storage.getState().upsertPendingMessage(sessionId, {
                                    ...buildLocalOutboundPendingUserMessage({
                                        localId,
                                        createdAt,
                                        updatedAt: nowServerMs(),
                                        deliveryStatus: 'queued',
                                        text,
                                        displayText,
                                        rawRecord: content,
                                    }),
                                    sendState: 'unconfirmed',
                                });
                            }
                            return { localId, persistence: 'pending' as const };
                        }
                        if (!isFallbackSafeSessionUserMessageRpcError(error)) {
                            removeLocallyOwnedPendingMessage();
                            throw error;
                        }
                        if (selectedComposerAttachment) {
                            removePendingMessageCreatedForSend();
                            throw composerAttachmentRuntimeRequiredError();
                        }
                        if (options?.bypassPendingQueueReason === 'selected_direct') {
                            removePendingMessageCreatedForSend();
                            const queued = await this.enqueuePendingMessage(
                                sessionId,
                                text,
                                displayText,
                                metaOverrides,
                                {
                                    localId,
                                    ...(exactAccountLifetime ? {
                                        serverId: exactAccountLifetime.scope.serverId,
                                        accountLifetime: exactAccountLifetime,
                                    } : {}),
                                    hostAdmissionOrigin: options?.hostAdmissionOrigin,
                                    allowedModels: options?.allowedModels,
                                    allowedPermissionModes: options?.allowedPermissionModes,
                                    inheritSessionExecutionOptions: options?.inheritSessionExecutionOptions,
                                    requestedAction: { v: 1, kind: 'enqueue' },
                                },
                            );
                            return { localId: queued.localId, persistence: 'pending' as const };
                        }
                        runtimeRpcFallbackRequiresEnsure = true;
                }
            }

            let messagePayload: string | { t: 'plain'; v: typeof content };
            try {
                assertExactActiveTransport();
                if (sessionEncryptionMode === 'plain') {
                    messagePayload = { t: 'plain', v: content };
                } else {
                    const encryption = this.encryption?.getSessionEncryption(sessionId);
                    if (!encryption) throw new Error(`Session ${sessionId} encryption not found`);
                    messagePayload = await encryption.encryptRawRecord(content);
                    assertExactActiveTransport();
                }
            } catch (error) {
                removePendingMessageCreatedForSend();
                throw error;
            }

            const payload = {
                sid: sessionId,
                message: messagePayload,
                localId,
                sentFrom,
                permissionMode: permissionMode || 'default',
                messageRole: 'user' as const,
                usageTimingV1,
            };

            const rawAck = await (async () => {
                try {
                    assertExactActiveTransport();
                    await this.assertActiveEndpointAuthenticated();
                    assertExactActiveTransport();
                    return await socketEmitWithAckFallback<MessageAckResponse>({
                        emitWithAck: (event, payload, opts) => {
                            assertExactActiveTransport();
                            return this.messageTransport.emitWithAck<MessageAckResponse>(event, payload, opts);
                        },
                        send: (event, payload) => {
                            assertExactActiveTransport();
                            return this.messageTransport.send(event, payload);
                        },
                        event: 'message',
                        payload,
                        onNoAck: () => {
                            if (!exactAccountLifetime) this.schedulePendingMessageCommitRetry({ sessionId, localId });
                        },
                        beforeFallback: async () => {
                            assertExactActiveTransport();
                            await this.assertActiveEndpointAuthenticated({ forceProbe: true });
                            assertExactActiveTransport();
                        },
                    });
                } catch (error) {
                    if (exactAccountLifetime) {
                        removeLocallyOwnedPendingMessage();
                        throw error;
                    }
                    if (this.keepPendingMessageForRetryableCommitFailure({ sessionId, localId, error })) {
                        return null;
                    }
                    removeLocallyOwnedPendingMessage();
                    throw error;
                }
            })();

            if (!rawAck) {
                if (exactAccountLifetime) {
                    removeLocallyOwnedPendingMessage();
                    throw Object.assign(new Error('Exact Session delivery acknowledgement is unavailable'), {
                        code: 'session_exact_transport_unavailable',
                    });
                }
                storage.getState().clearSessionOptimisticThinking(sessionId);
                return { localId, persistence: 'pending' };
            }

            const parsedAck = MessageAckResponseSchema.safeParse(rawAck);
            if (!parsedAck.success) {
                if (exactAccountLifetime) {
                    removeLocallyOwnedPendingMessage();
                    throw new Error('Exact Session delivery returned an invalid acknowledgement');
                }
                // Treat malformed ACKs as "no ACK": keep the pending bubble and retry later.
                this.schedulePendingMessageCommitRetry({ sessionId, localId });
                return { localId, persistence: 'pending' };
            }

            const ack = parsedAck.data;

            if (ack.ok === true && exactAccountLifetime && !exactAccountLifetime.isCurrent()) {
                return { localId, seq: ack.seq, persistence: 'transcript_committed' };
            }
            assertExactActiveTransport();

            if (ack.ok !== true) {
                removeLocallyOwnedPendingMessage();
                throw new Error(ack.error || 'Message send rejected');
            }

            this.commitAckedOutboundUserMessage({
                sessionId,
                localId,
                createdAt,
                rawRecord: content,
                ack,
            });

            if (
                !embedScope && (!exactAccountLifetime || exactAccountLifetime.isCurrent())
                && (session.active !== true || runtimeRpcFallbackRequiresEnsure)
            ) {
                ensureSessionRuntimeAfterCommittedPrompt({
                    sessionId,
                    session,
                    seq: ack.seq,
                    tag: 'Sync.sendMessage.wakeAfterSend',
                    ...(exactAccountLifetime ? {
                        serverId: exactAccountLifetime.scope.serverId,
                        accountLifetime: exactAccountLifetime,
                    } : {}),
                });
            }

	            // Server ACK means the user message is committed (or idempotently confirmed).
	            // Do NOT clear optimistic thinking here: the agent can still be mid-turn (streaming / tool calls).
            // We clear optimistic thinking only when we see a terminal lifecycle marker (task_complete / turn_aborted),
            // when the session enters a permission/action-required gate, when the session is marked thinking by live
            // activity updates, or when the optimistic timeout expires.
            return { localId, seq: ack.seq, persistence: 'transcript_committed' };
        } catch (e) {
            if (embedScope && (this.embedSessionScope !== embedScope || !embedScope.isCurrent())) throw e;
            if (isTerminalAuthError(e)) {
                this.recordTerminalAuthSyncError(e, {
                    serverId: exactAccountLifetime?.scope.serverId,
                });
            }
            storage.getState().clearSessionOptimisticThinking(sessionId);
            throw e;
        }
    }

    async sendPendingMessageNow(sessionId: string, pending: {
        localId: string;
        createdAt: number;
        rawRecord: unknown;
        text: string;
        displayText?: string;
        deliveryIntent?: SendPendingMessageNowDeliveryIntent;
    }, options?: PendingQueueOwnerOptions & { targetExecutionRunId?: string }): Promise<SendPendingMessageNowResult> {
        const embedScope = this.embedSessionScope;
        const requestedAddress = normalizeSessionAddress(options?.serverId, sessionId);
        const { recipient, outboxScope, session } = await this.withPendingQueueOwnerContext(
            sessionId,
            async ({ outboxScope, isCurrent }) => {
                const { target, recipient } = await resolvePendingMutationIdentity(sessionId, pending.localId, outboxScope, options?.targetExecutionRunId);
                const ownerAddress = normalizeSessionAddress(outboxScope.serverId, sessionId);
                if (!ownerAddress) throw new Error('Pending action requires an exact Session address');
                if (requestedAddress && sessionAddressKey(ownerAddress) !== sessionAddressKey(requestedAddress)) {
                    throw new Error('Pending action owner does not match the requested Session address');
                }
                if (!await isCurrent()) throw new Error('Pending owner server-account scope changed');
                // Home's requested-action owner only promotes queued custody. Discarded input must be restored first.
                if (target && 'discardedAt' in target) {
                    throw createSessionMessageSubmitFailureError({ errorCode: 'action-conflict' }, 'Message send rejected');
                }
                const exactSession = embedScope
                    ? await this.refreshSessionForSubmit(sessionId)
                    : requestedAddress
                    ? (await runWithServerRequestAuthorityForServerAccountScope({
                        scope: outboxScope,
                        activeRequest: this.createSessionRequest(sessionId),
                    }, async (authority) => await readSessionSnapshotForAuthority({
                        authority,
                        sessionId,
                    }))).session
                    : storage.getState().sessions[sessionId];
                if (!await isCurrent()) throw new Error('Pending owner server-account scope changed');
                return { recipient, outboxScope, session: exactSession };
            },
            undefined,
            requestedAddress?.serverId,
            options?.accountLifetime,
        );
        if (!session) {
            if (!recipient && !requestedAddress) storage.getState().clearSessionOptimisticThinking(sessionId);
            throw new Error(`Session ${sessionId} not found in storage`);
        }

        await assertPendingMessageProjectionTransportableV2(sessionId, pending.localId, outboxScope);

        const deliveryIntent = pending.deliveryIntent ?? 'interrupt_and_send';
        const projectedSession = storage.getState().sessions[sessionId];
        const ownsProjectedSessionState = !requestedAddress || Boolean(
            projectedSession?.serverId
                ? areServerProfileIdentifiersEquivalent(projectedSession.serverId, requestedAddress.serverId)
                : areServerProfileIdentifiersEquivalent(
                    requestedAddress.serverId,
                    this.getAppliedTransportTarget()?.serverId,
                ),
        );
        if (!recipient && ownsProjectedSessionState) {
            this.markSessionLiveTailIntent(sessionId);
            storage.getState().markSessionOptimisticThinking(sessionId);
        }

        try {
            const state = storage.getState();
            const result = await submitSessionUserMessage(this.createSessionSubmitPort(), {
                sessionId,
                ...(requestedAddress ? { serverId: requestedAddress.serverId } : {}),
                ...(options?.accountLifetime ? { accountLifetime: options.accountLifetime } : {}),
                recipient,
                session,
                text: pending.text,
                displayText: pending.displayText,
                metaOverrides: sanitizePendingMessageMetaForExplicitSubmit(pending.rawRecord),
                localId: pending.localId,
                configuredMode: state.settings.sessionMessageSendMode,
                busySteerSendPolicy: state.settings.sessionBusySteerSendPolicy,
                resumeCapabilityOptions: { accountSettings: state.settings },
                permissionOverride: getPermissionModeOverrideForSpawn(session),
                callerSurface: deliveryIntent === 'interrupt_and_send'
                    ? 'pending_message_send_now'
                    : 'pending_message_steer_now',
                requestedAction: deliveryIntent === 'steer_now'
                    ? { v: 1, kind: 'steer_now' }
                    : { v: 1, kind: 'send_now' },
                ...(deliveryIntent === 'interrupt_and_send'
                    ? { explicitMode: 'interrupt' as const }
                    : { forceImmediate: true }),
                existingDurablePendingMessage: true,
            });

            if (result.type === 'send_failed' || result.type === 'rejected' || result.type === 'wake_failed') {
                if (!recipient && ownsProjectedSessionState) storage.getState().clearSessionOptimisticThinking(sessionId);
                if (result.errorCode === SESSION_MESSAGE_SEND_NOT_RESUMABLE_ERROR_CODE) {
                    const message = result.errorMessage ?? 'This inactive session cannot be resumed; the pending message remains queued.';
                    throw new HappyError(message, false, {
                        kind: 'config', code: result.errorCode,
                        cause: { ok: false, errorCode: result.errorCode, error: message },
                    });
                }
                throw createSessionMessageSubmitFailureError(result, 'Message send rejected');
            }

            if (result.persistence === 'provider_direct' || result.persistence === 'transcript_committed') {
                return {
                    type: 'committed',
                    persistence: result.persistence,
                    ...(result.providerAcceptancePending === true ? { providerAcceptancePending: true } : {}),
                };
            }

            return { type: 'retry_scheduled' };
        } catch (e) {
            if (isTerminalAuthError(e)) {
                this.recordTerminalAuthSyncError(e, { serverId: outboxScope.serverId });
            }
            if (!recipient && ownsProjectedSessionState) storage.getState().clearSessionOptimisticThinking(sessionId);
            throw e;
        }
    }

    private schedulePendingMessageCommitRetry(params: { sessionId: string; localId: string }): void {
        const embedScope = this.embedSessionScope;
        const isCurrent = () => !embedScope || this.embedSessionScope === embedScope && embedScope.isCurrent();
        const key = `${params.sessionId}:${params.localId}`;
        if (this.pendingMessageCommitRetryTimers.has(key)) {
            return;
        }

        const clearRetry = (): void => {
            const existing = this.pendingMessageCommitRetryTimers.get(key);
            if (existing) {
                clearTimeout(existing);
            }
            this.pendingMessageCommitRetryTimers.delete(key);
        };

        const run = async (attempt: number): Promise<void> => {
            if (!isCurrent()) { clearRetry(); return; }
            const pendingState = storage.getState().sessionPending[params.sessionId];
            const pending = pendingState?.messages?.find((m) => m.id === params.localId) ?? null;
            if (!pending) {
                clearRetry();
                return;
            }

            const scheduleRetryWithBackoff = () => {
                if (!isCurrent()) { clearRetry(); return; }
                fireAndForget((embedScope ? this.refreshEmbedSessionSnapshot() : this.fetchSessions()).then(() => undefined), { tag: 'Sync.pendingMessageCommitRetry.fetchSessions' });

                const nextAttempt = attempt + 1;
                if (nextAttempt >= 6) {
                    clearRetry();
                    return;
                }

                const baseDelayMs = Math.min(30_000, 1_000 * Math.pow(2, nextAttempt));
                const jitterMs = Math.floor(Math.random() * 250);
                const timeout = setTimeout(() => {
                    fireAndForget(run(nextAttempt), { tag: `Sync.pendingMessageCommitRetry:${key}` });
                }, baseDelayMs + jitterMs);
                this.pendingMessageCommitRetryTimers.set(key, timeout);
            };

            const session = storage.getState().sessions[params.sessionId] ?? null;
            if (!session) {
                scheduleRetryWithBackoff();
                return;
            }
            if (!canSendUserMessageToSession(session, {
                resumeCapabilityOptions: { accountSettings: storage.getState().settings },
            })) {
                storage.getState().removePendingMessage(params.sessionId, params.localId);
                storage.getState().clearSessionOptimisticThinking(params.sessionId);
                clearRetry();
                return;
            }

            const sessionEncryptionMode: 'e2ee' | 'plain' = session.encryptionMode === 'plain' ? 'plain' : 'e2ee';
            const parsed = OutgoingUserTextRecordSchema.safeParse(pending.rawRecord);
            const rawRecord: RawRecord = parsed.success
                ? parsed.data
                : {
                    role: 'user',
                    content: { type: 'text', text: pending.text },
                    meta: {},
                };

            if (hasRawComposerAttachmentSelectionV1(rawRecord.meta)) {
                try {
                    await this.sendMessage(
                        params.sessionId,
                        pending.text,
                        pending.displayText,
                        rawRecord.meta,
                        { localId: params.localId, preserveExistingPendingProjection: true },
                    );
                } catch {
                    // The canonical sender preserves this durable row when the active runtime
                    // cannot admit its selected attachment. Never reinterpret it as raw socket input.
                }
                clearRetry();
                return;
            }

            const usageTimingV1 = projectUsageSessionMessageTimingV1({
                sessionId: params.sessionId,
                message: { id: params.localId, localId: params.localId, content: rawRecord },
            });
            const messagePayload =
                sessionEncryptionMode === 'plain'
                    ? { t: 'plain' as const, v: rawRecord }
                    : await (async () => {
                        const sessionEncryption = this.encryption?.getSessionEncryption(params.sessionId);
                        if (!sessionEncryption) {
                            scheduleRetryWithBackoff();
                            return null;
                        }
                        return await sessionEncryption.encryptRawRecord(rawRecord);
                    })();
            if (!messagePayload) {
                return;
            }
            if (!isCurrent()) { clearRetry(); return; }

            const payload = {
                sid: params.sessionId,
                message: messagePayload,
                localId: params.localId,
                usageTimingV1,
                sentFrom: 'retry',
                permissionMode: 'default',
                messageRole: 'user' as const,
            };

            let terminalAuthFailure = false;
            const rawAck = await (async () => {
                try {
                    await this.assertActiveEndpointAuthenticated();
                    if (!isCurrent()) throw new StaleServerGenerationError();
                    return await this.messageTransport.emitWithAck<MessageAckResponse>('message', payload, {
                        timeoutMs: null,
                    });
                } catch (error) {
                    if (!isCurrent()) return null;
                    let terminalError = error;
                    if (!isTerminalAuthError(terminalError)) {
                        try {
                            await this.assertActiveEndpointAuthenticated({ forceProbe: true });
                        } catch (probeError) {
                            terminalError = probeError;
                        }
                    }
                    if (!isCurrent()) return null;
                    if (isTerminalAuthError(terminalError)) {
                        terminalAuthFailure = true;
                        this.recordTerminalAuthSyncError(terminalError);
                        storage.getState().removePendingMessage(params.sessionId, params.localId);
                        storage.getState().clearSessionOptimisticThinking(params.sessionId);
                        clearRetry();
                    }
                    return null;
                }
            })();
            if (!isCurrent()) { clearRetry(); return; }
            if (terminalAuthFailure) {
                return;
            }

            const ack = rawAck ? MessageAckResponseSchema.safeParse(rawAck) : null;

            if (ack?.success && ack.data.ok === true) {
                this.commitAckedOutboundUserMessage({
                    sessionId: params.sessionId,
                    localId: params.localId,
                    createdAt: pending.createdAt,
                    rawRecord,
                    ack: ack.data,
                });

                clearRetry();
                return;
            }

            if (ack?.success && ack.data.ok === false) {
                storage.getState().removePendingMessage(params.sessionId, params.localId);
                clearRetry();
                return;
            }

            const nextAttempt = attempt + 1;
            if (nextAttempt >= 6) {
                clearRetry();
                return;
            }

            const baseDelayMs = Math.min(30_000, 1_000 * Math.pow(2, nextAttempt));
            const jitterMs = Math.floor(Math.random() * 250);
            const timeout = setTimeout(() => {
                fireAndForget(run(nextAttempt), { tag: `Sync.pendingMessageCommitRetry:${key}` });
            }, baseDelayMs + jitterMs);
            this.pendingMessageCommitRetryTimers.set(key, timeout);
        };

        const timeout = setTimeout(() => {
            fireAndForget(run(0), { tag: `Sync.pendingMessageCommitRetry:${key}` });
        }, 1_000);
        this.pendingMessageCommitRetryTimers.set(key, timeout);
    }

    schedulePendingOutboxOperationRetry(params: {
        sessionId: string;
        localId: string;
        outboxScope: ServerAccountScope;
    }): void {
        const embedScope = this.embedSessionScope;
        const isCurrent = () => !embedScope || this.embedSessionScope === embedScope && embedScope.isCurrent();
        const key = pendingOutboxProjectionIdentityKey(params);
        if (this.pendingOutboxOperationRetryTimers.has(key)) {
            return;
        }

        const clearRetry = (): void => {
            const existing = this.pendingOutboxOperationRetryTimers.get(key);
            if (existing) {
                clearTimeout(existing);
            }
            this.pendingOutboxOperationRetryTimers.delete(key);
        };

        const markSendFailed = async (): Promise<void> => {
            if (!isCurrent()) return;
            await setPendingMessageSendState(params.sessionId, params.localId, 'failed', params.outboxScope);
        };

        const scheduleRetryWithBackoff = async (attempt: number): Promise<void> => {
            if (!isCurrent()) { clearRetry(); return; }
            const nextAttempt = attempt + 1;
            if (nextAttempt >= 6) {
                await markSendFailed();
                clearRetry();
                return;
            }
            const baseDelayMs = Math.min(30_000, 1_000 * Math.pow(2, nextAttempt));
            const jitterMs = Math.floor(Math.random() * 250);
            const timeout = setTimeout(() => {
                fireAndForget(run(nextAttempt), { tag: `Sync.pendingOutboxOperationRetry:${key}` });
            }, baseDelayMs + jitterMs);
            this.pendingOutboxOperationRetryTimers.set(key, timeout);
        };

        const run = async (attempt: number): Promise<void> => {
            if (!isCurrent()) { clearRetry(); return; }
            try {
                const retry = async (request: ServerFetch, serverWireMode: ReturnType<typeof resolvePendingInputServerWireMode>) => {
                    if (!isCurrent()) { clearRetry(); return; }
                    const result = await retryPendingOutboxOperationV2({
                        sessionId: params.sessionId, localId: params.localId,
                        request, outboxScope: params.outboxScope, serverWireMode, isCurrent,
                    });
                    if (!isCurrent() || result.accepted || result.arrivalUnproven || !shouldSchedulePendingOutboxTransportRetry(serverWireMode)) {
                        clearRetry();
                        return;
                    }
                    await scheduleRetryWithBackoff(attempt);
                };
                if (embedScope) {
                    await this.withPendingQueueOwnerContext(params.sessionId,
                        ({ request, serverWireMode }) => retry(request, serverWireMode), params.outboxScope);
                } else {
                    await runWithServerRequestAuthorityForServerAccountScope({
                        scope: params.outboxScope, activeRequest: this.createSessionRequest(params.sessionId),
                    }, async (authority) => retry(authority.request, resolvePendingInputServerWireMode(
                        await getServerFeaturesSnapshot({ serverId: params.outboxScope.serverId }),
                    )));
                }
            } catch (error) {
                if (!isCurrent()) { clearRetry(); return; }
                if (isTerminalAuthError(error)) {
                    this.recordTerminalAuthSyncError(error, { serverId: params.outboxScope.serverId });
                }
                await markSendFailed();
                clearRetry();
            }
        };

        const timeout = setTimeout(() => {
            fireAndForget(run(0), { tag: `Sync.pendingOutboxOperationRetry:${key}` });
        }, 1_000);
        this.pendingOutboxOperationRetryTimers.set(key, timeout);
    }

    async abortSession(sessionId: string): Promise<void> {
        await this.withSessionRequestLifetime(undefined, signal => sessionRpcWithPreferredSessionScope<void, { reason: string }>({
            sessionId,
            method: 'abort',
            ...(signal ? { signal } : {}),
            payload: {
            reason: `The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.`
            },
        }));
    }

    async updatePendingRequestedAction(
        sessionId: string,
        localId: string,
        requestedAction: PendingRequestedActionV1,
        options?: Readonly<{
            resumeWhenAvailable?: boolean;
            serverId?: string | null;
            accountLifetime?: ServerAccountScopeLifetime;
            signal?: AbortSignal;
        }>,
    ): Promise<PendingResetStartSetResultV1> {
        assertValidPendingMessageId(localId);
        return await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, serverWireMode, isCurrent, encryption }) => {
            if (requestedAction.kind === 'reset_start') {
                requestedAction = { ...requestedAction, reset: await this.admitPendingResetStart(sessionId, requestedAction.reset, outboxScope, serverWireMode, isCurrent, options?.signal) };
            }
            throwIfAborted(options?.signal);
            const { recipient } = await resolvePendingMutationIdentity(sessionId, localId, outboxScope);
            let receipt: PendingResetStartSetResultV1;
            try {
                receipt = await updatePendingRequestedActionV2({
                    sessionId,
                    localId,
                    requestedAction,
                    serverWireMode,
                    ...(options?.resumeWhenAvailable !== undefined
                        ? { resumeWhenAvailable: options.resumeWhenAvailable }
                        : {}),
                    request,
                    outboxScope,
                    isOutboxScopeCurrent: isCurrent,
                });
            } catch (error) {
                const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
                if (code === 'action-conflict' || code === 'not-found') {
                    try {
                        await fetchAndApplyPendingMessagesV2({
                            sessionId, recipient, encryption, request, outboxScope,
                            isOutboxScopeCurrent: isCurrent,
                        });
                    } catch (refreshError) {
                        log.log('Failed to reconcile pending messages after a stale requested action: ' + String(refreshError));
                    }
                }
                throw error;
            }
            if (options?.resumeWhenAvailable !== undefined && !options.accountLifetime) {
                await this.refreshSessionForSubmit(sessionId, {
                    serverId: outboxScope.serverId,
                });
            }
            return receipt;
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    isSessionTargetRemoteToActiveServer = (sessionId: string): boolean => {
        const preferredServerId = resolvePreferredServerIdForSessionId(sessionId);
        const activeServerId = this.appliedServerTarget?.serverId;
        return Boolean(preferredServerId && !areServerProfileIdentifiersEquivalent(preferredServerId, activeServerId));
    }

    private createSessionSubmitPort(): SessionSubmitPort {
        const embedScope = this.embedSessionScope;
        const assertScope = () => {
            if (embedScope && (this.embedSessionScope !== embedScope || !embedScope.isCurrent())) throw new StaleServerGenerationError();
            if (!embedScope && isEmbedWindowContext()) throw new StaleServerGenerationError();
        };

        return {
            blockPendingDelivery: (targetSessionId, localId, reason, options) => {
                assertScope();
                return this.blockPendingDelivery(targetSessionId, localId, reason, options);
            },
            enqueuePendingMessage: (targetSessionId, targetText, targetDisplayText, targetMetaOverrides, options) => {
                assertScope();
                return this.enqueuePendingMessage(targetSessionId, targetText, targetDisplayText, targetMetaOverrides, options);
            },
            sendMessage: (targetSessionId, targetText, targetDisplayText, targetMetaOverrides, options) => {
                assertScope();
                return this.sendMessage(targetSessionId, targetText, targetDisplayText, targetMetaOverrides, options);
            },
            abortSession: (targetSessionId) => { assertScope(); return this.abortSession(targetSessionId); },
            updatePendingRequestedAction: async (targetSessionId, localId, requestedAction, options) => {
                assertScope();
                await this.updatePendingRequestedAction(targetSessionId, localId, requestedAction, options);
            },
            ensureSessionRuntimeForPendingInput: async (options) => {
                assertScope();
                if (embedScope) throw new Error('Machine activation is unavailable to an embed Session');
                return await ensureSessionRuntimeForPendingInput(options);
            },
            shouldDelegatePendingActivationToDaemon: async (session, serverId, machineId) => {
                assertScope();
                if (embedScope) return false;
                return await shouldDelegatePendingActivationToDaemon({
                    session,
                    serverId,
                    machineId,
                    getServerFeaturesSnapshot,
                    getMachine: (targetMachineId) => storage.getState().machines[targetMachineId],
                });
            },
            isMachineReachable: (machineId, options) => {
                if (embedScope) return false;
                return isSessionSubmitMachineReachable(machineId, options);
            },
            canOwnerStartSession: (session, machineId, options) => !embedScope && canOwnerStartSession(session, machineId, options),
            refreshSessionForSubmit: (targetSessionId, options) => {
                assertScope(); return this.refreshSessionForSubmit(targetSessionId, options);
            },
            isSessionTargetRemoteToActiveServer: (targetSessionId) =>
                this.isSessionTargetRemoteToActiveServer(targetSessionId),
        };
    }

    async submitMessage(
        sessionId: string,
        text: string,
        displayText?: string,
        metaOverrides?: Record<string, unknown>,
        options?: Readonly<{
            serverId?: string | null;
            accountLifetime?: ServerAccountScopeLifetime;
            /** Original in-process Action custody; never part of the pending wire payload. */
            actionContext?: ActionExecutorContext;
            recipient?: ParticipantRecipientV1;
            requestedAction?: PendingRequestedActionV1;
            resumeWhenAvailable?: true;
            callerSurface?: SessionMessageCallerSurface | null;
            forceImmediate?: boolean;
            hostAdmissionOrigin?: SessionMessageHostAdmissionOrigin;
            /** Stable authoring identity supplied by composer-owned retries. */
            localId?: string;
            onOutboundHandoff?: (handoff: SubmitSessionOutboundHandoff) => void;
        }>,
    ): Promise<SubmitSessionUserMessageResult> {
        // The person's send decides from the stored Session: publish socket updates still waiting
        // for their frame first, so it never decides from a frame-old snapshot.
        socketApplyFrame.flushNow();
        let state = storage.getState();
        let session = state.sessions[sessionId] ?? null;
        if (!session) {
            const hydration = await this.ensureSessionVisibleForMessageRoute(sessionId, {
                forceRefresh: true,
                ...(options?.serverId ? { serverId: options.serverId } : {}),
            });
            state = storage.getState();
            session = state.sessions[sessionId] ?? null;
            if (!session) {
                throwForFailedSessionRouteHydration(hydration);
                throw new Error(`Session ${sessionId} not available for pending-aware submit`);
            }
        }

        const port = this.createSessionSubmitPort();

        const resumeCapabilityOptions: ResumeCapabilityOptions = {
            accountSettings: state.settings,
        };

        const result = await submitUiSessionMessage(port, {
            sessionId,
            ...(options?.actionContext ? { actionContext: options.actionContext } : {}),
            ...(options?.serverId ? { serverId: options.serverId } : {}),
            ...(options?.accountLifetime ? { accountLifetime: options.accountLifetime } : {}),
            ...(options?.localId ? { localId: options.localId } : {}),
            recipient: options?.recipient,
            requestedAction: options?.requestedAction,
            session,
            text,
            displayText,
            metaOverrides,
            configuredMode: state.settings.sessionMessageSendMode,
            busySteerSendPolicy: state.settings.sessionBusySteerSendPolicy,
            sessionInactiveResumePolicy: state.settings.sessionInactiveResumePolicy,
            ...(options?.forceImmediate === true ? { explicitMode: 'server_pending' as const } : {}),
            forceImmediate: options?.forceImmediate === true,
            hostAdmissionOrigin: options?.hostAdmissionOrigin,
            onOutboundHandoff: options?.onOutboundHandoff,
            resumeCapabilityOptions,
            permissionOverride: getPermissionModeOverrideForSpawn(session),
            callerSurface: options?.callerSurface ?? 'sync_submit_message',
        });

        if (result.type === 'send_failed' || result.type === 'rejected' || result.type === 'wake_failed') {
            if (result.type === 'wake_failed') {
                log.log(`submitMessage wake failed for ${sessionId}: ${result.errorMessage ?? 'Failed to wake session'}`);
            }
            throw createSessionMessageSubmitFailureError(result, 'Failed to submit message');
        }
        return result;
    }

    private async updateSessionMetadataWithRetry(
        sessionId: string,
        updater: SessionMetadataUpdateRequest<Metadata>,
        options?: Readonly<{
            serverId?: string | null;
            sessionExpectation?:
                SessionMetadataInactiveModelIntentExpectationV1;
            teamCredentialBinding?: SessionMetadataTeamCredentialBinding;
            mutationIntent?: 'rename_session';
            expectedMetadataRevision?: number;
            botPausedAt?: number | null;
            sentSecrets?: SessionSentSecretsUpdateV1;
            onMetadataCommitted?: (revision: number) => void;
            /** Reuse the key this share opened, bound to its exact served envelope. */
            openedSessionKey?: Pick<TransferableSessionKey, 'envelope' | 'dataKey'>;
            accountLifetime?: Pick<ServerAccountScopeLifetime, 'scope' | 'isCurrent'>;
            authority?: ServerAccountRequestAuthority;
            shouldContinue?: () => boolean;
        }>,
    ): Promise<void> {
        const exactAccountLifetime = options?.accountLifetime;
        const exactAuthority = options?.authority;
        const activeMetadataCurrentness = exactAuthority ? null : captureActiveServerAccountScopeCurrentness();
        // Tuple crypto escapes each fetch and belongs to the complete CAS
        // operation, including retries and post-read encryption/publication.
        let accountCurrentnessSource: ReturnType<typeof createOperationAccountCurrentnessSource> | undefined;
        const assertCurrent = (): void => {
            if (options?.shouldContinue?.() === false) {
                throw Object.assign(new Error('Session metadata publication was superseded'), {
                    code: 'session_metadata_publication_superseded',
                });
            }
            if (
                activeMetadataCurrentness?.isCurrent() === false
                || (
                    exactAccountLifetime
                    && (
                        !exactAccountLifetime.isCurrent()
                        || !exactAuthority
                        || !areServerAccountScopesEqual(exactAuthority.scope, exactAccountLifetime.scope)
                    )
                )
            ) {
                throw Object.assign(new Error('Session Account authority retired during metadata update'), {
                    code: 'session_account_scope_retired',
                });
            }
            // A retired Account scope is the more specific cause, so it is checked first.
            accountCurrentnessSource?.assertCurrent();
        };
        const isCurrent = (): boolean => {
            try {
                assertCurrent();
                return true;
            } catch {
                return false;
            }
        };
        try {
        assertCurrent();
        const resolvedServerIdOverride =
            typeof options?.serverId === 'string' && options.serverId.trim().length > 0
                ? options.serverId.trim()
                : null;
        // A metadata mutation owns its hydrated read even when UI detail
        // residency releases the projected row while the request is in flight.
        let mutationSession: Session | null = null;
        const openedSessionKey = options?.openedSessionKey;
        const exactSessionDataKeys = new Map<string, Uint8Array>(openedSessionKey
            ? [[sessionId, openedSessionKey.dataKey]] : []);
        const exactSessionDataKeyEnvelopes = new Map<string, string>(openedSessionKey
            ? [[sessionId, openedSessionKey.envelope]] : []);
        const projectionServerId = exactAuthority?.scope.serverId ?? resolvedServerIdOverride
            ?? this.getAppliedTransportTarget()?.serverId;
        const incumbent = storage.getState().sessions[sessionId];
        // Reuse admitted provenance, never the visible tuple as a raw CAS baseline.
        const ownerMetadataProjectionBaseline = incumbent?.serverId && projectionServerId
            && areServerProfileIdentifiersEquivalent(incumbent.serverId, projectionServerId)
            ? incumbent[SESSION_OWNER_METADATA_PROJECTION] : undefined;

        const fetchLatestSession = async (
            includeMetadataTupleMutationSnapshot = false,
            fresh = false,
        ) => {
            assertCurrent();
            if (exactAuthority) {
                const credentials = exactAuthority.context.credentials;
                if (!credentials) throw new Error('Session metadata update requires exact Account credentials');
                accountCurrentnessSource ??= createOperationAccountCurrentnessSource({
                    credentials, request: exactAuthority.request, serverId: exactAuthority.scope.serverId,
                });
                const result = await fetchSessionByIdWithServerScope({
                    authority: exactAuthority,
                    sessionId,
                    serverId: exactAuthority.scope.serverId,
                    activeCredentials: credentials,
                    activeEncryption: exactAuthority.context.encryption,
                    sessionDataKeys: exactSessionDataKeys,
                    sessionDataKeyEnvelopes: exactSessionDataKeyEnvelopes,
                    activeRequest: exactAuthority.request,
                    applySessions: (sessions) => {
                        assertCurrent();
                        const session = sessions.find((candidate) => candidate.id === sessionId);
                        if (session) {
                            mutationSession = {
                                ...session,
                                serverId: exactAuthority.scope.serverId,
                            };
                        }
                    },
                    getExistingSession: () => mutationSession,
                    ownerMetadataProjectionBaseline,
                    log,
                    includeTurnsProjection: false,
                    includeMetadataTupleMutationSnapshot,
                    fresh,
                    accountCurrentnessSource,
                    isCurrent,
                });
                assertCurrent();
                throwForFailedSessionHydration(result);
                if (openedSessionKey) {
                    const hydratedKey = exactSessionDataKeys.get(sessionId);
                    if (!hydratedKey || (hydratedKey !== openedSessionKey.dataKey
                        && !tweetnacl.verify(hydratedKey, openedSessionKey.dataKey))) {
                        throw Object.assign(new Error('Session data key changed during metadata update'), {
                            code: 'metadata_tuple_conflict' as const,
                        });
                    }
                }
                return result;
            }
            if (!this.credentials) {
                throw new Error('Sync credentials not available');
            }
            accountCurrentnessSource ??= createOperationAccountCurrentnessSource({
                credentials: this.credentials,
                request: this.requestViaConfiguredSocket,
                serverId: resolvedServerIdOverride ?? this.getAppliedTransportTarget()?.serverId,
            });
            const result = await fetchSessionByIdWithServerScope({
                sessionId,
                serverId: resolvedServerIdOverride ?? resolvePreferredServerIdForSessionId(sessionId),
                activeCredentials: this.credentials,
                activeEncryption: this.encryption,
                sessionDataKeys: this.sessionDataKeys,
                sessionDataKeyEnvelopes: this.sessionDataKeyEnvelopes,
                activeRequest: this.requestViaConfiguredSocket,
                activeReadTransport: this.createAppliedReadTransport(),
                applySessions: (sessions) => {
                    assertCurrent();
                    const session = sessions.find((candidate) => candidate.id === sessionId);
                    if (session) mutationSession = session;
                    this.applySessions(sessions);
                },
                // A socket may advance the visible tuple while this read is
                // decrypting. Retain the operation's raw CAS baseline, just as
                // the exact-Account path does; store admission still owns
                // projection ordering and the tuple writer owns CAS conflicts.
                getExistingSession: () => mutationSession,
                ownerMetadataProjectionBaseline,
                log,
                includeTurnsProjection: false,
                includeMetadataTupleMutationSnapshot,
                fresh,
                accountCurrentnessSource,
                isCurrent,
            });
            throwForFailedSessionHydration(result);
            return result;
        };

        const resolvePatchContext = () => {
            assertCurrent();
            const session = exactAuthority
                ? mutationSession
                : storage.getState().sessions[sessionId] ?? mutationSession;
            const sessionEncryptionMode: 'e2ee' | 'plain' = session?.encryptionMode === 'plain' ? 'plain' : 'e2ee';
            const encryption = !session || sessionEncryptionMode === 'plain'
                ? null
                : exactAuthority
                    ? exactAuthority.context.encryption?.getSessionEncryption(sessionId) ?? null
                    : this.encryption?.getSessionEncryption(sessionId);
            return { session, sessionEncryptionMode, encryption };
        };

        let prefetchedTupleRead: Awaited<
            ReturnType<typeof fetchSessionByIdWithServerScope>
        > | undefined;
        const requiresFreshBaseline = options?.expectedMetadataRevision !== undefined;
        let patchContext = resolvePatchContext();
        if (exactAuthority || !patchContext.session?.metadata || (patchContext.sessionEncryptionMode === 'e2ee' && !patchContext.encryption)) {
            prefetchedTupleRead = await fetchLatestSession(true, requiresFreshBaseline);
            patchContext = resolvePatchContext();
        }

        if (!patchContext.session) {
            throw new Error(`Session ${sessionId} not found`);
        }
        if (patchContext.sessionEncryptionMode === 'e2ee' && !patchContext.encryption) {
            throw createSessionEncryptionUnavailableError(sessionId);
        }

        const tupleWriterContextRef: {
            current: Awaited<
            ReturnType<typeof fetchSessionByIdWithServerScope>
            >['metadataTupleWriterContext'];
        } = { current: undefined };
        const requireTupleWriterContext = () => {
            assertCurrent();
            if (!tupleWriterContextRef.current) {
                throw new Error(`Session metadata writer context not found for ${sessionId}`);
            }
            return tupleWriterContextRef.current;
        };
        const acquireTupleSnapshot = async (fresh = requiresFreshBaseline) => {
            assertCurrent();
            const result = prefetchedTupleRead
                ?? await fetchLatestSession(true, fresh);
            assertCurrent();
            prefetchedTupleRead = undefined;
            patchContext = resolvePatchContext();
            if (
                !result.ok
                || !result.metadataTupleMutationSnapshot
                || !result.metadataTupleWriterContext
            ) {
                throw Object.assign(
                    new Error(
                        `Session metadata tuple is unavailable for ${sessionId}`,
                    ),
                    {
                        code: 'metadata_privacy_upgrade_required' as const,
                    },
                );
            }
            tupleWriterContextRef.current =
                result.metadataTupleWriterContext;
            return result.metadataTupleMutationSnapshot;
        };

        const readPatchSession = (): Session | null => {
            assertCurrent();
            return exactAuthority ? mutationSession : storage.getState().sessions[sessionId] ?? mutationSession;
        };
        const publishMutationSession = (session: Session): void => {
            if (!exactAuthority) {
                this.applySessions([session], 'projection');
                return;
            }
            if (!exactAccountLifetime || !isCurrent() || !exactAccountLifetime.isCurrent()
                || !areServerAccountScopesEqual(getActiveServerAccountScope(), exactAccountLifetime.scope)) return;
            const state = storage.getState();
            const projected = state.sessions[sessionId];
            if (projected && (!projected.serverId || areServerProfileIdentifiersEquivalent(
                projected.serverId, exactAuthority.scope.serverId,
            ))) {
                this.applySessions([session], 'projection');
                return;
            }
            // Metadata Actions hydrate privately. Publish their accepted facts to
            // a retained list row without making its detail body resident.
            const previousRow = readSessionListRowForServerId(state.sessionListRowsByServerId,
                exactAuthority.scope.serverId, sessionId);
            if (previousRow) state.applyServerScopedSessionListRows(exactAuthority.scope.serverId,
                [buildSessionListRenderableFromSession(session, previousRow)], { source: 'rowOnly', mode: 'append' });
        };

        try {
        await updateSessionMetadataWithRetryRpc<Metadata, AgentState>({
            sessionId,
            metadataLayoutVersion:
                readSessionMetadataLayoutVersion(
                    patchContext.session?.metadataLayoutVersion,
                ),
            getSession: () => {
                const s = readPatchSession();
                if (!s?.metadata) return null;
                const metadataLayoutVersion =
                    readSessionMetadataLayoutVersion(s.metadataLayoutVersion);
                const metadata = metadataLayoutVersion === 1
                    ? s.ownerMetadataView ?? s.metadata
                    : s.metadata;
                return {
                    metadataLayoutVersion,
                    metadataVersion: s.metadataVersion,
                    metadata,
                };
            },
            refreshSessions: async () => {
                assertCurrent();
                await fetchLatestSession();
                assertCurrent();
                patchContext = resolvePatchContext();
            },
            encryptMetadata: async (metadata) => {
                assertCurrent();
                if (patchContext.sessionEncryptionMode === 'plain') {
                    return JSON.stringify(projectSessionMetadataForWire(metadata));
                }
                if (!patchContext.encryption?.encryptMetadata) {
                    throw createSessionEncryptionUnavailableError(sessionId);
                }
                const encrypted = await patchContext.encryption.encryptMetadata(
                    metadata,
                );
                assertCurrent();
                return encrypted;
            },
            decryptMetadata: async (version, encrypted) => {
                assertCurrent();
                if (patchContext.sessionEncryptionMode !== 'plain') {
                    if (!patchContext.encryption?.decryptMetadata) {
                        throw createSessionEncryptionUnavailableError(sessionId);
                    }
                    const metadata = await patchContext.encryption.decryptMetadata(
                        version,
                        encrypted,
                    );
                    assertCurrent();
                    const parsed = MetadataSchema.safeParse(metadata);
                    return parsed.success ? parsed.data : null;
                }
                try {
                    const parsed = MetadataSchema.safeParse(
                        JSON.parse(encrypted),
                    );
                    return parsed.success ? parsed.data : null;
                } catch {
                    return null;
                }
            },
            emitUpdateMetadata: async (payload) => {
                assertCurrent();
                const scope = resolvedServerIdOverride
                    ? { serverId: resolvedServerIdOverride }
                    : {};
                const result = 'sid' in payload
                    ? await emitSessionMetadataUpdateWithServerScope({
                        sessionId,
                        expectedVersion: payload.expectedVersion,
                        metadata: payload.metadata,
                        usageTimingV1: payload.usageTimingV1,
                        ...(payload.sessionExpectation
                            ? {
                                sessionExpectation:
                                    payload.sessionExpectation,
                            }
                            : {}),
                        ...scope,
                        ...(exactAuthority ? { authority: exactAuthority } : {}),
                        isCurrent,
                    })
                    : await emitSessionMetadataUpdateWithServerScope({
                        sessionId,
                        patch: payload,
                        ...scope,
                        ...(exactAuthority ? { authority: exactAuthority } : {}),
                        isCurrent,
                    });
                // HTTP tuple/conditioned writers normalize a strict matched
                // success receipt before retirement. Preserve that fact; raw
                // legacy socket ACKs retain their existing fence.
                if (result.result !== 'success' || ('sid' in payload && !payload.sessionExpectation)) assertCurrent();
                return result;
            },
            applySessionMetadata: ({ metadataVersion, metadata }) => {
                assertCurrent();
                const currentSession = readPatchSession();
                if (!currentSession) {
                    return;
                }
                const nextSession = {
                    ...currentSession,
                    metadata,
                    composerOptionsInput: projectComposerOptionsInputV1(metadata),
                    metadataVersion,
                    metadataLayoutVersion: 0,
                };
                const admission = currentSession[SESSION_LIST_DOCUMENT_ADMISSION];
                if (admission) nextSession[SESSION_LIST_DOCUMENT_ADMISSION] = admitOpenedSessionListDisplayMetadata(
                    { ...admission, metadataLayoutVersion: 0 }, nextSession);
                mutationSession = nextSession;
                publishMutationSession(nextSession);
            },
            acquireTupleSnapshot,
            tupleCrypto: {
                encryptPayload: async (payload) => {
                    const encrypted = await requireTupleWriterContext().encryptPayload(payload);
                    assertCurrent();
                    return encrypted;
                },
                encodeOwnerMetadata: (ownerMetadata) => {
                    const encoded = requireTupleWriterContext().encodeOwnerMetadata(ownerMetadata);
                    assertCurrent();
                    return encoded;
                },
                encodeSharedDisplay: async (display) => {
                    const encoded = await requireTupleWriterContext().encodeSharedDisplay(display);
                    assertCurrent();
                    return encoded;
                },
                encodeOwnerDisplay: (display) => {
                    const encoded = requireTupleWriterContext().encodeOwnerDisplay(display);
                    assertCurrent();
                    return encoded;
                },
            },
            getOwnerMigrationCurrentness: () =>
                tupleWriterContextRef.current
                    ?.ownerMigrationCurrentness,
            applyTupleSnapshot: (next) => {
                // The canonical tuple owner has already reported a known
                // commit. Retired views must not adopt its private projection.
                if (!isCurrent()) return;
                const currentSession = readPatchSession();
                if (!currentSession) {
                    return;
                }
                const credentials = exactAuthority?.context.credentials ?? this.credentials;
                const accountCurrentness = accountCurrentnessSource?.peek();
                // Publish the committed envelope and view as one admitted owner
                // projection, so hydration does not manufacture new provenance.
                const ownerProjection = next.mode === 'owner' && credentials
                    ? projectSessionLayout1OwnerMetadata({
                        sharedMetadata: next.value.sharedMetadata,
                        metadataVersion: next.metadataVersion,
                        ownerMetadataRead: readSessionLayout1OwnerMetadata({
                            access: currentSession.access ?? null,
                            accountMode: accountCurrentness?.mode,
                            session: currentSession,
                            accountCurrentness,
                            credentials,
                            ownerMetadataEnvelope: next.ownerMetadataEnvelope,
                            previousProjection: currentSession[SESSION_OWNER_METADATA_PROJECTION],
                        }),
                    }) : null;
                const {
                    ownerMetadata: _obsoleteOwnerMetadata,
                    ...ordinarySession
                } = currentSession as Session & {
                    ownerMetadata?: unknown;
                };
                const committedSession = {
                    ...ordinarySession,
                    ...(options?.botPausedAt !== undefined ? { botPausedAt: options.botPausedAt } : {}),
                    metadata:
                        next.value.sharedMetadata as unknown as Metadata,
                    metadataVersion: next.metadataVersion,
                    metadataLayoutVersion: 1,
                    ...(next.mode === 'owner'
                        ? {
                            ...(ownerProjection?.kind === 'owner' ? {
                                [SESSION_OWNER_METADATA_PROJECTION]: ownerProjection,
                                ownerMetadataView: ownerProjection.ownerMetadataView,
                                composerOptionsInput: ownerProjection.composerOptionsInput,
                            } : {}),
                            agentState: next.value.agentState,
                            agentStateVersion: next.agentStateVersion,
                        }
                        : {}),
                } as Session;
                const admission = ordinarySession[SESSION_LIST_DOCUMENT_ADMISSION];
                if (admission) {
                    // This commit is the newest tuple observed; its own echo then brings nothing to publish.
                    const committedAdmission = admitOpenedSessionListDisplayMetadata({ ...admission, metadataLayoutVersion: 1,
                        observedMetadataLayoutVersion: 1, observedMetadataVersion: next.metadataVersion }, committedSession);
                    committedSession[SESSION_LIST_DOCUMENT_ADMISSION] = next.mode === 'owner'
                        ? admitOpenedSessionListAgentState(committedAdmission, next.agentStateVersion)
                        : committedAdmission;
                }
                const nextSession = next.mode === 'owner' && ownerProjection?.kind !== 'owner'
                    ? buildSessionOwnerMetadataUnavailableShell(committedSession, ownerProjection?.kind === 'unavailable' ? ownerProjection.reason : undefined)
                    : committedSession;
                mutationSession = nextSession;
                publishMutationSession(nextSession);
            },
            updater,
            sessionExpectation: options?.sessionExpectation,
            teamCredentialBinding: options?.teamCredentialBinding,
            mutationIntent: options?.mutationIntent,
            expectedMetadataRevision: options?.expectedMetadataRevision,
            botPausedAt: options?.botPausedAt,
            sentSecrets: options?.sentSecrets,
            onMetadataCommitted: options?.onMetadataCommitted,
            assertCurrent,
        });
        } catch (error) {
            // A refused CAS can still have read the winner's canonical tuple.
            // Publish that read to its current mounted Home before its control settles.
            if (mutationSession && exactAuthority) publishMutationSession(mutationSession);
            throw error;
        }
        } finally {
            accountCurrentnessSource?.dispose();
        }
    }

    public applySessionMetadataLocally(
        sessionId: string,
        updater: (metadata: Metadata) => Metadata,
    ): void {
        const latestSession = storage.getState().sessions[sessionId] ?? null;
        if (!latestSession) return;
        const ownerMetadata = readSessionOwnerMetadataView(latestSession);
        if (!ownerMetadata) return;
        const nextMetadata = updater(ownerMetadata);
        if (nextMetadata === ownerMetadata) return;
        const metadataLayoutVersion =
            readSessionMetadataLayoutVersion(latestSession.metadataLayoutVersion);
        if (metadataLayoutVersion !== 0 && metadataLayoutVersion !== 1) return;
        this.applySessions([{
            ...latestSession,
            composerOptionsInput: projectComposerOptionsInputV1(nextMetadata),
            ...(metadataLayoutVersion === 1
                ? { ownerMetadataView: nextMetadata }
                : { metadata: nextMetadata }),
        }], 'projection');
    }

    private readSessionAtAddress(address: SessionAddress): Session | SessionListRenderableSession | null {
        const state = storage.getState();
        if (this.isAppliedTransportServer(address.serverId)) {
            const session = state.sessions[address.sessionId];
            if (session && (!session.serverId || areServerProfileIdentifiersEquivalent(session.serverId, address.serverId))) {
                return session;
            }
        }
        return state.sessionListRowsByServerId[address.serverId]?.[address.sessionId] ?? null;
    }

    private applyLocalReadCursor(address: SessionAddress, lastViewedSessionSeq: number): void {
        const state = storage.getState();
        const session = this.readSessionAtAddress(address);
        if (!session) return;

        const nextViewedSeq = Math.max(0, Math.trunc(lastViewedSessionSeq));
        const existingViewedSeq =
            typeof session.lastViewedSessionSeq === 'number' && Number.isFinite(session.lastViewedSessionSeq)
                ? Math.max(0, Math.trunc(session.lastViewedSessionSeq))
                : 0;
        const effectiveViewedSeq = Math.max(existingViewedSeq, nextViewedSeq);
        if (session.lastViewedSessionSeq === effectiveViewedSeq) return;

        if (this.isAppliedTransportServer(address.serverId) && state.sessions[address.sessionId] === session) {
            state.applySessions([{ ...(session as Session), lastViewedSessionSeq: effectiveViewedSeq }], 'projection');
            return;
        }
        state.applyServerScopedSessionListRowPatches(address.serverId, [{
            sessionId: address.sessionId,
            patch: { lastViewedSessionSeq: effectiveViewedSeq },
        }]);
    }

    async markSessionViewed(addressInput: SessionAddress, opts?: { sessionSeq?: number; pendingActivityAt?: number }): Promise<void> {
        const address = normalizeSessionAddress(addressInput.serverId, addressInput.sessionId);
        if (!address) return;
        const { serverId, sessionId } = address;
        const session = this.readSessionAtAddress(address);
        if (!session || !isSessionPersonallyTrackedForViewer(session)) return;
        const usedActiveSession = this.isAppliedTransportServer(serverId);
        const activeCredentials = this.credentials;

        const sessionSeq = Math.max(0, Math.trunc(opts?.sessionSeq ?? session.seq ?? 0));
        const existingAuthoritativeSeq = session.viewer?.readState.state === 'tracking'
            ? session.viewer.readState.lastViewedSessionSeq
            : typeof session.lastViewedSessionSeq === 'number' && Number.isFinite(session.lastViewedSessionSeq)
                ? Math.max(0, Math.trunc(session.lastViewedSessionSeq))
                : 0;
        const nextAuthoritativeSeq = Math.max(existingAuthoritativeSeq, sessionSeq);
        if (nextAuthoritativeSeq > existingAuthoritativeSeq) {
            // Pre-viewer Homes retain their released optimistic scalar behavior.
            // Current Homes return the canonical private attention with the ACK.
            if (!session.viewer) this.applyLocalReadCursor(address, nextAuthoritativeSeq);
            try {
                // The applied Home's live socket already carries this Account's credential: an advance on
                // its Session acknowledges there. Reading the stored credential and dialing an exact-Home
                // socket per advance cost a secure-storage read and a new connection on every turn the
                // viewed Session streamed (P03-DESKTOP-MEMORY-3). The socket is taken in this same tick as
                // the applied-Home check, so a Home switch cannot retarget it. Other Homes keep the exact path.
                const result = this.isAppliedTransportServer(serverId)
                    ? await this.messageTransport.emitWithAck<SessionReadCursorUpdateAck>('update-read-cursor',
                        { sid: sessionId, lastViewedSessionSeq: nextAuthoritativeSeq }, { timeoutMs: null })
                    : await emitSessionReadCursorUpdateWithServerScope(address, nextAuthoritativeSeq);
                if (usedActiveSession && this.credentials !== activeCredentials) return;
                const current = this.readSessionAtAddress(address);
                if (!current || !isSessionPersonallyTrackedForViewer(current)) return;
                const viewer = SessionViewerProjectionV1Schema.safeParse(result.viewer);
                if (viewer.success) {
                    this.retireSessionListSnapshot(serverId);
                    const next = {
                        ...current,
                        viewer: viewer.data,
                        lastViewedSessionSeq: viewer.data.readState.state === 'tracking'
                            ? viewer.data.readState.lastViewedSessionSeq
                            : current.seq,
                    };
                    const state = storage.getState();
                    if (this.isAppliedTransportServer(serverId) && state.sessions[sessionId] === current) {
                        state.applySessions([next as Session], 'projection');
                    } else {
                        state.applyServerScopedSessionListRowPatches(serverId, [{
                            sessionId,
                            patch: {
                                viewer: viewer.data,
                                lastViewedSessionSeq: next.lastViewedSessionSeq,
                            },
                        }]);
                    }
                } else if (result.result === 'success' && !current.viewer) {
                    const acknowledgedSeq = typeof result.lastViewedSessionSeq === 'number' && Number.isFinite(result.lastViewedSessionSeq)
                        ? Math.max(0, Math.trunc(result.lastViewedSessionSeq))
                        : nextAuthoritativeSeq;
                    this.applyLocalReadCursor(address, acknowledgedSeq);
                } else {
                    this.sessionsSync.invalidate();
                }
            } catch {
                // A failed observation publish is retried by subsequent viewing/sync.
            }
        }

        if (!this.isAppliedTransportServer(serverId)) return;
        const current = storage.getState().sessions[sessionId];
        if (!current || !isSessionPersonallyTrackedForViewer(current)) return;
        const ownerMetadata = readSessionOwnerMetadataView(current);
        if (!ownerMetadata || !readExternalSessionLink(ownerMetadata)) return;
        if (updateMetadataWithViewedExternalSessionProgress(ownerMetadata) === ownerMetadata) return;
        await this.updateSessionMetadataWithRetry(sessionId, (metadata) => (
            readExternalSessionLink(metadata) ? updateMetadataWithViewedExternalSessionProgress(metadata) : metadata
        ));
    }

    private publishExternalSessionObservedProgress(
        sessionId: string,
        items: ReadonlyArray<ExternalSessionTranscriptRawMessageV1>,
    ): void {
        const session = storage.getState().sessions[sessionId] ?? null;
        const ownerMetadata = session ? readSessionOwnerMetadataView(session) : null;
        if (!ownerMetadata || !readExternalSessionLink(ownerMetadata)) return;

        const progress = deriveExternalSessionObservedProgress(items);
        if (!progress) return;

        this.applySessionMetadataLocally(
            sessionId,
            (metadata) => updateMetadataWithObservedExternalSessionProgress(metadata, progress),
        );
    }

    private async applyExternalSessionTranscriptItems(
        sessionId: string,
        items: ReadonlyArray<ExternalSessionTranscriptRawMessageV1>,
        options?: Readonly<{
            nextCursor?: string | null;
            expectedAuthorityKey?: string;
        }>,
    ): Promise<boolean> {
        if (this.externalSessionTailStateBySessionId.get(sessionId)?.recoveryRequired) return false;
        const session = storage.getState().sessions[sessionId] ?? null;
        const externalSessionLink = readExternalSessionLinkFromSession(session);
        if (!externalSessionLink) return false;
        if (
            options?.expectedAuthorityKey !== undefined
            && (
                this.isExternalSessionTranscriptAuthorityFenced(
                    sessionId,
                    options.expectedAuthorityKey,
                )
                || externalSessionTranscriptAuthorityKey(
                    this.resolveTranscriptAuthority(session, externalSessionLink),
                ) !== options.expectedAuthorityKey
            )
        ) {
            return false;
        }

        const normalizedMessages = normalizeExternalSessionTranscriptMessages(items, {
            agentId: externalSessionLink.agentId,
            remoteSessionId: externalSessionLink.remoteSessionId,
        });
        if (normalizedMessages.length > 0) {
            this.applyMessages(sessionId, normalizedMessages, {
                notifyVoice: false,
            });
        }

        if (options && Object.prototype.hasOwnProperty.call(options, 'nextCursor')) {
            this.setExternalSessionTailCursor(sessionId, options.nextCursor ?? null);
        }

        this.recordExternalSessionSourcePage(sessionId, items, externalSessionLink);
        this.publishExternalSessionObservedProgress(sessionId, items);
        return true;
    }

    /**
     * Commit a source read only after its complete staged window has passed
     * currentness/truncation adjudication. A single store application keeps a
     * relink during staged replacement at either the prior accepted transcript
     * or the complete replacement; it cannot expose an intermediate page.
     */
    private applyExternalSessionTranscriptPages(
        sessionId: string,
        pages: ReadonlyArray<Readonly<{
            items: ReadonlyArray<ExternalSessionTranscriptRawMessageV1>;
            nextCursor: string | null;
        }>>,
        expectedAuthorityKey: string,
        options?: Readonly<{ replaceExisting?: boolean }>,
    ): Readonly<{ changedMessageIds: readonly string[]; sourceMessageIds: readonly string[] }> | null {
        if (options?.replaceExisting !== true
            && this.externalSessionTailStateBySessionId.get(sessionId)?.recoveryRequired) return null;
        const session = storage.getState().sessions[sessionId] ?? null;
        const externalSessionLink = readExternalSessionLinkFromSession(session);
        if (!session || !externalSessionLink) return null;
        if (
            this.isExternalSessionTranscriptAuthorityFenced(sessionId, expectedAuthorityKey) ||
            externalSessionTranscriptAuthorityKey(
                this.resolveTranscriptAuthority(session, externalSessionLink),
            ) !== expectedAuthorityKey
        ) {
            return null;
        }

        const items = pages.flatMap((page) => page.items);
        const normalizedMessages = normalizeExternalSessionTranscriptMessages(items, {
            agentId: externalSessionLink.agentId,
            remoteSessionId: externalSessionLink.remoteSessionId,
        });
        let changedMessageIds: readonly string[] = [];
        if (normalizedMessages.length > 0 || options?.replaceExisting === true) {
            changedMessageIds = this.applyMessages(sessionId, normalizedMessages, {
                notifyVoice: false,
                replaceExisting: options?.replaceExisting === true,
            }).changed;
        }
        if (pages.length > 0) {
            this.setExternalSessionTailCursor(
                sessionId,
                pages[pages.length - 1]?.nextCursor ?? null,
            );
        }
        const sourceMessageIds = this.recordExternalSessionSourcePage(sessionId, items, externalSessionLink);
        const materializedMessageIds = this.readExternalSessionPageMaterializedIds(sessionId, normalizedMessages, changedMessageIds);
        this.publishExternalSessionObservedProgress(sessionId, items);
        return { changedMessageIds: materializedMessageIds, sourceMessageIds };
    }

    async publishSessionPermissionModeToMetadata(params: {
        sessionId: string;
        permissionMode: PermissionMode;
        permissionModeUpdatedAt: number;
        serverId?: string | null;
        accountLifetime?: ServerAccountScopeLifetime;
        shouldPublishPermissionIntent?: () => boolean;
    }): Promise<void> {
        await publishPermissionModeToMetadataEngine({
            sessionId: params.sessionId,
            permissionMode: params.permissionMode,
            permissionModeUpdatedAt: params.permissionModeUpdatedAt,
            updateSessionMetadataWithRetry: (sessionId, updater) => this.patchSessionMetadataWithRetry(sessionId, updater, {
                ...(params.serverId ? { serverId: params.serverId } : {}),
                ...(params.accountLifetime ? { accountLifetime: params.accountLifetime } : {}),
                ...(params.shouldPublishPermissionIntent ? { shouldContinue: params.shouldPublishPermissionIntent } : {}),
            }),
        });
    }

    async publishSessionAcpSessionModeOverrideToMetadata(params: {
        sessionId: string;
        modeId: string;
        updatedAt: number;
    }): Promise<void> {
        await publishAcpSessionModeOverrideToMetadataEngine({
            sessionId: params.sessionId,
            modeId: params.modeId,
            updatedAt: params.updatedAt,
            updateSessionMetadataWithRetry: (sessionId, updater) => this.updateSessionMetadataWithRetry(sessionId, updater),
        });
    }

    async fetchPendingMessages(
        sessionId: string,
        expectedOutboxScope?: ServerAccountScope,
        recipient?: PendingMessage['recipient'],
        options?: Readonly<Pick<Parameters<typeof fetchAndApplyPendingMessagesV2>[0], 'invalidateSnapshot' | 'reason'> & {
            accountLifetime?: ServerAccountScopeLifetime;
        }>,
    ): Promise<void> {
        if (
            !options?.accountLifetime && expectedOutboxScope
            && !areServerAccountScopesEqual(this.embedSessionScope ? this.getAppliedTransportAccountScope() : getActiveServerAccountScope(), expectedOutboxScope)
        ) {
            return;
        }
        await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, serverWireMode, encryption, readBinding }) => {
            if (expectedOutboxScope && !areServerAccountScopesEqual(outboxScope, expectedOutboxScope)) return;
            // An Action replay hydrates the retained input without rearming the mounted Session's outbox.
            if (!options?.accountLifetime) {
                for (const localId of await replayPersistedPendingOutboxForSession(sessionId, outboxScope)) {
                    if (shouldSchedulePendingOutboxTransportRetry(serverWireMode)) {
                        this.schedulePendingOutboxOperationRetry({ sessionId, localId, outboxScope });
                    }
                }
            }
            await fetchAndApplyPendingMessagesV2({
                sessionId,
                recipient,
                invalidateSnapshot: options?.invalidateSnapshot,
                reason: options?.reason,
                encryption,
                readBinding,
                request,
                outboxScope,
                isOutboxScopeCurrent: isCurrent,
            });
        }, expectedOutboxScope, undefined, options?.accountLifetime);
        if (!recipient && !options?.accountLifetime) {
            this.requestTranscriptReconciliationForUncommittedLocalOutbound(sessionId, 'pending_snapshot');
        }
    }

    private requestTranscriptReconciliationForUncommittedLocalOutbound(
        sessionId: string,
        source: 'pending_snapshot' | 'socket_pending_changed',
    ): void {
        if (!hasUncommittedLocalOutboundProjection(storage.getState(), sessionId)) return;
        syncReliabilityTelemetry.record('sync.pending.localOutboundTranscriptReconciliationRequested', {
            source,
        });
        this.getOrCreateMessagesSync(sessionId).invalidateCoalesced();
    }

    private rearmPendingOutboxForActiveScope = (): Promise<void> => {
        const outboxScope = getActiveServerAccountScope();
        if (!outboxScope) {
            return Promise.resolve();
        }
        const scopeKey = serverAccountScopeKeySuffix(outboxScope);
        return runWithInFlightDedupe(
            {
                get: () => this.pendingOutboxRearmInFlightByScope.get(scopeKey) ?? null,
                set: (value) => {
                    if (value) {
                        this.pendingOutboxRearmInFlightByScope.set(scopeKey, value);
                    } else {
                        this.pendingOutboxRearmInFlightByScope.delete(scopeKey);
                    }
                },
            },
            async () => {
                const sessionIds = await listPendingOutboxSessionIds(outboxScope);
                await runTasksWithLimit(
                    sessionIds.map((sessionId) => async () => {
                        if (!areServerAccountScopesEqual(getActiveServerAccountScope(), outboxScope)) {
                            return;
                        }
                        try {
                            await this.fetchPendingMessages(sessionId, outboxScope);
                        } catch {
                            // The durable row remains authoritative and the next lifecycle edge retries it.
                        }
                    }),
                    this.syncTuning.resumeConcurrencyLimit,
                );
            },
        );
    };

    /** Refuses a reset that no longer holds; the hold it returns names the time for another person's computer. */
    private async admitPendingResetStart(sessionId: string, reset: PendingResetStartBindingV1, scope: ServerAccountScope,
        wireMode: PendingInputServerWireMode, isCurrent: () => boolean | Promise<boolean>, signal?: AbortSignal): Promise<PendingResetStartBindingV1> {
        if (wireMode !== 'pending_input_v4' && wireMode !== 'pending_input_v5') throw Object.assign(new Error('Reset start requires a current Home'), { code: 'reset_start_unsupported' });
        const [{ captureLazyActionAccountContext }, { getProviderAccountUsageQuota, getProviderAccountUsageHistoryWitness, resolveProviderAccountUsageActionStorage },
            { evaluatePendingResetStartAdmissionV1 }] = await Promise.all([
            import('@/sync/ops/actions/actionAccountContext'), import('@/sync/api/account/apiProviderAccountUsage'),
            import('@happier-dev/protocol/sessions/pending/pendingResetStartReadinessV1'),
        ]);
        const account = await captureLazyActionAccountContext(scope.serverId, signal);
        try {
            if (account.accountId !== scope.accountId || !await isCurrent()) throw new Error('Pending owner server-account scope changed');
            const assertCurrent = () => account.assertCurrent();
            const accountStorage = resolveProviderAccountUsageActionStorage(account, 'identity', signal);
            const storage = await accountStorage;
            const options = { request: account.request, assertCurrent, includePendingWork: false, ...(signal ? { signal } : {}) };
            const read = await getProviderAccountUsageQuota(account.credentials, { source: reset.source }, { ...options, accountStorage });
            const witness = await getProviderAccountUsageHistoryWitness(account.credentials, { recordId: reset.recordId, witness: reset.witness }, {
                ...options, accountMode: storage.mode, material: storage.material ?? undefined,
                ...(storage.mode === 'e2ee' ? { readPredecessorHistory: storage.readPredecessorHistory } : {}),
            });
            account.assertCurrent();
            const admission = evaluatePendingResetStartAdmissionV1({ reset, witness, current: read.current,
                nowMs: Date.now(), authorityCurrent: await isCurrent() });
            if (admission.status !== 'available') throw Object.assign(new Error('Reset start is unavailable'),
                { code: 'reset_start_unavailable', reason: admission.reason });
            const machineId = readMachineControlTargetForSession({ sessionId, ...scope })?.machineId;
            const { isUiAccountActionForeignMachine } = await import('@/sync/ops/actions/accountActionDeps');
            return machineId && isUiAccountActionForeignMachine(scope, machineId) ? { ...reset, resetAtMs: admission.resetAtMs } : reset;
        } finally { account.dispose(); }
    }

    /** Seal the composer draft for the existing approval-gated reset Action; no Pending effects. */
    async preparePendingResetStartInput(sessionId: string, text: string, displayText?: string,
        metaOverrides?: Record<string, unknown>, options?: Readonly<PendingQueueOwnerOptions & {
            accountLifetime?: ServerAccountScopeLifetime;
            localId?: string;
            allowedModels?: readonly ProviderBoundModelRef[] | null;
            allowedPermissionModes?: readonly PermissionMode[] | null;
        }>):
        Promise<Readonly<{ localId: string; initialInput: NonNullable<PendingResetStartSetInputV1['initialInput']> }>> {
        return await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, encryption, serverWireMode, isCurrent }) => {
            if (serverWireMode !== 'pending_input_v4' && serverWireMode !== 'pending_input_v5') throw Object.assign(new Error('Reset start requires a current Home'), { code: 'reset_start_unsupported' });
            const session = readExactServerScopedSession(sessionId, outboxScope.serverId);
            if (!session || !await isCurrent()) throw new Error('Pending Session authority is unavailable');
            const { loadAccountSettings } = await import('@/sync/domains/state/accountSettingsPersistence');
            const settings = areServerAccountScopesEqual(storage.getState().settingsScope, outboxScope)
                ? storage.getState().settings : settingsParse(loadAccountSettings(outboxScope).settings);
            const authored = buildOutgoingUserTextRecord({ text, displayText,
                permissionMode: session.permissionMode ?? 'default', modelMode: session.modelMode,
                agentId: readSessionPresentationAgentId(session), session, metaOverrides,
                allowedModels: options?.allowedModels, allowedPermissionModes: options?.allowedPermissionModes,
                settings,
            });
            const localId = options?.localId ?? randomUUID();
            const rawRecord = withSealedGitIdentity(authored, { session, accountId: outboxScope.accountId, localId, settings });
            const usageTimingV1 = projectUsageSessionMessageTimingV1({
                sessionId,
                message: { id: localId, localId, content: rawRecord },
            });
            const sessionEncryption = session.encryptionMode === 'plain' ? null : await encryption?.getSessionEncryption(sessionId);
            if (session.encryptionMode !== 'plain' && !sessionEncryption) throw createSessionEncryptionUnavailableError(sessionId);
            const content = session.encryptionMode === 'plain' ? { t: 'plain' as const, v: rawRecord }
                : { t: 'encrypted' as const, c: await sessionEncryption!.encryptRawRecord(rawRecord) };
            if (!await isCurrent()) throw new Error('Pending owner server-account scope changed');
            const targetMachineId = readMachineControlTargetForSession({ sessionId, ...outboxScope })?.machineId;
            const initialInput = PendingResetStartSetInputV1Schema.shape.initialInput.parse({ content, usageTimingV1,
                ...(targetMachineId ? { targetMachineId } : {}) });
            if (!initialInput) throw new Error('Pending initial input is unavailable');
            return { localId, initialInput };
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    async enqueuePendingResetStartInput(input: PendingResetStartSetInputV1,
        accountLifetime: ServerAccountScopeLifetime, signal?: AbortSignal): Promise<PendingResetStartSetResultV1> {
        if (!input.initialInput) throw new Error('Reset start initial input is required');
        const requestedAction = { v: 1 as const, kind: 'reset_start' as const, reset: input.reset };
        const result = await this.enqueuePendingMessage(input.sessionId, '', undefined, undefined, {
            localId: input.localId, serverId: input.serverId, accountLifetime, requestedAction, signal,
            initialContent: input.initialInput.content, targetMachineId: input.initialInput.targetMachineId,
        });
        // Durable offline reset custody is retained by the same outbox. It is not
        // an acknowledged server write and must not be reported as applied.
        if (!result.accepted || result.cancelled || typeof result.didWrite !== 'boolean') {
            throw Object.assign(new Error('Reset start has not been admitted by the Home'), { code: 'reset_start_unconfirmed' });
        }
        return { didUpdate: result.didWrite, requestedAction };
    }

    async enqueuePendingMessage(
        sessionId: string,
        text: string,
        displayText?: string,
        metaOverrides?: Record<string, unknown>,
        options?: Readonly<{
            localId?: string | null;
            serverId?: string | null;
            recipient?: ParticipantRecipientV1;
            deliveryMode?: 'external_handoff';
            hostAdmissionOrigin?: SessionMessageHostAdmissionOrigin;
            onLocalPendingProjectionCreated?: (event: Readonly<{ localId: string }>) => void;
            requestedAction?: PendingRequestedActionV1;
            initialContent?: NonNullable<PendingResetStartSetInputV1['initialInput']>['content'];
            targetMachineId?: string;
            signal?: AbortSignal;
            accountLifetime?: ServerAccountScopeLifetime;
            resumeWhenAvailable?: boolean;
            /** The models this sender may run; the message runs on the first allowed one when needed. */
            allowedModels?: readonly ProviderBoundModelRef[] | null;
            allowedPermissionModes?: readonly PermissionMode[] | null;
            inheritSessionExecutionOptions?: boolean;
        }>,
    ): Promise<PendingMessageEnqueueResultV2> {
        return await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, serverWireMode, encryption, wakeProofCredentials }) => {
        if (!await isCurrent()) throw new Error('Pending owner server-account scope changed');
        const requestedAction = options?.requestedAction?.kind === 'reset_start'
            ? { ...options.requestedAction, reset: await this.admitPendingResetStart(sessionId, options.requestedAction.reset, outboxScope, serverWireMode, isCurrent, options.signal) }
            : options?.requestedAction ?? { v: 1 as const, kind: 'enqueue' as const };
        throwIfAborted(options?.signal);
        if (options?.localId != null && readPendingLocalId(options.localId) === null) {
            throw new Error('Pending localId must not be blank');
        }
        const durableLocalId = readPendingLocalId(options?.localId) ?? undefined;
        const targetRecipient = options?.recipient?.kind === 'execution_run' ? options.recipient : undefined;
        if (!targetRecipient) this.markSessionLiveTailIntent(sessionId);
        // The unqualified enqueue serves the exact Home its owner context resolved,
        // not only the mounted active one: hand the pending owner the Session facts
        // for that Home when the local row already carries them, so a non-active
        // owner Home is served instead of failing with `Session … not found`.
        const exactHomeSession = readExactServerScopedSession(sessionId, outboxScope.serverId);
        const result = await enqueuePendingMessageV2({
            sessionId,
            ...(exactHomeSession ? { session: exactHomeSession } : {}),
            recipient: options?.recipient,
            targetMachineId: options?.targetMachineId ?? (targetRecipient ? readMachineControlTargetForSession({ sessionId, ...outboxScope })?.machineId : undefined),
            text,
            displayText,
            localId: durableLocalId,
            deliveryMode: options?.deliveryMode,
            metaOverrides,
            hostAdmissionOrigin: options?.hostAdmissionOrigin,
            allowedModels: options?.allowedModels,
            allowedPermissionModes: options?.allowedPermissionModes,
            inheritSessionExecutionOptions: options?.inheritSessionExecutionOptions,
            encryption,
            wakeProofCredentials,
            fetchArtifactWithBody: (artifactId) => this.fetchArtifactWithBody(artifactId),
            updateArtifact: (artifact) => storage.getState().updateArtifact(artifact),
            request: options?.signal ? (path, init) => request(path, { ...init, signal: options.signal }) : request,
            outboxScope,
            serverWireMode,
            accountLifetime: options?.accountLifetime,
            signal: options?.signal,
            isCurrent: options?.signal ? async () => !options.signal!.aborted && await isCurrent() : isCurrent,
            requestedAction,
            ...(options?.initialContent ? { initialContent: options.initialContent } : {}),
            ...(options?.resumeWhenAvailable !== undefined ? { resumeWhenAvailable: options.resumeWhenAvailable } : {}),
            onLocalPendingProjectionCreated: options?.onLocalPendingProjectionCreated,
        });
        if (
            result.accepted === false
            && typeof result.localId === 'string'
            && result.localId.length > 0
            && shouldSchedulePendingOutboxTransportRetry(serverWireMode)
        ) {
            this.schedulePendingOutboxOperationRetry({ sessionId, localId: result.localId, outboxScope });
        }
        // No post-operation fence: the Home has already committed an accepted
        // enqueue, and a scope that retires while the request is in flight cannot
        // unsend it. `submitSessionUserMessage` owns the typed retirement result
        // for the caller; rethrowing here would report a generic `send_failed`
        // for a message the Home delivered.
        return result;
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    /**
     * The only Account scope that may use Sync's direct socket. Profile scope
     * follows staged Home selection and can move before its transport applies,
     * so a staged scope is never enough to authorize the applied socket.
     */
    private getAppliedTransportAccountScope(): ServerAccountScope | null {
        if (this.embedSessionScope) return createServerAccountScope(this.embedSessionScope.endpointUrl, this.embedSessionScope.accountId);
        const target = this.appliedServerTarget;
        const scope = storage.getState().profileScope;
        if (
            !target
            || !scope
            || scope.accountId !== this.serverID
            || !areServerProfileIdentifiersEquivalent(scope.serverId, target.serverId)
        ) {
            return null;
        }
        return scope;
    }

    private isAppliedTransportAccountScopeCurrent(scope: ServerAccountScope): boolean {
        return areServerAccountScopesEqual(this.getAppliedTransportAccountScope(), scope);
    }

    private resolveAppliedPendingQueueOwner(outboxScope: ServerAccountScope): PendingQueueOwner {
        const embedScope = this.embedSessionScope;
        const binding = embedScope ?? this.appliedServerTarget;
        if (!binding) throw new Error('Pending enqueue requires an applied transport account scope');
        const existing = this.appliedPendingQueueOwner;
        if (existing && existing.binding === binding && existing.credentials === this.credentials
            && existing.encryption === this.encryption
            && areServerAccountScopesEqual(existing.owner.outboxScope, outboxScope)) {
            return existing.owner;
        }
        const credentials = this.credentials;
        const encryption = this.encryption;
        const isCurrent = () => this.credentials === credentials && this.encryption === encryption
            && (embedScope ? this.embedSessionScope === embedScope && embedScope.isCurrent()
                : this.appliedServerTarget === binding && this.embedSessionScope === null)
            && this.isAppliedTransportAccountScopeCurrent(outboxScope);
        // Stable callbacks describe one applied authority. Snapshot freshness stays in pendingQueueV2.
        const owner: PendingQueueOwner = {
            outboxScope, isCurrent, release: async () => undefined,
            encryption: { getSessionEncryption: sessionId =>
                this.readSessionContentReader(encryption, outboxScope.serverId)?.getSessionEncryption(sessionId) ?? null },
            request: async (path, init) => {
                if (!isCurrent()) throw new Error('Pending owner server-account scope changed');
                return await this.requestViaConfiguredSocket(path, init);
            },
            wakeProofCredentials: embedScope ? null : credentials,
        };
        this.appliedPendingQueueOwner = { binding, credentials, encryption, owner };
        return owner;
    }

    private async resolvePendingQueueOwnerContext(
        sessionId: string,
        expectedActiveScope?: ServerAccountScope,
        expectedServerId?: string | null,
        expectedAccountLifetime?: ServerAccountScopeLifetime,
    ): Promise<PendingQueueOwner & Readonly<{ serverWireMode: PendingInputServerWireMode }>> {
        const withServerWireMode = async (
            owner: PendingQueueOwner,
        ): Promise<PendingQueueOwner & Readonly<{ serverWireMode: PendingInputServerWireMode }>> => {
            try {
                return {
                    ...owner,
                    request: createPendingQueueRequest({
                        request: owner.request,
                        writeTimeoutMs: readServerFetchWriteTimeoutMs(),
                    }),
                    serverWireMode: resolvePendingInputServerWireMode(
                        this.embedSessionScope ? this.embedFeaturesSnapshot : await getServerFeaturesSnapshot({ serverId: owner.outboxScope.serverId }),
                    ),
                };
            } catch (error) {
                await owner.release();
                throw error;
            }
        };
        const embedScope = this.embedSessionScope;
        if (embedScope) {
            if (sessionId !== embedScope.scope.sessionId || !embedScope.isCurrent()) throw new StaleServerGenerationError();
            const outboxScope = createServerAccountScope(embedScope.endpointUrl, embedScope.accountId);
            if (!outboxScope) throw new Error('Embed Session scope is unavailable');
            return await withServerWireMode(this.resolveAppliedPendingQueueOwner(outboxScope));
        }
        if (isEmbedWindowContext()) throw new StaleServerGenerationError();
        if (expectedAccountLifetime) {
            if (!expectedAccountLifetime.isCurrent()) {
                throw new Error('Pending owner server-account scope changed');
            }
            const authority = await captureServerRequestAuthorityForServerAccountScope({
                scope: expectedAccountLifetime.scope,
                activeRequest: this.createSessionRequest(sessionId),
            });
            const isCurrent = () => expectedAccountLifetime.isCurrent()
                && areServerAccountScopesEqual(authority.scope, expectedAccountLifetime.scope);
            if (!isCurrent()) {
                await authority.release();
                throw new Error('Pending owner server-account scope changed');
            }
            return await withServerWireMode({
                outboxScope: expectedAccountLifetime.scope,
                request: async (path, init) => {
                    if (!isCurrent()) throw new Error('Pending owner server-account scope changed');
                    return await authority.request(path, init);
                },
                isCurrent,
                encryption: createScopedSessionEncryptionSource(authority.context),
                wakeProofCredentials: authority.context.scope === 'scoped' ? authority.context.credentials : null,
                release: authority.release,
            });
        }
        if (expectedActiveScope) {
            const appliedScope = this.getAppliedTransportAccountScope();
            if (!areServerAccountScopesEqual(appliedScope, expectedActiveScope)) {
                const authority = await captureServerRequestAuthorityForServerAccountScope({
                    scope: expectedActiveScope,
                    activeRequest: this.createSessionRequest(sessionId),
                });
                const isCurrent = () => areServerAccountScopesEqual(
                    getActiveServerAccountScope(),
                    expectedActiveScope,
                ) && areServerAccountScopesEqual(authority.scope, expectedActiveScope);
                if (!isCurrent()) {
                    await authority.release();
                    throw new Error('Pending owner server-account scope changed');
                }
                return await withServerWireMode({
                    outboxScope: expectedActiveScope,
                    ...(authority.context.scope === 'scoped' && authority.context.readTransport ? {
                        readBinding: { key: authority.context.readTransport.key, scope: authority.context.readTransport.scope,
                            currentness: 'active-account' as const },
                    } : {}),
                    request: async (path, init) => {
                        if (!isCurrent()) throw new Error('Pending owner server-account scope changed');
                        return await authority.request(path, init);
                    },
                    isCurrent,
                    encryption: createScopedSessionEncryptionSource(authority.context),
                    wakeProofCredentials: authority.context.scope === 'scoped' ? authority.context.credentials : null,
                    release: authority.release,
                });
            }
            return await withServerWireMode(this.resolveAppliedPendingQueueOwner(expectedActiveScope));
        }
        const activeRequest = this.createSessionRequest(sessionId);
        const explicitServerId = typeof expectedServerId === 'string' && expectedServerId.trim().length > 0
            ? expectedServerId.trim()
            : null;
        const preferredServerId = explicitServerId ?? resolvePreferredServerIdForSessionId(sessionId);
        const appliedOutboxScope = this.getAppliedTransportAccountScope();
        const targetsAppliedTransport = !preferredServerId
            || areServerProfileIdentifiersEquivalent(preferredServerId, this.appliedServerTarget?.serverId);
        if (
            appliedOutboxScope
            && targetsAppliedTransport
        ) {
            return await withServerWireMode(this.resolveAppliedPendingQueueOwner(appliedOutboxScope));
        }
        let context = await resolveServerAccountRequestContext({
            serverId: preferredServerId ?? null,
            ...(targetsAppliedTransport && !appliedOutboxScope ? { preferScoped: true } : {}),
        });
        if (context.scope === 'active' && !this.getAppliedTransportAccountScope()) {
            context = await resolveServerAccountRequestContext({
                serverId: preferredServerId ?? null,
                preferScoped: true,
            });
        }
        if (context.scope === 'active') {
            const outboxScope = this.getAppliedTransportAccountScope();
            if (!outboxScope) {
                throw new Error('Pending enqueue requires an applied transport account scope');
            }
            return await withServerWireMode(this.resolveAppliedPendingQueueOwner(outboxScope));
        }
        const outboxScope = createServerAccountScope(context.targetServerId, context.targetAccountId);
        if (!outboxScope) {
            throw new Error('Pending enqueue requires an authenticated server-account scope');
        }
        return await withServerWireMode({
            outboxScope,
            ...(context.readTransport ? {
                readBinding: { key: context.readTransport.key, scope: context.readTransport.scope,
                    currentness: explicitServerId ? `explicit-server:${explicitServerId}` as const : 'session-route' as const },
            } : {}),
            request: createServerRequestForResolvedServerScope({ context, activeRequest }),
            encryption: createScopedSessionEncryptionSource(context),
            wakeProofCredentials: context.credentials,
            release: context.release ?? (async () => undefined),
            isCurrent: async () => {
                const currentPreferredServerId = explicitServerId ?? resolvePreferredServerIdForSessionId(sessionId);
                if (
                    typeof currentPreferredServerId !== 'string'
                    || !areServerProfileIdentifiersEquivalent(currentPreferredServerId, outboxScope.serverId)
                ) return false;
                const currentContext = await resolveServerAccountRequestContext({
                    serverId: currentPreferredServerId,
                    preferScoped: true,
                });
                try {
                    if (currentContext.scope !== 'scoped') return false;
                    const currentScope = createServerAccountScope(
                        currentContext.targetServerId,
                        currentContext.targetAccountId,
                    );
                    return areServerAccountScopesEqual(currentScope, outboxScope);
                } finally {
                    if (currentContext.scope === 'scoped') await currentContext.release?.();
                }
            },
        });
    }

    private async withPendingQueueOwnerContext<TResult>(
        sessionId: string,
        operation: (
            owner: Awaited<ReturnType<Sync['resolvePendingQueueOwnerContext']>>,
        ) => Promise<TResult>,
        expectedActiveScope?: ServerAccountScope,
        expectedServerId?: string | null,
        expectedAccountLifetime?: ServerAccountScopeLifetime,
    ): Promise<TResult> {
        const owner = await this.resolvePendingQueueOwnerContext(
            sessionId,
            expectedActiveScope,
            expectedServerId,
            expectedAccountLifetime,
        );
        try {
            if (!await owner.isCurrent()) throw new Error('Pending owner server-account scope changed');
            // The owner scope is fenced BEFORE the operation. A scope that retires
            // while the request is in flight cannot unsend it, so re-checking
            // afterwards would only turn a server-accepted mutation into a caller
            // rejection; each operation gates its own local projection instead.
            return await operation(owner);
        } finally {
            await owner.release();
        }
    }

    async retryPendingMessageSend(sessionId: string, localId: string, options?: PendingQueueOwnerOptions): Promise<boolean> {
        return await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, serverWireMode, isCurrent }) => {
            const pending = storage.getState().sessionPending[sessionId]?.messages?.find((message) =>
                isPendingOutboxProjectionForIdentity(message, { sessionId, localId, outboxScope })
            );
            if (!pending) return false;
            const projectedServerId = storage.getState().sessions[sessionId]?.serverId;
            if (
                !options?.serverId
                || (projectedServerId && areServerProfileIdentifiersEquivalent(projectedServerId, outboxScope.serverId))
                || (!projectedServerId && areServerProfileIdentifiersEquivalent(outboxScope.serverId, this.appliedServerTarget?.serverId))
            ) {
                this.markSessionLiveTailIntent(sessionId);
            }
            await setPendingMessageSendState(sessionId, localId, 'unconfirmed', outboxScope);
            try {
                const result = await retryPendingOutboxOperationV2({
                    sessionId,
                    localId,
                    request,
                    outboxScope,
                    serverWireMode,
                });
                if (await isCurrent() && !result.accepted && !result.arrivalUnproven && shouldSchedulePendingOutboxTransportRetry(serverWireMode)) {
                    this.schedulePendingOutboxOperationRetry({ sessionId, localId, outboxScope });
                }
            } catch (error) {
                if (!await isCurrent()) throw error;
                if (isTerminalAuthError(error)) {
                    this.recordTerminalAuthSyncError(error, { serverId: outboxScope.serverId });
                }
                await setPendingMessageSendState(sessionId, localId, 'failed', outboxScope);
            }
            return true;
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    async updatePendingMessage(
        sessionId: string,
        pendingId: string,
        text: string,
        structuredInput?: RawIngressStructuredInputV1 | HappierStructuredInputV1,
        options?: Readonly<{
            replacementLocalId?: string;
            preparedComposerAdmission?: Parameters<typeof updatePendingMessageV2>[0]['preparedComposerAdmission'];
            serverId?: string | null;
            accountLifetime?: ServerAccountScopeLifetime;
            session?: Session;
        }>,
    ): Promise<PendingMessageComposerAdmissionAcceptedFactV1 | undefined> {
        return await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, encryption, wakeProofCredentials }) => await updatePendingMessageV2({
            sessionId,
            pendingId,
            text,
            structuredInput,
            replacementLocalId: options?.replacementLocalId,
            preparedComposerAdmission: options?.preparedComposerAdmission,
            encryption,
            wakeProofCredentials,
            ...(!options?.accountLifetime ? {
                fetchArtifactWithBody: (artifactId: string) => this.fetchArtifactWithBody(artifactId),
                updateArtifact: (artifact: DecryptedArtifact) => storage.getState().updateArtifact(artifact),
            } : {}),
            request,
            outboxScope,
            isCurrent,
            ...(options?.session ? { session: options.session } : {}),
        }), undefined, options?.serverId, options?.accountLifetime);
    }

    async deletePendingMessage(sessionId: string, pendingId: string, options?: PendingQueueOwnerOptions): Promise<void> {
        await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent }) => {
        await deletePendingMessageV2({
            sessionId,
            pendingId,
            request,
            outboxScope,
            isOutboxScopeCurrent: isCurrent,
        });
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    async withdrawPendingMessage(
        sessionId: string,
        pendingId: string,
        options?: PendingQueueOwnerOptions & { accountLifetime?: ServerAccountScopeLifetime; targetExecutionRunId?: string;
            reason?: import('@happier-dev/protocol/sessions/control/pendingWithdrawV1').SessionPendingWithdrawReasonV1 },
    ): Promise<import('@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1').PendingMessageWithdrawOutcomeV1> {
        return await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent }) => (
            deletePendingMessageV2({
                sessionId, pendingId, request, outboxScope, withdraw: true, withdrawReason: options?.reason,
                targetExecutionRunId: options?.targetExecutionRunId,
                isOutboxScopeCurrent: isCurrent,
            })
        ), undefined, options?.serverId, options?.accountLifetime);
    }

    async discardPendingMessage(
        sessionId: string,
        pendingId: string,
        opts?: PendingQueueOwnerOptions & { reason?: 'switch_to_local' | 'manual' }
    ): Promise<void> {
        await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, encryption }) => {
        await discardPendingMessageV2({
            sessionId,
            pendingId,
            reason: opts?.reason ?? 'manual',
            encryption,
            request,
            outboxScope,
            isOutboxScopeCurrent: isCurrent,
        });
        }, undefined, opts?.serverId, opts?.accountLifetime);
    }

    async dismissPendingDelivery(sessionId: string, pendingId: string, options?: PendingQueueOwnerOptions & {
        accountLifetime?: ServerAccountScopeLifetime; targetExecutionRunId?: string;
    }): Promise<void> {
        await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, encryption }) => {
        await dismissPendingDeliveryV2({
            sessionId,
            pendingId,
            encryption,
            targetExecutionRunId: options?.targetExecutionRunId,
            request,
            outboxScope,
            isOutboxScopeCurrent: isCurrent,
        });
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    async blockPendingDelivery(
        sessionId: string,
        pendingId: string,
        reason: PendingDeliveryBlockedReason,
        options?: PendingQueueOwnerOptions,
    ): Promise<void> {
        await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, encryption }) => {
        await blockPendingDeliveryV2({
            sessionId,
            pendingId,
            reason,
            encryption,
            request,
            outboxScope,
            isOutboxScopeCurrent: isCurrent,
        });
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    async restoreDiscardedPendingMessage(sessionId: string, pendingId: string, options?: PendingQueueOwnerOptions & { targetExecutionRunId?: string }): Promise<void> {
        await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, encryption }) => {
        await restoreDiscardedPendingMessageV2({
            sessionId,
            pendingId,
            targetExecutionRunId: options?.targetExecutionRunId,
            encryption,
            request,
            outboxScope,
            isOutboxScopeCurrent: isCurrent,
        });
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    async sendPendingDeliveryAsNew(sessionId: string, pendingId: string, options?: PendingQueueOwnerOptions & {
        accountLifetime?: ServerAccountScopeLifetime; targetExecutionRunId?: string;
    }): Promise<string> {
        return await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, encryption }) => {
        return await sendPendingDeliveryAsNewV2({
            sessionId,
            pendingId,
            encryption,
            targetExecutionRunId: options?.targetExecutionRunId,
            request,
            outboxScope,
            isOutboxScopeCurrent: isCurrent,
        });
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    async markPendingDeliveryHandled(sessionId: string, pendingId: string, options?: PendingQueueOwnerOptions & {
        accountLifetime?: ServerAccountScopeLifetime;
    }): Promise<void> {
        await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, encryption }) => {
        await markPendingDeliveryHandledV2({
            sessionId,
            pendingId,
            encryption,
            request,
            outboxScope,
            isOutboxScopeCurrent: isCurrent,
        });
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    async deleteDiscardedPendingMessage(sessionId: string, pendingId: string, options?: PendingQueueOwnerOptions): Promise<void> {
        await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, encryption }) => {
        await deleteDiscardedPendingMessageV2({
            sessionId,
            pendingId,
            encryption,
            request,
            outboxScope,
            isOutboxScopeCurrent: isCurrent,
        });
        }, undefined, options?.serverId, options?.accountLifetime);
    }

    async reorderPendingMessages(
        sessionId: string,
        orderedLocalIds: string[],
        recipient?: PendingMessage['recipient'],
        options?: PendingQueueOwnerOptions,
    ): Promise<void> {
        await this.withPendingQueueOwnerContext(sessionId, async ({ outboxScope, request, isCurrent, encryption }) => {
        const canonicalOrderedLocalIds = await Promise.all(orderedLocalIds.map((pendingId) =>
            resolvePendingMessageProjectionLocalIdV2(sessionId, pendingId, outboxScope)
        ));
        await reorderPendingMessagesV2({
            sessionId,
            recipient,
            orderedLocalIds: canonicalOrderedLocalIds,
            encryption,
            request,
            outboxScope,
            isOutboxScopeCurrent: isCurrent,
        });
        }, undefined, options?.serverId);
    }

    applySettings = (delta: AccountSettingsWriteDelta, options: {
        expectedSettingsScope: AccountSettingsScope | null;
        source?: SettingsAnalyticsSource;
    }) => {
        applySettingsLocalDelta({
            expectedSettingsScope: options.expectedSettingsScope,
            delta,
            settingsSecretsKey: this.settingsSecretsKey,
            getPendingSettings: () => this.pendingSettings,
            setPendingSettings: (next) => {
                this.pendingSettings = next;
            },
            schedulePendingSettingsFlush: () => this.schedulePendingSettingsFlush(),
            source: options.source,
        });
    }

    /**
     * A person's own change of an ordinary setting: it is on this device before the Home has it, so a reload,
     * a closed page or a lost connection cannot drop it. False when this Account's settings are not held here.
     */
    applyOwnAccountSetting = (scope: AccountSettingsScope,
        change: (settings: Settings, raw: Readonly<Record<string, unknown>>) => AccountSettingsWriteDelta): boolean => {
        const { settings, settingsScope, settingsVersion } = storage.getState();
        const raw = readRetainedAccountSettingsRaw(scope);
        if (!raw || settingsVersion === null || !areAccountSettingsScopesEqual(settingsScope, scope)
            || !areAccountSettingsScopesEqual(this.pendingSettingsScope, scope)) return false;
        this.applySettings(change(settings, { ...raw, ...this.pendingSettings }), { expectedSettingsScope: scope, source: 'ui' });
        if (!this.pendingSettingsDirty) return true;
        this.flushPendingSettingsForCurrentScopeNow();
        this.settingsSync.invalidate();
        return true;
    }

    /** Edits keep their entry order: what waits here goes first, or it would follow and undo a later direct write. */
    sendWaitingAccountSettings = async (scope: AccountSettingsScope): Promise<void> => {
        if (!areAccountSettingsScopesEqual(this.pendingSettingsScope, scope) || Object.keys(this.pendingSettings).length === 0) return;
        this.flushPendingSettingsForCurrentScopeNow();
        await this.syncSettings();
    }

    /** Every reader joins the one queue; the Account lifetime hook releases mounted demand. */
    acquirePeripheralFeed = (feed: PeripheralFeed): (() => void) => {
        const queues = { friends: this.friendsSync, feed: this.feedSync, todos: this.todosSync,
            accountPets: this.accountPetsSync, nativeUpdate: this.nativeUpdateSync };
        return queues[feed].acquire();
    };

    /**
     * Registration only consumes an already-granted OS permission, so a newly granted permission
     * must re-run it immediately instead of waiting for the next bootstrap or resume.
     */
    onPushPermissionGranted = () => {
        schedulePushTokenReconciliation();
    }

    refreshProfile = async () => {
        await this.profileSync.invalidateAndAwait();
    }

    async assumeUsers(
        userIds: string[],
        options?: Readonly<{
            credentials?: AuthCredentials;
            request?: ServerFetch;
            shouldContinue?: () => boolean;
        }>,
    ): Promise<void> {
        const credentials = options?.credentials ?? this.credentials;
        if (!credentials || userIds.length === 0) return;
        const shouldContinue = options?.shouldContinue ?? (() => true);
        if (!shouldContinue()) return;
        const request = options?.request ?? (() => {
            const target = this.getAppliedTransportTarget();
            return target ? this.createAppliedTransportRequest(target) : this.requestViaConfiguredSocket;
        })();
        
        const state = storage.getState();
        // Filter out users we already have in cache (including null for 404s)
        const missingIds = userIds.filter(id => !(id in state.users));
        
        if (missingIds.length === 0) return;

        // One exact People read for every missing person; the batch omits absent
        // people, who are cached as unknown (null). Other failures must reach the
        // Feed retry owner before it publishes a snapshot without these users.
        const profiles = await getUserProfiles(credentials, missingIds, { request, retry: 'none' });
        const byId = new Map(profiles.map(profile => [profile.id, profile]));
        const usersMap: Record<string, UserProfile | null> = {};
        for (const id of missingIds) {
            usersMap[id] = byId.get(id) ?? null;
        }

        if (shouldContinue() && Object.keys(usersMap).length > 0) {
            storage.getState().applyUsers(usersMap);
        }
    }

    //
    // Private
    //

    private getActiveSessionHydrationIds = (): string[] => {
        const viewingSessionId = getCurrentViewingSessionId();
        const surfaceVisibility = getSessionSurfaceVisibilitySnapshot();
        const focusedAddress = getFocusedSessionAddress();
        const routeAnchor = getRouteAnchorSessionAddress();
        const activeServerId = this.getAppliedTransportTarget()?.serverId;
        // Viewing activations retain their legacy ID-only fallback, but must
        // not override an explicitly scoped surface for the same Session.
        const viewingAddress = focusedAddress?.sessionId === viewingSessionId ? focusedAddress
            : routeAnchor?.sessionId === viewingSessionId ? routeAnchor : null;
        const hasScopedViewingSurface = viewingSessionId !== null
            && getVisibleSessionSurfaces().some(address => address.sessionId === viewingSessionId);
        const currentViewingSessionId = (!viewingAddress || areServerProfileIdentifiersEquivalent(viewingAddress.serverId, activeServerId))
            && (!hasScopedViewingSurface || (viewingSessionId !== null && isSessionSurfaceVisible(viewingSessionId, activeServerId)))
            ? viewingSessionId : null;
        const focusedSessionId = !focusedAddress || areServerProfileIdentifiersEquivalent(focusedAddress.serverId, activeServerId)
            ? surfaceVisibility.focusedSessionId : null;
        const routeSessionId = !routeAnchor || areServerProfileIdentifiersEquivalent(routeAnchor.serverId, activeServerId)
            ? surfaceVisibility.routeAnchorSessionId : null;
        return Array.from(new Set([
            currentViewingSessionId,
            focusedSessionId,
            routeSessionId,
            ...surfaceVisibility.visibleSessionIds.filter(sessionId => isSessionSurfaceVisible(sessionId, activeServerId)),
            ...getVisibleSessionListSurfaces('session')
                .filter(address => areServerProfileIdentifiersEquivalent(address.serverId, activeServerId))
                .map(address => address.sessionId),
            ...Object.keys(storage.getState().sessions)
                .filter(sessionId => resolveSessionLiveConsumption(sessionId, activeServerId).isFullContentConsumer),
        ].filter((sessionId): sessionId is string => typeof sessionId === 'string' && sessionId.length > 0)));
    }

    private getPrioritizedSessionHydrationIds = (): string[] => {
        // Persisted transcript scroll positions are restoration state, not
        // evidence that their Sessions are consumed by this window now.
        return this.getActiveSessionHydrationIds();
    }

    private isSessionHydrationDemanded = (sessionId: string, serverId?: string | null): boolean => {
        const route = getRouteAnchorSessionAddress();
        return isSessionListRowVisible(sessionId, serverId, 'session')
            || resolveSessionLiveConsumption(sessionId, serverId).isFullContentConsumer
            || (route?.sessionId === sessionId && areServerProfileIdentifiersEquivalent(route.serverId, serverId));
    };

    public readSessionListLatestMessages = async (
        entered: ReturnType<typeof replaceSessionListLatestMessageViewport>,
        rowHydration: Promise<void> | null,
    ): Promise<void> => {
        // The existing visible-row demand owns the Session key. Never hydrate it again for a preview.
        await rowHydration?.catch(() => {});
        const byHome = new Map<string, Array<(typeof entered)[number]>>();
        for (const demand of entered) {
            if (!isSessionListLatestMessageDemandCurrent(demand)) continue;
            const group = byHome.get(demand.address.serverId) ?? [];
            group.push(demand);
            byHome.set(demand.address.serverId, group);
        }
        await Promise.all([...byHome].map(async ([serverId, demands]) => {
            const authority = await captureServerRequestAuthorityForServerAccountScope({
                serverId, activeRequest: this.requestViaConfiguredSocket,
            });
            const scope = captureEncryptionGenerationCurrentness(authority.context.encryption, authority.scope);
            try {
                const visible = demands.filter(isSessionListLatestMessageDemandCurrent);
                if (!scope.isCurrent() || visible.length === 0) return;
                const results = await readSessionBatchForAuthority({
                    authority, sessionIds: visible.map(({ address }) => address.sessionId),
                    includeSnapshot: false, includeMessages: true, latestMessageOnly: true, retry: 'none',
                    assertCurrent: () => {
                        if (!scope.isCurrent()) throw new Error('Session preview Home changed');
                    },
                });
                await Promise.all(visible.map(demand => {
                    const part = results.get(demand.address.sessionId)?.messages;
                    const message = part?.status === 200 ? part.body.messages[0] : undefined;
                    return message && applySessionListLatestMessage(demand, message, authority.context.encryption, scope.isCurrent);
                }));
            } finally { await authority.release(); }
        }));
    };

    /** A virtualized list batches its newly visible rows; exact reads share route acquisition. */
    public hydrateSessionListRows = async (
        addresses: readonly SessionAddress[],
        options?: Readonly<{ resultTurnId?: string; contentDemand?: 'session' | 'list-display' }>,
    ): Promise<void> => {
        if (!await this.awaitBootstrapForegroundAcquisition()) return;
        const unique = new Map(addresses.map(address => [sessionAddressKey(address), address]));
        if (options?.contentDemand === 'list-display' && !options.resultTurnId) {
            const byServer = new Map<string, SessionAddress[]>();
            for (const address of unique.values()) {
                if (!isSessionListRowVisible(address.sessionId, address.serverId)) continue;
                const group = byServer.get(address.serverId) ?? [];
                group.push(address);
                byServer.set(address.serverId, group);
            }
            await Promise.all([...byServer].map(async ([serverId, demanded]) => {
                const authority = await captureServerRequestAuthorityForServerAccountScope({
                    serverId, activeRequest: this.requestViaConfiguredSocket,
                });
                // Capturing Account authority owns credential acquisition for this Home.
                const credentials = authority.context.credentials!;
                const currentness = createOperationAccountCurrentnessSource({ credentials, request: authority.request, serverId });
                try {
                    // Register the whole logical demand before awaiting. The existing parts
                    // reader owns bounded physical batches and chunk-level row publication.
                    const outcomes = await Promise.allSettled(demanded.map(({ sessionId }) => refreshSessionListProjection({
                        serverId, sessionId, accountId: authority.scope.accountId, contentDemand: 'list-display',
                        read: { authority, activeCredentials: credentials, activeEncryption: authority.context.encryption,
                            activeRequest: authority.request, sessionDataKeys: this.sessionDataKeys,
                            sessionDataKeyEnvelopes: this.sessionDataKeyEnvelopes, applySessions: this.applySessions },
                        pendingReads: this.sessionByIdHydrationInFlight, currentnessSource: currentness,
                        isScopeCurrent: () => isSessionListRowVisible(sessionId, serverId),
                        retireSession: () => this.retireLocalSession(sessionId, serverId, { accountScope: authority.scope }),
                        deferHydration: () => this.markSessionStateHydrationDeferred(sessionId),
                    })));
                    for (const outcome of outcomes) if (outcome.status === 'rejected') throw outcome.reason;
                } finally { currentness.dispose(); await authority.release(); }
            }));
            return;
        }
        const scheduleSessionOpening = createTaskLimiter(this.syncTuning.sessionListHydrationConcurrencyLimit);
        const scheduleResultPreview = createTaskLimiter(this.syncTuning.sessionListHydrationConcurrencyLimit);
        // Enqueue the viewport together so the parts reader can group compatible Sessions.
        // Bound opening and previews after physical delivery, outside the publication barrier.
        await Promise.all([...unique.values()].map(async address => {
            if (!isSessionListRowVisible(address.sessionId, address.serverId)) return;
            const result = await this.ensureSessionVisibleForMessageRoute(address.sessionId, {
                serverId: address.serverId,
                hydrateMessages: false,
                scheduleSessionOpening,
                ...(options?.resultTurnId ? { includeTurnsProjection: true } : {}),
            });
            if (!options?.resultTurnId || result.kind !== 'available') return;
            await scheduleResultPreview(async () => {
                const session = storage.getState().sessions[address.sessionId];
                const turn = session?.sessionTurns?.turns.find(turn => turn.turnId === options.resultTurnId) ?? null;
                await this.withSessionTranscriptRead(address.sessionId, read => fetchAndApplySessionResultPreview({
                    sessionId: address.sessionId, turn,
                    messages: Object.values(storage.getState().sessionMessages[address.sessionId]?.messagesById ?? {}),
                    getSessionEncryption: id => read.encryption?.getSessionEncryption(id) ?? null,
                    isSessionKnown: read.isSessionKnown,
                    request: read.request,
                    sessionReceivedMessages: this.sessionReceivedMessages,
                    applyMessages: (sid, messages) => this.applyMessages(sid, messages, { notifyVoice: false }),
                    ...read.pageOptions,
                    sessionEncryptionMode: session?.encryptionMode === 'plain' ? 'plain' : 'e2ee',
                    log,
                }));
            });
        }));
    };

    private fetchSessions = async (options?: FetchSessionsOptions) => {
        if (!await this.awaitBootstrapForegroundAcquisition()) return;
        const credentials = this.credentials;
        if (!credentials) return;
        const appliedTransportTarget = this.getAppliedTransportTarget();
        if (!appliedTransportTarget) return;
        const serverScopeGeneration = this.serverScopeGeneration;
        const snapshotGeneration = this.sessionListSnapshotGeneration;
        const shareInFlight = canShareFetchSessionsInFlight(options);
        const existing = this.fetchSessionsInFlight;
        if (shareInFlight && existing?.isCurrent()) return existing.promise;

        const startingFrontier = this.ordinarySessionListFrontier;
        const headRead = options?.mode === 'append' ? null : {};
        if (headRead) this.latestOrdinarySessionListHeadRead = headRead;
        const isScopeCurrent = () => (
            this.serverScopeGeneration === serverScopeGeneration
            && this.sessionListSnapshotGeneration === snapshotGeneration
            && this.isAppliedTransportTargetCurrent(appliedTransportTarget)
        );
        const isAcquisitionCurrent = () => isScopeCurrent() && (headRead
            ? this.latestOrdinarySessionListHeadRead === headRead
            : this.ordinarySessionListFrontier === startingFrontier);
        // After a page commits, later acquisitions leave its deferred rows eligible to finish.
        let frontierCommitted = false;
        const shouldContinue = () => frontierCommitted ? isScopeCurrent() : isAcquisitionCurrent();
        const activeServerId = appliedTransportTarget.serverId;
        this.publishActiveSessionListObservation(
            !activeServerId || storage.getState().concurrentSessionListCacheByServerId[activeServerId]?.listObservation?.lastSuccessAt == null
                ? 'loading'
                : 'refreshing',
            undefined,
            activeServerId,
        );
        this.sessionListSnapshotReadsInFlight += 1;
        const runFetch = this.fetchSessionsOnce(
            options,
            appliedTransportTarget,
            credentials,
            shouldContinue,
            () => { frontierCommitted = true; },
        ).finally(() => {
            // A retired read can finish after its replacement has started.
            if (this.sessionListSnapshotGeneration === snapshotGeneration) this.sessionListSnapshotReadsInFlight -= 1;
        }).catch((error): undefined => {
            // The replacement owns this Home's observation. A retired read's
            // late failure must not replace its ready state or trigger recovery.
            if (!shouldContinue()) return;
            const failure = classifySessionListFailure(error);
            this.publishActiveSessionListObservation(failure.reason === 'network' && (this.socketStatus === 'disconnected' || this.socketStatus === 'error')
                ? 'offline'
                : 'error', undefined, activeServerId, failure);
            throw error;
        });
        if (shareInFlight) {
            const sharedFetch = runFetch.finally(() => {
                if (this.fetchSessionsInFlight?.promise === sharedFetch) {
                    this.fetchSessionsInFlight = null;
                }
            });
            this.fetchSessionsInFlight = {
                isCurrent: isAcquisitionCurrent,
                promise: sharedFetch,
            };
            return sharedFetch;
        }
        return runFetch;
    }

    private async fetchSessionListForCatchUp(
        requiredHydrationSessionIds: readonly string[],
        prioritizeSessionIds: readonly string[],
    ): Promise<void> {
        const snapshot = await this.fetchSessions({
            awaitSessionListHydration: true,
            requiredHydrationSessionIds,
            prioritizeSessionIds,
        });
        if (!snapshot) throw new SupersededOperationError();
    }

    private publishActiveSessionListObservation = (
        phase: SessionListHomeObservationPhase,
        lastSuccessAt?: number,
        expectedServerId?: string,
        failure?: SessionListFailure,
    ): void => {
        const serverId = this.getAppliedTransportTarget()?.serverId ?? '';
        if (!serverId || (expectedServerId && serverId !== expectedServerId)) return;
        storage.setState((state) => {
            const previous = state.concurrentSessionListCacheByServerId[serverId];
            const nextLastSuccessAt = typeof lastSuccessAt === 'number'
                ? lastSuccessAt
                : previous?.listObservation?.lastSuccessAt ?? null;
            const listObservation = { phase, lastSuccessAt: nextLastSuccessAt,
                ...(phase === 'error' && failure ? { failure } : {}) };
            if (areSessionListHomeObservationsEqual(previous?.listObservation, listObservation)) return state;
            return {
                ...state,
                concurrentSessionListCacheByServerId: {
                    ...state.concurrentSessionListCacheByServerId,
                    [serverId]: {
                        serverName: resolveHomeDisplayLabel(getServerProfileById(serverId), serverId),
                        listObservation,
                    },
                },
            };
        });
    };

    /**
     * The cache input of a list fetch: the Home's current rows, over the persisted warm entries.
     * A cold-restored row has no admission yet; only its persisted entry holds the display proof that
     * lets the first live page re-admit it instead of dropping it from the list until it decrypts.
     */
    private readSessionListCacheEntriesForFetch(serverId: string | null) {
        if (!serverId) return buildSessionListCacheEntriesFromRenderables({});
        const state = storage.getState();
        const persisted = peekSessionListWarmCacheEntries(serverId, resolveWarmCacheAccountScope(state.profile?.id)) ?? undefined;
        return buildSessionListCacheEntriesFromRenderables(state.sessionListRowsByServerId[serverId] ?? {}, persisted);
    }

    private fetchSessionsOnce = async (
        options: FetchSessionsOptions | undefined,
        appliedTransportTarget: SyncServerTarget,
        credentials: AuthCredentials,
        shouldContinue: () => boolean,
        onFrontierCommitted: () => void,
    ) => {
        const initialState = storage.getState();
        const activeServerId = appliedTransportTarget.serverId || null;
        const cachedSessionListEntries = this.readSessionListCacheEntriesForFetch(activeServerId);
        const activeHydrationSessionIds = this.getActiveSessionHydrationIds();
        const activeHydrationSessionIdSet = new Set(activeHydrationSessionIds);
        const explicitPrioritizedHydrationIds = options?.prioritizeSessionIds ?? [];
        const prioritizedHydrationIds = Array.from(new Set([
            ...explicitPrioritizedHydrationIds,
            ...this.getPrioritizedSessionHydrationIds(),
        ])).filter((sessionId) => (
            !activeHydrationSessionIdSet.has(sessionId)
            || explicitPrioritizedHydrationIds.includes(sessionId)
        ));
        const isAppend = options?.mode === 'append';
        const previousFrontier = this.readOrdinarySessionListFrontier();
        const sessionRequest = this.createAppliedTransportRequest(appliedTransportTarget);
        const continuation = isAppend
            ? resolveOrdinarySessionListContinuation(previousFrontier)
            : null;
        const organizationRecovery = this.sessionOrganizationRecovery;
        const recoverOrganization = organizationRecovery !== null && this.isAppliedTransportTargetCurrent(organizationRecovery.target);
        // The Account change feed refreshes organization independently of Session rows.
        // Ordinary list refreshes only need the initial census or explicit recovery.
        const needsOrganization = activeServerId
            && (initialState.sessionOrganizationFolderAssignmentsCompleteByServerId[activeServerId] !== true
                || recoverOrganization || options?.refreshOrganization);
        const organizationSnapshotRefresh = !isAppend && activeServerId && needsOrganization
            ? fetchAndApplySessionOrganizationSnapshot({
                credentials,
                serverId: activeServerId,
                serverUrl: appliedTransportTarget.serverUrl,
                requestAtEndpoint: sessionRequest,
                request: createSessionListOrganizationSnapshotRequest(),
                shouldContinue,
                onSnapshotReceived: () => {
                    if (recoverOrganization && this.sessionOrganizationRecovery === organizationRecovery) {
                        this.sessionOrganizationRecovery = null;
                    }
                },
            })
            : null;
        // Organization recovers on the next refresh. Its additive snapshot must
        // not reject a successfully materialized ordinary Session page, but a
        // current failure stays observable on the default-on crash-report signal.
        const organizationSnapshotOutcome = organizationSnapshotRefresh?.catch((error: unknown) => {
            if (!shouldContinue()) return;
            captureExceptionIfEnabled(error, {
                tags: { operation: 'session_organization_snapshot_refresh' },
                extra: { serverId: activeServerId },
            });
        });
        // Fetch the ordinary Session page alongside organization; newly discovered pins
        // are awaited and hydrated below before advancing the frontier or publishing ready.
        const organizationPinnedSessionIds = isAppend
            ? []
            : resolvePinnedSessionIdsForServer(storage.getState(), activeServerId);
        const requiredHydrationSessionIds = new Set(options?.requiredHydrationSessionIds);
        // Sessions this credential's Team sign-in policy refuses: settled per Session,
        // never an Account sign-out or a failed catch-up.
        const teamAuthenticationRefusedSessionIds = new Set<string>();
        const applyRequiredHydrationSessions: typeof this.applySessions = (sessions) => {
            if (!shouldContinue()) return;
            this.applySessions(sessions.filter((session) => {
                const currentRenderable = activeServerId
                    ? storage.getState().sessionListRowsByServerId[activeServerId]?.[session.id]
                    : null;
                return !currentRenderable
                    // This callback precedes publication: keep the incoming response's
                    // own witness, never the newer incumbent's observation.
                    || isHydratedSessionCurrentForListState(session, () => currentRenderable, session.updatedAt);
            }));
        };
        const hydrateRequiredSessions = async (
            sessionIds: readonly string[],
            accountCurrentness: Awaited<ReturnType<typeof fetchAccountEncryptionCurrentness>> | undefined,
            prefetched?: FetchSessionsResult['prefetchedFullSessionReads'],
        ): Promise<void> => {
            if (!sessionIds.length || !activeServerId || !shouldContinue()) return;
            const stagedSessionDataKeys = new Map(this.sessionDataKeys);
            const stagedSessionDataKeyEnvelopes = new Map(this.sessionDataKeyEnvelopes);
            const currentness = createOperationAccountCurrentnessSource({ credentials, request: sessionRequest,
                serverId: activeServerId, initial: accountCurrentness });
            try {
                await runWithServerRequestAuthorityForServerAccountScope({ serverId: activeServerId,
                    activeRequest: (path, init) => sessionRequest(path, init ?? {}) }, async authority => {
                    const results = await readSessionSnapshotsForAuthority({ authority, sessionIds, prefetched,
                        includeTurns: false, accountCurrentnessSource: currentness, isCurrent: shouldContinue,
                        processingConcurrencyLimit: this.syncTuning.sessionListHydrationConcurrencyLimit,
                        sessionDataKeys: stagedSessionDataKeys, sessionDataKeyEnvelopes: stagedSessionDataKeyEnvelopes,
                        isHistoricalSessionDemandCurrent: id =>
                            resolveSessionLiveConsumption(id, activeServerId).isFullContentConsumer,
                        getExistingSession: id => storage.getState().sessions[id] ?? null }).catch((error: unknown) => {
                            // The exact reader settles supersession with this typed signal.
                            // It is not a failed hydration of the replacement snapshot.
                            if (error instanceof SessionSnapshotReadError && error.errorCode === 'stale_response'
                                && !shouldContinue()) return new Map<string, never>();
                            if (sessionIds.some(id => requiredHydrationSessionIds.has(id))) throw error;
                            return new Map(sessionIds.map(id => [id, { ok: false as const, error }] as const));
                        });
                    if (!shouldContinue()) return;
                    const hydratedSessions: Parameters<typeof applyRequiredHydrationSessions>[0] = [];
                    try {
                        for (const sessionId of sessionIds) {
                            if (!shouldContinue()) return;
                            const result = results.get(sessionId);
                            if (result?.ok) {
                                hydratedSessions.push(result.snapshot.session);
                            } else if (result && result.error instanceof SessionSnapshotReadError && result.error.errorCode === 'not_found') {
                                stagedSessionDataKeys.delete(sessionId);
                                stagedSessionDataKeyEnvelopes.delete(sessionId);
                                // The row's retirement fence also protects concurrent list reads.
                                // This census already knows the absence and can finish applying siblings.
                                this.retireLocalSession(sessionId, activeServerId, { observedBySessionList: true });
                            } else {
                                const teamAuthenticationRefused = result !== undefined && !result.ok
                                    && result.error instanceof SessionSnapshotReadError
                                    && isSessionTeamAuthenticationRefusalCode(result.error.errorCode);
                                if (teamAuthenticationRefused) teamAuthenticationRefusedSessionIds.add(sessionId);
                                else if (requiredHydrationSessionIds.has(sessionId)) {
                                    throw result && !result.ok ? result.error : new Error('Required Session result missing');
                                }
                                // An additive pin, or a Session this credential's Team
                                // authentication refuses, keeps its retained row and can
                                // recover on the next read, Team sign-in or explicit open.
                                const patch = buildFailedHydrationUnavailableRenderablePatch(
                                    { id: sessionId, documents: 'omitted' },
                                    storage.getState().sessionListRowsByServerId[activeServerId]?.[sessionId],
                                );
                                if (patch) storage.getState().applyServerScopedSessionListRowPatches(activeServerId, [patch]);
                                continue;
                            }
                            const stagedKey = stagedSessionDataKeys.get(sessionId);
                            if (stagedKey) this.sessionDataKeys.set(sessionId, stagedKey);
                            else this.sessionDataKeys.delete(sessionId);
                            const stagedEnvelope = stagedSessionDataKeyEnvelopes.get(sessionId);
                            if (typeof stagedEnvelope === 'string') this.sessionDataKeyEnvelopes.set(sessionId, stagedEnvelope);
                            else this.sessionDataKeyEnvelopes.delete(sessionId);
                        }
                    } finally {
                        // Preserve admitted siblings when a required repair rejects.
                        if (hydratedSessions.length > 0) applyRequiredHydrationSessions(hydratedSessions);
                    }
                });
            } finally {
                currentness.dispose();
            }
        };
        let observedSnapshot: SessionSnapshotObservation | undefined;
        const snapshotAccountId = this.serverID;
        const isColdSnapshot = !isAppend && !this.hasFetchedSessionsSnapshotForActiveServer;
        const coldPageOne = activeServerId && isColdSnapshot
            ? this.readColdOrdinarySessionListPage(appliedTransportTarget, credentials, sessionRequest)
            : undefined;
        const result = await fetchAndApplySessions({
            clientEncryptionRequirement: resolveUiClientEncryptionRequirement({
                syncedSettings: storage.getState().settings,
                localSettings: storage.getState().settings,
            }),
            serverId: activeServerId,
            sessionListCursor: continuation?.kind === 'ordinary' ? continuation.cursor : null,
            sessionListAttentionCursor: continuation?.kind === 'attention' ? continuation.cursor : null,
            sessionListMaxPages: 1,
            ...(coldPageOne ? { firstPage: coldPageOne.firstPage } : {}),
            includeActiveSessionRows: !isAppend,
            includeSessionListAttentionRows: !isAppend || continuation?.kind === 'attention',
            credentials,
            encryption: this.readSessionContentReader(this.encryption, activeServerId),
            sessionDataKeys: this.sessionDataKeys,
            sessionDataKeyEnvelopes: this.sessionDataKeyEnvelopes,
            request: sessionRequest,
            // Session-parts reads borrow the canonical single-flight: concurrent list pages
            // demanding the same row share one physical read instead of each going fresh.
            readTransport: this.createAppliedReadTransport(appliedTransportTarget),
            getExistingSession: (sessionId) => storage.getState().sessions[sessionId] ?? null,
            getCurrentSessionListRenderable: (sessionId) => (
                activeServerId
                    ? storage.getState().sessionListRowsByServerId[activeServerId]?.[sessionId] ?? null
                    : null
            ),
            cachedSessionListEntries,
            shouldContinue,
            applySessionListRenderables: (sessions) => {
                if (!shouldContinue()) return;
                if (activeServerId) {
                    storage.getState().applyServerScopedSessionListRows(activeServerId, sessions, {
                        source: 'ordinary',
                        mode: isAppend ? 'append' : 'replace',
                    });
                }
            },
            applySessionListRenderablePatches: (patches) => {
                if (!shouldContinue()) return;
                if (activeServerId) {
                    storage.getState().applyServerScopedSessionListRowPatches(activeServerId, patches);
                }
            },
            onSnapshotObserved: (sessionIds, observation) => {
                if (!shouldContinue()) return;
                this.activeServerSessionIds = reconcileSessionSnapshotMembership({
                    previous: this.activeServerSessionIds,
                    sessionIds,
                });
                observedSnapshot = observation;
            },
            onSnapshotFetched: () => {
                if (!shouldContinue()) return;
                this.hasFetchedSessionsSnapshotForActiveServer = true;
            },
            prioritizeSessionIds: prioritizedHydrationIds,
            activeSessionIds: activeHydrationSessionIds,
            requiredHydrationSessionIds: [...new Set([...requiredHydrationSessionIds, ...organizationPinnedSessionIds])],
            hydrateRequiredSessions,
            awaitSessionListHydration: options?.awaitSessionListHydration,
            publishHydrationWhenComplete: isColdSnapshot,
            sessionListHydrationConcurrencyLimit: this.syncTuning.sessionListHydrationConcurrencyLimit,
            sessionListBackgroundHydrationConcurrencyLimit: this.syncTuning.sessionListBackgroundHydrationConcurrencyLimit,
            sessionListBackgroundHydrationYieldDelayMs: this.syncTuning.sessionListBackgroundHydrationYieldDelayMs,
            sessionListBackgroundHydrationYieldEveryRows: this.syncTuning.sessionListBackgroundHydrationYieldEveryRows,
            sessionListBackgroundHydrationGate: isAppend ? this.waitForSessionListScrollIdle : undefined,
            sessionListBackgroundHydrationApplyBatchSize: this.syncTuning.sessionListBackgroundHydrationApplyBatchSize,
            sessionListBackgroundHydrationApplyFlushDelayMs: this.syncTuning.sessionListBackgroundHydrationApplyFlushDelayMs,
            applySessions: (sessions, source) => {
                if (!shouldContinue()) return;
                for (const session of sessions) {
                    const address = normalizeSessionAddress(activeServerId, session.id);
                    if (address && observedSnapshot?.observationCursor !== undefined) {
                        sessionRuntimeObservations.recordServerObservation(address, observedSnapshot.observationCursor, session, snapshotAccountId);
                    }
                }
                this.applySessions(sessions, source);
            },
            log,
        });
        await organizationSnapshotOutcome;
        // A canceled acquisition applied no rows, so it must not advance this
        // Home's frontier either — otherwise the cursor moves past a page that
        // was never stored and no later refresh recovers it. Same guard the
        // concurrent-cache owner already applies before publishing a page.
        if (!result.current || !shouldContinue()) return;
        // The overlapping organization refresh may discover pins that were
        // absent from the warm snapshot used to prioritize the list read.
        const settledRequiredHydrationSessionIds = Array.from(new Set([
            ...requiredHydrationSessionIds,
            ...organizationPinnedSessionIds,
            ...(isAppend ? [] : resolvePinnedSessionIdsForServer(storage.getState(), activeServerId)),
        ]));
        const hasCurrentRequiredSession = (sessionId: string): boolean => {
            const session = storage.getState().sessions[sessionId];
            return Boolean(session
                && areServerProfileIdentifiersEquivalent(session.serverId, activeServerId)
                && hasAuthoritativeSessionRouteData(session)
                && isHydratedSessionCurrentForListState(session,
                    id => activeServerId ? storage.getState().sessionListRowsByServerId[activeServerId]?.[id] : null,
                    readSessionFullPublicationUpdatedAt(session)));
        };
        const missingRequiredHydrationSessionIds = settledRequiredHydrationSessionIds.filter(
            sessionId => result.isSessionCurrent?.(sessionId) !== false
                && !hasCurrentRequiredSession(sessionId),
        );
        const failedFullSessionReads = result.prefetchedFullSessionReads
            ? new Map([...result.prefetchedFullSessionReads].filter(([, read]) => read.detail?.status !== 200))
            : undefined;
        await hydrateRequiredSessions(missingRequiredHydrationSessionIds, result.accountCurrentness, failedFullSessionReads);
        if (!shouldContinue()) return;
        for (const sessionId of missingRequiredHydrationSessionIds) {
            if (requiredHydrationSessionIds.has(sessionId) && !teamAuthenticationRefusedSessionIds.has(sessionId)
                && result.isSessionCurrent?.(sessionId) !== false && !hasCurrentRequiredSession(sessionId)) {
                throw new Error(`Required session hydration failed for ${sessionId}`);
            }
        }
        const frontier = advanceOrdinarySessionListFrontier({
            previous: isAppend ? previousFrontier : EMPTY_ORDINARY_SESSION_LIST_FRONTIER,
            continuation,
            result,
        });
        this.ordinarySessionListFrontier = frontier;
        onFrontierCommitted();
        if (!isAppend && isOrdinarySessionListFrontierExhausted(frontier)) {
            this.publishActiveSessionListObservation('ready', Date.now(), activeServerId ?? undefined);
        }
        // A foreground list or catch-up can finish while the launch curtain
        // is still up. The migration has its own Account-scoped lifetime.
        if (!isAppend) {
            const upgrades = this.refreshSessionMetadataUpgrades(options?.discoverMetadataUpgrades, result.prefetchedFullSessionReads);
            if (options?.discoverMetadataUpgrades && isLaunchUsable()) await upgrades;
            else fireAndForget(upgrades, { tag: 'Sync.list.metadataUpgradeDiscovery' });
        } else if (!this.embedSessionScope) {
            await ensureSessionDisplayProjectionsForRead({ serverId: activeServerId, credentials,
                request: sessionRequest, prefetched: result.prefetchedFullSessionReads,
                processingConcurrencyLimit: this.syncTuning.resumeConcurrencyLimit, isCurrent: shouldContinue });
        }
        const { prefetchedFullSessionReads: _consumedFullReads, ...publishedResult } = result;
        return publishedResult;
    }

    private refreshSessionMetadataUpgrades = async (force = false,
        prefetched?: FetchSessionsResult['prefetchedFullSessionReads']): Promise<void> => {
        const target = this.getAppliedTransportTarget();
        const credentials = this.credentials;
        const lifetime = !this.embedSessionScope ? captureActiveServerAccountScopeLifetime() : null;
        if (!target || !credentials || !lifetime) return;
        const isCurrent = () => lifetime.isCurrent() && this.isAppliedTransportTargetCurrent(target)
            && this.credentials?.token === credentials.token;
        const request = this.createAppliedTransportRequest(target);
        let consumedOwnPrefetched = false;
        const maintain = (sessionIds: readonly string[]) => ensureSessionDisplayProjectionsForRead({
            serverId: target.serverId, credentials, request, prefetched, sessionIds, isCurrent,
            processingConcurrencyLimit: this.syncTuning.resumeConcurrencyLimit });
        const repairProfile = this.bootstrapEnvelopeRepairProfile;
        if (!force && repairProfile?.isCurrent()) await repairProfile.ready;
        await this.metadataUpgradeDiscovery.refresh({
            request, token: credentials.token, isCurrent, log,
            migrate: async sessionIds => {
                consumedOwnPrefetched = true;
                const outcome = await maintain(sessionIds);
                if (outcome.status !== 'satisfied') throw outcome.cause ?? new Error('Session metadata upgrade deferred');
            },
        }, force);
        // A joined or already-satisfied census did not consume this caller's
        // captured parts. Do not infer tuple coverage from another caller's IDs.
        if (!consumedOwnPrefetched && prefetched?.size && (await maintain([])).status !== 'satisfied') {
            this.metadataUpgradeDiscovery.requestRefresh();
        }
    };

    /** The ordinary acquisition a cold page-one read answers; a retired or replaced snapshot is another. */
    private readSessionListPageOneScope(target: SyncServerTarget): string {
        return JSON.stringify([this.serverScopeGeneration, this.sessionListSnapshotGeneration, target.serverId, target.generation]);
    }

    /** The fence a shared query read must not cross, as for concurrent query page reads. */
    private readSessionListQueryFreshness(serverId: string): string {
        return JSON.stringify([readHomeAccountReadRevision(serverId), readSessionListQueryReadEpoch(serverId)]);
    }

    private startSessionListPageOneRead(input: Readonly<{
        target: SyncServerTarget;
        credentials: AuthCredentials;
        request: (path: string, init: RequestInit) => Promise<Response>;
        source: Extract<SessionListQueryPageRequest['source'], { kind: 'query' }>;
        limit: number;
        takenBy?: 'ordinary' | 'query';
        includeActive: boolean;
    }>) {
        // The ordinary first page is the cold Sync snapshot's `GET /v2/sessions` page one.
        const read = fetchSessionListPageCompat({ request: input.request, token: input.credentials.token,
            source: input.source, limit: input.limit,
            ordinaryPage: { limit: SESSION_LIST_PAGE_DEFAULT_LIMIT, includeAttention: true,
                ...(input.includeActive ? { includeActive: true } : {}) } });
        return this.sessionListPageOne.start({ read, takenBy: input.takenBy,
            ordinaryScope: this.readSessionListPageOneScope(input.target),
            queryKey: JSON.stringify(buildSessionListQueryRequestBody({ body: input.source.body, limit: input.limit })),
            queryFreshness: this.readSessionListQueryFreshness(input.target.serverId) });
    }

    /**
     * The cold ordinary page one on a Home that answers `ordinaryPage`: the part a query
     * reader's page one already carries, or one read of the Home's personal list carrying it.
     */
    private readColdOrdinarySessionListPage = (
        target: SyncServerTarget,
        credentials: AuthCredentials,
        request: (path: string, init: RequestInit) => Promise<Response>,
    ) => {
        const scope = this.readSessionListPageOneScope(target);
        const carried = this.sessionListPageOne.takeOrdinary(scope);
        if (carried) return { firstPage: carried };
        // Decided on the Home's current features, without delaying a Home that cannot answer it.
        const features = getCachedServerFeaturesSnapshot({ serverId: target.serverId });
        if (features?.status !== 'ready' || !supportsSessionListOrdinaryPageV1(features.features)) return undefined;
        return { firstPage: readOrdinaryPart(this.startSessionListPageOneRead({
            target, credentials, request, takenBy: 'ordinary', limit: SESSION_LIST_PAGE_DEFAULT_LIMIT,
            includeActive: supportsSessionListOrdinaryActiveRows(features.features),
            source: { kind: 'query', body: HOME_PERSONAL_SESSION_LIST_QUERY, allowV1Fallback: false },
        })) };
    };

    /**
     * A query page one: the open cold read's query part for the same query, or, while the
     * cold ordinary page one is still to be read, one read carrying that page too.
     */
    private readSessionListQueryPageOne(
        target: SyncServerTarget,
        page: SessionListQueryPageRequest,
        credentials: AuthCredentials,
        request: (path: string, init: RequestInit) => Promise<Response>,
    ) {
        if (page.source.kind !== 'query' || page.cursor || page.attentionCursor) return undefined;
        const limit = Math.max(1, Math.min(200, Math.trunc(page.limit ?? page.source.body.limit ?? SESSION_LIST_PAGE_DEFAULT_LIMIT)));
        const queryKey = JSON.stringify(buildSessionListQueryRequestBody({ body: page.source.body, limit }));
        const carried = this.sessionListPageOne.takeQuery(queryKey, this.readSessionListQueryFreshness(target.serverId));
        if (carried) return carried;
        const features = getCachedServerFeaturesSnapshot({ serverId: target.serverId });
        if (this.hasFetchedSessionsSnapshotForActiveServer
            || this.sessionListPageOne.hasOrdinaryReader(this.readSessionListPageOneScope(target))
            || features?.status !== 'ready' || !supportsSessionListOrdinaryPageV1(features.features)) return undefined;
        return this.startSessionListPageOneRead({ target, credentials, request, takenBy: 'query', limit,
            includeActive: supportsSessionListOrdinaryActiveRows(features.features), source: page.source });
    }

    public openCompleteSessionListQueryCoverage = async (
        serverId: string,
        accountId: string,
        input: Readonly<{ query: SessionListQueryV1; queryKey: string; restore: boolean; signal: AbortSignal }>,
    ): Promise<CompleteSessionListQueryCoverage | null> => {
        if (!await this.awaitBootstrapForegroundAcquisition()) return null;
        const target = this.getAppliedTransportTarget();
        const credentials = this.credentials;
        const encryption = this.encryption;
        if (this.embedSessionScope || !target || !credentials || this.serverID !== accountId
            || !areServerProfileIdentifiersEquivalent(target.serverId, serverId)) return null;
        const isCurrent = () => !input.signal.aborted && this.isAppliedTransportTargetCurrent(target)
            && credentials === this.credentials && encryption === this.encryption && accountId === this.serverID;
        const requestOnHome = this.createAppliedTransportRequest(target);
        const request: ServerFetch = (path, init, options) => requestOnHome(path, { ...init, signal: input.signal }, options);
        const binding = resolveAuthCredentialsScopeKey(credentials);
        const [retained, fresh] = await Promise.all([
            input.restore ? loadCoveredSessionListQueryWarmCacheEntry(serverId, accountId, input.queryKey, isCurrent) : undefined,
            fetchCurrentChangesCursor({ credentials, request }),
        ]);
        if (!isCurrent()) return null;
        if (fresh.status !== 'ok') {
            if (retained?.coverage?.binding === binding) throw new Error('Session query Changes frontier could not be read');
            return null;
        }
        // Pruning can widen the Home's candidate window even when this particular cursor
        // survives. Read a new baseline before querying whenever that input changes.
        let sessionIds: string[] | undefined;
        let cursor = fresh.cursor;
        if (retained?.coverage?.binding === binding && retained.coverage.changesFloor === fresh.changesFloor
            && Number(retained.coverage.cursor) >= fresh.changesFloor && Number(retained.coverage.cursor) <= Number(fresh.cursor)) {
            const { coverage } = retained;
            const retainedRows = await this.openRetainedSessionListQueryRows(retained.sessionIds, coverage.projections, encryption, isCurrent);
            if (!isCurrent()) return null;
            if (retainedRows) {
                const changes = new Map<string, number>();
                let gap = false;
                const fence = captureSessionListRetirementFence();
                const result = await runSocketReconnectCatchUpViaChanges({
                    credentials, accountId, afterCursor: coverage.cursor, changesPageLimit: this.syncTuning.changesPageLimit,
                    fetchChanges: async (params) => gap || !isCurrent() ? { status: 'error' }
                        : fetchChanges({ ...params, request, serverId }),
                    snapshotRefresh: async () => { gap = true; return { status: 'error' }; },
                    onCursorContractAnomaly: () => { gap = true; },
                    planContext: { isSessionListMember: () => true },
                    applyPlanned: async plan => {
                        // A share addresses an individual Session. General governance, rule or
                        // unclassified changes can move the selection without naming every row.
                        const nonShare = plan.changes.filter(change => change.kind !== 'share');
                        const membershipPlan = nonShare.length === plan.changes.length ? plan
                            : planSyncActionsFromChanges(nonShare, { isSessionListMember: () => true, afterCursor: plan.afterCursor });
                        if (plannedChangesAffectSessionListQuery(membershipPlan) === true || plan.unsupportedChanges.length > 0) gap = true;
                        for (const change of plan.changes) {
                            if (change.kind === 'session' || change.kind === 'share') changes.set(change.entityId, change.cursor);
                        }
                    },
                });
                if (!isCurrent()) return null;
                if (result.status !== 'ok' && !gap) throw new Error('Session query Changes could not be read');
                if (!gap && result.status === 'ok' && Number(result.nextCursor) >= Number(fresh.cursor)) {
                    await this.refreshListedSessionRows(serverId, [...changes.keys()], changes);
                    if (!isCurrent()) return null;
                    const state = storage.getState();
                    const rows = state.sessionListRowsByServerId[serverId] ?? {};
                    const unchanged = retainedRows.filter(row => !changes.has(row.sessionId)
                        && !wasSessionRetiredSinceFence(fence, serverId, row.sessionId));
                    const changed = [...changes.keys()].filter(sessionId => {
                        const row = rows[sessionId];
                        if (!row) return false;
                        const facts = readSessionListRowPlacementFacts(row);
                        if (!facts) gap = true;
                        return facts !== null && resolveSessionListQueryRowMembership(input.query, facts) === true;
                    });
                    if (!gap) {
                        state.applyServerScopedSessionListRows(serverId, unchanged.filter(row => !rows[row.sessionId])
                            .map(row => ({ ...buildSessionListRenderableFromCacheEntry(row), origin: row.origin })),
                        { source: 'rowOnly', mode: 'append' });
                        sessionIds = [...unchanged.map(row => row.sessionId), ...changed];
                        cursor = result.nextCursor;
                        if (changes.size === 0 && sessionIds.length === retained.sessionIds.length) {
                            const nextCursor = cursor;
                            return { sessionIds, save: async () => {
                                if (nextCursor !== coverage.cursor && isCurrent()) {
                                    await saveCoveredSessionListQueryWarmCacheEntry(serverId, accountId, input.queryKey,
                                        { ...retained, coverage: { ...coverage, cursor: nextCursor } }, isCurrent);
                                }
                            } };
                        }
                    }
                }
            }
        }
        if (input.restore && retained && !sessionIds) {
            await saveCoveredSessionListQueryWarmCacheEntry(serverId, accountId, input.queryKey, null, isCurrent);
        }
        if (!isCurrent()) return null;
        const checkpoint = cursor;
        return { sessionIds, save: async (ids) => {
            try {
                if (!isCurrent()) return;
                const rows = storage.getState().sessionListRowsByServerId[serverId] ?? {};
                const entries: SessionListQueryCoverageRows = [];
                for (const id of ids) {
                    const row = rows[id];
                    if (!row) return;
                    entries.push({ ...buildSessionListCacheEntryFromRenderable(row), origin: row.origin });
                }
                if (!encryption && entries.some(row => row.encryptionMode !== 'plain')) return;
                const projections: SessionListQueryCoverageProjection[] = [];
                for (const chunk of splitSessionListQueryCoverageRows(entries)) {
                    if (projections.length > 0) await yieldToEventLoop();
                    if (!isCurrent()) return;
                    projections.push(encryption ? { t: 'encrypted', c: await encryption.encryptRaw(chunk) }
                        : { t: 'plain', v: JSON.stringify(chunk) });
                }
                if (isCurrent()) await saveCoveredSessionListQueryWarmCacheEntry(serverId, accountId, input.queryKey, {
                    serverId, sessionIds: [...ids], coverage: { binding, cursor: checkpoint, changesFloor: fresh.changesFloor, projections },
                }, isCurrent);
            } catch {
                log.log('[session-list] Complete query warm-cache projection could not be saved');
            }
        } };
    };

    private async openRetainedSessionListQueryRows(
        sessionIds: readonly string[],
        projections: readonly SessionListQueryCoverageProjection[],
        encryption: Encryption | null,
        isCurrent: () => boolean,
    ): Promise<SessionListQueryCoverageRows | null> {
        const rows: SessionListQueryCoverageRows = [];
        try {
            for (const [index, projection] of projections.entries()) {
                if (index > 0) await yieldToEventLoop();
                if (!isCurrent()) return null;
                const decoded: unknown = projection.t === 'plain' ? JSON.parse(projection.v) : await encryption?.decryptRaw(projection.c);
                if (!isCurrent()) return null;
                const parsed = SessionListQueryCoverageRowsSchema.safeParse(decoded);
                if (!parsed.success || !parsed.data.every((row, offset) => row.sessionId === sessionIds[rows.length + offset]
                    && (projection.t === 'encrypted' || row.encryptionMode === 'plain'))) return null;
                for (const row of parsed.data) rows.push(row);
            }
        } catch {
            log.log('[session-list] Complete query warm-cache projection could not be opened');
            return null;
        }
        return rows.length === sessionIds.length ? rows : null;
    }

    public fetchSessionListQueryPage = async (
        serverIdRaw: string,
        page: SessionListQueryPageRequest,
    ) => {
        if (!await this.awaitBootstrapForegroundAcquisition()) throw new StaleServerGenerationError();
        const appliedServer = this.appliedServerTarget;
        const serverId = String(serverIdRaw ?? '').trim();
        const credentials = this.credentials;
        if (
            !serverId
            || !credentials
            || !appliedServer
            || !areServerProfileIdentifiersEquivalent(serverId, appliedServer.serverId)
        ) {
            throw new HappyError('Selected Home query runtime is unavailable', true, {
                kind: 'network',
                code: 'home_unavailable',
            });
        }
        const capturedAppliedServer = appliedServer;
        const capturedToken = credentials.token;
        const sessionRequest = this.createAppliedTransportRequest(capturedAppliedServer);
        const shouldContinue = () => (
            !page.signal.aborted
            && this.credentials?.token === capturedToken
            && this.appliedServerTarget?.serverId === capturedAppliedServer.serverId
            && this.appliedServerTarget.serverUrl === capturedAppliedServer.serverUrl
            && this.appliedServerTarget.generation === capturedAppliedServer.generation
        );
        const firstPage = this.readSessionListQueryPageOne(capturedAppliedServer, page, credentials, sessionRequest);
        const result = await fetchAndApplySessions({
            clientEncryptionRequirement: resolveUiClientEncryptionRequirement({
                syncedSettings: storage.getState().settings,
                localSettings: storage.getState().settings,
            }),
            serverId,
            cachedSessionListEntries: this.readSessionListCacheEntriesForFetch(capturedAppliedServer.serverId),
            source: page.source,
            ...(firstPage ? { firstPage } : {}),
            signal: page.signal,
            sessionListPageSize: page.limit ?? (page.source.kind === 'query' ? page.source.body.limit : undefined),
            sessionListCursor: page.cursor,
            sessionListAttentionCursor: page.attentionCursor,
            sessionListMaxPages: 1,
            sessionListAttentionMaxPages: page.attentionCursor ? 1 : 0,
            ...resolveSessionListQueryPageDemand(page.hydration),
            candidateStartedBy: page.candidateStartedBy,
            credentials,
            encryption: this.readSessionContentReader(this.encryption, serverId),
            sessionDataKeys: this.sessionDataKeys,
            sessionDataKeyEnvelopes: this.sessionDataKeyEnvelopes,
            request: sessionRequest,
            // Session-parts reads borrow the canonical single-flight: concurrent list pages
            // demanding the same row share one physical read instead of each going fresh.
            readTransport: this.createAppliedReadTransport(capturedAppliedServer),
            getExistingSession: () => null,
            getCurrentSessionListRenderable: (sessionId) => (
                storage.getState().sessionListRowsByServerId?.[serverId]?.[sessionId]
                ?? null
            ),
            shouldContinue,
            applySessionListRenderables: (sessions) => {
                if (!shouldContinue()) return;
                storage.getState().applyServerScopedSessionListRows(serverId, sessions, {
                    // Ordinary, archived and query pages share this pagination owner but
                    // remain distinct canonical memberships in the store.
                    source: page.membership,
                    mode: page.cursor || page.attentionCursor ? 'append' : 'replace',
                });
            },
            applySessionListRenderablePatches: (patches) => {
                if (!shouldContinue()) return;
                storage.getState().applyServerScopedSessionListRowPatches(serverId, patches);
            },
            applySessions: () => {},
            log,
        });
        await ensureSessionDisplayProjectionsForRead({ serverId, credentials, request: sessionRequest,
            prefetched: result.prefetchedFullSessionReads, signal: page.signal, isCurrent: shouldContinue });
        const { prefetchedFullSessionReads: _consumedFullReads, ...publishedResult } = result;
        return publishedResult;
    }

    /**
     * The active Home's ordinary Session-list frontier.
     *
     * Sync is its single owner: the filter's ordinary corpus on this Home reads
     * this rather than opening a second paginator over `/v2/sessions`.
     */
    public readOrdinarySessionListFrontier = (): OrdinarySessionListFrontier => this.ordinarySessionListFrontier;

    public fetchMoreSessions = async (): Promise<void> => {
        if (!this.credentials
            || !resolveOrdinarySessionListContinuation(this.readOrdinarySessionListFrontier())) return;
        if (this.fetchMoreSessionsInFlight) return this.fetchMoreSessionsInFlight;
        const serverId = this.getAppliedTransportTarget()?.serverId;
        let currentPageApplied = false;
        const promise = this.fetchSessions({ mode: 'append' }).then(result => {
            currentPageApplied = result?.current === true;
        }).finally(() => {
            if (this.fetchMoreSessionsInFlight === promise) {
                this.fetchMoreSessionsInFlight = null;
                // Publish after the incumbent continuation settles, including a
                // non-final page, so its consumers can advance the next cursor.
                if (currentPageApplied) this.publishActiveSessionListObservation('ready', Date.now(), serverId);
            }
        });
        this.fetchMoreSessionsInFlight = promise;
        return promise;
    }

    /**
     * The active Home's ordinary Session-list lifecycle facts.
     *
     * Every reader of "where has this Home's ordinary list got to" — coverage,
     * the filter's ordinary corpus on this Home, Voice — goes through this one
     * reader rather than re-deriving the frontier or the in-flight fact.
     */
    public readOrdinarySessionListLifecycle = (): OrdinarySessionListLifecycle => ({
        serverId: this.getAppliedTransportTarget()?.serverId ?? null,
        hasFetchedSnapshot: this.hasFetchedSessionsSnapshotForActiveServer,
        fetchInFlight: this.fetchSessionsInFlight?.isCurrent() === true,
        fetchMoreInFlight: this.fetchMoreSessionsInFlight !== null,
        frontier: this.readOrdinarySessionListFrontier(),
    });

    /** Completeness owned by the current active Home's ordinary list lifecycle. */
    public readOrdinarySessionListCoverage = (): Readonly<{
        serverId: string | null;
        coverage: 'complete' | 'incomplete';
    }> => {
        const lifecycle = this.readOrdinarySessionListLifecycle();
        const observation = lifecycle.serverId
            ? storage.getState().concurrentSessionListCacheByServerId[lifecycle.serverId]?.listObservation
            : null;
        return {
            serverId: lifecycle.serverId,
            coverage: resolveOrdinarySessionListCoverage({
                serverId: lifecycle.serverId,
                hasFetchedSnapshot: lifecycle.hasFetchedSnapshot,
                phase: observation?.phase,
                fetchInFlight: lifecycle.fetchInFlight,
                fetchMoreInFlight: lifecycle.fetchMoreInFlight,
                hasNext: lifecycle.frontier.hasNext,
                attentionHasNext: lifecycle.frontier.attentionHasNext,
                metadataUpgradeRequiredCount: lifecycle.frontier.metadataUpgradeRequiredCount,
            }),
        };
    };

    private isSessionKnownOnActiveServer = (sessionId: string): boolean => {
        if (this.activeServerSessionIds.has(sessionId)) {
            return true;
        }

        if (!this.hasFetchedSessionsSnapshotForActiveServer) {
            return Boolean(storage.getState().sessions[sessionId]);
        }

        return false;
    }

    private isSessionKnownOnResolvedOwnerServer = (sessionId: string): boolean => {
        // `activeServerSessionIds` is a fetched-membership cache and can lag a
        // delete/share-revocation socket update. A page response may only apply
        // while the local session row still exists.
        if (!storage.getState().sessions[sessionId]) {
            return false;
        }
        if (this.isSessionKnownOnActiveServer(sessionId)) {
            return true;
        }

        return this.isSessionTargetRemoteToActiveServer(sessionId);
    }

    private isHydrationSourceActiveServer = (sourceServerId?: string | null): boolean => {
        const normalizedSourceServerId = String(sourceServerId ?? '').trim();
        const activeServerId = this.getAppliedTransportTarget()?.serverId ?? '';
        if (!normalizedSourceServerId) return true;
        return areServerProfileIdentifiersEquivalent(normalizedSourceServerId, activeServerId);
    }

    private ensureHydratedActiveSessionListRow = (
        sessionId: string,
        sourceServerId?: string | null,
    ): void => {
        if (!this.isHydrationSourceActiveServer(sourceServerId)) return;
        const normalized = String(sessionId ?? '').trim();
        if (!normalized) return;

        const state = storage.getState();
        const activeServerId = this.getAppliedTransportTarget()?.serverId ?? '';
        if (!activeServerId) return;
        const currentIndex = state.sessionListIndexByServerId?.[activeServerId];
        if (currentIndex?.some((item) => item.type === 'session' && item.sessionId === normalized)) {
            return;
        }

        const session = state.sessions[normalized];
        if (!session || session.active !== true || session.archivedAt != null) return;
        const sessionServerId = String(session.serverId ?? sourceServerId ?? '').trim();
        if (sessionServerId && !areServerProfileIdentifiersEquivalent(sessionServerId, activeServerId)) {
            return;
        }

        const currentRenderable = state.sessionListRowsByServerId[activeServerId]?.[normalized];
        storage.getState().applyServerScopedSessionListRows(activeServerId, [
            buildSessionListRenderableFromSession(session, currentRenderable),
        ], { source: 'ordinary', mode: 'append' });
    }

    private hydrateSessionFromSocketUpdate = async (
        sessionId: string,
        reason: SyncSocketSessionHydrationReason,
        sourceServerId?: string | null,
        scopeCurrentness?: () => boolean,
    ): Promise<void> => {
        const result = await this.ensureSessionVisibleForMessageRoute(sessionId, {
            forceRefresh: true,
            // A completed turn can race the consumer's initial snapshot read.
            // Its anchors must come from a read started after that update.
            fresh: reason === 'socket-update-turn-projection',
            serverId: sourceServerId ?? undefined,
            includeTurnsProjection: reason === 'socket-update-turn-projection',
            scopeCurrentness,
        });
        if (reason !== 'socket-new-session-reconcile' || this.embedSessionScope || scopeCurrentness?.() === false
            || !this.isHydrationSourceActiveServer(sourceServerId)) return;
        const serverId = this.getAppliedTransportTarget()?.serverId;
        // The exact read already supplied the Home's membership facts for this
        // birth. Repair the list only when the row could not establish them.
        if (result.kind === 'available' && serverId && placeSessionListRows({
            serverId, sessionIds: [sessionId], ordinaryHasMorePages: this.readOrdinarySessionListLifecycle().frontier.hasNext,
        })) return;
        try {
            await this.fetchSessions({
                awaitSessionListHydration: true,
                requiredHydrationSessionIds: [sessionId],
                prioritizeSessionIds: [sessionId],
            });
        } finally {
            this.ensureHydratedActiveSessionListRow(sessionId, sourceServerId);
        }
    }

    private resolveSocketHydrationReasonForUpdate = (
        update: unknown,
        reason: SyncSocketSessionHydrationReason,
    ): SyncSocketSessionHydrationReason => {
        if (reason !== 'socket-update-missing-session') return reason;
        return parseUpdateContainer(update)?.body.t === 'new-session'
            ? 'socket-new-session-reconcile'
            : reason;
    }

    private createSessionRequest = (sessionId: string): ServerFetch => {
        const scope = this.embedSessionScope;
        if (scope) {
            if (sessionId !== scope.scope.sessionId) return async () => { throw new StaleServerGenerationError(); };
            return scope.request;
        }
        if (isEmbedWindowContext()) return async () => { throw new StaleServerGenerationError(); };
        return createServerRequestWithServerScope({
            serverId: resolvePreferredServerIdForSessionId(sessionId),
            activeRequest: this.requestViaConfiguredSocket,
        });
    }

    private createSessionMessagesRequest = (sessionId: string, signal?: AbortSignal): ((path: string) => Promise<Response>) => {
        const request = this.createSessionRequest(sessionId);
        // The messages route enforces limit <= 500 (default 150), unlike unpaged metadata.
        return (path: string) => request(path, { method: 'GET', signal }, { recoveryRead: 'paged' });
    }

    /** One finite HTTP read keeps its Home's transport, Account cipher and shell together. */
    private async withSessionTranscriptRead<TResult>(sessionId: string, operation: (read: Readonly<{
        serverId: string | undefined;
        isSessionKnown: (id: string) => boolean;
        encryption: SessionContentReader | null;
        request: (path: string) => Promise<Response>;
        pageOptions: ReturnType<Sync['getSessionMessagesPageOptions']>;
        signal: AbortSignal;
    }>) => Promise<TResult>, callerSignal?: AbortSignal): Promise<TResult> {
        return await this.withTranscriptRetentionLifetime(sessionId,
            signal => this.readSessionTranscriptWithAuthority(sessionId, operation, signal), callerSignal);
    }

    private async withTranscriptRetentionLifetime<TResult>(
        sessionId: string,
        operation: (signal: AbortSignal) => Promise<TResult>,
        callerSignal?: AbortSignal,
    ): Promise<TResult> {
        const controller = new AbortController();
        let reads = this.sessionTranscriptReadControllers.get(sessionId);
        if (!reads) {
            reads = new Set();
            this.sessionTranscriptReadControllers.set(sessionId, reads);
        }
        reads.add(controller);
        const cancellation = mergeAbortSignals([controller.signal, callerSignal]);
        try {
            return await operation(cancellation.signal ?? controller.signal);
        } finally {
            cancellation.dispose();
            reads.delete(controller);
            if (reads.size === 0 && this.sessionTranscriptReadControllers.get(sessionId) === reads) {
                this.sessionTranscriptReadControllers.delete(sessionId);
            }
        }
    }

    private async readSessionTranscriptWithAuthority<TResult>(
        sessionId: string,
        operation: (read: Parameters<Parameters<Sync['withSessionTranscriptRead']>[1]>[0]) => Promise<TResult>,
        signal: AbortSignal,
    ): Promise<TResult> {
        // A materialized carrier is already exact-Home admitted. Bare-id list lookup
        // deliberately becomes ambiguous when another Home lists the same id.
        const serverId = normalizeScopedServerId(storage.getState().sessions[sessionId]?.serverId)
            ?? resolvePreferredServerIdForSessionId(sessionId);
        const activeServerId = this.getAppliedTransportTarget()?.serverId ?? getActiveServerSnapshot().serverId;
        if (this.embedSessionScope || !serverId || areServerProfileIdentifiersEquivalent(serverId, activeServerId)) {
            return await operation({ serverId, isSessionKnown: id => this.isSessionKnownOnResolvedOwnerServer(id),
                encryption: this.readSessionContentReader(this.encryption, serverId), request: this.createSessionMessagesRequest(sessionId, signal),
                pageOptions: this.getSessionMessagesPageOptions(sessionId, undefined, undefined, signal), signal });
        }
        let credentialsCurrent = true;
        const unsubscribe = subscribeHomeCredentialChange((event, { accountLeft }) => {
            if (accountLeft && areServerProfileIdentifiersEquivalent(event.serverId, serverId)) credentialsCurrent = false;
        });
        let authority: ServerAccountRequestAuthority | null = null;
        try {
            authority = await captureServerRequestAuthorityForServerAccountScope({ serverId, activeRequest: this.requestViaConfiguredSocket });
            const encryption = this.readSessionContentReader(authority.context.encryption, serverId);
            const cipherLifetime = captureEncryptionGenerationCurrentness(encryption, authority.scope);
            const isCurrent = () => credentialsCurrent && cipherLifetime.isCurrent();
            const pageOptions = this.getSessionMessagesPageOptions(sessionId, undefined, { authority, serverId, encryption, isCurrent }, signal);
            const capturedAuthority = authority;
            return await operation({ serverId, isSessionKnown: id => id === sessionId && pageOptions.isCurrent(), encryption, pageOptions, signal,
                request: path => {
                    if (!pageOptions.isCurrent()) throw new StaleServerGenerationError();
                    return capturedAuthority.request(path, { method: 'GET', signal }, { recoveryRead: 'paged' });
                },
            });
        } finally {
            unsubscribe();
            await authority?.release();
        }
    }

    private isServerAccountSessionAuthorityCurrent(
        authority: ServerAccountRequestAuthority,
    ): boolean {
        return areServerAccountScopesEqual(
            getActiveServerAccountScope(),
            authority.scope,
        );
    }

    /**
     * An account-scoped History read must retain both its captured Account
     * authority and the local session shell. A delete keeps the former current
     * while intentionally removing the latter.
     */
    private isServerAccountSessionReadCurrent(
        authority: ServerAccountRequestAuthority,
        sessionId: string,
    ): boolean {
        return this.isServerAccountSessionAuthorityCurrent(authority)
            && Boolean(storage.getState().sessions[sessionId]);
    }

    /** An embedded frame reads only through its own grant, never through this device's Account keys. */
    private readSessionContentReader(encryption: Encryption | null, serverId: string | null | undefined): SessionContentReader | null {
        return this.embedSessionScope ? encryption : resolveSessionContentReader(encryption, serverId);
    }

    private getSessionMessagesEncryptionForAuthority(
        authority: ServerAccountRequestAuthority,
        sessionId: string,
    ): SessionMessagesEncryption | null {
        const candidate = this.readSessionContentReader(authority.context.encryption, authority.scope.serverId)
            ?.getSessionEncryption(sessionId);
        if (
            !candidate
            || typeof (candidate as { decryptMessages?: unknown }).decryptMessages !== 'function'
        ) {
            return null;
        }
        return candidate as unknown as SessionMessagesEncryption;
    }

    public fetchUserMessageHistoryPage = async (
        sessionId: string,
        opts: { beforeSeq?: number | null; limit?: number; turnProjection?: boolean; signal?: AbortSignal; fresh?: boolean } = {},
    ): Promise<FetchUserMessageHistoryPageResult> => {
        const normalizedSessionId = String(sessionId ?? '').trim();
        if (!normalizedSessionId) return { status: 'not_ready' };

        const currentness = captureActiveServerAccountScopeCurrentness();
        let session = storage.getState().sessions[normalizedSessionId] ?? null;
        if (!session) {
            // Sent-before also walks list-only Sessions. Reuse by-ID hydration to
            // acquire their mode/key without opening or populating the transcript.
            const hydration = await this.ensureSessionVisibleForMessageRoute(normalizedSessionId, { hydrateMessages: false, fresh: opts.fresh, signal: opts.signal });
            if (!currentness.isCurrent() || hydration.kind !== 'available') return { status: 'not_ready' };
            session = storage.getState().sessions[normalizedSessionId] ?? null;
        }
        if (!session || !currentness.isCurrent()) return { status: 'not_ready' };

        const admittedSession = session;
        return await this.withSessionTranscriptRead<FetchUserMessageHistoryPageResult>(normalizedSessionId, async read => {
        let session: Session | null = admittedSession;
        if (session.encryptionMode !== 'plain' && !read.encryption?.getSessionEncryption(normalizedSessionId)) {
            const hydration = await this.ensureSessionVisibleForMessageRoute(normalizedSessionId, { hydrateMessages: false, fresh: opts.fresh, signal: opts.signal });
            if (!read.pageOptions.isCurrent() || hydration.kind !== 'available') return { status: 'not_ready' };
            session = storage.getState().sessions[normalizedSessionId] ?? null;
        }
        if (!session || !read.pageOptions.isCurrent()) return { status: 'not_ready' };
        const result = await fetchUserMessageHistoryPage({
            sessionId: normalizedSessionId,
            beforeSeq: opts.beforeSeq,
            limit: opts.limit,
            ...(opts.turnProjection === true ? { turnProjection: true } : {}),
            sessionEncryptionMode: session?.encryptionMode === 'plain' ? 'plain' : 'e2ee',
            request: read.request,
            getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
        });
        return read.pageOptions.isCurrent() ? result : { status: 'not_ready' };
        }, opts.signal);
    }

    /**
     * Export the per-session data key for UI-assisted resume (dataKey mode only).
     * Returns null when the session uses legacy encryption or the key is unavailable.
     */
    public getSessionEncryptionKeyBase64ForResume(sessionId: string): string | null {
        const key = this.sessionDataKeys.get(sessionId);
        if (!key) return null;
        return encodeBase64(key, 'base64');
    }

    /**
     * Get the decrypted per-session data encryption key (DEK) if available.
     *
     * @remarks
     * This is intentionally in-memory only; it returns null if the session key
     * hasn't been fetched/decrypted yet.
     */
    public getSessionDataKey(sessionId: string): Uint8Array | null {
        const key = this.sessionDataKeys.get(sessionId);
        if (!key) return null;
        // Defensive copy (callers should treat keys as immutable).
        return new Uint8Array(key);
    }

    /** Explicit work opens a cold or pending row; settled rows need no new read. */
    public ensureMachineInventoryTarget = async (params: Readonly<{ serverId: string; machineId: string }>): Promise<Machine | null> => {
        const state = storage.getState();
        const retained = resolveServerScopedMachine(state, params.serverId, params.machineId);
        if (retained && readMachineInventoryRowReadiness(retained) !== 'pending') return retained;
        // Captured Account Actions can run without an attached Sync runtime.
        // Their existing exact Account reader owns that case; absence of a loader is not a read failure.
        await this.refreshAttachedMachineInventory(params.serverId, [params.machineId]);
        return resolveServerScopedMachine(storage.getState(), params.serverId, params.machineId);
    }

    private refreshAttachedMachineInventory = async (
        serverId?: string,
        machineIds?: readonly string[],
        signal?: AbortSignal,
        selectionMode: MachineInventorySelectionMode = true,
    ): Promise<boolean> => {
        if (serverId && !areServerProfileIdentifiersEquivalent(serverId, this.getAppliedTransportTarget()?.serverId ?? '')) {
            const { refreshConcurrentMachineList } = await import('./runtime/orchestration/concurrentSessionCache');
            return refreshConcurrentMachineList(serverId, machineIds, signal, selectionMode);
        }
        if (machineIds) await this.fetchMachinesOnce(machineIds, selectionMode, signal);
        else await this.fetchMachines();
        return true;
    }

    public refreshMachines = async (params?: Readonly<{ serverId?: string } & (
        { machineId?: string; machineIds?: never; reconcileMissing?: never }
        | { machineId?: never; machineIds: readonly string[]; reconcileMissing?: true }
    )>) => {
        const machineIds = params?.machineIds ?? (params?.machineId ? [params.machineId] : undefined);
        const selectionMode = params?.reconcileMissing ? 'reconcileMissing' : true;
        if (!await this.refreshAttachedMachineInventory(params?.serverId, machineIds, undefined, selectionMode)) throw new Error('machine_inventory_unavailable');
    }

    public retainOfflineMachineDaemonState = (lifetime: ServerAccountScopeLifetime): (() => void) =>
        retainOfflineMachineDaemonStateDemand(lifetime, signal => {
            const { scope } = lifetime;
            const requestedVersions = new Map<string, number>();
            let pending = false;
            const refresh = () => {
                if (pending || signal.aborted) return;
                pending = true;
                fireAndForget((async () => {
                    let machines: readonly Machine[] | null | undefined;
                    const ids: string[] = [];
                    const readRoster = () => resolveServerScopedMachineInventory({
                        ...storage.getState(), activeServerId: '', serverId: scope.serverId,
                    }).machines;
                    try {
                        if (!await this.awaitBootstrapForegroundAcquisition()) return;
                        await this.fullMachinesReadInFlight;
                        if (signal.aborted) return;
                        const target = this.getAppliedTransportTarget();
                        if (areServerProfileIdentifiersEquivalent(scope.serverId, target?.serverId ?? '')
                            && !this.isAppliedTransportAccountScopeCurrent(scope)) return;
                        machines = readRoster();
                        for (const machine of machines ?? []) {
                            if (!machine.offlineDaemonStateOmitted || machine.revokedAt != null) continue;
                            const version = readObservedMachineDaemonStateVersion(machine);
                            if (requestedVersions.get(machine.id) === version) continue;
                            requestedVersions.set(machine.id, version);
                            ids.push(machine.id);
                        }
                        if (ids.length > 0 && !await this.refreshAttachedMachineInventory(scope.serverId, ids, signal)) {
                            for (const id of ids) requestedVersions.delete(id);
                        }
                    } catch (error) {
                        for (const id of ids) requestedVersions.delete(id);
                        if (!signal.aborted) throw error;
                    } finally {
                        pending = false;
                        // A newer inventory publication may have landed during the selected read.
                        if (machines && readRoster() !== machines) refresh();
                    }
                })(), { tag: 'Sync.offlineMachineDaemonState' });
            };
            const unsubscribe = storage.subscribe(refresh, { machineListByServerId: [scope.serverId] });
            const stopReconnect = subscribeHomeAccountChange(event => {
                if (event.source === 'connected' || event.source === 'snapshot') refresh();
            }, { serverIds: [scope.serverId] });
            refresh();
            return () => { unsubscribe(); stopReconnect(); };
        });

      private captureTeamEnvelopeRepairContext() {
          const target = this.getAppliedTransportTarget();
          const { credentials, encryption } = this;
          const scope = getActiveServerAccountScope();
          if (!target || !credentials || !scope || this.embedSessionScope
              || !areServerProfileIdentifiersEquivalent(scope.serverId, target.serverId)) return null;
          return { scope, credentials, encryption, isCurrent: () =>
              this.isAppliedTransportTargetCurrent(target) && this.credentials === credentials && this.encryption === encryption
              && areServerAccountScopesEqual(getActiveServerAccountScope(), scope) };
      }

      private invalidateTeamEnvelopeRepairs(options?: { rerunIfStarted?: boolean }) {
          this.pendingResourceEnvelopeRepair = null;
          this.teamResourceEnvelopeSync.invalidateCoalesced(options);
          this.teamLabelEnvelopeSync.invalidateCoalesced(options);
      }

      /** Every recovery queue this engine owns; Retry ends their failure backoffs. */
      private ownedSyncUnits(): InvalidateSync[] {
          return [
              this.settingsSync, this.profileSync, this.sessionsSync, this.machinesSync, this.artifactsSync,
              this.pluginAvailabilitySync, this.automationsSync, this.teamLabelEnvelopeSync, this.teamResourceEnvelopeSync,
              this.nativeUpdateSync, this.friendsSync, this.feedSync, this.todosSync, this.accountPetsSync,
              ...this.messagesSync.values(),
              ...(this.sessionDraftFlushSync ? [this.sessionDraftFlushSync] : []),
          ];
      }

      public retryNow = () => {
          if (isEmbedWindowContext() && !this.embedSessionScope) return;
          this.manualResumeGeneration += 1;
          const manualGeneration = this.manualResumeGeneration;
          const scopeIsCurrent = this.createServerScopeGuard();
          const supersededResume = this.resumeInFlight;
          this.resumeWaitController?.abort();
          abortServerFetches('manual-retry', { readOnly: true });
          // Aborted reads retry at once; a queue sleeping out its failure backoff must not hold Retry either.
          for (const unit of this.ownedSyncUnits()) unit.cutBackoff();
          let reconnectSocket = false;
          try {
              storage.getState().clearSyncError();
              this.userRequestLeaseOwner.cancelDeferredRoutineTeardown();
              this.disconnectSocketIntentionally({ preserveHttpRequests: true });
              reconnectSocket = true;
          } catch {
              // ignore
          }
          try {
              if (!this.embedSessionScope) fireAndForget(invalidateAllServerReachabilitySupervisors(), {
                  tag: 'Sync.invalidateAllServerReachabilitySupervisors.manual',
              });
          } catch {
              // ignore
          }
          // The old run must release its own dedupe slot and shared sync units
          // before the replacement enters. Never detach an unresolved resume.
          const startManualResume = () => {
              if (!scopeIsCurrent() || this.manualResumeGeneration !== manualGeneration) return;
              // This fresh census consumes wakes queued before it entered. Wakes
              // during the new run retain their ordinary trailing callback.
              this.changesCatchUpQueuedAfterResume = null;
              return this.resumeSync('manual');
          };
          // Register directly on the old run before reconnect can queue a wake.
          // An extra rejection-recovery hop lets that wake take the dedupe slot
          // and silently replace manual-only hydration with incremental catch-up.
          const resume = supersededResume
              ? supersededResume.then(startManualResume, startManualResume)
              : Promise.resolve(startManualResume());
          fireAndForget(resume, { tag: 'Sync.resumeSync.manual' });
          if (reconnectSocket) {
              try {
                  this.connectSocketWithPostSubscriptionCatchUp();
              } catch {
                  // The manual HTTP resume remains active; the next successful connection will
                  // consume the armed post-subscription catch-up demand.
              }
          }
      }

      private requestChangesCatchUp = (wakeCursor?: number, pushedPage?: PushedAccountChangesPageV1): void => {
          if (isEmbedWindowContext() && !this.embedSessionScope) return;
          if (wakeCursor !== undefined) {
              const appliedCursor = Number(this.changesCursor);
              if (Number.isSafeInteger(appliedCursor) && wakeCursor <= appliedCursor) return;
          }
          if (!this.isForeground) {
              this.changesCatchUpOwedWhileAway = true;
              return;
          }
          const activeResume = this.resumeInFlight;
          if (!activeResume) {
              fireAndForget(this.resumeSync('changes-catch-up', pushedPage), { tag: 'Sync.resumeSync.changes-catch-up' });
              return;
          }

          // The active read can include a concurrent publication. Keep the
          // highest requested cursor and check it once the read has settled.
          // A wake without a cursor still needs a follow-up.
          const queued = this.changesCatchUpQueuedAfterResume;
          this.changesCatchUpQueuedAfterResume = wakeCursor === undefined || queued === 'unknown'
              ? 'unknown'
              : Math.max(queued ?? wakeCursor, wakeCursor);
          if (queued !== null) return;
          const scopeIsCurrent = this.createServerScopeGuard();
          const manualGeneration = this.manualResumeGeneration;
          const isCurrent = () => scopeIsCurrent() && this.manualResumeGeneration === manualGeneration;
          void activeResume.then(
              () => { if (isCurrent()) this.runQueuedChangesCatchUp(); },
              () => { if (isCurrent()) this.runQueuedChangesCatchUp(); },
          );
      };

      private runQueuedChangesCatchUp = (): void => {
          const queued = this.changesCatchUpQueuedAfterResume;
          this.changesCatchUpQueuedAfterResume = null;
          if (queued !== null) this.requestChangesCatchUp(queued === 'unknown' ? undefined : queued);
      };

      public resumeSync = (
          reason: 'app-foreground' | 'socket-reconnect' | 'changes-catch-up' | 'manual' | 'server-reachable',
          pushedPage?: PushedAccountChangesPageV1,
      ): Promise<void> => {
          if (reason === 'socket-reconnect' || reason === 'app-foreground' && this.socketStatus !== 'connected') {
              // Mark before joining: an incoming push may already own the shared resume.
              this.sessionEnvelopeDueReadPending = true;
          }
          return runWithInFlightDedupe(
              {
                  get: () => this.resumeInFlight,
                  set: (value) => {
                      this.resumeInFlight = value;
                  },
              },
              async () => {
                  if (isEmbedWindowContext() && !this.embedSessionScope) return;
                  const scopeIsCurrent = this.createServerScopeGuard();
                  const manualGeneration = this.manualResumeGeneration;
                  const shouldContinue = () => scopeIsCurrent()
                      && this.manualResumeGeneration === manualGeneration
                      && !this.pauseController.isPaused();
                  if ((reason === 'socket-reconnect' || reason === 'changes-catch-up' || reason === 'server-reachable') && !this.isForeground) {
                      return;
                  }
                  if (this.pauseController.isPaused()) {
                      return;
                  }
                  await this.pauseController.waitUntilResumed();
                  if (!shouldContinue()) {
                      return;
                  }
                  if (!this.credentials) {
                      return;
                  }
                  const waitController = new AbortController();
                  this.resumeWaitController = waitController;
                  const signal = waitController.signal;
                  try {
                  // Startup reachability and subscription wakes use the same
                  // foreground acquisition as bootstrap before draft/cursor
                  // recovery can compete for list or key-opening work.
                  await this.bootstrapForegroundReady?.route;
                  if (!shouldContinue()) return;
                  if (this.embedSessionScope) {
                      const outcome = await this.resumeViaChanges({ accountId: this.serverID, shouldContinue, signal });
                      if (outcome.status === 'fallback' && shouldContinue()) {
                          throw new HappyError('Account changes could not be synchronized', true, { kind: 'network' });
                      }
                      return;
                  }
                  const forceSessionSystemRecordRefresh = reason === 'socket-reconnect'
                      || reason === 'server-reachable'
                      || reason === 'manual';
                  if (forceSessionSystemRecordRefresh) this.blockedCursorWakePublished = null;
                  if (forceSessionSystemRecordRefresh
                      && (reason === 'manual' || !apiSocket.getAccountEncryptionObservationBinding(this.credentials))) {
                      // The live socket owns withdrawal across disconnect and reconnect.
                      // HTTP reachability and socket retry wakes can arrive after it has
                      // begun a replacement observation. Changes catch-up below still
                      // invalidates on an Account change. Manual recovery rereads authority.
                      invalidateAccountEncryptionModeCache({
                          serverId: this.getAppliedTransportTarget()?.serverId,
                          reason: 'transport-withdrawal',
                      });
                  }
                  const sessionSystemRecordRefreshScope = getActiveServerAccountScope();
                  for (const repository of this.sessionSystemRecordRepositories.values()) {
                      repository.refreshObserved(
                          forceSessionSystemRecordRefresh
                          && areServerAccountScopesEqual(sessionSystemRecordRefreshScope, repository.scope)
                              ? { force: true }
                              : undefined,
                      );
                  }

                  if (reason !== 'changes-catch-up') {
                      fireAndForget(this.rearmSessionDraftWrites(), { tag: 'Sync.rearmSessionDraftWrites' });
                      // Durable changes repair missed pushes by address. The visible
                      // New Session section and explicit refreshes own collection reads.
                      await this.refreshSessionDraftRepositoryForSync({
                          forceSnapshotHydration: reason === 'manual',
                          observedOnly: reason !== 'manual',
                      });
                      if (!shouldContinue()) return;
                  }

                  let accountId = storage.getState().profile?.id ?? null;
                  if (!accountId) {
                      this.profileSync.invalidateCoalesced();
                      await this.profileSync.awaitQueue({ timeoutMs: this.syncTuning.resumeQuickInvalidateTimeoutMs, signal });
                      accountId = storage.getState().profile?.id ?? null;
                  }

                  if (!accountId) {
                      if (!shouldContinue()) {
                          return;
                      }
                      throw new HappyError('Account profile could not be synchronized', true, { kind: 'network' });
                  }

                  if (reason !== 'changes-catch-up') {
                      await this.rearmPendingOutboxForActiveScope();
                      if (!shouldContinue()) {
                          return;
                      }
                  }

                  // The catch-up below invalidates the census for every change that can need it (and its
                  // snapshot path for gaps), and a failed census stays pending. Only an explicit refresh
                  // re-asks without a new authority signal; a foreground or reconnect alone changed nothing.
                  if (reason === 'manual') this.metadataUpgradeDiscovery.requestRefresh();
                  // A read that starts on a subscribed socket already closes the gap.
                  // When HTTP recovers first, subscribe and read once more to cover
                  // writes committed between the HTTP read and subscription.
                  if (reason === 'app-foreground' && this.socketStatus !== 'connected') {
                      this.postSubscriptionChangesCatchUpPending = true;
                  }
                  // A connection can be up before bootstrap adopts its feed position. The lists are read
                  // after that position, so a catch-up starts from it and doesn't read everything again.
                  if (this.changesCursor === null) {
                      const cursor = await this.initialChangesCursor.readCapture();
                      if (!shouldContinue()) return;
                      if (cursor !== null) this.changesCursor ??= cursor;
                  }
                  const { status, refreshedByCatchUp } = await this.resumeViaChanges({
                      accountId,
                      shouldContinue,
                      signal,
                      pushedPage,
                  });
                  if (!shouldContinue()) return;
                  if (status === 'aborted') {
                      return;
                  }
                  if (status === 'fallback') {
                      if (!shouldContinue()) {
                          return;
                      }
                      throw new HappyError('Account changes could not be synchronized', true, { kind: 'network' });
                  }

                  syncPerformanceTelemetry.recordAppPhase('sync-live');
                  if (reason === 'changes-catch-up') {
                      return;
                  }

                  fireAndForget(this.refreshSessionMetadataUpgrades(), { tag: 'Sync.resume.metadataUpgradeDiscovery' });

                  // The durable feed (or its snapshot recovery) carries missed Team
                  // changes on reconnect. Only manual recovery asks again without one.
                  if (reason === 'manual') {
                      this.invalidateTeamEnvelopeRepairs();
                      if (!refreshedByCatchUp.projectAccountRows) await this.refreshProjectAccountRows(signal);
                  }

                  if (!shouldContinue()) {
                      return;
                  }
                  await this.catchUpLoadedExternalSessionsOnResume();
                  if (!shouldContinue()) {
                      return;
                  }

                  const invalidateBounded = async (syncUnit: InvalidateSync, timeoutMs: number): Promise<void> => {
                      if (!shouldContinue()) {
                          return;
                      }
                      if (syncUnit === this.machinesSync) this.selectMachineRefresh();
                      syncUnit.invalidateCoalesced();
                      await syncUnit.awaitQueue({ timeoutMs, signal });
                  };

                  // Activity/presence updates are delivered via ephemerals and are not recovered for the window in
                  // which the socket was down. Gate this on measured socket downtime rather than the resume
                  // reason: a background→foreground cycle disconnects the socket intentionally, and an intentional
                  // disconnect resets apiSocket's reconnect bookkeeping (`hasConnectedOnce` /
                  // `pendingReconnectNotification`), so `socket-reconnect` never fires for it. Gating on the reason
                  // left a resuming client with stale session.active and machine-online state until the next
                  // keep-alive ephemeral (0–20s).
                  //
                  // Skip whatever the changes catch-up already refreshed in this same resume: it runs the identical
                  // full refresh (session-organization + sessions/active + /v2/sessions?includeAttention,
                  // /v1/machines) and its session refresh awaits hydration, so repeating it here fires a second
                  // complete catch-up wave once that hydration finishes.
                  if (this.readSocketOfflineDurationMs() > 0) {
                      const offlineRecoveryTasks: Array<() => Promise<void>> = [];
                      if (!refreshedByCatchUp.sessions) {
                          // The changes catch-up applied by cursor without a gap or reset (those
                          // take the snapshot path above and set refreshedByCatchUp). Rows,
                          // membership and organization are therefore current; only session
                          // presence (active/activeAt) travels by ephemeral and was missed.
                          offlineRecoveryTasks.push(async () => {
                              const presence = await this.refreshSessionPresenceOnResume({ shouldContinue });
                              if (presence === 'needs-full') {
                                  await invalidateBounded(this.sessionsSync, this.syncTuning.resumeQuickInvalidateTimeoutMs);
                              }
                          });
                      }
                      const homeServerId = this.getAppliedTransportTarget()?.serverId;
                      const holdsMachines = homeServerId !== undefined
                          && (storage.getState().machineListByServerId[homeServerId]?.length ?? 0) > 0;
                      if (!refreshedByCatchUp.machines && holdsMachines) {
                          offlineRecoveryTasks.push(
                              () => invalidateBounded(this.machinesSync, this.syncTuning.resumeQuickInvalidateTimeoutMs),
                          );
                      }
                      if (offlineRecoveryTasks.length > 0) {
                          await runTasksWithLimit(offlineRecoveryTasks, this.syncTuning.resumeConcurrencyLimit);
                      }
                  }

                    await runTasksWithLimit(
                        [
                            () => invalidateBounded(this.nativeUpdateSync, this.syncTuning.resumeQuickInvalidateTimeoutMs),
                        ],
                        this.syncTuning.resumeConcurrencyLimit
                    );
                  } catch (error) {
                      if (shouldContinue()) this.reportSyncError(error);
                      if (shouldContinue() || !(error instanceof SupersededOperationError
                          || error instanceof StaleServerGenerationError)) throw error;
                  } finally {
                      if (this.resumeWaitController === waitController) this.resumeWaitController = null;
                  }
                }
            );
        };

      private reportSyncError = (error: unknown): void => {
          storage.getState().setSyncError({
              message: error instanceof Error ? error.message : String(error),
              retryable: shouldRetryError(error),
              kind: error instanceof HappyError && error.kind ? error.kind : 'unknown',
              at: Date.now(),
          });
      };

      /** Background content owners share the routed Session's existing startup phase. */
      public awaitBootstrapForegroundAcquisition = async (target: 'route' | 'machines' = 'route'): Promise<boolean> => {
          const generation = this.serverScopeGeneration;
          const credentials = this.credentials;
          const ready = this.bootstrapForegroundReady;
          if (ready) {
              if (target === 'machines') await ready.base;
              // A mounted Home widget can read its roster once its Account is captured.
              // Other paths retain the routed Session's foreground priority.
              const hasHomeMachineDemand = target === 'machines'
                  && readCurrentRouteAddress()?.pathname === '/'
                  && (this.accountInventoryReaders.get('machines') ?? 0) > 0
                  && !getRouteAnchorSessionAddress();
              if (!hasHomeMachineDemand) await ready.route;
          }
          return this.serverScopeGeneration === generation && this.credentials === credentials;
      };

      /**
       * Bootstrap acquires Account inventories when their presenting surface asks for them.
       * Destinations still using legacy admission also acquire them after becoming usable.
       */
      public acquireAccountInventories = (inventories: readonly AccountInventory[]): (() => void) => {
          for (const inventory of inventories) {
              this.accountInventoryReaders.set(inventory, (this.accountInventoryReaders.get(inventory) ?? 0) + 1);
              this.accountInventoryDemands.get(inventory)?.admit();
              this.accountInventoryDemands.delete(inventory);
          }
          let released = false;
          return () => {
              if (released) return;
              released = true;
              for (const inventory of inventories) {
                  this.accountInventoryReaders.set(inventory, (this.accountInventoryReaders.get(inventory) ?? 1) - 1);
              }
          };
      };

      private whenAccountInventoryAdmitted(inventory: AccountInventory): Promise<void> {
          if ((this.accountInventoryReaders.get(inventory) ?? 0) > 0) return Promise.resolve();
          let demand = this.accountInventoryDemands.get(inventory);
          if (!demand) {
              let admit = () => {};
              const demanded = new Promise<void>((resolve) => { admit = resolve; });
              demand = { demanded, admit };
              this.accountInventoryDemands.set(inventory, demand);
          }
          const readDemand = demand.demanded;
          const launchFallback = whenLaunchUsable().then(() => {
              const pathname = typeof window !== 'undefined' && window.location ? readCurrentRouteAddress()?.pathname : undefined;
              return pathname && isHomeInventoryDemandOnlyDestination(pathname) ? readDemand : undefined;
          });
          return Promise.race([launchFallback, readDemand]);
      }

      /** Bootstrap's Project rows follow the routed Session, then wait for a reader or a usable destination. */
      private awaitBootstrapProjectRowsAcquisition = async (): Promise<boolean> => {
          const generation = this.serverScopeGeneration;
          const credentials = this.credentials;
          await this.bootstrapForegroundReady?.route;
          await this.whenAccountInventoryAdmitted('projectRows');
          return this.serverScopeGeneration === generation && this.credentials === credentials;
      };

      /** Active Account reads share the initial feed cut before admitting retained snapshots. */
      public awaitInitialAccountRead = async (scope: ServerAccountScope, signal?: AbortSignal): Promise<void> => {
          throwIfAborted(signal);
          if (this.embedSessionScope || this.changesCursor !== null || !this.isAppliedTransportAccountScopeCurrent(scope)) return;
          const isCurrent = this.createServerScopeGuard();
          // Bootstrap enters this pause gate before the applied Account becomes available.
          const ready = this.pauseController.waitUntilResumed().then(() => {
              if (isCurrent() && !signal?.aborted) return this.initialChangesCursor.waitForPendingCapture();
          });
          if (!signal) return ready;
          await new Promise<void>((resolve, reject) => {
              const wake = () => resolve();
              signal.addEventListener('abort', wake, { once: true });
              void ready.finally(() => signal.removeEventListener('abort', wake)).then(resolve, reject);
          });
          throwIfAborted(signal);
      };

      private requesterSignInRenewalsAttempted = new WeakMap<AuthCredentials, Map<string, number>>();

      private reconcileWaitingRequesterSignIns(
          credentials: AuthCredentials, scope: ServerAccountScope, isCurrent: () => boolean, machineId?: string,
      ): void {
          const attempted = this.requesterSignInRenewalsAttempted.get(credentials) ?? new Map<string, number>();
          this.requesterSignInRenewalsAttempted.set(credentials, attempted);
          fireAndForget(import('@/sync/ops/connectedAccounts/renewLentConnectedAccounts')
              .then(owner => owner.reconcileWaitingRequesterSignIns({ scope, machineId, attempted, isCurrent })),
          { tag: 'Sync.reconcileWaitingRequesterSignIns' });
      }

      private bootstrapSync = async (): Promise<void> => {
          const embedScope = this.embedSessionScope;
          const generation = this.serverScopeGeneration;
          const credentials = this.credentials;
          if (!credentials || (!embedScope && isEmbedWindowContext())) return;
          this.bootstrapPauseWaitController?.abort();
          const waitController = new AbortController();
          this.bootstrapPauseWaitController = waitController;
          const isCurrent = () => !waitController.signal.aborted
              && this.serverScopeGeneration === generation && this.credentials === credentials
              && (!embedScope || this.embedSessionScope === embedScope && embedScope.isCurrent());
          // Publish bootstrap readiness while paused so foreground recovery can join it.
          // A failed capture leaves the existing missing-cursor repair intact.
          const initialBaseReady = (async () => {
              await this.pauseController.waitUntilResumed(waitController.signal);
              if (this.bootstrapPauseWaitController === waitController) this.bootstrapPauseWaitController = null;
              if (!isCurrent()) return;
              if (embedScope) {
                  const snapshot = await observePublicServerFeaturesFresh({ request: embedScope.request });
                  if (!isCurrent()) return;
                  this.embedFeaturesSnapshot = snapshot;
                  primeServerFeaturesSnapshot({ serverId: embedScope.endpointUrl, snapshot });
              }
              const target = this.getAppliedTransportTarget() ?? this.captureAppliedServerTarget();
              const request = embedScope?.request ?? this.createAppliedTransportRequest(target);
              const cursor = await this.initialChangesCursor.capture({
                  serverId: target.serverId, serverUrl: target.serverUrl, accountId: this.serverID,
                  ...(embedScope ? { sessionId: embedScope.scope.sessionId } : {}),
                  credentials, currentCursor: this.changesCursor, request, isCurrent,
              });
              // Bootstrap readiness has its own signal. A baseline only establishes the feed position.
              if (cursor !== null && isCurrent() && this.changesCursor === null) this.changesCursor = cursor;
              if (embedScope || !isCurrent() || getRouteAnchorSessionAddress()
                  || this.hasFetchedSessionsSnapshotForActiveServer
                  || this.sessionListPageOne.hasOrdinaryReader(this.readSessionListPageOneScope(target))) return;
              const features = getCachedServerFeaturesSnapshot({ serverId: target.serverId });
              if (features?.status !== 'ready' || !supportsSessionListOrdinaryPageV1(features.features)) return;
              // Start the raw page once. Its readers still apply it after Settings.
              this.startSessionListPageOneRead({
                  target, credentials, request, limit: SESSION_LIST_PAGE_DEFAULT_LIMIT,
                  includeActive: supportsSessionListOrdinaryActiveRows(features.features),
                  source: { kind: 'query', body: HOME_PERSONAL_SESSION_LIST_QUERY, allowV1Fallback: false },
              });
          })();
          if (embedScope) {
              const foregroundReady = { route: initialBaseReady, base: initialBaseReady };
              this.bootstrapForegroundReady = foregroundReady;
              try { await initialBaseReady; }
              finally {
                  if (this.bootstrapForegroundReady === foregroundReady) this.bootstrapForegroundReady = null;
              }
              if (!isCurrent()) return;
              await this.refreshEmbedSessionSnapshot({ followReplacement: true });
              // Approval decisions have their own authority. Keep their pushed
              // inventory fresh without withholding Session input admission.
              embedScope.approvalsSync.invalidateCoalesced();
              if (this.embedSessionScope === embedScope && embedScope.isCurrent()) {
                  storage.getState().applyReady();
                  this.markSessionDraftsReady();
              }
              return;
          }
          // Settings supplies the client encryption requirement and imports legacy
          // organization rows before Sessions reads its pinned hydration snapshot.
          // A failed attempt exposes the shell/error immediately; its queue keeps
          // recovering. Sessions still waits for applied Settings after a failure.
          const settingsReady = initialBaseReady.then(() => {
              if (isCurrent()) return this.settingsSync.invalidateAndAwait({ settleOnFirstAttempt: true });
          });
          // Settings owns the client encryption requirement. Once it has
          // applied, start the demanded route through the existing coalesced
          // exact reader while Profile/root admission can still be pending.
          const routeReady = settingsReady.then(async () => {
              if (!isCurrent()) return;
              const route = getRouteAnchorSessionAddress();
              if (!route) return;
              // The route's own read: its destination joins this one and its first page.
              await this.ensureSessionVisibleForMessageRoute(route.sessionId, {
                  serverId: route.serverId, includeTurnsProjection: true,
              });
          }, () => undefined).catch((error) => {
              // Foreground failure uses the existing error/retry projection;
              // it must not retire unrelated inventory or recovery queues.
              if (isCurrent()) this.reportSyncError(error);
          });
          // Bootstrap, mounted list queries, viewport demand and reconnect
          // recovery share one phase. Profile/core readiness stays independent.
          const foregroundReady = { route: routeReady, base: initialBaseReady };
          this.bootstrapForegroundReady = foregroundReady;
          void routeReady.then(() => {
              if (this.bootstrapForegroundReady === foregroundReady) this.bootstrapForegroundReady = null;
          });
          const profileReady = initialBaseReady.then(() => {
              if (!isCurrent()) return;
              return this.profileSync.invalidateAndAwait({ settleOnFirstAttempt: true });
          });
          void settingsReady.then(() => {
              const scope = getActiveServerAccountScope();
              if (scope && isCurrent()) this.reconcileWaitingRequesterSignIns(credentials, scope, isCurrent);
          }, () => undefined);
          const repairProfile: NonNullable<Sync['bootstrapEnvelopeRepairProfile']> = {
              isCurrent, acceptsProfile: true, ready: profileReady.catch(() => undefined), changes: {},
          };
          this.bootstrapEnvelopeRepairProfile = repairProfile;

          // Workspace restoration admits the route that demands its exact
          // Session. Sessions depends on Settings (client encryption requirement
          // and legacy organization import) and the demanded route, not Profile —
          // start it in parallel with Profile as soon as Settings settles. Its
          // existing queue still owns recovery, including a failed Settings first attempt.
          const sessionsFirstAttempt = (async () => {
              try {
                  await settingsReady;
              } catch {
                  if (!isCurrent()) return;
                  await this.settingsSync.invalidateAndAwait();
              }
              if (!isCurrent()) return;
              await routeReady;
              if (!isCurrent()) return;
              // A destination that is not waiting for the Session list paints before this read starts.
              await this.whenAccountInventoryAdmitted('sessions');
              if (!isCurrent()) return;
              await this.sessionsSync.invalidateAndAwait({ settleOnFirstAttempt: true });
              if (isCurrent()) syncPerformanceTelemetry.recordAppPhase('sync-live');
          })();
          fireAndForget(sessionsFirstAttempt, {
              tag: 'Sync.bootstrapSessions',
              onError: (error) => { if (isCurrent()) this.reportSyncError(error); },
          });

          // The presenting surface admits the roster. Its read checks the current
          // route after demand arrives, so a newly opened Session can go first.
          const machinesBootstrap = (async () => {
              await this.whenAccountInventoryAdmitted('machines');
              if (!isCurrent()) return;
              this.selectMachineRefresh();
              this.machinesSync.invalidateCoalesced();
          })();
          fireAndForget(machinesBootstrap, {
              tag: 'Sync.bootstrapMachines',
              onError: (error) => { if (isCurrent()) this.reportSyncError(error); },
          });

          const coreFirstAttempts = await Promise.allSettled([settingsReady, profileReady]);
          repairProfile.acceptsProfile = false;
          if (!isCurrent()) return;
          // A failed Settings attempt must not make core ready before Profile's
          // own first attempt settles. Preserve the existing visible error path.
          for (const attempt of coreFirstAttempts) {
              if (attempt.status === 'rejected') this.reportSyncError(attempt.reason);
          }
          storage.getState().applyReady();

          // The route's key and content must not queue behind unrelated Machine,
          // draft, or list crypto after its transport responds. Core readiness
          // remains independent; only background acquisition yields to demand.
          await routeReady;
          if (!isCurrent()) return;

          // Peripheral views acquire their existing queues only while they consume them.
          const inventories: InvalidateSync[] = [];
          if (this.readArtifactInventoryConsumers().length > 0) {
              this.selectArtifactRefresh(undefined, 'load');
              inventories.push(this.artifactsSync);
          }
          if (this.pluginAvailabilitySync.hasDemand()) inventories.push(this.pluginAvailabilitySync);
          for (const syncUnit of inventories) syncUnit.invalidateCoalesced();
          // Envelope repair is independent of the first Session snapshot. If Settings
          // failed its first attempt, let repair proceed while Settings retries.
          const repairsReady = coreFirstAttempts[0].status === 'rejected' ? routeReady : sessionsFirstAttempt;
          const wakeEnvelopeRepairs = () => {
              if (this.bootstrapEnvelopeRepairProfile !== repairProfile) return;
              this.bootstrapEnvelopeRepairProfile = null;
              if (!isCurrent()) return;
              const context = this.captureTeamEnvelopeRepairContext();
              if (!context) return;
              if (!repairProfile.candidates) {
                  this.invalidateTeamEnvelopeRepairs();
                  return;
              }
              const candidates = { ...repairProfile.candidates, ...repairProfile.changes };
              if (candidates.artifacts || candidates.tasks || candidates.savedSecrets || candidates.machinePresets) {
                  // An already queued live wake has broader authority than this bootstrap snapshot.
                  if (this.pendingResourceEnvelopeRepair === undefined) {
                      this.pendingResourceEnvelopeRepair = { scope: context.scope, candidates };
                  }
                  this.teamResourceEnvelopeSync.invalidateCoalesced();
              }
              if (candidates.teamLabels) this.teamLabelEnvelopeSync.invalidateCoalesced();
          };
          // No surface waits for a repair: it never starts beside the destination's first paint.
          void Promise.allSettled([repairsReady, whenLaunchUsable()]).then(() => {
              wakeEnvelopeRepairs();
              // A start with nothing new runs no changes catch-up, so it takes the pending due read itself.
              const context = isCurrent() ? this.captureTeamEnvelopeRepairContext() : null;
              if (context) this.takePendingSessionEnvelopeDueRead(context.scope, generation, context.isCurrent);
          });

          // Draft writes retry through their local outbox. Pending messages have their
          // own durable address index. Neither needs an Account draft collection read.
          fireAndForget(whenLaunchUsable().then(async () => {
              if (isCurrent()) await this.rearmSessionDraftWrites();
          }), { tag: 'Sync.rearmSessionDraftWrites' });
          await this.rearmPendingOutboxForActiveScope();
          if (this.serverScopeGeneration !== generation || this.credentials !== credentials) return;

        };

      private snapshotRefreshOnResume = async (opts: {
          mode: 'fallback' | 'long-offline';
          reason: string;
          shouldContinue?: () => boolean;
          signal?: AbortSignal;
      }): Promise<{ status: 'complete' | 'error' }> => {
          if (this.pauseController.isPaused()) {
              return { status: 'error' };
          }
          const credentials = this.credentials;
          const scopeIsCurrent = this.createServerScopeGuard();
          const manualGeneration = this.manualResumeGeneration;
          const isCurrent = () => scopeIsCurrent() && this.credentials === credentials
              && this.manualResumeGeneration === manualGeneration
              && !opts.signal?.aborted
              && (opts.shouldContinue?.() ?? true) && !this.pauseController.isPaused();
          await this.pauseController.waitUntilResumed();
          if (!credentials || !isCurrent()) {
              return { status: 'error' };
          }
          const embedScope = this.embedSessionScope;
          if (embedScope) {
              await this.refreshEmbedSessionSnapshot({ signal: opts.signal });
              return { status: isCurrent() && this.embedSessionScope === embedScope && embedScope.isCurrent() ? 'complete' : 'error' };
          }
          if (isEmbedWindowContext()) return { status: 'error' };
          this.metadataUpgradeDiscovery.invalidate();
          const recoveryTarget = this.getAppliedTransportTarget();
          if (recoveryTarget?.serverId) {
              this.sessionOrganizationRecovery = { target: recoveryTarget };
              publishHomeAccountChange(recoveryTarget.serverId, undefined, { source: 'snapshot' });
          }

          const invalidateBounded = async (syncUnit: InvalidateSync, timeoutMs: number) => {
              if (!isCurrent()) return { status: 'stopped' } as const;
              if (syncUnit === this.machinesSync) this.selectMachineRefresh();
              if (syncUnit === this.artifactsSync) this.selectArtifactRefresh();
              try {
                  return await syncUnit.invalidateAndAwait({ timeoutMs, signal: opts.signal });
              } catch (error) {
                  if (error instanceof SupersededOperationError && !isCurrent()) return { status: 'stopped' } as const;
                  throw error;
              }
          };

          const concurrencyLimit = this.syncTuning.resumeConcurrencyLimit;

          // Rebuild core lists first (sessions drives most downstream state).
          // A gap may have skipped Availability hints, so this read is complete.
          this.pluginAvailabilityProjectionHydrator.requireFullRefresh();
          const core = await runTasksWithLimit(
              [
                  () => invalidateBounded(this.sessionsSync, this.syncTuning.invalidateSyncAwaitTimeoutMs),
                  () => invalidateBounded(this.machinesSync, this.syncTuning.invalidateSyncAwaitTimeoutMs),
                  () => this.pluginAvailabilitySync.hasDemand()
                      ? invalidateBounded(this.pluginAvailabilitySync, this.syncTuning.invalidateSyncAwaitTimeoutMs)
                      : Promise.resolve({ status: 'completed' } as const),
                  async () => {
                      if (!isCurrent()) return { status: 'stopped' } as const;
                      const projects = await this.refreshProjectAccountRows(opts.signal, { fresh: true });
                      return { status: projects.status === 'ready' ? 'completed' : 'stopped' } as const;
                  },
              ],
              concurrencyLimit
          );
          if (!isCurrent() || core.some(outcome => outcome.status !== 'completed')) return { status: 'error' };

          await this.refreshSessionDraftRepositoryForSync({ forceSnapshotHydration: true });
          if (!isCurrent()) return { status: 'error' };

          // Catch up live transcript consumers, including a first read that failed while offline.
          // Hidden sessions keep their transcript state until they become visible or otherwise active.
          const activeTranscriptSessionIds: string[] = [];
          try {
              const sessions = storage.getState().sessions;
              for (const sessionId of Object.keys(sessions)) {
                  if (resolveSessionLiveConsumption(sessionId).isFullContentConsumer) {
                      activeTranscriptSessionIds.push(sessionId);
                  }
              }
          } catch {
              // ignore
          }

          const transcripts = await runTasksWithLimit(
              activeTranscriptSessionIds.map((sessionId) => async () => {
                  const outcome = await invalidateBounded(this.getOrCreateMessagesSync(sessionId), this.syncTuning.invalidateSyncAwaitTimeoutMs);
                  if (isCurrent() && outcome.status === 'completed') scmStatusSync.invalidate(sessionId);
                  return outcome;
              }),
              this.syncTuning.messageCatchUpConcurrencyLimit
          );
          if (!isCurrent() || transcripts.some(outcome => outcome.status !== 'completed')) return { status: 'error' };

          // Refresh the rest with bounded concurrency.
          const remaining = await runTasksWithLimit(
              [
                  () => invalidateBounded(this.artifactsSync, this.syncTuning.invalidateSyncAwaitTimeoutMs),
                  async () => {
                      if (!isCurrent() || this.deferUndemandedAutomationCatalogRefresh()) return { status: 'completed' } as const;
                      this.automationCatalogRefreshPending = true;
                      this.automationRunRefreshPending = true;
                      return invalidateBounded(this.automationsSync, this.syncTuning.invalidateSyncAwaitTimeoutMs);
                  },
                  () => invalidateBounded(this.todosSync, this.syncTuning.invalidateSyncAwaitTimeoutMs),
                  () => invalidateBounded(this.friendsSync, this.syncTuning.invalidateSyncAwaitTimeoutMs),
                  () => invalidateBounded(this.feedSync, this.syncTuning.invalidateSyncAwaitTimeoutMs),
                  () => invalidateBounded(this.settingsSync, this.syncTuning.invalidateSyncAwaitTimeoutMs),
                  () => invalidateBounded(this.profileSync, this.syncTuning.invalidateSyncAwaitTimeoutMs),
                  () => invalidateBounded(this.accountPetsSync, this.syncTuning.invalidateSyncAwaitTimeoutMs),
              ],
              concurrencyLimit
          );
          return { status: isCurrent() && remaining.every(outcome => outcome.status === 'completed') ? 'complete' : 'error' };
      };

    /**
     * `asOf` is when the caller's demand began (a focus whose refresh waited for interactions):
     * a full read completed within `staleMs` of that moment already answers it.
     */
    public refreshMachinesThrottled = async (params?: { staleMs?: number; force?: boolean; asOf?: number }) => {
        if (!this.credentials) return;
        const staleMs = params?.staleMs ?? 30_000;
        const force = params?.force ?? false;
        const now = Math.min(params?.asOf ?? Date.now(), Date.now());

        if (!force && (now - this.lastMachinesRefreshAt) < staleMs) {
            return;
        }

        if (this.machinesRefreshInFlight) {
            return this.machinesRefreshInFlight;
        }
        // An unforced refresh joins a full list read already in flight (the bootstrap census):
        // its answer is newer than the demand, so a second full read adds nothing.
        if (!force && this.fullMachinesReadInFlight) {
            return this.fullMachinesReadInFlight;
        }

        this.machinesRefreshInFlight = this.fetchMachines()
            .finally(() => {
                this.machinesRefreshInFlight = null;
            });

        return this.machinesRefreshInFlight;
    }

    public refreshSessions = async (options?: Readonly<{ awaitSessionListHydration?: boolean }>) => {
        if (options?.awaitSessionListHydration === true) {
            return this.fetchSessions({ awaitSessionListHydration: true, discoverMetadataUpgrades: true, refreshOrganization: true });
        }
        this.metadataUpgradeDiscovery.requestRefresh();
        return this.sessionsSync.invalidateAndAwait();
    }

    /**
     * Generic session metadata patching surface for feature modules that need to
     * atomically update the canonical metadata tuple.
     */
    public patchSessionMetadataWithRetry = async (
        sessionId: string,
        updater: SessionMetadataUpdateRequest<Metadata>,
        options?: Readonly<{
            serverId?: string | null;
            sessionExpectation?:
                SessionMetadataInactiveModelIntentExpectationV1;
            teamCredentialBinding?: SessionMetadataTeamCredentialBinding;
            mutationIntent?: 'rename_session';
            expectedMetadataRevision?: number;
            botPausedAt?: number | null;
            sentSecrets?: SessionSentSecretsUpdateV1;
            onMetadataCommitted?: (revision: number) => void;
            /** Reuse the key this share opened, bound to its exact served envelope. */
            openedSessionKey?: Pick<TransferableSessionKey, 'envelope' | 'dataKey'>;
            accountLifetime?: Pick<ServerAccountScopeLifetime, 'scope' | 'isCurrent'>;
            /** The admitted caller's request preparation applies to both captured reads and writes. */
            prepareRequest?: Parameters<typeof runWithServerRequestAuthorityForServerAccountScope>[0]['prepareRequest'];
            shouldContinue?: () => boolean;
        }>,
    ): Promise<void> => {
        const targetServerId = options?.accountLifetime?.scope.serverId ?? options?.serverId?.trim();
        if (!targetServerId) {
            await this.updateSessionMetadataWithRetry(sessionId, updater, options);
            return;
        }
        const lifetime = options?.accountLifetime;
        if (
            lifetime && (!lifetime.isCurrent()
            || (options?.serverId
                && !areServerProfileIdentifiersEquivalent(options.serverId, lifetime.scope.serverId))
            )
        ) {
            throw Object.assign(new Error('Session Account authority retired during metadata update'), {
                code: 'session_account_scope_retired',
            });
        }
        await runWithHomeCredentialRequestSignal(targetServerId, async credentialSignal => {
        await runWithServerRequestAuthorityForServerAccountScope({
            ...(lifetime ? { scope: lifetime.scope } : { serverId: targetServerId }),
            activeRequest: this.createSessionRequest(sessionId),
            ...(options?.prepareRequest ? { prepareRequest: options.prepareRequest } : {}),
        }, async (authority) => {
            const isCurrent = () => !credentialSignal.aborted
                && (!lifetime || (lifetime.isCurrent()
                    && areServerAccountScopesEqual(authority.scope, lifetime.scope)));
            const fencedAuthority: ServerAccountRequestAuthority = {
                ...authority,
                request: async (path, init) => {
                    if (!isCurrent()) throw Object.assign(new Error('Session Account authority retired during metadata update'), {
                        code: 'session_account_scope_retired',
                    });
                    const response = await authority.request(path, init);
                    if (!isCurrent()) throw Object.assign(new Error('Session Account authority retired during metadata update'), {
                        code: 'session_account_scope_retired',
                    });
                    return response;
                },
            };
            await this.updateSessionMetadataWithRetry(sessionId, updater, {
                ...options,
                serverId: authority.scope.serverId,
                accountLifetime: { scope: authority.scope, isCurrent },
                authority: fencedAuthority,
            });
        });
        });
    }

    /**
     * The owner's explicit request to move one historical (layout-0) Session to
     * the canonical owner/shared tuple without changing its content (PA-L2), so
     * the people it is shared with can read its shared projection. It runs the
     * same tuple owner, CAS and exact-Account fencing as any owner metadata edit;
     * an already-migrated Session commits nothing.
     */
    public migrateSessionMetadataOwnerLayout = async (
        sessionId: string,
        options?: Readonly<{
            serverId?: string | null;
            accountLifetime?: Pick<ServerAccountScopeLifetime, 'scope' | 'isCurrent'>;
        }>,
    ): Promise<void> => {
        await this.patchSessionMetadataWithRetry(sessionId, 'ownerMigration', options);
    }

    public refreshAutomations = async () => {
        return this.refreshAutomationsAndAwait();
    }

    /**
     * A clean catalog can answer another reader immediately. Changes observed with
     * no readers make the next open refresh it. Writers can request a fresh read.
     */
    public ensureAutomationsRead = async (options?: Readonly<{ signal?: AbortSignal; settleOnFirstAttempt?: boolean; forceRefresh?: boolean }>): Promise<void> => {
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (options?.forceRefresh) this.automationsSync.cutBackoff();
        if (!options?.forceRefresh && this.automationsReadForCredentials === this.credentials && this.credentials !== null
            && !(options?.settleOnFirstAttempt && this.automationsSync.hasPendingWork())) {
            await this.automationsSync.awaitQueue({ signal: options?.signal });
        } else {
            this.automationCatalogRefreshPending = true;
            await this.automationsSync.invalidateAndAwait({ coalesce: true, signal: options?.signal, settleOnFirstAttempt: options?.settleOnFirstAttempt });
        }
        // A private reader can join a summary request already on the wire.
        const privatePageNeeded = readAutomationDefinitionDetailsDemand(lifetime)
            && Object.values(storage.getState().automations).some(definition => definition.detail.kind === 'unloaded');
        if (privatePageNeeded) {
            this.automationCatalogRefreshPending = true;
            await this.automationsSync.invalidateAndAwait({ coalesce: true, signal: options?.signal, settleOnFirstAttempt: options?.settleOnFirstAttempt });
        }
    }

    private automationCatalogRequested(): boolean {
        return readAutomationCatalogDemand(captureActiveServerAccountScopeLifetime())
            || this.automationsSync.hasPendingWork();
    }

    private deferUndemandedAutomationCatalogRefresh(): boolean {
        if (this.automationCatalogRequested()) return false;
        this.automationsReadForCredentials = null;
        return true;
    }

    private requestAutomationsRefresh(options?: AutomationRefreshOptions, coalesced = false, cursor?: number): void {
        const effectiveCursor = typeof cursor === 'number' && Number.isFinite(cursor) && cursor > 0 ? cursor : options?.maxCursor;
        if (options?.runsOnly) {
            // Direct Workflow Runs carry automationId: null and have no Automation Run history.
            if (options.automationId === null) return;
            const demandedRunIds = readAutomationRunHistoryDemand(captureActiveServerAccountScopeLifetime());
            if (typeof options.automationId === 'string') {
                if (!demandedRunIds.includes(options.automationId)) return;
                this.pendingAutomationRunRefreshIds.add(options.automationId);
            } else {
                if (demandedRunIds.length === 0) return;
                this.automationRunRefreshPending = true;
            }
            if (typeof effectiveCursor === 'number' && effectiveCursor > 0) {
                this.automationFullRefreshRequestedCursor = Math.max(this.automationFullRefreshRequestedCursor, effectiveCursor);
            }
            // InvalidateSync collapses 1..N bursty Run events into the active run or one trailing pass,
            // while still preserving a trailing Run refresh when a summary-only read is in flight.
            this.automationsSync.invalidate();
            return;
        }
        if (this.deferUndemandedAutomationCatalogRefresh()) return;
        if (typeof effectiveCursor === 'number' && effectiveCursor > 0) {
            this.automationRefreshRequestedCursor = Math.max(this.automationRefreshRequestedCursor, effectiveCursor);
            if (!options?.summariesOnly) {
                this.automationFullRefreshRequestedCursor = Math.max(this.automationFullRefreshRequestedCursor, effectiveCursor);
            }
        }
        this.automationCatalogRefreshPending = true;
        if (!options?.summariesOnly) this.automationRunRefreshPending = true;
        const activeWalk = this.getActiveFocusedAutomationWalk();
        if (activeWalk) {
            activeWalk.entry.stale = true;
            return;
        }
        // A Run wake during a summary-only HTTP read requires the existing trailing
        // pass; coalescing it into that weaker read would silently lose freshness.
        if (coalesced && options?.summariesOnly) this.automationsSync.invalidateCoalesced();
        else this.automationsSync.invalidate();
    }

    private refreshAutomationsAndAwait(options?: AutomationRefreshOptions, signal?: AbortSignal): Promise<void> {
        if (typeof options?.maxCursor === 'number' && options.maxCursor > 0) {
            if (!options?.runsOnly) {
                this.automationRefreshRequestedCursor = Math.max(this.automationRefreshRequestedCursor, options.maxCursor);
            }
            if (!options?.summariesOnly) {
                this.automationFullRefreshRequestedCursor = Math.max(this.automationFullRefreshRequestedCursor, options.maxCursor);
            }
        }
        if (!options?.runsOnly) this.automationCatalogRefreshPending = true;
        if (!options?.summariesOnly) this.automationRunRefreshPending = true;
        const activeWalk = this.getActiveFocusedAutomationWalk();
        if (activeWalk) {
            activeWalk.entry.stale = true;
            const walkPromise = activeWalk.entry.promise;
            if (!signal) return walkPromise.then(() => undefined);
            return new Promise<void>((resolve, reject) => {
                if (signal.aborted) {
                    reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
                    return;
                }
                const onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
                signal.addEventListener('abort', onAbort, { once: true });
                walkPromise.then(
                    () => { signal.removeEventListener('abort', onAbort); resolve(); },
                    error => { signal.removeEventListener('abort', onAbort); reject(error); },
                );
            });
        }
        return this.automationsSync.invalidateAndAwait({ signal });
    }

    /**
     * Continue the one Account-scoped Automation definition window. The
     * store's exact-cursor-and-traversal writer rejects a response if
     * refresh/account movement replaced that continuation while this request
     * was in flight.
     */
    public loadMoreAutomations = async (expectedCursor: string,
        options?: Readonly<{ until?: (definitions: readonly AutomationDefinition[]) => boolean }>): Promise<{ nextCursor: string | null }> => {
        const { requestContext, shouldContinue } = this.prepareAppliedAutomationExecution();
        const lifetime = captureActiveServerAccountScopeLifetime();
        let nextCursor: string | null = expectedCursor;
        const unavailable: AutomationDefinitionUnavailableRow[] = [];
        try {
            do {
                let pageDefinitions: readonly AutomationDefinition[] = [];
                const expectedTraversalToken = this.automationDefinitionTraversalToken;
                const result = await fetchAndApplyAutomations({
                    credentials: this.credentials,
                    cursor: nextCursor,
                    includePrivateDefinitions: readAutomationDefinitionDetailsDemand(lifetime),
                    traversalToken: expectedTraversalToken ?? undefined,
                    requestContext,
                    shouldContinue,
                    applyAutomations: (automations, cursor, options) => {
                        const deferIntermediatePublish = this.getActiveFocusedAutomationWalk() !== null;
                        return storage.getState().applyAutomations(automations, cursor,
                            deferIntermediatePublish ? { ...options, deferIntermediatePublish: true } : options);
                    },
                    appendAutomations: (cursor, traversalToken, automations, nextCursor, options) => {
                        pageDefinitions = automations;
                        const deferIntermediatePublish = this.getActiveFocusedAutomationWalk() !== null;
                        return storage.getState().appendAutomations(cursor, traversalToken, automations, nextCursor,
                            deferIntermediatePublish ? { ...options, deferIntermediatePublish: true } : options);
                    },
                });
                if (this.automationDefinitionTraversalToken === expectedTraversalToken) {
                    this.automationDefinitionTraversalToken = result.traversalToken;
                }
                unavailable.push(...result.unavailableAutomations ?? []);
                nextCursor = result.nextCursor;
                if (!shouldContinue() || !options?.until || options.until(pageDefinitions)) break;
            } while (nextCursor);
            if (shouldContinue() && lifetime) {
                // A continuation adds its unreadable rows to the ones page one already named.
                const prior = storage.getState().automationDefinitionRead;
                const named = prior?.lifetime === lifetime && prior.result.kind === 'available' ? prior.result.unavailableAutomations ?? [] : [];
                const added = unavailable.filter(row => row.id === null || !named.some(entry => entry.id === row.id));
                storage.getState().setAutomationDefinitionRead({ lifetime, result: availableAutomationDefinitionRead([...named, ...added]) });
            }
            return { nextCursor };
        } catch (error) {
            if (shouldContinue() && lifetime) this.recordAutomationDefinitionReadFailure(lifetime, error);
            throw error;
        }
    }

    private recordAutomationDefinitionReadFailure(lifetime: ServerAccountScopeLifetime, error: unknown): void {
        storage.getState().setAutomationDefinitionRead({ lifetime,
            result: { kind: 'unavailable', reason: error instanceof HappyError
                ? { code: error.code ?? 'action_failed', ...(error.status === undefined ? {} : { status: error.status }),
                    ...(error.failureCause ? { failureCause: error.failureCause } : {}) }
                : { code: error !== null && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
                    ? error.code : 'action_failed' } } });
    }

    private focusedAutomationDetailsWalks = new WeakMap<
        ServerAccountScopeLifetime,
        {
            promise: Promise<readonly AutomationDefinitionDetail[] | null>;
            forceRefresh: boolean;
            paging: boolean;
            stale: boolean;
        }
    >();

    private getActiveFocusedAutomationWalk(): Readonly<{
        lifetime: ServerAccountScopeLifetime;
        entry: {
            promise: Promise<readonly AutomationDefinitionDetail[] | null>;
            forceRefresh: boolean;
            paging: boolean;
            stale: boolean;
        };
    }> | null {
        const activeLifetime = captureActiveServerAccountScopeLifetime();
        if (!activeLifetime?.isCurrent()) return null;
        const entry = this.focusedAutomationDetailsWalks.get(activeLifetime);
        if (!entry || !entry.paging) return null;
        return { lifetime: activeLifetime, entry };
    }

    /**
     * Single canonical walker for the focused Account's complete unfiltered Automation detail census.
     * Coalesces concurrent readers (including syncAutomations mid-walk) onto one `fetchAndApplyAutomations`
     * traversal and drains remaining pages via `loadMoreAutomations`. If a trigger-affecting change
     * arrives mid-walk, the current traversal finishes cleanly and runs one coalesced trailing walk.
     */
    public ensureCompleteFocusedAutomationDetails = async (
        lifetime: ServerAccountScopeLifetime,
        options?: Readonly<{ forceRefresh?: boolean; signal?: AbortSignal }>,
    ): Promise<readonly AutomationDefinitionDetail[] | null> => {
        throwIfAborted(options?.signal);
        const activeLifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime.isCurrent() || !activeLifetime?.isCurrent()
            || !areServerAccountScopesEqual(lifetime.scope, activeLifetime.scope)) {
            return null;
        }
        const forceRefresh = options?.forceRefresh === true;
        const existing = this.focusedAutomationDetailsWalks.get(activeLifetime);
        if (!forceRefresh && !existing) {
            const complete = storage.getState().readCompleteFocusedAutomationDetails(activeLifetime);
            if (complete !== null) return complete;
        }
        const credentials = this.credentials;
        const target = this.getAppliedTransportTarget();
        if (!credentials || !target
            || !areServerProfileIdentifiersEquivalent(target.serverId, lifetime.scope.serverId)) {
            return null;
        }
        if (forceRefresh) this.automationsSync.cutBackoff();
        let walkPromise: Promise<readonly AutomationDefinitionDetail[] | null>;
        if (existing) {
            if (forceRefresh && !existing.forceRefresh) {
                existing.forceRefresh = true;
                existing.stale = true;
            }
            walkPromise = existing.promise;
        } else {
            const entry = {
                promise: Promise.resolve<readonly AutomationDefinitionDetail[] | null>(null),
                forceRefresh,
                paging: false,
                stale: false,
            };
            this.focusedAutomationDetailsWalks.set(activeLifetime, entry);
            const run = (async (): Promise<readonly AutomationDefinitionDetail[] | null> => {
                const releaseDemand = retainAutomationDefinitionDetailsDemand(activeLifetime);
                try {
                    const isStillCurrent = () => activeLifetime.isCurrent() && this.credentials === credentials;
                    let runTrailing = false;
                    do {
                        entry.paging = true;
                        try {
                            if (runTrailing || entry.forceRefresh) {
                                this.automationCatalogRefreshPending = true;
                                await this.automationsSync.invalidateAndAwait({ settleOnFirstAttempt: true });
                            } else if (this.automationsSync.hasPendingWork()) {
                                this.automationCatalogRefreshPending = true;
                                await this.automationsSync.invalidateAndAwait({ coalesce: true, settleOnFirstAttempt: true });
                            } else if (this.automationsReadForCredentials !== credentials
                                || (storage.getState().automationDefinitionNextCursor === null
                                    && storage.getState().readCompleteFocusedAutomationDetails(activeLifetime) === null)) {
                                this.automationCatalogRefreshPending = true;
                                await this.automationsSync.invalidateAndAwait({ coalesce: true, settleOnFirstAttempt: true });
                            }
                            if (!isStillCurrent()) return null;
                            const currentStore = storage.getState();
                            const traversedRows = currentStore.automationDefinitionTraversal?.automations ?? currentStore.automations;
                            const needsPrivatePageOne = Object.values(traversedRows).some(d => d.detail.kind === 'unloaded')
                                || (currentStore.automationDefinitionNextCursor === null
                                    && currentStore.readCompleteFocusedAutomationDetails(activeLifetime) === null);
                            if (needsPrivatePageOne) {
                                this.automationCatalogRefreshPending = true;
                                await this.automationsSync.invalidateAndAwait({ coalesce: true, settleOnFirstAttempt: true });
                            }
                            while (isStillCurrent()) {
                                const nextCursor = storage.getState().automationDefinitionNextCursor;
                                if (!nextCursor) break;
                                const page = await this.loadMoreAutomations(nextCursor);
                                if (!page.nextCursor) break;
                            }
                        } finally {
                            entry.paging = false;
                        }
                        if (!isStillCurrent()) return null;
                        if (entry.stale) {
                            entry.stale = false;
                            runTrailing = true;
                        } else {
                            runTrailing = false;
                        }
                    } while (runTrailing);
                    if (!isStillCurrent()) return null;
                    return storage.getState().readCompleteFocusedAutomationDetails(activeLifetime);
                } finally {
                    entry.paging = false;
                    if (this.focusedAutomationDetailsWalks.get(activeLifetime) === entry) {
                        this.focusedAutomationDetailsWalks.delete(activeLifetime);
                    }
                    releaseDemand();
                    if (entry.stale && activeLifetime.isCurrent()) {
                        entry.stale = false;
                        this.automationCatalogRefreshPending = true;
                        this.automationsSync.invalidate();
                    }
                }
            })();
            entry.promise = run;
            walkPromise = run;
        }
        const signal = options?.signal;
        if (!signal) return walkPromise;
        return new Promise<readonly AutomationDefinitionDetail[] | null>((resolve, reject) => {
            if (signal.aborted) {
                reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
                return;
            }
            const onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            signal.addEventListener('abort', onAbort, { once: true });
            walkPromise.then(
                value => { signal.removeEventListener('abort', onAbort); resolve(value); },
                error => { signal.removeEventListener('abort', onAbort); reject(error); },
            );
        });
    }

    /** Account-scoped Automation settings stay direct: their server owner is not another UI cache. */
    public async getAutomationSettings(): Promise<AutomationV3Settings> {
        const credentials = this.credentials;
        if (!credentials) {
            throw new Error('Not authenticated');
        }
        const { requestContext, shouldContinue } = this.prepareAppliedAutomationExecution();
        const settings = await getAutomationSettings(credentials, requestContext);
        if (!shouldContinue()) {
            throw new Error('Automation server-account scope changed');
        }
        return settings;
    }

    /** The server validates and owns the complete Automation settings record. */
    public async updateAutomationSettings(input: AutomationV3Settings): Promise<AutomationV3Settings> {
        const credentials = this.credentials;
        if (!credentials) {
            throw new Error('Not authenticated');
        }
        const { requestContext, shouldContinue } = this.prepareAppliedAutomationExecution();
        const settings = await updateAutomationSettings(credentials, input, requestContext);
        if (!shouldContinue()) {
            throw new Error('Automation server-account scope changed');
        }
        return settings;
    }

    /**
     * Clear-history keeps server eligibility authoritative, then re-seeds the
     * incumbent first Run window so active/non-eligible rows remain visible.
     */
    public async clearAutomationRunHistory(automationId: string): Promise<AutomationV3ClearRunHistoryResponse> {
        const credentials = this.credentials;
        if (!credentials) {
            throw new Error('Not authenticated');
        }
        const { requestContext, shouldContinue } = this.prepareAppliedAutomationExecution();
        const result = await clearAutomationRunHistory(credentials, automationId, requestContext);
        if (!shouldContinue()) {
            throw new Error('Automation server-account scope changed');
        }
        await this.fetchAutomationRuns(automationId);
        if (!shouldContinue()) {
            throw new Error('Automation server-account scope changed');
        }
        return result;
    }

    public async readLatestAutomationRuns(lifetime: ServerAccountScopeLifetime, limit: number, signal?: AbortSignal, cursor?: string): Promise<AutomationV3RunListResponse> {
        // The unfiltered history only includes Runs for listed Automations.
        // The Account's complete empty catalog answers this window too.
        const credentials = this.credentials;
        if (credentials && lifetime === captureActiveServerAccountScopeLifetime()
            && Object.keys(storage.getState().automations).length === 0) {
            if (this.automationsReadForCredentials !== credentials) {
                try {
                    this.automationCatalogRefreshPending = true;
                    await this.automationsSync.invalidateAndAwait({ coalesce: true, settleOnFirstAttempt: true, signal });
                } catch (error) {
                    signal?.throwIfAborted();
                    if (!lifetime.isCurrent()) throw error;
                    console.warn('Automation catalog unavailable for Latest Runs', error instanceof Error ? error.name : 'unknown');
                }
            }
            signal?.throwIfAborted();
            if (this.credentials === credentials && this.automationsReadForCredentials === credentials
                && !this.automationsSync.hasPendingWork() && storage.getState().hasCompleteEmptyAutomationCatalog(lifetime)) {
                return { runs: [], nextCursor: null };
            }
        }
        const [{ captureLazyActionAccountContext }, { listAutomationDefinitionRuns }] = await Promise.all([
            import('@/sync/ops/actions/actionAccountContext'),
            import('@/sync/api/automations/apiAutomationRuns'),
        ]);
        const account = await captureLazyActionAccountContext(lifetime.scope.serverId, signal, undefined, lifetime.scope);
        try {
            return await listAutomationDefinitionRuns({ credentials: account.credentials, limit, cursor, signal,
                requestContext: { serverId: account.serverId, request: account.request, readTransport: account.readTransport,
                    assertCurrent: account.assertCurrent, accountLifetime: lifetime },
            });
        } finally {
            account.dispose();
        }
    }

    public async fetchAutomationRuns(
        automationId: string,
        limit: number = 20,
        cursor?: string,
    ): Promise<{ nextCursor: string | null }> {
        if (!this.credentials) {
            throw new Error('Not authenticated');
        }
        const { requestContext, shouldContinue } = this.prepareAppliedAutomationExecution();
        const expectedTraversalToken = cursor
            ? this.automationRunTraversalTokensByAutomationId.get(automationId) ?? null
            : null;
        const result = await fetchAndApplyAutomationRuns({
            credentials: this.credentials,
            automationId,
            limit,
            cursor,
            traversalToken: expectedTraversalToken ?? undefined,
            requestContext,
            shouldContinue,
            setAutomationRuns: (id, runs, nextCursor) => storage.getState().setAutomationRuns(id, runs, nextCursor),
            appendAutomationRuns: (id, expectedCursor, traversalToken, runs, nextCursor) =>
                storage.getState().appendAutomationRuns(id, expectedCursor, traversalToken, runs, nextCursor),
        });
        if (!shouldContinue()) {
            return { nextCursor: result.nextCursor };
        }
        if (cursor && this.automationRunTraversalTokensByAutomationId.get(automationId) !== expectedTraversalToken) {
            return { nextCursor: result.nextCursor };
        }
        if (result.traversalToken === null) {
            this.automationRunTraversalTokensByAutomationId.delete(automationId);
        } else {
            this.automationRunTraversalTokensByAutomationId.set(automationId, result.traversalToken);
        }
        return { nextCursor: result.nextCursor };
    }

    public async replaceAutomationAssignments(
        automationId: string,
        assignments: ReadonlyArray<import('@happier-dev/protocol/automations/automationApiV3').AutomationAssignmentInput>,
    ): Promise<AutomationDefinition> {
        if (!this.credentials) {
            throw new Error('Not authenticated');
        }
        const { requestContext, shouldContinue } = this.prepareAppliedAutomationExecution();
        const updated = await replaceAutomationDefinitionAssignments(this.credentials, automationId, assignments, requestContext);
        return this.projectAndUpsertAutomationDefinition(updated, shouldContinue, { replaceEqualRevision: true });
    }

    /**
     * Direct private read for a route/editor; list refreshes intentionally never call this. After a trigger-only
     * mutation (the same recipe revision, a new trigger revision) the read replaces the held detail.
     */
    public async refreshAutomationDefinitionDetail(
        automationId: string,
        options: Readonly<{ afterTriggerMutation?: boolean }> = {},
    ): Promise<AutomationDefinition | null> {
        if (!this.credentials) {
            throw new Error('Not authenticated');
        }
        const { requestContext, shouldContinue } = this.prepareAppliedAutomationExecution();
        try {
            return await this.readAndUpsertAutomationDefinition(automationId, requestContext, shouldContinue,
                options.afterTriggerMutation ? { replaceEqualRevision: true } : {});
        } catch (error) {
            if (!isAutomationApiErrorCode(error, 'automation_stored_content_unavailable') || !shouldContinue()) {
                throw error;
            }
            const current = storage.getState().automations[automationId];
            if (!current) {
                return null;
            }
            const unavailable = markAutomationDefinitionContentUnavailable(current);
            storage.getState().upsertAutomation(unavailable);
            return unavailable;
        }
    }

    public async getAutomationPluginEventEditSeed(
        automationId: string,
        triggerId: string,
        options: Readonly<{ accountLifetime?: ServerAccountScopeLifetime | null }> = {},
    ): Promise<PluginEventAutomationEditSeed | null> {
        return (await this.getAutomationPluginEventEditSeeds([{ automationId, triggerId }], undefined, options))?.[0] ?? null;
    }

    public async getHealthCheckMonitorPlacementEditSeed(
        automationId: string,
        triggerId: string,
        signal?: AbortSignal,
    ): Promise<HealthCheckMonitorPlacementEditSeed | null> {
        const seeds = await this.readAutomationPluginEventSeeds(
            [{ automationId, triggerId }], (definition, id, account) => readHealthCheckMonitorPlacementEditSeed(definition, id, account), signal,
        );
        return seeds?.[0] ?? null;
    }

    /** Reads both the edit seed and Always-On placement seed for one Check in a single pass. */
    public async getHealthCheckEditAndPlacementSeed(
        automationId: string,
        triggerId: string,
        signal?: AbortSignal,
    ): Promise<Readonly<{
        editSeed: PluginEventAutomationEditSeed | null;
        placementSeed: HealthCheckMonitorPlacementEditSeed | null;
    }> | null> {
        const seeds = await this.readAutomationPluginEventSeeds(
            [{ automationId, triggerId }],
            async (definition, id, account, reader) => ({
                editSeed: await reader.readEditSeed(definition, id),
                placementSeed: readHealthCheckMonitorPlacementEditSeed(definition, id, account),
            }),
            signal,
        );
        return seeds?.[0] ?? null;
    }

    /** Opens the candidates for one active editor disclosure with one fresh Account witness. */
    public async getAutomationPluginEventEditSeeds(
        candidates: readonly Readonly<{ automationId: string; triggerId: string }>[],
        signal?: AbortSignal,
        options: Readonly<{ accountLifetime?: ServerAccountScopeLifetime | null }> = {},
    ): Promise<readonly PluginEventAutomationEditSeed[] | null> {
        return this.readAutomationPluginEventSeeds(candidates, (definition, id, _account, reader) => reader.readEditSeed(definition, id),
            signal, options);
    }

    private async readAutomationPluginEventSeeds<T>(
        candidates: readonly Readonly<{ automationId: string; triggerId: string }>[],
        readSeed: (definition: AutomationDefinition, triggerId: string, access: PluginEventAutomationStoredContentAccess,
            reader: ReturnType<typeof createPluginEventAutomationPrivateDetailReader>) => T | null | Promise<T | null>,
        signal?: AbortSignal,
        options: Readonly<{ accountLifetime?: ServerAccountScopeLifetime | null }> = {},
    ): Promise<readonly T[] | null> {
        if (candidates.length === 0) return [];
        throwIfAborted(signal);
        const lifetime = options.accountLifetime;
        const execution = await this.prepareAutomationRouteExecution(
            lifetime && lifetime === captureActiveServerAccountScopeLifetime() ? {} : options,
        );
        const { credentials, shouldContinue, account: addressedAccount } = execution;
        const appliedContext: AutomationRequestContext = execution.requestContext;
        const serverUrl = addressedAccount?.endpointUrl ?? this.getAppliedTransportTarget()?.serverUrl;
        const assertCanDisclose = () => {
            throwIfAborted(signal);
            if (!shouldContinue() || (lifetime && !lifetime.isCurrent())) throw new Error('Automation server-account scope changed');
        };
        const requestContext: AutomationRequestContext = { ...appliedContext, accountLifetime: lifetime ?? appliedContext.accountLifetime,
            invocationSignal: signal };
        try {
            const reads: Array<{ definition: AutomationDefinition; triggerId: string }> = [];
            const addressedDefinitions = new Map<string, AutomationDefinition>();
            for (const { automationId, triggerId } of candidates) {
                assertCanDisclose();
                if (addressedAccount) {
                    let definition = addressedDefinitions.get(automationId);
                    if (!definition) {
                        const detail = await getAutomationDefinition(credentials, automationId, requestContext);
                        definition = createAutomationDefinitionFromDetail(detail);
                        addressedDefinitions.set(automationId, definition);
                    }
                    reads.push({ definition, triggerId });
                } else {
                    const current = storage.getState().automations[automationId];
                    const definition = current?.detail.kind === 'available' ? current
                        : await this.readAndUpsertAutomationDefinition(automationId, requestContext, shouldContinue);
                    reads.push({ definition, triggerId });
                }
            }
            assertCanDisclose();
            let accountCurrentness: Awaited<ReturnType<typeof fetchAccountEncryptionCurrentness>>;
            try {
                accountCurrentness = addressedAccount
                    ? await addressedAccount.readBorrowedAccountEncryptionCurrentness(signal)
                    : await fetchBorrowedAccountEncryptionCurrentness(credentials, {
                        request: appliedContext.request,
                        readTransport: appliedContext.readTransport,
                        signal,
                    });
            } catch {
                assertCanDisclose();
                return null;
            }
            assertCanDisclose();
            const opening = accountCurrentness.mode === 'e2ee' ? await resolveAccountScopedStorageContext(credentials, {
                usage: 'identity', readIdentity: async () => projectAccountEncryptionIdentity(accountCurrentness),
                serverId: requestContext.serverId, serverUrl, signal,
            }).catch(() => null) : null;
            assertCanDisclose();
            const account: PluginEventAutomationStoredContentAccess = opening ?? { mode: accountCurrentness.mode };
            const reader = createPluginEventAutomationPrivateDetailReader(account);
            try {
                const seeds: T[] = [];
                for (const { definition, triggerId } of reads) {
                    const seed = await readSeed(definition, triggerId, account, reader);
                    assertCanDisclose();
                    if (!seed) return null;
                    seeds.push(seed);
                }
                return seeds;
            } finally {
                reader.dispose();
            }
        } finally {
            execution.dispose();
        }
    }

    private async readAndUpsertAutomationDefinition(
        automationId: string,
        requestContext: AutomationRequestContext,
        shouldContinue: () => boolean,
        options: Readonly<{ replaceEqualRevision?: boolean }> = {},
    ): Promise<AutomationDefinition> {
        const credentials = this.credentials;
        if (!credentials) {
            throw new Error('Not authenticated');
        }
        const detail = await getAutomationDefinition(credentials, automationId, requestContext);
        return this.projectAndUpsertAutomationDefinition(detail, shouldContinue, options);
    }

    private async projectAndUpsertAutomationDefinition(
        detail: import('@happier-dev/protocol/automations/automationApiV3').AutomationDefinitionDetail,
        shouldContinue: () => boolean,
        options: Readonly<{ replaceEqualRevision?: boolean }> = {},
    ): Promise<AutomationDefinition> {
        if (!shouldContinue()) {
            throw new Error('Automation server-account scope changed');
        }
        return storage.getState().applyAutomationDefinitionDetail(detail, options);
    }

    public async deleteAutomation(automationId: string): Promise<void> {
        if (!this.credentials) {
            throw new Error('Not authenticated');
        }
        const { requestContext, shouldContinue } = this.prepareAppliedAutomationExecution();
        const deleted = await deleteAutomationDefinition(this.credentials, automationId, requestContext);
        if (!shouldContinue()) {
            throw new Error('Automation server-account scope changed');
        }
        storage.getState().removeAutomation(automationId, deleted.removedRevision);
    }

    /** Route-owned Automation reads may target a saved Home without changing active Sync custody. */
    private async prepareAutomationRouteExecution(
        options: Readonly<{ accountLifetime?: ServerAccountScopeLifetime | null }>,
    ) {
        const lifetime = options.accountLifetime;
        if (lifetime === undefined) {
            const credentials = this.credentials;
            if (!credentials) throw new Error('Not authenticated');
            const execution = this.prepareAppliedAutomationExecution();
            return {
                ...execution,
                credentials,
                account: null,
                dispose: () => {},
            };
        }
        if (!lifetime?.isCurrent()) throw new Error('Automation server-account scope changed');
        const controller = new AbortController();
        const retirement = lifetime.onRetire(() => controller.abort());
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        let account: Awaited<ReturnType<typeof captureLazyActionAccountContext>> | null = null;
        try {
            account = await captureLazyActionAccountContext(lifetime.scope.serverId, controller.signal);
            const capturedAccount = account;
            const shouldContinue = () => !controller.signal.aborted && lifetime.isCurrent()
                && capturedAccount.accountLifetime.isCurrent()
                && areServerAccountScopesEqual(lifetime.scope, capturedAccount.accountLifetime.scope);
            if (!shouldContinue()) throw new Error('Automation server-account scope changed');
            return {
                credentials: capturedAccount.credentials,
                requestContext: { request: capturedAccount.request, serverId: capturedAccount.serverId },
                shouldContinue,
                account: capturedAccount,
                dispose: () => { retirement.dispose(); capturedAccount.dispose(); },
            };
        } catch (error) {
            retirement.dispose();
            account?.dispose();
            throw error;
        }
    }

    /**
     * Opens one direct Run detail for its route only. Its Home's Account
     * currentness witness and key proof stay on the Sync owner; the resulting
     * private projection is never copied into the bounded Automation Run cache.
     */
    public async getAutomationRunDetailInspection(
        automationId: string,
        runId: string,
        options: Readonly<{ accountLifetime?: ServerAccountScopeLifetime | null; eventOnly?: boolean }> = {},
    ): Promise<AutomationRunDetailRouteInspection> {
        const execution = await this.prepareAutomationRouteExecution(options);
        const { credentials, requestContext, shouldContinue } = execution;
        const [{ captureLazyActionAccountContext }, { isCapturedActiveServerCredentialAdmitted }] = await Promise.all([
            import('@/sync/ops/actions/actionAccountContext'),
            import('@/sync/runtime/orchestration/connectionManager'),
        ]);
        const account = execution.account ?? await captureLazyActionAccountContext(requestContext.serverId).catch(() => null);
        const scopedAccount = execution.account ?? (account
            && isCapturedActiveServerCredentialAdmitted(requestContext.serverId, account.credentials, credentials) ? account : null);
        const scope = options.accountLifetime ?? (execution.account ? execution.account.accountLifetime : execution.requestContext.accountLifetime);
        const cancellation = new AbortController();
        const retirement = scope?.onRetire(() => cancellation.abort());
        const assertCurrent = () => {
            if (cancellation.signal.aborted || !shouldContinue()) throw new Error('Automation server-account scope changed');
        };
        try {
            assertCurrent();
            const detail = await getAutomationRunDetail(credentials, automationId, runId, {
                ...requestContext, invocationSignal: cancellation.signal,
            });
            assertCurrent();

            let accountCurrentness: Awaited<ReturnType<typeof fetchAccountEncryptionCurrentness>>;
            try {
                accountCurrentness = execution.account
                    ? await execution.account.readBorrowedAccountEncryptionCurrentness(cancellation.signal)
                    : await fetchBorrowedAccountEncryptionCurrentness(credentials, {
                        request: requestContext.request,
                        readTransport: execution.requestContext.readTransport,
                        signal: cancellation.signal,
                    });
            } catch {
                assertCurrent();
                return {
                    detail,
                    privateContent: createAutomationRunDetailPrivateContentCurrentnessUnavailable(detail),
                };
            }
            assertCurrent();

            let workflowResult: Parameters<typeof inspectAutomationRunDetailPrivateContent>[0]['workflowResult'];
            if (!options.eventOnly && detail.workflowRun && detail.resultEnvelope !== null && scopedAccount) {
                const account = scopedAccount;
                account.assertCurrent();
                const [{ createUiWorkflowAction }, { WorkflowRunGetResultV1Schema }] = await Promise.all([
                    import('@/sync/ops/actions/workflowActionDeps'),
                    import('@happier-dev/protocol/workflows/actionsV1'),
                ]);
                const opened = await createUiWorkflowAction({ account })({ actionId: 'workflow.run.get',
                    input: { runId: detail.workflowRun.workflowRunId, includeUsage: false },
                    context: { surface: 'ui', authority: 'present_user', serverId: account.serverId, runtimeAccountId: account.accountId },
                }).catch(() => null);
                account.assertCurrent();
                const parsed = WorkflowRunGetResultV1Schema.safeParse(opened);
                if (parsed.success) workflowResult = { accountId: account.accountId, detail: parsed.data };
            }
            const needsAccountMaterial = detail.triggerEvidenceEnvelope !== null
                || (!options.eventOnly && (detail.errorDetailEnvelope != null
                    || (!detail.workflowRun && (detail.executionInputEnvelope !== null || detail.resultEnvelope !== null))));
            const opening = accountCurrentness.mode === 'e2ee' && needsAccountMaterial
                ? await resolveAccountScopedStorageContext(scopedAccount?.credentials ?? credentials, {
                    usage: 'identity',
                    readIdentity: async () => projectAccountEncryptionIdentity(accountCurrentness),
                    serverId: requestContext.serverId,
                    ...(scopedAccount ? { serverUrl: scopedAccount.endpointUrl } : { encryption: null }),
                    signal: cancellation.signal,
                }).catch(() => null)
                : null;
            assertCurrent();
            const privateContent = await inspectAutomationRunDetailPrivateContent({
                detail,
                accountCurrentness,
                eventOnly: options.eventOnly,
                material: opening?.material ?? undefined,
                readPredecessorHistory: opening?.readPredecessorHistory,
                ...(workflowResult ? { workflowResult } : {}),
            });
            assertCurrent();
            return { detail, privateContent };
        } finally {
            retirement?.dispose();
            if (account !== execution.account) account?.dispose();
            execution.dispose();
        }
    }

    public getCredentials(): AuthCredentials | null {
        return this.credentials?.token ? this.credentials : null;
    }

    public getAccountEncryptionObservationBinding(credentials: AuthCredentials, serverId?: string): AccountEncryptionObservationBinding | null {
        const active = apiSocket.getAccountEncryptionObservationBinding(credentials);
        if (!serverId || active && areServerProfileIdentifiersEquivalent(active.serverId, serverId)) return active;
        return getConcurrentAccountEncryptionObservationBinding(serverId, credentials);
    }

    // Artifact methods
    /** Mounted surfaces own inventory demand independently of their initial-read readiness. */
    public observeArtifactInventory(scope: ServerAccountScope, selection?: ArtifactInventorySelection, options?: Readonly<{
        includeProvenance?: boolean;
        refreshOnAdmission?: boolean;
        onSettled?: (outcome: 'success' | 'failed') => void;
        /** This consumer needs only a leading window of its selection (see `fetchAndApplyArtifactsList`). */
        window?: ArtifactInventoryReadWindow;
    }>): () => void {
        if (Array.isArray(selection) && selection.length === 0) return () => {};
        // The store can publish this scope before restore finishes binding Sync.
        // Keep mounted demand; readArtifactInventoryConsumers admits acquisition
        // only after the exact Account is active, including bootstrap's refresh.
        const consumer = { scope, selection, includeProvenance: options?.includeProvenance === true, onSettled: options?.onSettled,
            window: options?.window };
        this.artifactInventoryConsumers.add(consumer);
        const current = areServerAccountScopesEqual(scope, this.pendingSettingsScope)
            && this.isArtifactInventoryReadCurrent(selection);
        if (current) {
            // Joining held rows settles only the newcomer; existing holders have no new fact.
            this.settleArtifactInventoryConsumers(scope, selection, 'success', [consumer]);
        } else if (options?.refreshOnAdmission) {
            // Only the admitted consumer's own selection may have missed a whole refresh while unmounted.
            this.selectArtifactInventoryRefresh([selection]);
            this.artifactsSync.invalidate();
        }
        return () => {
            this.artifactInventoryConsumers.delete(consumer);
            const remaining = this.readArtifactInventorySelections();
            let withdrawn = false;
            for (const refresh of this.artifactInventoryRefreshes) {
                if (!remaining.some(required => doesArtifactInventorySelectionCover(required, refresh.selection))) {
                    refresh.controller.abort();
                    withdrawn = true;
                }
            }
            // Withdrawing Browser must not restart a still-demanded approval census.
            // A shrunken full/union read does need a new attempt for its uncovered remainder.
            const uncovered = withdrawn ? remaining.filter(required => !this.artifactInventoryRefreshes.some(refresh =>
                !refresh.controller.signal.aborted && doesArtifactInventorySelectionCover(refresh.selection, required))) : [];
            if (uncovered.length > 0) {
                this.selectArtifactInventoryRefresh(uncovered);
                this.artifactsSync.invalidate();
            }
        };
    }

    private readArtifactInventoryConsumers() {
        return [...this.artifactInventoryConsumers].filter(consumer =>
            areServerAccountScopesEqual(consumer.scope, this.pendingSettingsScope));
    }

    private readArtifactInventorySelections(): readonly (ArtifactInventorySelection | undefined)[] {
        const consumers = this.readArtifactInventoryConsumers();
        if (consumers.length === 0) return [];
        if (consumers.some(consumer => consumer.selection === undefined)) return [undefined];
        const browser = consumers.some(consumer => consumer.selection === 'browserListed');
        const kinds = [...new Set(consumers.flatMap(consumer => typeof consumer.selection === 'object'
            && !isApprovalSessionInventorySelection(consumer.selection) && !isApprovalStateInventorySelection(consumer.selection)
            ? consumer.selection : []))].sort()
            .filter(kind => !browser || !doesArtifactInventorySelectionCover('browserListed', [kind]));
        const selections: ArtifactInventorySelection[] = browser ? ['browserListed'] : [];
        if (kinds.length > 0) selections.push(kinds);
        if (consumers.some(consumer => consumer.selection === 'inboxOpen')
            && !selections.some(selection => doesArtifactInventorySelectionCover(selection, 'inboxOpen'))) selections.push('inboxOpen');
        const sessions = new Set(consumers.flatMap(consumer => isApprovalSessionInventorySelection(consumer.selection)
            ? consumer.selection.approvalSessionIds : []));
        if (sessions.size > 0) selections.push({ approvalSessionIds: [...sessions].sort() });
        for (const consumer of consumers) if (isApprovalStateInventorySelection(consumer.selection)
            && !selections.some(selection => doesArtifactInventorySelectionCover(selection, consumer.selection))) selections.push(consumer.selection);
        return selections;
    }

    /** A selection is read as a window only while every consumer it serves needs just a window. */
    private readArtifactInventoryWindow(selection: ArtifactInventorySelection | undefined): ArtifactInventoryReadWindow | undefined {
        const served = this.readArtifactInventoryConsumers().filter(consumer => doesArtifactInventorySelectionCover(selection, consumer.selection));
        const windows = served.flatMap(consumer => consumer.window ? [consumer.window] : []);
        if (windows.length === 0 || windows.length !== served.length) return undefined;
        return {
            isSatisfied: read => windows.every(window => window.isSatisfied(read)),
            readFirstPageLimit: () => {
                const limits = windows.flatMap(window => {
                    const limit = window.readFirstPageLimit();
                    return limit === undefined ? [] : [limit];
                });
                return limits.length === windows.length ? Math.max(...limits) : undefined;
            },
        };
    }

    /** The read selection and every consumer selection it covers hold rows current as of its start. */
    private recordArtifactInventoryRead(selection: ArtifactInventorySelection | undefined, wholeRefreshesAtStart: number): void {
        const covered = [selection, ...this.readArtifactInventoryConsumers()
            .filter(consumer => doesArtifactInventorySelectionCover(selection, consumer.selection)).map(consumer => consumer.selection)];
        for (const read of covered) this.artifactInventoryReadAfterWholeRefresh.set(JSON.stringify(read ?? null), {
            selection: read, wholeRefreshes: wholeRefreshesAtStart,
        });
    }

    private settleArtifactInventoryConsumers(scope: ServerAccountScope | null, selection: ArtifactInventorySelection | undefined,
        outcome: 'success' | 'failed', consumers = this.readArtifactInventoryConsumers()): void {
        if (!scope || !areServerAccountScopesEqual(scope, this.pendingSettingsScope)) return;
        for (const consumer of consumers) {
            if (doesArtifactInventorySelectionCover(selection, consumer.selection)) {
                // A full structural census can still contain unreadable headers. It answers
                // full membership, not the browser's stricter private-policy classification.
                consumer.onSettled?.(outcome === 'success' && consumer.selection === 'browserListed'
                    && !isArtifactInventoryLoaded(storage.getState(), 'browserListed') ? 'failed' : outcome);
            }
        }
    }

    private selectArtifactRefresh(artifactIds?: readonly string[], kind: 'load' | 'refresh' = 'refresh'): void {
        if (artifactIds === undefined && kind === 'refresh') this.artifactInventoryWholeRefreshes += 1;
        if (artifactIds === undefined) this.artifactInventoryRefreshPending =
            kind === 'refresh' || this.artifactInventoryRefreshPending === 'refresh' ? 'refresh' : 'load';
        else for (const id of artifactIds) this.artifactRefreshIds.add(id);
    }

    /** An unfinished acquisition covering `selection` in the active scope, if any. */
    private hasUnfinishedArtifactInventory(selection: ArtifactInventorySelection | undefined): boolean {
        return [...this.artifactInventoryUnfinished].some(read => !read.signal?.aborted && read.generation === this.serverScopeGeneration
            && areServerAccountScopesEqual(read.scope, this.pendingSettingsScope) && doesArtifactInventorySelectionCover(read.selection, selection));
    }

    /** A finished read covering `selection`, with no refresh of everything asked for since. */
    private isArtifactInventoryReadCurrent(selection: ArtifactInventorySelection | undefined): boolean {
        return [...this.artifactInventoryReadAfterWholeRefresh.values()].some(read =>
            read.wholeRefreshes === this.artifactInventoryWholeRefreshes
            && doesArtifactInventorySelectionCover(read.selection, selection));
    }

    /** Known: exhausted, or every consumer's window already holds over the stored rows. */
    private isArtifactInventoryKnown(selection: ArtifactInventorySelection | undefined): boolean {
        const state = storage.getState();
        // An Approval selection has no loaded flag of its own; its finished read says so.
        if (isArtifactInventoryLoaded(state, selection) || this.isArtifactInventoryReadCurrent(selection)) return true;
        const window = this.readArtifactInventoryWindow(selection);
        return window !== undefined && window.isSatisfied(Object.values(selectArtifactInventoryRows(state, selection)));
    }

    /**
     * A mounted surface asks the queue for its census: read while unknown, or refreshed when the surface
     * opens as the intent to refresh a known one. Either joins an unfinished read of it (the scope's
     * first acquisition, another surface's) instead of starting a second one from the first page.
     */
    public requestArtifactInventoryRead(selection?: ArtifactInventorySelection): void {
        if (this.isArtifactInventoryKnown(selection)) this.selectArtifactInventoryRefresh([selection]);
        else this.artifactInventoryLoadTargets.push(selection);
        this.artifactsSync.invalidate();
    }

    private selectArtifactInventoryRefresh(selections: readonly (ArtifactInventorySelection | undefined)[]): void {
        this.artifactInventoryRefreshTargets.push(...selections);
    }

    private refreshArtifacts = async (): Promise<void> => {
        const generation = this.serverScopeGeneration;
        const ids = this.artifactRefreshIds;
        const inventory = this.artifactInventoryRefreshPending;
        const targets = this.artifactInventoryRefreshTargets;
        const loads = this.artifactInventoryLoadTargets;
        this.artifactRefreshIds = new Set();
        this.artifactInventoryRefreshPending = false;
        this.artifactInventoryRefreshTargets = [];
        this.artifactInventoryLoadTargets = [];
        const refreshes: Promise<void>[] = [];
        if (inventory || targets.length > 0 || loads.length > 0) refreshes.push(this.refreshDemandedArtifactInventories(
            { all: inventory, targets, loads }).catch(error => {
            if (this.serverScopeGeneration === generation) {
                if (inventory) this.selectArtifactRefresh(undefined, inventory);
                this.selectArtifactInventoryRefresh(targets);
                this.artifactInventoryLoadTargets.push(...loads);
            }
            throw error;
        }));
        if (ids.size > 0) refreshes.push(this.refreshArtifactsByIds([...ids], { includeApprovalBodies: true }).catch(error => {
            if (this.serverScopeGeneration === generation) this.selectArtifactRefresh([...ids]);
            throw error;
        }));
        const results = await Promise.allSettled(refreshes);
        for (const result of results) if (result.status === 'rejected') throw result.reason;
    };

    /**
     * A `refresh` of everything re-reads every demanded census. Otherwise the run reads the demanded
     * acquisitions covering `targets` (admitted consumers) and `loads` (still-unknown surfaces), never
     * one already being read. The scope's first `load` adds unknown selections without replacing explicit refreshes.
     */
    private refreshDemandedArtifactInventories = async (request: Readonly<{
        all: false | 'load' | 'refresh';
        targets: readonly (ArtifactInventorySelection | undefined)[];
        loads: readonly (ArtifactInventorySelection | undefined)[];
    }>): Promise<void> => {
        const demanded = this.readArtifactInventorySelections();
        const covers = (wanted: readonly (ArtifactInventorySelection | undefined)[], selection: ArtifactInventorySelection | undefined) =>
            wanted.some(target => doesArtifactInventorySelectionCover(selection, target));
        const selections = request.all === 'refresh' ? demanded : demanded.filter(selection =>
            !this.hasUnfinishedArtifactInventory(selection) && (covers(request.targets, selection)
                || ((request.all === 'load' || covers(request.loads, selection)) && !this.isArtifactInventoryKnown(selection))));
        if (selections.length === 0) return;
        // Browser covers ordinary kinds, not the Inbox's private families. Both acquisitions
        // stay in the existing queue, with independent cancellation for their real consumers.
        const refreshes = selections.map(selection => ({ controller: new AbortController(), selection }));
        this.artifactInventoryRefreshes = refreshes;
        try {
            const results = await Promise.allSettled(refreshes.map(async refresh => {
                try {
                    await this.fetchArtifactsList({ selection: refresh.selection, signal: refresh.controller.signal });
                } catch (error) {
                    // Only this acquisition's withdrawal settles its cancellation.
                    if (!refresh.controller.signal.aborted) throw error;
                }
            }));
            for (const result of results) if (result.status === 'rejected') throw result.reason;
        } finally {
            if (this.artifactInventoryRefreshes === refreshes) this.artifactInventoryRefreshes = [];
        }
    };

    public fetchArtifactsList = async (options?: Readonly<{ selection?: ArtifactInventorySelection; kinds?: readonly string[]; browserListed?: true; signal?: AbortSignal }>): Promise<void> => {
        if (!this.credentials) return;
        const shouldContinue = this.createServerScopeGuard();
        const inventoryScope = getActiveServerAccountScope();
        const selection = options?.selection ?? (options?.browserListed ? 'browserListed' : options?.kinds);
        let inventoryReadStartedWith = storage.getState().artifacts;
        const inventorySelectionReadStartedWith = selectArtifactInventoryRows(storage.getState(), selection);
        const unfinished = { generation: this.serverScopeGeneration, scope: inventoryScope, selection, signal: options?.signal };
        const wholeRefreshesAtStart = this.artifactInventoryWholeRefreshes;
        this.artifactInventoryUnfinished.add(unfinished);
        try { const outcome = await this.withArtifactReadAuthority(options?.signal, params => fetchAndApplyArtifactsList({
            ...params,
            ...artifactInventorySelectionOptions(selection),
            // Read the current demand before and after each page. A row view can open or
            // close while the physical page is in flight.
            ...(selection !== undefined ? {
                readFirstPageLimit: () => this.readArtifactInventoryWindow(selection)?.readFirstPageLimit(),
            } : {}),
            inventoryScope,
            inventoryReadStartedWith,
            inventorySelectionReadStartedWith,
            getCurrentArtifacts: () => storage.getState().artifacts,
            changesPageLimit: this.syncTuning.changesPageLimit,
            hydrateArtifacts: artifacts => {
                storage.getState().applyArtifacts(artifacts);
                inventoryReadStartedWith = storage.getState().artifacts;
            },
            includeProvenance: this.readArtifactInventoryConsumers().some(consumer => consumer.includeProvenance
                && doesArtifactInventorySelectionCover(selection, consumer.selection)),
            shouldContinue: () => shouldContinue() && !params.signal?.aborted,
            applyArtifacts: (artifacts, source) => {
                storage.getState().applyArtifacts(artifacts,
                    source !== undefined ? inventoryReadStartedWith : undefined, selection, source);
                // Publication proves this selected acquisition; a resolved no-op does not. Initial
                // readiness may cancel the opening effect before independent bodies finish.
                if ((source === 'inventory' || source === 'unreadable' && selection !== 'browserListed')
                    && shouldContinue() && !params.signal?.aborted) {
                    this.settleArtifactInventoryConsumers(inventoryScope, selection, 'success');
                    this.recordArtifactInventoryRead(selection, wholeRefreshesAtStart);
                }
            },
        }));
        // A satisfied window settles its consumers like a published acquisition, without certifying membership.
        if (outcome === 'windowed' && shouldContinue() && !options?.signal?.aborted) {
            this.settleArtifactInventoryConsumers(inventoryScope, selection, 'success');
        }
        } catch (error) {
            if (shouldContinue() && !options?.signal?.aborted) {
                this.settleArtifactInventoryConsumers(inventoryScope, selection, 'failed');
            }
            throw error;
        } finally { this.artifactInventoryUnfinished.delete(unfinished); }
    }

    public async fetchArtifactWithBody(artifactId: string, options?: Readonly<{
        fresh?: boolean;
        expectedScope?: ServerAccountScope;
        signal?: AbortSignal;
        prepareRecipientKeys?: boolean;
    }>): Promise<DecryptedArtifact | null> {
        if (!this.credentials) return null;
        return this.withArtifactReadAuthority(options?.signal, params => fetchArtifactWithBodyFromApi({
            ...params, artifactId, fresh: options?.fresh, prepareRecipientKeys: options?.prepareRecipientKeys,
        }), options?.expectedScope);
    }

    /** Exact header demand and Account-change repair share the same batch/decode/publication owner. */
    public refreshArtifactsByIds(artifactIds: readonly string[], options?: Readonly<{
        signal?: AbortSignal;
        includeApprovalBodies?: boolean;
    }>): Promise<void> {
        const exactIds = Array.from(new Set(artifactIds.map(id => id.trim()).filter(Boolean))).sort();
        if (exactIds.length === 0) return Promise.resolve();
        return this.withArtifactReadAuthority(options?.signal, params => fetchAndApplyArtifactChanges({
            ...params,
            artifactIds: exactIds,
            hasApprovalBodyDemand: options?.includeApprovalBodies ? this.artifactBodyRetention.isRetained : undefined,
            getCurrentArtifacts: () => storage.getState().artifacts,
            applyArtifacts: storage.getState().applyArtifacts,
            deleteArtifact: storage.getState().deleteArtifact,
        }));
    }

    /** Finite body demand for headers already held in the active Account inventory. */
    public async hydrateArtifactBodies(
        artifactIds: readonly string[],
        lifetime: ServerAccountScopeLifetime,
        signal?: AbortSignal,
    ): Promise<void> {
        if (!this.credentials || !lifetime.isCurrent()) return;
        const held = storage.getState().artifacts;
        const pending = artifactIds.filter(id => held[id] && held[id].body === undefined).sort();
        if (pending.length === 0) return;
        await this.artifactBodyHydrations.run(resolveAuthCredentialsScopeKey(this.credentials), pending, async (ids, sharedSignal) => {
            const results = await this.withArtifactReadAuthority(sharedSignal, params => fetchAndApplyArtifactBodies({
                ...params, artifactIds: ids,
                applyArtifacts: artifacts => {
                    const state = storage.getState();
                    // A body read must not recreate inventory membership withdrawn while it was in flight.
                    const stillHeld = artifacts.filter(artifact => state.artifacts[artifact.id] !== undefined);
                    if (stillHeld.length > 0) state.applyArtifacts(stillHeld);
                },
            }), lifetime.scope);
            return new Map(results.map((result, index) => [ids[index]!, result]));
        }, { scope: lifetime, signal });
    }

    /** A mounted transcript demands bodies only for its own linked approval headers. */
    public hydrateSessionApprovalArtifacts(serverId: string, artifactIds: readonly string[]): Promise<void> {
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime || !this.credentials || !areServerProfileIdentifiersEquivalent(lifetime.scope.serverId, serverId)) return Promise.resolve();
        const pendingIds = artifactIds.filter(id => storage.getState().artifacts[id]?.body === undefined).sort();
        if (pendingIds.length === 0) return Promise.resolve();
        const credentialScope = resolveAuthCredentialsScopeKey(this.credentials);
        // Register the known demand before authority acquisition (including Web Locks)
        // can spread its readers across separate tasks.
        return this.artifactBodyHydrations.run(credentialScope, pendingIds, async (ids, sharedSignal, publish) => {
            const pending = new Set(ids);
            const results = new Map<string, PromiseSettledResult<void>>();
            const controller = new AbortController();
            const cancel = () => { controller.abort(); hydration.stop(); };
            const hydration = new InvalidateSync(async () => {
                if (!lifetime.isCurrent()) return;
                const selectedIds = [...pending];
                const attempt = await this.withArtifactReadAuthority(controller.signal, params => fetchAndApplyArtifactBodies({
                    ...params, artifactIds: selectedIds,
                    applyArtifacts: storage.getState().applyArtifacts,
                }));
                if (controller.signal.aborted || !lifetime.isCurrent()) return;
                const completed = new Map<string, PromiseSettledResult<void>>();
                let retry: PromiseRejectedResult | undefined;
                for (const [index, result] of attempt.entries()) {
                    if (result.status === 'rejected' && shouldRetrySyncInvalidation(result.reason)) {
                        retry ??= result;
                        continue;
                    }
                    const id = selectedIds[index]!;
                    pending.delete(id);
                    results.set(id, result);
                    completed.set(id, result);
                }
                publish(completed);
                if (retry) throw retry.reason;
            }, {
                pause: this.pauseController,
                backoff: {
                    minDelayMs: this.syncTuning.invalidateSyncBackoffMinDelayMs,
                    maxDelayMs: this.syncTuning.invalidateSyncBackoffMaxDelayMs,
                    maxFailureCount: 'infinite',
                },
                shouldRetry: (error: unknown) => !sharedSignal.aborted && lifetime.isCurrent() && shouldRetrySyncInvalidation(error),
                onRetryFailure: (error: unknown) => log.log(`Approval artifact hydration retry: ${error}`),
            });
            sharedSignal.addEventListener('abort', cancel, { once: true });
            const retirement = lifetime.onRetire(cancel);
            try {
                if (sharedSignal.aborted) cancel();
                await hydration.invalidateAndAwait();
                // Retirement has always settled hydration without publishing stale rows.
                for (const id of pending) results.set(id, { status: 'fulfilled', value: undefined });
                return results;
            } finally {
                retirement.dispose();
                sharedSignal.removeEventListener('abort', cancel);
                controller.abort();
                hydration.stop();
            }
        }, { scope: lifetime }).then(results => {
            for (const result of results.values()) if (result.status === 'rejected') throw result.reason;
        });
    }

    private themeProfileUndo: Readonly<{ scope: ServerAccountScope; state: ThemeProfileUndoState }> | null = null;

    private readActiveThemeProfileUndo(): ThemeProfileUndoState | null {
        const current = this.themeProfileUndo;
        return current && areServerAccountScopesEqual(current.scope, getActiveServerAccountScope()) ? current.state : null;
    }

    public readonly themeProfileCardRedo = {
        read: (cardId: string) => readThemeProfileCardRedo(this.readActiveThemeProfileUndo(), cardId),
        retain: (handle: string, card: ThemeProfileCardRedo) => retainThemeProfileCardRedo(this.readActiveThemeProfileUndo(), handle, card),
    };

    public withThemeProfileContext = async <TResult>(operation: (context: ThemeProfileLibraryContext) => Promise<TResult>,
        options?: Readonly<{ signal?: AbortSignal; expectedScope?: AccountSettingsScope | null; artifactIdScopes?: ReadonlyMap<string, ArtifactIdScopeV1> }>,
    ): Promise<TResult> => this.withArtifactReadAuthority(options?.signal, async params => {
        const scope = { serverId: params.serverId, accountId: params.accountId };
        if (!this.themeProfileUndo || !areServerAccountScopesEqual(this.themeProfileUndo.scope, scope)) {
            this.themeProfileUndo = { scope, state: { current: null } };
        }
        const selection = [THEME_ARTIFACT_KIND];
        const artifacts = createThemeProfileArtifactAdapter({ ...params,
            ownerAccountId: scope.accountId, artifactIdScopes: options?.artifactIdScopes,
            readArtifacts: () => storage.getState().artifacts,
            applyArtifacts: rows => { throwIfAborted(params.signal); storage.getState().applyArtifacts(rows); },
            readInventory: () => selectArtifactInventoryRows(storage.getState(), selection),
            applyInventory: (rows, source, before) => {
                throwIfAborted(params.signal);
                storage.getState().applyArtifacts(rows, source !== undefined ? before : undefined, selection, source);
            },
            isLoaded: () => isArtifactInventoryLoaded(storage.getState(), selection),
            deleteArtifact: id => { throwIfAborted(params.signal); publishArtifactDeletion(id, storage.getState().artifacts[id]); },
        });
        return operation({ artifacts, undoState: this.themeProfileUndo.state,
            now: Date.now, createId: randomUUID,
            readSelection: () => readThemeProfileReferenceSelection(storage.getState().localSettings.themeProfileSelection),
            readThemePreference: () => storage.getState().localSettings.themePreference,
            writeSelection: async (mode, reference, nextPreference) => {
                // The shared runtime observer reveals the resulting palette, including preview/Keep.
                throwIfAborted(params.signal);
                const current = storage.getState().localSettings.themeProfileSelection ?? { light: null, dark: null };
                storage.getState().applyLocalSettings({ themeProfileSelection: { ...current, [mode]: reference },
                    ...(nextPreference !== undefined ? { themePreference: nextPreference } : {}) });
            },
            pluginProfiles: {
                list: () => projectPluginThemeLibraryEntries(readPluginThemeList()),
                get: async reference => {
                    const item = readPluginThemeList().find(item => item.pluginId === reference.pluginId && item.contributionId === reference.contributionId);
                    return item ? projectPluginThemeProfileDocument(item.theme, { kind: 'plugin', pluginId: item.pluginId, contributionId: item.contributionId }) : null;
                },
            },
        });
    }, options?.expectedScope);

    public withThemeProfileLibrary = async <TResult>(operation: (library: ThemeProfileLibraryWithRead) => Promise<TResult>,
        options?: Readonly<{ signal?: AbortSignal; expectedScope?: AccountSettingsScope | null; artifactIdScopes?: ReadonlyMap<string, ArtifactIdScopeV1> }>,
    ): Promise<TResult> => this.withThemeProfileContext(context => operation(createThemeProfileLibrary(context)), options);

    public withThemeProfileSourceAdapter = async <TResult>(operation: (adapter: ThemeProfileSourceAdapter) => Promise<TResult>,
        options?: Readonly<{ signal?: AbortSignal; expectedScope?: AccountSettingsScope | null }>,
    ): Promise<TResult> => this.withThemeProfileContext(context => operation(createThemeProfileSourceAdapter(context)), options);

    private async withArtifactReadAuthority<TResult>(signal: AbortSignal | undefined,
        operation: (params: Omit<Parameters<typeof fetchArtifactForViewFromApi>[0], 'artifactId'> & Readonly<{
            serverId: string;
            accountId: string;
            runKindBackfill: NonNullable<Parameters<typeof fetchAndApplyArtifactsList>[0]['runKindBackfill']>;
        }>) => Promise<TResult>,
        expectedScope?: AccountSettingsScope | null,
    ): Promise<TResult> {
        if (!this.credentials) throw new Error('Not authenticated');
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('Artifact Account scope is unavailable');
        if (expectedScope !== undefined && (!expectedScope || !areServerAccountScopesEqual(scope, expectedScope))) throw new Error('Artifact Account scope changed');
        const serverIsCurrent = this.createServerScopeGuard();
        const credentials = this.credentials;
        const encryption = this.encryption;
        const staleError = () => new Error('Artifact Account scope changed');
        const isCurrent = () => serverIsCurrent() && this.credentials === credentials && this.encryption === encryption
            && areServerAccountScopesEqual(scope, getActiveServerAccountScope());
        const { isCapturedActiveServerCredentialAdmitted } = await import('@/sync/runtime/orchestration/connectionManager');
        return runWithServerAccountScopeRequestGuard({ scope, signal, staleError, isCurrent }, async guard => {
            guard.check();
            const authority = await captureServerRequestAuthorityForServerAccountScope({ scope, activeRequest: this.requestViaConfiguredSocket });
            let result: TResult;
            try {
                guard.check();
                const capturedCredentials = authority.context.credentials;
                if (!isCapturedActiveServerCredentialAdmitted(authority.scope.serverId, capturedCredentials, credentials)) throw staleError();
                result = await operation({ credentials: capturedCredentials, encryption, artifactDataKeys: this.artifactDataKeys,
                    serverId: scope.serverId, accountId: scope.accountId,
                    readTransport: authority.readTransport,
                    signal: guard.signal,
                    runKindBackfill: async write => {
                        if (isCurrent()) await this.withArtifactReadAuthority(undefined, write, scope);
                    },
                    request: async (path, init) => {
                        guard.check();
                        const response = await authority.request(path, { ...init, signal: guard.signal });
                        guard.check();
                        return response;
                    },
                });
            } finally { await authority.release(); }
            // Releasing a scoped carrier can await: retirement during that release still
            // invalidates the result before it is disclosed or published by the caller.
            guard.check();
            return result;
        });
    }

    public fetchArtifactForView = async (artifactId: string, options: Readonly<{
        signal: AbortSignal;
    }>): Promise<ArtifactViewRead | null> => {
        return this.withArtifactReadAuthority(options.signal,
            params => fetchArtifactForViewFromApi({ ...params, artifactId }));
    };

    public fetchArtifactBinary = async (artifactId: string, reference: Parameters<typeof fetchArtifactBinaryFromApi>[0]['reference'], signal?: AbortSignal): Promise<Uint8Array> => {
        return this.withArtifactReadAuthority(signal, params => fetchArtifactBinaryFromApi({ ...params, artifactId, reference }));
    };

    public fetchArtifactHtmlPreview = async (artifactId: string, signal?: AbortSignal): Promise<NonNullable<ArtifactViewRead['htmlPreview']>> => {
        return this.withArtifactReadAuthority(signal, params => fetchArtifactHtmlPreviewFromApi({ ...params, artifactId }));
    };

    public async createArtifact(
        title: string | null, 
        body: ArtifactBodyInput,
        sessions?: string[],
        draft?: boolean
    ): Promise<string> {
        if (!this.credentials) {
            throw new Error('Not authenticated');
        }

        return await createArtifactViaApi({
            credentials: this.credentials,
            title,
            body,
            sessions,
            draft,
            encryption: this.encryption,
            artifactDataKeys: this.artifactDataKeys,
            addArtifact: (artifact) => storage.getState().addArtifact(artifact),
        });
    }

    public async createArtifactWithHeader(header: Readonly<Record<string, unknown>>, body: ArtifactBodyInput): Promise<string> {
        if (!this.credentials) {
            throw new Error('Not authenticated');
        }

        return await createArtifactWithHeaderViaApi({
            credentials: this.credentials,
            header,
            body,
            encryption: this.encryption,
            artifactDataKeys: this.artifactDataKeys,
            addArtifact: (artifact) => storage.getState().addArtifact(artifact),
        });
    }

    public async updateArtifactWithHeader(
        artifactId: string,
        header: Readonly<Record<string, unknown>>,
        body: ArtifactBodyInput,
        options?: Readonly<{ expectedRevision?: Readonly<{ headerVersion: number; bodyVersion: number }>; savedBy?: ArtifactSavedByV1 | null; signal?: AbortSignal }>,
    ): Promise<void> {
        if (!this.credentials) {
            throw new Error('Not authenticated');
        }

        await updateArtifactWithHeaderViaApi({
            credentials: this.credentials,
            artifactId,
            expectedRevision: options?.expectedRevision,
            ...(options?.savedBy !== undefined ? { savedBy: options.savedBy } : {}),
            signal: options?.signal,
            header,
            body,
            encryption: this.encryption,
            artifactDataKeys: this.artifactDataKeys,
            getArtifact: (id) => storage.getState().artifacts[id],
            updateArtifact: (artifact) => storage.getState().updateArtifact(artifact),
        });
    }

    private selectMachineRefresh(machineIds?: readonly string[]): void {
        if (machineIds === undefined) this.machineRefreshIds = null;
        else if (this.machineRefreshIds !== null) for (const id of machineIds) this.machineRefreshIds.add(id);
    }

    private fetchMachines = (machineIds?: readonly string[]): Promise<void> => {
        if (machineIds) return this.fetchMachinesOnce(machineIds);
        const read = this.fetchMachinesOnce().finally(() => {
            if (this.fullMachinesReadInFlight === read) this.fullMachinesReadInFlight = null;
        });
        this.fullMachinesReadInFlight = read;
        return read;
    };

    private fetchMachinesOnce = async (machineIds?: readonly string[], selectionMode?: MachineInventorySelectionMode, signal?: AbortSignal) => {
        if (!await this.awaitBootstrapForegroundAcquisition(machineIds ? 'route' : 'machines')) return;
        if (!this.credentials) return;
        const credentials = this.credentials;
        const appliedTransportTarget = this.getAppliedTransportTarget();
        if (!appliedTransportTarget) return;
        const generation = this.serverScopeGeneration;
        const shouldContinue = () => (
            !signal?.aborted && this.serverScopeGeneration === generation
            && this.isAppliedTransportTargetCurrent(appliedTransportTarget)
        );
        const sourceServerId = appliedTransportTarget.serverId;
        const machineDisplays = storage.getState().machineDisplayById;
        const recipientEncryptionLifetime = captureEncryptionGenerationCurrentness(this.encryption);
        const readTransport = this.embedSessionScope ? undefined : apiSocket.createReadTransportForPreparedTarget({
            ...appliedTransportTarget, endpoint: appliedTransportTarget.serverUrl,
        });

        const validator = this.machineCensusValidator;
        const validatorIsCurrent = () => shouldContinue()
            && this.credentials === credentials && recipientEncryptionLifetime.isCurrent();
        await fetchAndApplyMachines({
            credentials,
            machineIds,
            exactSelection: selectionMode,
            daemonStateScope: 'active',
            signal,
            censusValidator: !machineIds && validator?.isCurrent()
                ? validator.value : undefined,
            onCensusValidator: value => {
                if (validatorIsCurrent()) this.machineCensusValidator = value
                    ? { value, isCurrent: validatorIsCurrent } : null;
            },
            readAccountMode: async () => (await fetchAccountEncryptionMode(credentials, { request: this.createAppliedTransportRequest(appliedTransportTarget), usage: 'identity' })).mode,
            request: this.createAppliedTransportRequest(appliedTransportTarget),
            readTransport,
            encryption: this.encryption,
            machineDataKeys: this.machineDataKeys,
            throwOnError: true,
            getExistingMachine: (machineId) => storage.getState().machines[machineId] ?? null,
            getMachineSnapshot: () => storage.getState().machines,
            getCachedMachineDisplayEntry: (machineId) => {
                const display = machineDisplays[machineId];
                return display ? buildMachineDisplayCacheEntryFromRenderable(display) : undefined;
            },
            shouldContinue,
            displayFirst: true,
            machineDisplayHydrationConcurrencyLimit: this.syncTuning.machineDisplayHydrationConcurrencyLimit,
            applyMachines: (machines, replace, publishedRows, warmDisplays) => {
                if (!shouldContinue()) return;
                storage.getState().applyMachines(machines, replace, { sourceServerId, warmDisplays,
                    activityUpdates: publishedRows.map(({ id, active, activeAt }) => ({ id, active, activeAt })),
                });
            },
            onRowsObserved: machines => {
                if (!shouldContinue()) return;
                const scope = getActiveServerAccountScope();
                if (!scope || scope.serverId !== sourceServerId) return;
                // Role selects an attempt, not permission: the worklist reauthorizes every read
                // and commit. Custodians and current foreign holders repair Team joins through
                // the same invalidation lifecycle, including when the custodian is offline.
                void import('./api/machines/machineDataKeyEnvelopesApi').then(owner => {
                    if (!shouldContinue()) return;
                    return owner.prepareMachineDataKeyEnvelopesForMachines({ scope, machines, publishedRows: machines,
                        recipientChangeCursors: this.machineRecipientChangeCursors,
                        isCurrent: () => shouldContinue() && recipientEncryptionLifetime.isCurrent() });
                }).catch(() => { /* The next canonical invalidation retries unavailable local loading. */ });
            },
            replace: true,
            sourceServerId,
            onListComplete: () => {
                if (!shouldContinue()) return;
                // Every completed full list read is the throttle's last read, whoever issued it.
                if (!machineIds || selectionMode === 'reconcileMissing') this.lastMachinesRefreshAt = Date.now();
                storage.getState().markMachineListSettled(sourceServerId);
            },
            onListUnavailable: () => {
                if (!shouldContinue()) return;
                storage.getState().markMachineListUnavailable(sourceServerId);
            },
        });
    }

    private fetchFriends = async () => {
        if (!this.credentials) return;
        const target = this.getAppliedTransportTarget();
        if (!target) return;
        const shouldContinue = this.createAppliedTransportScopeGuard(target);
        await fetchAndApplyFriends({
            credentials: this.credentials,
            request: this.createAppliedTransportRequest(target),
            serverId: target.serverId,
            shouldContinue,
            applyFriends: (friends) => storage.getState().applyFriends(friends),
        });
    }

    private fetchTodos = async () => {
        const credentials = this.credentials;
        const target = this.getAppliedTransportTarget();
        if (!credentials || !target) return;
        await fetchTodosEngine({
            credentials,
            request: this.createAppliedTransportRequest(target),
            shouldContinue: this.createAppliedTransportScopeGuard(target),
        });
    }

    private fetchAutomations = async () => {
        const credentials = this.credentials;
        const target = this.getAppliedTransportTarget();
        if (!credentials || !target) return;
        const shouldContinue = this.createAppliedTransportScopeGuard(target);
        const refreshCatalog = this.automationCatalogRefreshPending;
        const refreshAllRuns = this.automationRunRefreshPending;
        const targetedRunIds = Array.from(this.pendingAutomationRunRefreshIds);
        this.automationCatalogRefreshPending = false;
        this.automationRunRefreshPending = false;
        this.pendingAutomationRunRefreshIds.clear();
        const refreshRuns = refreshAllRuns || targetedRunIds.length > 0;
        const targetCursor = this.automationRefreshRequestedCursor;
        const targetFullCursor = refreshRuns ? this.automationFullRefreshRequestedCursor : 0;
        this.automationInFlightIncludesRuns = refreshRuns;
        const historyLifetime = captureActiveServerAccountScopeLifetime();

        if (!refreshCatalog && refreshRuns) {
            try {
                await refreshDemandedAutomationRunWindows({
                    credentials,
                    requestContext: this.createAppliedAutomationRequestContext(target),
                    shouldContinue,
                    getDemandedAutomationRunIds: () => readAutomationRunHistoryDemand(historyLifetime),
                    ...(refreshAllRuns ? {} : { targetAutomationIds: targetedRunIds }),
                    refreshAutomationRunsWindow: (automationId, runs, nextCursor) =>
                        storage.getState().refreshAutomationRunsWindow(automationId, runs, nextCursor),
                });
                if (shouldContinue() && targetFullCursor > 0) {
                    const demandedAfter = readAutomationRunHistoryDemand(historyLifetime);
                    if (refreshAllRuns || demandedAfter.every(id => targetedRunIds.includes(id))) {
                        this.automationRunsAppliedCursor = Math.max(this.automationRunsAppliedCursor, targetFullCursor);
                    }
                }
            } catch (error) {
                if (shouldContinue()) {
                    if (refreshAllRuns) this.automationRunRefreshPending = true;
                    for (const id of targetedRunIds) this.pendingAutomationRunRefreshIds.add(id);
                }
                throw error;
            } finally {
                this.automationInFlightIncludesRuns = false;
            }
            return;
        }

        const backfillLifetime = historyLifetime && this.managedTargetBackfillLifetime !== historyLifetime ? historyLifetime : null;
        if (backfillLifetime) this.managedTargetBackfillLifetime = backfillLifetime;
        let catalogApplied = false;
        try {
            const result = await fetchAndApplyAutomations({
                credentials,
                includePrivateDefinitions: readAutomationDefinitionDetailsDemand(historyLifetime),
                requestContext: this.createAppliedAutomationRequestContext(target),
                shouldContinue,
                onDefinitionsRead: backfillLifetime ? page => {
                    if (!backfillLifetime.isCurrent()) return;
                    // Both kinds of retained Account definitions can require repair on a complete page.
                    if (page.nextCursor === null && page.automations.every(row => row.managedTarget !== undefined
                        && !mayHaveRetainedPreviewEnrollmentV1(row))) return;
                    fireAndForget(import('@/sync/engine/automations/backfillAutomationManagedTargets')
                        .then(({ backfillAutomationManagedTargetsForAccount }) => backfillAutomationManagedTargetsForAccount(backfillLifetime)), {
                        tag: 'Sync.automationManagedTargetBackfill',
                        logError: false,
                    });
                } : undefined,
                applyAutomations: (automations, nextCursor, options) => {
                    const deferIntermediatePublish = this.getActiveFocusedAutomationWalk() !== null;
                    const traversalToken = storage.getState().applyAutomations(
                        automations,
                        nextCursor,
                        deferIntermediatePublish ? { ...options, deferIntermediatePublish: true } : options,
                    );
                    catalogApplied = true;
                    return traversalToken;
                },
                appendAutomations: (cursor, traversalToken, automations, nextCursor, options) => {
                    const deferIntermediatePublish = this.getActiveFocusedAutomationWalk() !== null;
                    return storage.getState().appendAutomations(
                        cursor,
                        traversalToken,
                        automations,
                        nextCursor,
                        deferIntermediatePublish ? { ...options, deferIntermediatePublish: true } : options,
                    );
                },
                getDemandedAutomationRunIds: () => {
                    if (refreshAllRuns) return readAutomationRunHistoryDemand(historyLifetime);
                    if (targetedRunIds.length > 0) {
                        return readAutomationRunHistoryDemand(historyLifetime)
                            .filter(id => targetedRunIds.includes(id));
                    }
                    return [];
                },
                refreshAutomationRunsWindow: (automationId, runs, nextCursor) =>
                    storage.getState().refreshAutomationRunsWindow(automationId, runs, nextCursor),
            });
            this.automationDefinitionTraversalToken = result.traversalToken;
            if (shouldContinue()) {
                if (historyLifetime) storage.getState().setAutomationDefinitionRead({ lifetime: historyLifetime,
                    result: availableAutomationDefinitionRead(result.unavailableAutomations ?? []) });
                this.automationsReadForCredentials = catalogApplied ? credentials : null;
                if (catalogApplied && targetCursor > 0) {
                    this.automationSummariesAppliedCursor = Math.max(this.automationSummariesAppliedCursor, targetCursor);
                    if (refreshAllRuns && targetFullCursor > 0) {
                        this.automationRunsAppliedCursor = Math.max(this.automationRunsAppliedCursor, targetFullCursor);
                    }
                }
            }
        } catch (error) {
            if (shouldContinue() && historyLifetime && !catalogApplied) this.recordAutomationDefinitionReadFailure(historyLifetime, error);
            if (shouldContinue()) {
                if (refreshCatalog) this.automationCatalogRefreshPending = true;
                if (refreshAllRuns) this.automationRunRefreshPending = true;
                for (const id of targetedRunIds) this.pendingAutomationRunRefreshIds.add(id);
            }
            throw error;
        } finally {
            this.automationInFlightIncludesRuns = false;
        }
    }

    private fetchAccountPets = async () => {
        const credentials = this.credentials;
        if (!credentials) return;
        const appliedTransportTarget = this.getAppliedTransportTarget();
        if (!appliedTransportTarget) return;
        const serverId = appliedTransportTarget.serverId;
        const serverScopeGuard = this.createServerScopeGuard();
        const shouldContinue = () => (
            serverScopeGuard()
            && this.isAppliedTransportTargetCurrent(appliedTransportTarget)
        );
        const params = {
            credentials,
            request: this.createAppliedTransportRequest(appliedTransportTarget),
            shouldContinue,
            applyAccountPets: (pets: AccountPetMetadata[]) => storage.getState().applyAccountPets(pets),
            setAccountPetsStatus: (status: Exclude<AccountPetLibraryStatus, 'pending'>) => storage.getState().setAccountPetsStatus(status),
        };
        await fetchAndApplyAccountPets(serverId ? { ...params, serverId } : params);
    }

    private applyTodoSocketUpdates = async (changes: any[]) => {
        if (!this.todosSync.hasDemand()) return;
        const target = this.getAppliedTransportTarget();
        if (!this.credentials || !target) return;
        await applyTodoSocketUpdatesEngine({
            changes,
            credentials: this.credentials,
            encryption: this.encryption,
            request: this.createAppliedTransportRequest(target),
            shouldContinue: this.createAppliedTransportScopeGuard(target),
            invalidateTodosSync: () => this.todosSync.invalidate(),
        });
    }

    private fetchFeed = async () => {
        const credentials = this.credentials;
        const target = this.getAppliedTransportTarget();
        if (!credentials || !target) return;
        const request = this.createAppliedTransportRequest(target);
        const shouldContinue = this.createAppliedTransportScopeGuard(target);
        await fetchAndApplyFeed({
            credentials,
            request,
            getFeedItems: () => storage.getState().feedItems,
            getFeedHead: () => storage.getState().feedHead,
            assumeUsers: (userIds) => this.assumeUsers(userIds, { credentials, request, shouldContinue }),
            getUsers: () => storage.getState().users,
            shouldContinue,
            applyFeedItems: (items) => storage.getState().applyFeedItems(items),
            log,
        });
    }

    /** One runtime per applied Account/Home; frame credentials never gain Account memory access. */
    private hydrateAuthoringMemoryProjection(scope: AccountSettingsScope): void {
        hydrateCanonicalAuthoringMemoryProjection(scope);
    }

    private ensureAuthoringMemoryRuntime(): Promise<ReturnType<typeof createAuthoringMemorySync>> {
        if (this.embedSessionScope || isEmbedWindowContext()) throw new Error('Authoring memory requires Account authority');
        if (this.authoringMemoryRuntime) return this.authoringMemoryRuntime;
        const credentials = this.credentials;
        const scope = this.pendingSettingsScope;
        const requestContext = this.createAppliedSettingsRequestContext(scope);
        const encryption = this.encryption;
        const target = this.getAppliedTransportTarget();
        if (!credentials || !scope || !requestContext || !target) throw new Error('Authoring memory Account/Home is unavailable');
        const guard = this.createAppliedTransportScopeGuard(target);
        // Install the owner identity before a synchronous transport callback
        // can consult it during the first persisted-mode request.
        const task = Promise.resolve().then(async () => {
            const isCurrent = () => this.authoringMemoryRuntime === task && guard()
                && this.credentials === credentials && areAccountSettingsScopesEqual(this.pendingSettingsScope, scope);
            const request = async (path: string, init?: RequestInit): Promise<Response> => {
                if (!isCurrent()) throw new Error('Authoring memory Account/Home retired');
                const response = await requestContext.request(path, {
                    ...init, headers: { ...init?.headers, Authorization: `Bearer ${credentials.token}` },
                });
                if (!isCurrent()) throw new Error('Authoring memory Account/Home retired');
                return response;
            };
            lendAccountEncryptionObservation(request, requestContext.request);
            if (!isCurrent()) throw new Error('Authoring memory Account/Home retired');
            const owner = createAuthoringMemorySync({
                transport: createApiAuthoringMemoryTransport({ request }),
                resolveCipher: async usage => {
                    const storage = await resolveAccountScopedStorageContext(credentials, {
                        encryption, request, readTransport: requestContext.readTransport,
                        serverId: scope.serverId, usage, allowPredecessorHome: true,
                    });
                    if (!isCurrent()) throw new Error('Authoring memory Account/Home retired');
                    return createAuthoringMemoryCipher({ ...storage, randomBytes: getRandomBytes });
                },
                isCurrent,
                onProjectLastOpenedChanged: () => {
                    const runtime = this.projectAccountRowsRuntime;
                    if (runtime) fireAndForget(runtime.then(rows => {
                        if (isCurrent() && this.projectAccountRowsRuntime === runtime) rows.refreshRecency(
                            ref => owner.readProjectLastOpened({ serverId: ref.serverId, projectKey: ref.projectKey ?? ref.id }));
                    }), { tag: 'Sync.projectAccountRows.recency' });
                },
                apply: (delta) => {
                    const previous = storage.getState().authoringMemory;
                    storage.getState().applyAuthoringMemory(delta);
                    if (!isCurrent()) throw new Error('Authoring memory Account/Home retired');
                    const current = storage.getState().authoringMemory;
                    if (current !== previous) saveAuthoringMemoryProjection(scope, current);
                },
            });
            await owner.bootstrap();
            const rowsRuntime = this.projectAccountRowsRuntime;
            if (rowsRuntime) fireAndForget(rowsRuntime.then(rows => {
                if (isCurrent() && this.projectAccountRowsRuntime === rowsRuntime) rows.refreshRecency(
                    ref => owner.readProjectLastOpened({ serverId: ref.serverId, projectKey: ref.projectKey ?? ref.id }));
            }), { tag: 'Sync.projectAccountRows.recency' });
            return owner;
        }).catch((error: unknown) => {
            // Retired Account/Home work is cancellation, including owner-local scope checks.
            // Preserve failures from the current authority rather than hiding unavailable storage.
            if (this.authoringMemoryRuntime !== task || !guard()
                || this.credentials !== credentials || !areAccountSettingsScopesEqual(this.pendingSettingsScope, scope)) {
                throw new StaleServerGenerationError();
            }
            throw error;
        });
        this.authoringMemoryRuntime = task;
        void task.catch(() => { if (this.authoringMemoryRuntime === task) this.authoringMemoryRuntime = null; });
        return task;
    }

    /** An explicit Account action prepares the same live memory projection as a mounted reader. */
    public prepareAuthoringMemory = async (lifetime: ServerAccountScopeLifetime): Promise<void> => {
        if (!await this.awaitBootstrapForegroundAcquisition() || !lifetime.isCurrent()
            || !areServerAccountScopesEqual(this.pendingSettingsScope, lifetime.scope)) return;
        try {
            await this.ensureAuthoringMemoryRuntime();
        } catch (error) {
            if (lifetime.isCurrent() && !(error instanceof StaleServerGenerationError)) {
                log.log('[authoring-memory] Live preferences unavailable; retaining the scoped projection');
            }
        }
    };

    public applyAuthoringMemoryDelta = async (delta: AuthoringMemoryDelta, options?: Readonly<{
        expectedSettingsScope: AccountSettingsScope | null;
    }>): Promise<void> => {
        if (options && !areAccountSettingsScopesEqual(this.pendingSettingsScope, options.expectedSettingsScope)) {
            throw new Error('Authoring memory Account/Home changed before mutation');
        }
        await (await this.ensureAuthoringMemoryRuntime()).applyDelta(delta);
    };

    public reconfigureAuthoringMemoryForAccountMode(credentials: AuthCredentials, _accountMode: 'plain' | 'e2ee'): void {
        if (!this.pendingSettingsScope || !this.credentials || !isSameAuthBearerSignIn(credentials.token, this.credentials.token)) {
            throw new Error('Authoring memory Account/Home is unavailable');
        }
        // The next access re-reads persisted currentness after the atomic switch.
        // Retiring the runtime also rejects any source-mode response still in flight.
        this.authoringMemoryRuntime = null;
        this.projectAccountRowsRuntime = null;
        if (areAccountSettingsScopesEqual(storage.getState().projectAccountRows?.scope, this.pendingSettingsScope)) {
            storage.getState().clearProjectAccountRowsScope();
        }
    }

    // Let cursor repair reach the owner even while its bootstrap census is pending.
    private acquireProjectAccountRowsRuntime(): Promise<ReturnType<typeof createProjectAccountRowsSync>> {
        if (this.embedSessionScope || isEmbedWindowContext()) throw new Error('Project rows require Account authority');
        if (this.projectAccountRowsRuntime) return this.projectAccountRowsRuntime;
        const credentials = this.credentials;
        const scope = this.pendingSettingsScope;
        const context = this.createAppliedSettingsRequestContext(scope);
        const target = this.getAppliedTransportTarget();
        if (!credentials || !scope || !context || !target) {
            throw new HappyError('Project Account/Home unavailable', true, { code: 'project_account_home_unavailable' });
        }
        const guard = this.createAppliedTransportScopeGuard(target);
        storage.getState().activateProjectAccountRowsScope(scope);
        storage.getState().setProjectAccountRowsStatusForScope(scope, 'loading');
        const isCurrent = () => this.projectAccountRowsRuntime === task && guard()
            && this.credentials === credentials && areAccountSettingsScopesEqual(this.pendingSettingsScope, scope);
        const onRefreshFailure = (error: unknown) => {
            if (!isCurrent()) return;
            if (isTransientConnectivityError(error)) {
                storage.getState().setProjectAccountRowsStatusForScope(scope, 'error');
                return;
            }
            // An auth/mode/material or unclassified failure is not permission to
            // keep disclosing private rows from a previously admitted read.
            this.projectAccountRowsRuntime = null;
            if (areAccountSettingsScopesEqual(storage.getState().projectAccountRows?.scope, scope)) {
                storage.getState().clearProjectAccountRowsScope();
            }
        };
        const task = Promise.resolve().then(async () => {
            const request: ServerFetch = async (path, init, options) => {
                if (!isCurrent()) throw new StaleServerGenerationError();
                const response = await context.request(path, { ...init, headers: { ...init?.headers, Authorization: `Bearer ${credentials.token}` } }, options);
                if (!isCurrent()) throw new StaleServerGenerationError();
                return response;
            };
            lendAccountEncryptionObservation(request, context.request);
            if (!isCurrent()) throw new StaleServerGenerationError();
            const codec = createUiProjectAccountRowsCodec(credentials, { request, readTransport: context.readTransport, serverId: scope.serverId,
                encryption: this.encryption, assertCurrent: () => { if (!isCurrent()) throw new StaleServerGenerationError(); },
            });
            const cipher = await codec.resolveReader();
            const readLegacyLabel = (key: string) => readSessionOrganizationWorkspaceLabel(
                storage.getState().sessionOrganizationLabelsByLabelKey[buildSessionOrganizationLabelKey({
                    serverId: scope.serverId, labelKind: 'workspace', scopeKey: key,
                })],
            );
            const owner = createProjectAccountRowsSync({
                scope, transport: createApiProjectAccountRowsTransport({ request }),
                cipher, resolveWriteCipher: codec.resolveWriteCipher,
                isCurrent,
                apply: (...args) => storage.getState().applyProjectAccountRowsForScope(scope, ...args),
                onCensusRevalidated: () => storage.getState().confirmProjectAccountRowsCensusForScope(scope),
                onRefreshFailure,
                // Optional recency is attached by the memory owner when it is available.
                // Its failure must not stop the independent structural census.
                writeRecency: async (ref, timestamp) => (await this.ensureAuthoringMemoryRuntime())
                    .writeProjectLastOpened({ serverId: ref.serverId, projectKey: ref.projectKey ?? ref.id }, timestamp),
                readLegacyLabel,
                retireLegacyLabel: async (key, label) => {
                    const mutationScope = await requireSessionOrganizationMutationScope(scope.serverId);
                    if (!isCurrent()) throw new StaleServerGenerationError();
                    if (readLegacyLabel(key) !== label) return;
                    await writeSessionOrganizationWorkspaceLabels({ scope: mutationScope, current: { [key]: label }, next: {} });
                    if (!isCurrent()) throw new StaleServerGenerationError();
                },
            });
            const memoryRuntime = this.authoringMemoryRuntime;
            if (memoryRuntime) fireAndForget(memoryRuntime.then(memory => {
                if (isCurrent() && this.authoringMemoryRuntime === memoryRuntime) owner.refreshRecency(
                    ref => memory.readProjectLastOpened({ serverId: ref.serverId, projectKey: ref.projectKey ?? ref.id }));
            }), { tag: 'Sync.projectAccountRows.recency' });
            return owner;
        }).catch((error: unknown) => {
            onRefreshFailure(error);
            throw error;
        });
        this.projectAccountRowsRuntime = task;
        void task.catch(() => { if (this.projectAccountRowsRuntime === task) this.projectAccountRowsRuntime = null; });
        return task;
    }

    private ensureProjectAccountRowsRuntime() {
        return this.acquireProjectAccountRowsRuntime().then(async owner => {
            await owner.read();
            return owner;
        });
    }

    /**
     * The app's one Project rows owner when `scope` is this Account/Home, else null. Actions for the
     * same Account read its held, hint-maintained rows instead of re-listing and re-opening every row.
     */
    public projectAccountRowsOwnerFor = (scope: AccountSettingsScope) => {
        const current = this.pendingSettingsScope;
        if (!current || current.accountId !== scope.accountId || !areServerProfileIdentifiersEquivalent(current.serverId, scope.serverId)) return null;
        // Embed windows and an unapplied transport have no app owner; the captured Account keeps its own reader.
        try { return this.ensureProjectAccountRowsRuntime(); } catch { return null; }
    };

    /** Complete Project census for explicit recovery and refresh. */
    public refreshProjectAccountRows = async (signal?: AbortSignal, options?: { fresh?: boolean }): Promise<
        Readonly<{ status: 'ready' }> | Readonly<{ status: 'unavailable'; reason: 'project_account_home_unavailable' }>
    > => {
        signal?.throwIfAborted();
        const scope = this.pendingSettingsScope;
        let runtime: Promise<ReturnType<typeof createProjectAccountRowsSync>>;
        try {
            runtime = this.acquireProjectAccountRowsRuntime();
        } catch (error) {
            if (error instanceof HappyError && error.code === 'project_account_home_unavailable') {
                return { status: 'unavailable', reason: error.code };
            }
            throw error;
        }
        const owner = await runtime;
        signal?.throwIfAborted();
        if (scope && this.projectAccountRowsRuntime === runtime) {
            // Retain admitted display rows while withholding fresh mutation authority.
            storage.getState().setProjectAccountRowsStatusForScope(scope, 'loading');
        }
        await owner.refresh(signal, options);
        return { status: 'ready' };
    };

    public mutateProjectWorkspaceRef = async (mutation: WorkspaceRefAccountMutation, expectedScope: AccountSettingsScope) => {
        if (!areAccountSettingsScopesEqual(this.pendingSettingsScope, expectedScope)) throw new Error('Project Account/Home changed');
        return await (await this.ensureProjectAccountRowsRuntime()).mutateRef(mutation);
    };

    /** An already-demanded SCM observation may enrich an existing accepted ref once. */
    public recordObservedWorkspaceRepositoryIdentity = async (
        address: import('@happier-dev/protocol/workspaces/workspaceRefV1').WorkspaceAddressV2,
        identity: NonNullable<import('@happier-dev/protocol/workspaces/workspaceRefV1').WorkspaceRefV1['repositoryIdentity']>,
        expectedScope: AccountSettingsScope,
    ) => {
        if (!areAccountSettingsScopesEqual(this.pendingSettingsScope, expectedScope)) throw new Error('Project Account/Home changed');
        return await (await this.ensureProjectAccountRowsRuntime()).recordWorkspaceRepositoryIdentity(address, identity);
    };

    private syncSettings = async () => {
        if (!this.credentials) return;
        if (!this.embedSessionScope && !isEmbedWindowContext()) {
            const isCurrent = this.createServerScopeGuard();
            fireAndForget(this.awaitBootstrapForegroundAcquisition().then(async current => {
                if (!current || !isCurrent()) return;
                if (readCurrentRouteAddress()?.pathname === '/') await this.whenAccountInventoryAdmitted('authoringMemory');
                if (isCurrent()) await this.ensureAuthoringMemoryRuntime();
            }), { tag: 'Sync.authoringMemory.bootstrap' });
            fireAndForget(this.awaitBootstrapProjectRowsAcquisition().then(current => current
                ? this.ensureProjectAccountRowsRuntime() : undefined), { tag: 'Sync.projectAccountRows.bootstrap' });
        }
        const settingsScope = this.pendingSettingsScope;
        const requestContext = this.createAppliedSettingsRequestContext(settingsScope);
        if (!requestContext) return;
        const { signal } = this.settingsLifetime;
        const target = this.getAppliedTransportTarget();
        const liveCredentials = target && apiSocket.getPreparedAccountCredentials({
            endpoint: target.serverUrl, serverId: target.serverId, generation: target.generation,
        });
        const settingsSyncParams: SyncSettingsParams = {
            signal,
            credentials: liveCredentials ?? this.credentials,
            encryption: this.encryption,
            settingsScope,
            requestContext,
            withThemeProfileLibrary: this.withThemeProfileLibrary,
            ...(!this.embedSessionScope && !isEmbedWindowContext() ? { upgradeReleasedSettings: this.settingsUpgradeOpening } : {}),
            pendingSettings: this.pendingSettings,
            getPendingSettings: () => areAccountSettingsScopesEqual(this.pendingSettingsScope, settingsScope)
                ? this.pendingSettings
                : settingsScope ? loadPendingAccountSettings(settingsScope) : {},
            settingsSecretsKey: this.settingsSecretsKey,
            settingsSecretsReadKeys: this.settingsSecretsReadKeys,
            clearPendingSettings: (nextPendingSettings) => {
                if (settingsScope) {
                    savePendingAccountSettings(settingsScope, nextPendingSettings);
                    if (areAccountSettingsScopesEqual(this.pendingSettingsScope, settingsScope)) {
                        this.pendingSettings = nextPendingSettings;
                    }
                    return;
                }
                if (!this.pendingSettingsScope) {
                    this.pendingSettings = nextPendingSettings;
                }
            },
        };
        const sent = syncSettingsEngine(settingsSyncParams).catch(async (error: unknown) => {
            if (!isAccountSettingsDocumentRefused(error)) throw error;
            // Loaded with the refusal: its copy owner reaches far more than a start-up needs.
            const { presentSettingWriteFailure } = await import('@/components/settings/shell/writeFailure');
            // The person may have left this Account while that loaded.
            if (!signal.aborted) presentSettingWriteFailure(error);
        });
        // Leaving ends the wait. A late answer is dropped with that Account's connection, so its change stays in its own
        // record and is sent again on the next visit.
        await new Promise<void>((resolve, reject) => {
            const leave = () => { fireAndForget(sent, { tag: 'Sync.settings.leftAccount' }); resolve(); };
            signal.addEventListener('abort', leave, { once: true });
            void sent.then(() => resolve(), reject).finally(() => signal.removeEventListener('abort', leave));
        });
        if (this.settingsUpgradeOpening.state === 'ready' || this.settingsUpgradeOpening.state === 'deferred') {
            for (const start of this.machineContentRootDeliveriesAwaitingUpgrade.splice(0)) start();
        }
    }

    public prepareAccountSettingsForDaemonSpawn = async (): Promise<PreparedAccountSettingsForDaemonSpawn> => {
        this.flushPendingSettingsForCurrentScopeNow();
        return await prepareAccountSettingsForDaemonSpawnEngine({
            settingsScope: this.pendingSettingsScope,
            pendingSettings: { ...this.pendingSettings },
            getActiveSettingsScope: () => storage.getState().settingsScope,
            getCurrentSettingsVersion: () => storage.getState().settingsVersion,
            flushPendingServerSettings: async () => {
                await this.syncSettings();
            },
            clearPendingSettings: (submittedPendingSettings) => {
                const settingsScope = this.pendingSettingsScope;
                const nextPendingSettings = removeCommittedPendingSettings(this.pendingSettings, submittedPendingSettings);
                if (settingsScope) {
                    savePendingAccountSettings(settingsScope, nextPendingSettings);
                }
                this.pendingSettings = nextPendingSettings;
            },
        });
    }

    /** Re-fetches the canonical CAS winner after a daemon-owned account-settings mutation. */
    public refreshAccountSettingsFromServer = async (
        minimumVersion: number,
        expectedSettingsScope: AccountSettingsScope | null,
    ): Promise<void> => {
        if (!expectedSettingsScope
            || !areAccountSettingsScopesEqual(this.pendingSettingsScope, expectedSettingsScope)) {
            throw new Error('Account settings scope changed before refreshing settings');
        }
        this.flushPendingSettingsForCurrentScopeNow();
        await this.syncSettings();
        if (!areAccountSettingsScopesEqual(this.pendingSettingsScope, expectedSettingsScope)) {
            throw new Error('Account settings scope changed while refreshing settings');
        }
        assertAccountSettingsRehydratedVersion({
            currentVersion: storage.getState().settingsVersion,
            minimumVersion,
        });
    }

    /** Applies immutable top-level set/reset operations across CAS conflicts. */
    public applyAccountSettingsMutation = async (
        mutation: AccountSettingMutationV1,
        expectedSettingsScope: AccountSettingsScope | null,
    ): Promise<void> => {
        const credentials = this.credentials;
        if (!credentials) throw new Error('Account settings mutation requires an authenticated account');
        if (!expectedSettingsScope
            || !areAccountSettingsScopesEqual(this.pendingSettingsScope, expectedSettingsScope)) {
            throw new Error('Account settings scope changed before mutating settings');
        }
        const generation = this.serverScopeGeneration;
        const settingsScope = expectedSettingsScope;
        const encryption = this.encryption;
        const settingsSecretsKey = this.settingsSecretsKey;
        const settingsSecretsReadKeys = this.settingsSecretsReadKeys;
        this.flushPendingSettingsForCurrentScopeNow();
        await this.syncSettings();
        if (this.serverScopeGeneration !== generation
            || this.credentials !== credentials
            || !areAccountSettingsScopesEqual(this.pendingSettingsScope, settingsScope)) {
            throw new Error('Account settings scope changed while mutating settings');
        }
        const requestContext = this.createAppliedSettingsRequestContext(settingsScope);
        if (!requestContext) throw new Error('Account settings transport changed before mutation');
        await syncSettingsEngine({
            credentials,
            encryption,
            settingsScope,
            requestContext,
            pendingSettings: {},
            settingsSecretsKey,
            settingsSecretsReadKeys,
            clearPendingSettings: () => {},
            accountSettingsMutation: mutation,
        });
    }

    /**
     * Applies one explicit Account Settings mutation. Strict one-shot callers
     * receive the canonical winner on conflict; deterministic field-level
     * intents may request the bounded CAS rebase owned by syncSettings.
     */
    public mutateAccountSettingsOnce = async <T>(input: Readonly<{
        signal?: AbortSignal;
        expectedSettingsScope: AccountSettingsScope | null;
        /** Null is admitted only for a rebasing intent; syncSettings reads its exact Home baseline. */
        expectedSettingsVersion: number | null;
        rebaseOnConflict?: boolean;
        mutate: (
            raw: Readonly<Record<string, unknown>>,
        ) => Readonly<{
            settings: Record<string, unknown>;
            value: T;
        }>;
        commitPrepared?: (prepared: Readonly<{
            content: import('@happier-dev/protocol/account/settings/accountSettingsStoredContentEnvelope').AccountSettingsStoredContentEnvelope;
            expectedSettingsVersion: number;
            accountMode: 'plain' | 'e2ee';
            remoteAlertPolicy?: import('@happier-dev/protocol/account/settings/accountRemoteAlertPolicy').AccountRemoteAlertPolicyV1 | null;
        }>) => Promise<OneShotAccountSettingsPreparedCommitResult>;
    }>): Promise<Exclude<OneShotAccountSettingsMutationResult<T>, Readonly<{ status: 'invalid' }>>> => {
        if (input.signal?.aborted) throw new Error('Account Settings mutation was cancelled before issuance');
        const credentials = this.credentials;
        if (!credentials) throw new Error('Account settings mutation requires an authenticated account');
        if (!input.expectedSettingsScope
            || !areAccountSettingsScopesEqual(this.pendingSettingsScope, input.expectedSettingsScope)) {
            throw new Error('Account settings scope changed before mutating settings');
        }
        const generation = this.serverScopeGeneration;
        const settingsScope = input.expectedSettingsScope;
        const encryption = this.encryption;
        const settingsSecretsKey = this.settingsSecretsKey;
        const settingsSecretsReadKeys = this.settingsSecretsReadKeys;
        this.flushPendingSettingsForCurrentScopeNow();
        await this.syncSettings();
        if (input.signal?.aborted) throw new Error('Account Settings mutation was cancelled before issuance');
        if (this.serverScopeGeneration !== generation
            || this.credentials !== credentials
            || !areAccountSettingsScopesEqual(this.pendingSettingsScope, settingsScope)) {
            throw new Error('Account settings scope changed while mutating settings');
        }
        const requestContext = this.createAppliedSettingsRequestContext(settingsScope);
        if (!requestContext) throw new Error('Account settings transport changed before mutation');
        const result = await syncSettingsEngine({
            signal: input.signal,
            credentials,
            encryption,
            settingsScope,
            requestContext,
            pendingSettings: {},
            settingsSecretsKey,
            settingsSecretsReadKeys,
            clearPendingSettings: () => {},
            oneShotServerSettingsMutation: {
                expectedSettingsVersion: input.expectedSettingsVersion,
                ...(input.rebaseOnConflict === true ? { rebaseOnConflict: true } : {}),
                mutate: input.mutate,
                ...(input.commitPrepared ? { commitPrepared: input.commitPrepared } : {}),
            },
        });
        if (!result) throw new Error('One-shot Account Settings mutation did not settle');
        if (result.status === 'invalid') requireOneShotAccountSettingsMutationApplied(result);
        return result;
    }

    private readonly accountReseals = new Map<string, Promise<void>>();

    private wakeSelectedAccountReseal(profile: ReturnType<typeof storage.getState>['profile']): void {
        const scope = this.pendingSettingsScope;
        const credentials = this.credentials;
        const target = this.getAppliedTransportTarget();
        if (!scope || !credentials || !('secret' in credentials) || credentials.custody === 'historical'
            || !target || this.embedSessionScope || isEmbedWindowContext()
            || scope.accountId !== profile.id || !profile.connectedAccountsV4) return;
        const observation = readAccountEncryptionObservationBinding(this.createAppliedTransportRequest(target), credentials);
        const identity = observation?.peek();
        if (!observation || !identity || identity.accountScopedWriteV2At == null) return;

        const key = JSON.stringify([scope.serverId, scope.accountId]);
        if (this.accountReseals.has(key)) return;
        const connectedAccounts = profile.connectedAccountsV4;
        const encryption = this.encryption;
        const isCurrent = this.createAppliedTransportScopeGuard(target);
        const job = whenLaunchUsable().then(async () => {
            if (!isCurrent() || this.credentials !== credentials) return;
            const witness = await observation.readWitness();
            if (witness.accountScopedResealComplete || witness.accountScopedWriteV2At == null) return;
            const { runSelectedAccountReseal } = await import('./engine/settings/runSelectedAccountReseal');
            if (isCurrent() && this.credentials === credentials && this.encryption === encryption) {
                await runSelectedAccountReseal(scope, connectedAccounts.map(account => account.ref), encryption);
            }
        }).finally(() => this.accountReseals.delete(key));
        this.accountReseals.set(key, job);
        fireAndForget(job, { tag: 'Sync.selectedAccountReseal' });
    }

    /** The Home names released encrypted content once, when the App opens a Plain Account. */
    private startReleasedContentConversion(target: SyncServerTarget, credentials: AuthCredentials, isCurrent: () => boolean): void {
        const scope = this.pendingSettingsScope;
        if (!scope || readAccountE2eeCustody(credentials) !== 'historical' || this.embedSessionScope || isEmbedWindowContext()) return;
        fireAndForget(whenLaunchUsable().then(async () => {
            if (!isCurrent()) return;
            const { convertReleasedEncryptedContent } = await import('@/sync/ops/account/convertReleasedEncryptedContent');
            const converted = await convertReleasedEncryptedContent({ credentials,
                request: this.createAppliedTransportRequest(target), scope: { scope, isCurrent } });
            if (!converted || !isCurrent()) return;
            this.selectArtifactRefresh();
            this.artifactsSync.invalidate();
            this.todosSync.invalidate();
        }), { tag: 'Sync.releasedContentConversion' });
    }

    /** One background entry for a live change and for requests that were waiting when the App opened. */
    private startMachineContentRootDelivery(
        target: SyncServerTarget, request: Readonly<{ accountId: string; machineIds: readonly string[]; isCurrent: () => boolean }>,
        replacement?: AuthCredentials,
    ): void {
        // The transport owns the live sign-in: a renewal swaps it in place.
        const credentials = replacement ?? apiSocket.getPreparedAccountCredentials({
            endpoint: target.serverUrl, serverId: target.serverId, generation: target.generation,
        }) ?? this.credentials;
        if (!credentials || !isLegacyAuthCredentials(credentials) || credentials.custody === 'historical') return;
        if (isLegacyHomeAccountToken(credentials.token)) {
            // The Home takes a key only from the sign-in this 0.2 one is exchanged for, and names the request only once.
            this.machineContentRootDeliveriesAwaitingSignIn.push(next => this.startMachineContentRootDelivery(target, request, next));
            return;
        }
        const opening = this.settingsUpgradeOpening;
        fireAndForget(this.settingsSync.invalidateAndAwait({ coalesce: true, signal: this.settingsLifetime.signal }).then(async () => {
            if (!request.isCurrent()) return;
            if (opening.state === 'pending' || opening.state === 'awaiting-sign-in') {
                this.machineContentRootDeliveriesAwaitingUpgrade.push(() => this.startMachineContentRootDelivery(target, request));
                return;
            }
            const { deliverPendingMachineContentRoots } = await import('@/sync/ops/account/deliverPendingMachineContentRoot');
            if (!request.isCurrent()) return;
            await deliverPendingMachineContentRoots({ ...request, credentials,
                request: this.createAppliedTransportRequest(target), serverId: target.serverId, generation: target.generation });
        }), { tag: 'Sync.machineContentRootDelivery' });
    }

    private fetchProfile = async () => {
        const credentials = this.credentials;
        const target = this.getAppliedTransportTarget();
        if (!credentials || !target) return;
        const generation = this.serverScopeGeneration;
        const targetCurrent = this.createAppliedTransportScopeGuard(target);
        const shouldContinue = () => this.serverScopeGeneration === generation && targetCurrent();
        const profileScope = this.pendingSettingsScope;
        const pendingRepairProfile = this.bootstrapEnvelopeRepairProfile;
        const repairProfile = pendingRepairProfile?.acceptsProfile && pendingRepairProfile.isCurrent() ? pendingRepairProfile : null;
        const appRail = readNavigationPlacementPreferences(readNavigationSurfacePlacements(storage.getState().localSettings), 'appRail');
        await fetchAndApplyProfile({
            credentials,
            request: this.createAppliedTransportRequest(target),
            shouldContinue,
            includeRepairCandidates: repairProfile !== null,
            includeDeploymentArrival: profileScope !== null && appRail?.placements.deployments === undefined
                && !readAppRailArrival(profileScope, 'deployments'),
            applyProfile: (profile) => {
                if (!shouldContinue()) return;
                if (repairProfile?.isCurrent() && this.bootstrapEnvelopeRepairProfile === repairProfile
                    && profile.repairCandidates && profile.id === getActiveServerAccountScope()?.accountId) {
                    repairProfile.candidates = profile.repairCandidates;
                    if (profile.repairCandidates.sessionMetadataUpgrades === false) {
                        this.metadataUpgradeDiscovery.satisfyEmptyBootstrap();
                    }
                }
                if (profile.pendingMachineContentRootIds?.length) {
                    this.startMachineContentRootDelivery(target, {
                        accountId: profile.id, machineIds: profile.pendingMachineContentRootIds, isCurrent: shouldContinue,
                    });
                }
                if (profile.repairCandidates?.releasedContent) this.startReleasedContentConversion(target, credentials, shouldContinue);
                this.wakeSelectedAccountReseal(profile);
                if (profileScope) {
                    storage.getState().applyProfileForScope(profileScope, profile);
                    return;
                }
                storage.getState().applyProfile(profile);
            },
        });
    }

    private fetchNativeUpdate = async () => {
        try {
            // Skip in development
            if ((Platform.OS !== 'android' && Platform.OS !== 'ios') || !Constants.expoConfig?.version) {
                return;
            }
            if (Platform.OS === 'ios' && !Constants.expoConfig?.ios?.bundleIdentifier) {
                return;
            }
            if (Platform.OS === 'android' && !Constants.expoConfig?.android?.package) {
                return;
            }

            // Get platform and app identifiers
            const platform = Platform.OS;
            const version = Constants.expoConfig?.version!;
            const appId = (Platform.OS === 'ios' ? Constants.expoConfig?.ios?.bundleIdentifier! : Constants.expoConfig?.android?.package!);

            const response = await this.requestViaConfiguredSocket('/v1/version', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    platform,
                    version,
                    app_id: appId,
                }),
            }, { includeAuth: false, recoveryRead: 'unbounded' });

            if (!response.ok) {
                log.log(`[fetchNativeUpdate] Request failed: ${response.status}`);
                throw new RetryableServerResponseError(response.status, 'Native update status is unavailable');
            }

            const data = await response.json();

            // Apply update status to storage
            if (data.update_required && data.update_url) {
                storage.getState().applyNativeUpdateStatus({
                    available: true,
                    updateUrl: data.update_url
                });
            } else {
                storage.getState().applyNativeUpdateStatus({
                    available: false
                });
            }
        } catch (error) {
            console.error('[fetchNativeUpdate] Error:', error);
            throw error;
        }
    }

    private async configureStoreObserver(): Promise<void> {
        const target = this.getAppliedTransportTarget();
        const accountId = this.serverID;
        if (!target || !accountId) return;
        const isAppliedCurrent = this.createAppliedTransportScopeGuard(target);
        const shouldContinue = () => isAppliedCurrent()
            && areServerProfileIdentifiersEquivalent(getActiveServerSnapshot().serverId, target.serverId);
        const features = await getServerFeaturesSnapshot({ serverId: target.serverId });
        if (!shouldContinue() || features.status !== 'ready' || readServerEnabledBit(features.features, 'plans') !== true) return;
        // Older Homes report Plans without a sale bit. The signed Plan still decides whether they have a native Store offer.
        if (readServerEnabledBit(features.features, 'plans.paid') === false
            && readServerEnabledBit(features.features, 'supporter') !== true) return;

        await loadAccountPlan();
        if (!shouldContinue()) return;
        const { status, data } = getAccountPlanEntry();
        await ensurePurchasesConfiguredAtLaunch({
            accountId,
            storePlansOffered: status === 'ready' && readNativeStoreBillingReference(data) === 'account',
            shouldContinue,
        });
    }

    private applySessionThinkingFromTaskLifecycle = (
        sessionId: string,
        event: import('./engine/sessions/taskLifecycle').TaskLifecycleEvent,
    ) => {
        // Message catch-up pages can contain historical task_started markers.
        // We only use lifecycle catch-up to clear stale thinking state.
        if (event.type === 'task_started') {
            return;
        }

        const createdAt = event.createdAt || nowServerMs();
        if (event.type === 'turn_aborted' || event.type === 'task_complete') {
            storage.getState().applyMessages(sessionId, [{
                // Deterministic id to keep lifecycle event application stable if the same event is observed twice.
                id: `task-lifecycle-${sessionId}-${event.type}-${event.id}-${createdAt}`,
                localId: null,
                createdAt,
                role: 'event',
                content: {
                    type: 'task-lifecycle',
                    event: event.type,
                    id: event.id,
                },
                isSidechain: false,
            }]);
        }

        const session = storage.getState().sessions[sessionId];
        if (!session || !shouldInferSessionLifecycleFromTranscript(session)) {
            return;
        }

        const nextThinking = false;
        if (!nextThinking) {
            // Even when session.thinking is already false, a delayed lifecycle event
            // should clear any optimistic thinking marker left from the send path.
            storage.getState().clearSessionOptimisticThinking(sessionId);
        }

        const lastTurnCompletedAt = event.type === 'task_complete'
            ? createdAt
            : session.lastTurnCompletedAt ?? null;

        storage.getState().applySessionTerminalLifecycle(sessionId, lastTurnCompletedAt);
    }

    private hasUserOlderLoadInFlight(sessionId: string): boolean {
        const prefix = `${sessionId}:`;
        for (const key of this.sessionMessagesLoadingOlderByKey) {
            if (key.startsWith(prefix)) {
                return true;
            }
        }
        return false;
    }

    private ensureInitialSessionMessages(sessionId: string): InvalidateSync {
        this.replayDeferredMessagesFetch(sessionId);
        const messages = this.getOrCreateMessagesSync(sessionId);
        // Hydration and admission share the initial acquisition. Visibility uses
        // the catch-up policy for known gaps rather than forcing another body read.
        if (storage.getState().sessionMessages[sessionId]?.isLoaded !== true) messages.invalidateCoalesced();
        return messages;
    }

    private replayDeferredMessagesFetch(sessionId: string): void {
        if (this.deferredMessagesFetchSessionIds.delete(sessionId)) {
            // A deferred fetch may have been discovered by the currently running
            // invalidation cycle (for example while route hydration resolves the
            // session's owner server). `invalidateCoalesced()` intentionally does
            // nothing while a cycle is already active, so it can strand the deferred
            // transcript forever. Use the normal invalidation entry point here: it
            // schedules the required post-run cycle when the first attempt is active,
            // while retaining coalescing when no attempt has started yet.
            this.getOrCreateMessagesSync(sessionId).invalidate();
        }
    }

    /**
     * End an unresolved-owner transcript deferral with the Home's own answer.
     *
     * `activeServerSessionIds` is a fetched-membership cache, so it cannot separate "this
     * Home has not listed the Session yet" from "this Session is no longer on this Home".
     * Deferring on that fact alone therefore outlives a Session that left its Home and
     * leaves its transcript on an activity indicator that never settles. Ask the one
     * authority that can answer — the same exact session hydration the Session route uses.
     * An `available` answer replays the deferral from `ensureSessionVisibleForMessageRoute`
     * itself, so no second resume path exists here; authoritative absence goes to the
     * canonical local retirement owner, which is exactly the evidence `deletedSessionIds`
     * documents and lets the route settle on its existing unavailable presentation. Every
     * other answer leaves the deferral standing: a terminal auth failure is already owned
     * by the Account-recovery surface, and a retryable one is connectivity, not absence.
     */
    private resolveUnlistedSessionOwnerOnHome(sessionId: string): void {
        void this.ensureSessionVisibleForMessageRoute(sessionId)
            .catch(() => {
                // `ensureSessionVisibleForMessageRoute` classifies its own failures into the
                // route result; an unclassified rejection is not absence evidence.
            });
    }

    private resolveTranscriptAuthority(
        session: Session,
        externalSessionLink: ExternalSessionLink | null,
    ): ExternalSessionTranscriptAuthority {
        const transportScope = this.getAppliedTransportAccountScope();
        const reachabilityScope = transportScope
            && areServerProfileIdentifiersEquivalent(session.serverId ?? transportScope.serverId, transportScope.serverId)
            ? transportScope
            : null;
        const machine = externalSessionLink
            ? resolveServerScopedMachine(storage.getState(), session.serverId, externalSessionLink.machineId)
            : null;
        const machineReachability = machine && reachabilityScope
            ? resolveMachineReachability(reachabilityScope, machine)
            : 'unknown';
        return resolveExternalSessionTranscriptAuthority({
            linked: externalSessionLink !== null,
            ownerMetadataAvailable: !externalSessionLink && session.currentStorageState === 'machine_only'
                && readSessionOwnerMetadataView(session) !== null,
            sessionAsleep: isRunningSessionConversation(externalSessionLink) && session.active !== true,
            // Unknown presence keeps the live read path, whose RPC returns the typed availability outcome.
            agentReachable: machineReachability === 'unknown' ? null : machineReachability === 'reachable',
            liveSourceKey: externalSessionLink
                ? createExternalSessionTranscriptLiveSourceKeyFromLink(externalSessionLink)
                : null,
            currentStorageState: readExternalSessionTranscriptStorageState(session.currentStorageState, externalSessionLink !== null),
            acceptedThroughServerSeq: session.acceptedThroughServerSeq ?? null,
            publishedThroughServerSeq: session.publishedThroughServerSeq ?? null,
            materializedThroughSourceAt: session.materializedThroughSourceAt ?? null,
            transcriptShareable: session.transcriptShareable ?? null,
            operationPresentation:
                ExternalSessionOperationSharedPresentationV1Schema.safeParse(
                    session.metadata?.externalSessionOperationPresentationV1,
                ).data
                ?? null,
            operationProgress:
                readExternalSessionOperationState(
                    readSessionOwnerMetadataView(session) ?? {},
                ).value?.progress
                ?? null,
        });
    }

    private async replaceWithServerTranscript(
        session: Session,
        authority: Extract<ExternalSessionTranscriptAuthority, { kind: 'server_snapshot' | 'server_partial' | 'hosted' }>,
        read: Parameters<Parameters<Sync['withSessionTranscriptRead']>[1]>[0],
    ): Promise<boolean> {
        const authorityKey = externalSessionTranscriptAuthorityKey(authority);
        const stagedMessages: NormalizedMessage[] = [];
        let stagedPage: SessionMessagesPageV1 | null = null;
        const pageOptions = read.pageOptions;
        await fetchAndApplyMessages({
            sessionId: session.id,
            serverId: read.serverId,
            sessionEncryptionMode: session.encryptionMode === 'plain' ? 'plain' : 'e2ee',
            getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
            isSessionKnown: read.isSessionKnown,
            request: read.request,
            sessionReceivedMessages: new Map(),
            applyMessages: (_sessionId, messages) => {
                stagedMessages.push(...messages);
            },
            markMessagesLoaded: () => {},
            onMessagesPage: (page) => {
                stagedPage = page;
            },
            ...pageOptions,
            log,
        });

        if (!pageOptions.isCurrent()) return false;
        const currentSession = storage.getState().sessions[session.id] ?? null;
        if (!currentSession) return false;
        const currentLink = readExternalSessionLinkFromSession(currentSession);
        const currentAuthority = this.resolveTranscriptAuthority(currentSession, currentLink);
        if (externalSessionTranscriptAuthorityKey(currentAuthority) !== authorityKey) return false;

        if (storage.getState().sessionMessages[session.id]?.messageIdsOldestFirst.length
            && !this.isExternalSessionLiveTail(session.id)) {
            this.deferredForwardLoadingSessions.add(session.id);
            return false;
        }

        const maxServerSeq = authority.kind === 'hosted' ? null : authority.maxServerSeq;
        const boundedMessages = maxServerSeq === null
            ? stagedMessages
            : stagedMessages.filter((message) => (
                typeof message.seq === 'number'
                && Number.isSafeInteger(message.seq)
                && message.seq >= 0
                && message.seq <= maxServerSeq
            ));
        this.resetSessionTranscriptState(session.id, { resetMessages: false });
        if (stagedPage) {
            this.updateSessionMessagesPaginationFromPage(
                session.id,
                { scope: 'main' },
                stagedPage,
                { allowHasMoreInference: true, deferHistoryStartCoverage: true },
            );
        }
        this.applyMessages(session.id, boundedMessages, { replaceExisting: true, alreadyThere: true });
        this.publishSessionMessagesHistoryStartCoverage(session.id);
        this.transcriptAuthorityKeyBySessionId.set(session.id, authorityKey);
        this.externalSessionTranscriptFenceAuthorityKeyBySessionId.delete(session.id);
        return true;
    }

    private fetchMessages = (sessionId: string, takeInitialPage?: () => SessionMessagesPageV1 | undefined): Promise<void> =>
        this.withTranscriptRetentionLifetime(sessionId, async signal => {
            const isCurrent = this.createServerScopeGuard();
            const serverId = storage.getState().sessions[sessionId]?.serverId;
            const priorIssue = storage.getState().getSessionTranscriptLoadIssue(sessionId);
            try {
                await this.fetchMessagesInternal(sessionId, takeInitialPage, signal);
            } catch (error) {
                if (signal.aborted) return;
                if (!isCurrent() || !areServerProfileIdentifiersEquivalent(serverId, storage.getState().sessions[sessionId]?.serverId)) throw error;
                // All transcript reads share this owner. External-session readers may already
                // have projected a more specific authority/RPC failure; preserve that signal
                // and only classify otherwise-unreported failures here so hosted/server
                // request, schema, and decryption errors cannot leave the UI's loading state
                // indistinguishable from an in-flight read.
                const currentIssue = storage.getState().getSessionTranscriptLoadIssue(sessionId);
                const wasProjectedByCurrentAttempt = currentIssue !== null && currentIssue !== priorIssue;
                const issue = currentIssue && wasProjectedByCurrentAttempt
                    ? currentIssue
                    : isMachineHiddenError(error)
                        // The conversation's computer is no longer open to this person.
                        ? { kind: 'authority_unavailable' as const, reason: 'session_asleep' as const }
                        : projectSessionTranscriptReadFailure(error);
                logSessionTranscriptReadFailure(sessionId, error, issue);
                if (!wasProjectedByCurrentAttempt) {
                    storage.getState().setSessionTranscriptLoadIssue(sessionId, issue);
                }
                throw error;
            }
        });

    private fetchMessagesInternal = async (sessionId: string, takeInitialPage: (() => SessionMessagesPageV1 | undefined) | undefined, signal: AbortSignal) => {
        // Decide what to fetch from the transcript this client has already received: live rows
        // still waiting for their frame are applied first, so a gap fetch starts at the covered prefix.
        const settling = settleReceivedSessionMessages(sessionId);
        if (settling) await settling;
        const initialSession = storage.getState().sessions[sessionId] ?? null;
        // A queued InvalidateSync callback can run after local deletion. It
        // must not recreate an empty loaded transcript for an absent session.
        if (!initialSession || signal.aborted) {
            return;
        }
        return await this.readSessionTranscriptWithAuthority(sessionId, async read => {
        if (!read.pageOptions.isCurrent()) return;
        let session: Session | null = initialSession;
        const awaitsReader = session.encryptionMode !== 'plain' && !read.encryption?.getSessionEncryption(sessionId);
        // Another publication can show the Session while its route read is still in flight. That
        // read carries the first page: this load takes it when it settles and never reads it again.
        if (awaitsReader || storage.getState().sessionMessages[sessionId]?.isLoaded !== true) {
            const sessionServerId = session.serverId;
            const hydration = Array.from(this.sessionByIdHydrationInFlight.values()).find((entry) => (
                entry.kind === 'full' && entry.sessionId === sessionId
                && entry.encryption === read.encryption
                && areServerProfileIdentifiersEquivalent(entry.serverId, sessionServerId)
                && (awaitsReader || entry.initialTranscript)
                && entry.isCurrent()
            ));
            if (hydration) {
                // Exact hydration owns reader installation. Keep this read loading
                // until that current Home/Account attempt settles; a still-missing
                // reader afterwards takes the normal terminal failure path below.
                const isCurrent = read.pageOptions.isCurrent;
                const issue = storage.getState().getSessionTranscriptLoadIssue(sessionId);
                if (issue?.kind === 'read_failed' && (
                    issue.errorCode === 'session_encryption_not_found'
                    || issue.errorCode === 'scoped_session_encryption_unavailable'
                )) storage.getState().setSessionTranscriptLoadIssue(sessionId, null);
                await hydration.promise;
                if (!isCurrent() || (awaitsReader && !hydration.isCurrent())) return;
                session = storage.getState().sessions[sessionId] ?? null;
                if (!session || !areServerProfileIdentifiersEquivalent(session.serverId, sessionServerId)) return;
            }
        }
        let externalSessionLink = readExternalSessionLinkFromSession(session);
        if (!externalSessionLink && session.currentStorageState === 'machine_only') {
            const exact = deriveLinkFromHostedMetadata(readSessionOwnerMetadataView(session), { requireExactSource: true });
            if (exact) {
                const proposed = this.resolveTranscriptAuthority(session, exact);
                if (proposed.kind === 'unavailable' && proposed.reason === 'machine_offline') {
                    storage.getState().setSessionTranscriptLoadIssue(sessionId, { kind: 'authority_unavailable', reason: proposed.reason });
                    return;
                }
                const serverId = this.getExternalSessionServerScope(sessionId);
                if (!resolveSessionLiveConsumption(sessionId, serverId).isFullContentConsumer) return;
                const admitted = await this.withSessionRequestLifetime(read.signal, signal => machineExternalSessionLinkEnsure({
                    retainedSessionId: sessionId,
                    machineId: exact.machineId,
                    agentId: exact.agentId,
                    remoteSessionId: exact.remoteSessionId,
                    source: exact.source,
                }, { serverId, signal }));
                if (!read.pageOptions.isCurrent()) return;
                if (!admitted.ok) {
                    const issue = admitted.error === 'native_transcript_missing'
                        ? { kind: 'authority_unavailable', reason: 'native_transcript_missing' } as const
                        : { kind: 'read_failed', errorCode: admitted.errorCode } as const;
                    storage.getState().setSessionTranscriptLoadIssue(sessionId, issue);
                    return;
                }
                if (admitted.created || admitted.sessionId !== sessionId) {
                    storage.getState().setSessionTranscriptLoadIssue(sessionId, { kind: 'read_failed', errorCode: 'invalid_response' });
                    return;
                }
                await this.ensureSessionVisibleForMessageRoute(sessionId, {
                    forceRefresh: true, hydrateMessages: false, serverId, signal: read.signal,
                });
                if (!read.pageOptions.isCurrent()) return;
                session = storage.getState().sessions[sessionId] ?? null;
                if (!session) return;
                externalSessionLink = readExternalSessionLinkFromSession(session);
            }
        }
        if (!externalSessionLink && this.hasFetchedSessionsSnapshotForActiveServer && !read.isSessionKnown(sessionId)) {
            // Do not fetch messages when we cannot resolve the session to either the active server
            // or a locally known owner server. This avoids cross-server message fetches. A
            // deep-link session can be transiently unresolved while its route row is committed;
            // defer that attempt instead of publishing a successful empty transcript.
            this.deferredMessagesFetchSessionIds.add(sessionId);
            this.resolveUnlistedSessionOwnerOnHome(sessionId);
            return;
        }

        if (this.hasUserOlderLoadInFlight(sessionId)
            && !this.externalSessionTailStateBySessionId.get(sessionId)?.recoveryRequired) {
            // Defer-not-drop (plan D4): background catch-up must not apply messages while a
            // user-triggered older-page load is in flight for this session (it would prepend
            // uncoordinated content under the transcript viewport). Returning is a safe success
            // for InvalidateSync; the deferral is replayed from loadOlderMessagesForChain once
            // the in-flight load settles.
            this.deferredMessagesFetchSessionIds.add(sessionId);
            return;
        }

          const hasLoadedMessages = storage.getState().sessionMessages[sessionId]?.isLoaded === true;
          // IMPORTANT: `session.seq` is a "latest known session message seq" hint (often coming from `/sessions`),
          // not necessarily the last message seq that *this device has materialized*. Using it here can cause gaps.
          const afterSeq = hasLoadedMessages ? this.readSessionMessagesCatchUpAfterSeq(sessionId) : 0;
          const sessionSeqHint = this.readSessionMessagesRemoteSeqHint(sessionId);

          const viewport = this.getSessionViewport(sessionId);
          const isPinned = viewport?.isPinned ?? true;
          const offlineForMs = this.readSocketOfflineDurationMsForSession(sessionId);
          // A read can settle after another reconnect. Credit only the gap it started after.
          const offlineCatchUp = offlineForMs > 0 && this.lastSocketDisconnectedAtMs == null
              ? this.socketOfflineCatchUpConsumedSessionIds : undefined;
          const hasAcceptedLocalPending = (storage.getState().sessionPending[sessionId]?.messages ?? []).some((message) => (
              message.deliveryStatus === 'accepted'
              && message.source !== 'server_pending'
          ));
          const requestMessages = read.request;
          const sessionEncryptionMode = session?.encryptionMode === 'plain' ? 'plain' : 'e2ee';

        const transcriptAuthority = this.resolveTranscriptAuthority(session, externalSessionLink);
          const authorityKey = externalSessionTranscriptAuthorityKey(transcriptAuthority);
          const previousAuthorityKey = this.transcriptAuthorityKeyBySessionId.get(sessionId) ?? null;
          const loadedTranscript = storage.getState().sessionMessages[sessionId];
          const hasMaterializedMessages = (loadedTranscript?.messageIdsOldestFirst.length ?? 0) > 0;
          const pageOptions = read.pageOptions;

          if (this.isExternalSessionTranscriptAuthorityFenced(sessionId, authorityKey)) {
              storage.getState().setSessionTranscriptLoadIssue(sessionId, {
                  kind: 'source_discontinuity',
              });
              return;
          }

          if (transcriptAuthority.kind === 'unavailable') {
              this.transcriptAuthorityKeyBySessionId.set(sessionId, authorityKey);
              storage.getState().setSessionTranscriptLoadIssue(sessionId, {
                  kind: 'authority_unavailable',
                  reason: transcriptAuthority.reason,
              });
              return;
          }

          if (transcriptAuthority.kind === 'live_agent' && externalSessionLink) {
              // A prior interrupted/legacy open can leave the store marked loaded while
              // materializing zero rows. Treat that state as cold for external transcripts:
              // catch-up reads only deltas and cannot recover the initial window, leaving the
              // reader with the blank list that a target jump appears to fix.
              if (!hasLoadedMessages || !hasMaterializedMessages) {
                  // A target/sidechain page can accept rows before initial loading
                  // completes. Retire that authority through the staged handoff too.
                  const replacesAcceptedAuthority = previousAuthorityKey !== authorityKey
                      && ((loadedTranscript?.reducerState.messageIds.size ?? 0) > 0
                          || this.getSessionTargetWindowState(sessionId).isWindowMode);
                  const fetchInitialAuthorityWindow = () =>
                      this.fetchExternalSessionMessages(sessionId, externalSessionLink,
                          replacesAcceptedAuthority ? { mode: 'replace' } : undefined, read.signal);
                  const didApplyCurrentAuthority = await (hasLoadedMessages
                      ? this.withSessionCatchUpNewer(sessionId, fetchInitialAuthorityWindow)
                      : fetchInitialAuthorityWindow());
                  if (didApplyCurrentAuthority) {
                      this.transcriptAuthorityKeyBySessionId.set(sessionId, authorityKey);
                      this.externalSessionTranscriptFenceAuthorityKeyBySessionId.delete(sessionId);
                      storage.getState().setSessionTranscriptLoadIssue(sessionId, null);
                  }
                  return;
              }

              let didApplyCurrentAuthority: boolean;
              if (previousAuthorityKey !== authorityKey) {
                  didApplyCurrentAuthority = await this.fetchExternalSessionMessages(
                      sessionId,
                      externalSessionLink,
                      { mode: 'replace' },
                      read.signal,
                  );
              } else {
                  didApplyCurrentAuthority = await this.catchUpExternalSessionMessages(sessionId, externalSessionLink, undefined, read.signal);
              }
              if (didApplyCurrentAuthority) {
                  this.transcriptAuthorityKeyBySessionId.set(sessionId, authorityKey);
                  this.externalSessionTranscriptFenceAuthorityKeyBySessionId.delete(sessionId);
                  storage.getState().setSessionTranscriptLoadIssue(sessionId, null);
              }
              return;
          }

          if (
              transcriptAuthority.kind === 'server_snapshot'
              || transcriptAuthority.kind === 'server_partial'
              || (
                  transcriptAuthority.kind === 'hosted'
                  && (
                      externalSessionLink !== null
                      || previousAuthorityKey !== null
                  )
                  && previousAuthorityKey !== authorityKey
              )
          ) {
              if (!hasLoadedMessages || !hasMaterializedMessages || previousAuthorityKey !== authorityKey) {
                  if (hasLoadedMessages && hasMaterializedMessages && !this.isExternalSessionLiveTail(sessionId)) {
                      this.deferredForwardLoadingSessions.add(sessionId);
                      return;
                  }
                  const replaceAuthorityWindow = () =>
                      this.replaceWithServerTranscript(session, transcriptAuthority, read);
                  const didCommit = await (hasLoadedMessages
                      ? this.withSessionCatchUpNewer(sessionId, replaceAuthorityWindow)
                      : replaceAuthorityWindow());
                  if (didCommit) {
                      storage.getState().setSessionTranscriptLoadIssue(sessionId, null);
                  }
              }
              return;
          }

          // A previous empty or interrupted open can leave a non-empty session hint with a loaded,
          // zero-row cache. Recover with a snapshot so catch-up does not preserve the blank projection.
          const needsSnapshotLoad = !hasLoadedMessages || (!hasMaterializedMessages && sessionSeqHint > 0);
          if (needsSnapshotLoad) {
              this.deferredForwardLoadingSessions.delete(sessionId);
              const prefetchedMainPage = !hasLoadedMessages && !externalSessionLink ? takeInitialPage?.() : undefined;
              const fetchSnapshot = () => fetchAndApplyMessages({
                  sessionId,
                  prefetchedMainPage,
                  serverId: read.serverId,
                  sessionEncryptionMode,
                  getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
                  isSessionKnown: read.isSessionKnown,
                  request: requestMessages,
                  sessionReceivedMessages: this.sessionReceivedMessages,
                  applyMessages: (sid, messages) => this.applyMessages(sid, messages, { alreadyThere: true }),
                  onTaskLifecycleEvent: (event) => this.applySessionThinkingFromTaskLifecycle(sessionId, event),
                  markMessagesLoaded: (sid) => {
                      this.publishSessionMessagesHistoryStartCoverage(sid);
                      // A staged route page may predate the disconnect. A fresh snapshot covers it.
                      if (!prefetchedMainPage) offlineCatchUp?.add(sid);
                      storage.getState().applyMessagesLoaded(sid);
                  },
                  onMessagesPage: (page) => {
                      this.updateSessionMessagesPaginationFromPage(sessionId, { scope: 'main' }, page, {
                          allowHasMoreInference: true, deferHistoryStartCoverage: true,
                      });
                  },
                  ...pageOptions,
                  log,
              });
              // A loaded zero-row transcript is warm state, not a first-ever load. When the
              // session shell now reports durable activity, this snapshot is the on-open catch-up
              // operation and must share the same canonical signal as every other newer repair.
              await (hasLoadedMessages
                  ? this.withSessionCatchUpNewer(sessionId, fetchSnapshot)
                  : fetchSnapshot());
              if (!pageOptions.isCurrent()) return;
              storage.getState().setSessionTranscriptLoadIssue(sessionId, null);
              return;
          }

            const decision = decideMessageCatchUpPolicy({
                isForeground: this.isForeground && !this.pauseController.isPaused(),
                isSessionVisible: resolveSessionLiveConsumption(sessionId, read.serverId).isFullContentConsumer,
                isPinned,
                materializedMaxSeq: afterSeq,
                sessionSeqHint,
                offlineForMs,
                hasAcceptedLocalPending,
                hasDeferredNewer: this.hasDeferredNewerMessages(sessionId),
                thresholds: {
                    largeGapSeq: this.syncTuning.messageLargeGapSeq,
                    maxIncrementalPagesOnResume: this.syncTuning.messageMaxIncrementalPagesOnResume,
                    forceSnapshotOfflineMs: this.syncTuning.messageForceSnapshotOfflineMs,
                },
            });

          // §13: the on-open incremental/snapshot catch-up runs its newer fetches directly here
          // (NOT through `loadNewerMessages`), so it must bracket the catch-up signal itself —
          // otherwise opening a normal session that advanced in the background performs real
          // newer-message fetching with no "Catching up…" overlay. Idle/deferred decisions and
          // the first-ever snapshot load (handled earlier) are intentionally not bracketed.
          const isCatchUpWork = decision.kind === 'incremental_batched' || decision.kind === 'tail_reset_latest_page';
          const isCatchUpSessionCurrent = (): boolean => (
              read.isSessionKnown(sessionId) && pageOptions.isCurrent()
          );
          const canRefreshLiveTail = () => (
              (this.getSessionViewport(sessionId)?.isPinned ?? true)
              && !this.getSessionTargetWindowState(sessionId).isWindowMode
              && this.isForeground
              && !this.pauseController.isPaused()
              && resolveSessionLiveConsumption(sessionId, read.serverId).isFullContentConsumer
          );
          const applyCatchUpDecision = () => applyMessageCatchUpDecision({
              decision,
              afterSeq,
              onIncrementalExhausted: () => canRefreshLiveTail() ? 'tail_reset_latest_page' : 'defer_forward_loading',
              fetchNewerPage: async (cursor) => {
                  const expectedGap = readTranscriptGap(this.deferredTranscriptState, sessionId);
                  const pageServerId = read.serverId;
                  const result = await fetchAndApplyNewerMessages({
                      sessionId,
                      serverId: pageServerId,
                      sessionEncryptionMode,
                      afterSeq: cursor,
                      limit: SESSION_MESSAGES_PAGE_SIZE,
                      getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
                      isSessionKnown: read.isSessionKnown,
                      request: requestMessages,
                      sessionReceivedMessages: this.sessionReceivedMessages,
                      applyMessages: (sid, messages) => {
                          if (isCatchUpSessionCurrent()) this.applyMessages(sid, messages);
                      },
                      onNormalizedMessages: (messages) => {
                          if (isCatchUpSessionCurrent()) ingestWorkspaceMutationMessages(sessionId, messages, pageServerId);
                      },
                      onTaskLifecycleEvent: (event) => {
                          if (isCatchUpSessionCurrent()) this.applySessionThinkingFromTaskLifecycle(sessionId, event);
                      },
                      onMessagesPage: (page) => {
                          if (!isCatchUpSessionCurrent()) return;
                          this.updateSessionMessagesPaginationFromPage(sessionId, { scope: 'main' }, page, { allowHasMoreInference: true, direction: 'newer' });
                          this.deferredTranscriptState = acknowledgeTranscriptGap(this.deferredTranscriptState, sessionId, {
                              afterSeq: cursor, expectedGap, page,
                          });
                      },
                      ...pageOptions,
                      log,
                  });

                  return {
                      messagesCount: result.page.messages.length,
                      nextAfterSeq: result.page.nextAfterSeq ?? null,
                  };
              },
              fetchSnapshotLatestPage: async () => {
                  // Read at snapshot time, not decision time: the incremental-exhausted
                  // branch advanced the contiguous head with its newer pages first.
                  const prefixMaxSeqBeforeSnapshot = this.readSessionMessagesCatchUpAfterSeq(sessionId);
                  const expectedGap = readTranscriptGap(this.deferredTranscriptState, sessionId);
                  await fetchAndApplyMessages({
                      sessionId,
                      shouldContinue: () => {
                          if (!isCatchUpSessionCurrent()) return false;
                          if (canRefreshLiveTail()) return true;
                          this.deferredForwardLoadingSessions.add(sessionId);
                          return false;
                      },
                      serverId: read.serverId,
                      sessionEncryptionMode,
                      getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
                      isSessionKnown: read.isSessionKnown,
                      request: requestMessages,
                      sessionReceivedMessages: this.sessionReceivedMessages,
                      applyMessages: (sid, messages) => {
                          if (isCatchUpSessionCurrent()) this.applyMessages(sid, messages);
                      },
                      onTaskLifecycleEvent: (event) => {
                          if (isCatchUpSessionCurrent()) this.applySessionThinkingFromTaskLifecycle(sessionId, event);
                      },
                      markMessagesLoaded: (sid) => {
                          if (isCatchUpSessionCurrent()) {
                              this.publishSessionMessagesHistoryStartCoverage(sid);
                              storage.getState().applyMessagesLoaded(sid);
                          }
                      },
                      onMessagesPage: (page) => {
                          if (!isCatchUpSessionCurrent()) return;
                          this.updateSessionMessagesPaginationFromPage(sessionId, { scope: 'main' }, page, {
                              allowHasMoreInference: true, deferHistoryStartCoverage: true,
                          });
                          this.openSessionTailDiscontinuityFromSnapshotPage(sessionId, prefixMaxSeqBeforeSnapshot, page);
                          this.deferredTranscriptState = acknowledgeTranscriptGap(this.deferredTranscriptState, sessionId, {
                              afterSeq: prefixMaxSeqBeforeSnapshot, expectedGap, page,
                          });
                      },
                      ...pageOptions,
                      log,
                  });
              },
              markLoaded: () => {
                  if (isCatchUpSessionCurrent()) storage.getState().applyMessagesLoaded(sessionId);
              },
              setDeferredForwardLoading: (deferred) => {
                  if (!isCatchUpSessionCurrent()) return;
                  if (deferred) {
                      this.deferredForwardLoadingSessions.add(sessionId);
                  } else {
                      this.deferredForwardLoadingSessions.delete(sessionId);
                  }
              },
          });
          await (isCatchUpWork
              ? this.withSessionCatchUpNewer(sessionId, applyCatchUpDecision)
              : applyCatchUpDecision());
          if (isCatchUpWork && isCatchUpSessionCurrent()) {
              offlineCatchUp?.add(sessionId);
          }
          if (isCatchUpSessionCurrent()) {
              storage.getState().setSessionTranscriptLoadIssue(sessionId, null);
          }
          }, signal);
      }

      private buildSessionMessagesPaginationKey(params: Readonly<{
          sessionId: string;
          scope: SessionMessagesScope;
          sidechainId?: string | null;
      }>): string {
          const sessionId = params.sessionId;
          if (params.scope === 'main') return `${sessionId}:main`;
          const sidechainId = typeof params.sidechainId === 'string' ? params.sidechainId.trim() : '';
          if (!sidechainId) {
              throw new Error('sidechainId is required for sidechain transcript paging');
          }
          return `${sessionId}:sidechain:${sidechainId}`;
      }

      private deleteSessionMessagesPaginationStateForSession(sessionId: string): void {
          if (this.sessionMessagesTailDiscontinuityBySessionId.has(sessionId)) {
              this.commitSessionTailDiscontinuity(sessionId, null);
          }
          const prefix = `${sessionId}:`;
          for (const key of this.sessionMessagesBeforeSeqByKey.keys()) {
              if (key.startsWith(prefix)) {
                  this.sessionMessagesBeforeSeqByKey.delete(key);
              }
          }
          for (const key of this.sessionMessagesHasMoreOlderByKey.keys()) {
              if (key.startsWith(prefix)) {
                  this.sessionMessagesHasMoreOlderByKey.delete(key);
              }
          }
          for (const key of this.sessionMessagesPaginationSupportedByKey.keys()) {
              if (key.startsWith(prefix)) {
                  this.sessionMessagesPaginationSupportedByKey.delete(key);
              }
          }
          for (const key of [...this.sessionMessagesFetchLatestInFlightByKey]) {
              if (key.startsWith(prefix)) {
                  this.sessionMessagesFetchLatestInFlightByKey.delete(key);
              }
          }
          for (const key of this.sessionMessagesFetchedLatestByKey.keys()) {
              if (key.startsWith(prefix)) {
                  this.sessionMessagesFetchedLatestByKey.delete(key);
              }
          }
          for (const key of [...this.sessionMessagesLoadingOlderByKey]) {
              if (key.startsWith(prefix)) {
                  this.sessionMessagesLoadingOlderByKey.delete(key);
              }
          }
          for (const key of [...this.sessionMessagesLoadingNewerByKey]) {
              if (key.startsWith(prefix)) {
                  this.sessionMessagesLoadingNewerByKey.delete(key);
              }
          }
          this.externalSessionOlderCursorBySessionId.delete(sessionId);
          this.externalSessionHasMoreOlderBySessionId.delete(sessionId);
          this.clearExternalSessionTailCursor(sessionId);
      }

      private getExternalSessionServerScope(sessionId: string): string | undefined {
          return resolvePreferredServerIdForSessionId(sessionId);
      }

      private getExternalSessionTailCursor(sessionId: string): string | null {
          const cached = this.externalSessionTailStateBySessionId.get(sessionId);
          if (typeof cached !== 'undefined') {
              if (cached.cursor === null) return null;
              const parsed = ExternalSessionRefreshCursorV1Schema.safeParse(cached.cursor);
              if (parsed.success) return parsed.data;
              this.externalSessionTailStateBySessionId.set(sessionId, { ...cached, cursor: null });
              saveExternalSessionTailCursor(
                  sessionId,
                  null,
                  this.getExternalSessionCursorScope(sessionId),
              );
              return null;
          }
          const persisted = loadExternalSessionTailCursor(sessionId, this.getExternalSessionCursorScope(sessionId));
          this.externalSessionTailStateBySessionId.set(sessionId, { cursor: persisted, recoveryRequired: false });
          return persisted;
      }

      private markExternalSessionTranscriptRecoveryRequired(sessionId: string): void {
          // A reset cursor can appear valid again after the source regrows. Keep
          // the accepted window and remember the observed discontinuity until
          // its staged replacement succeeds, even when the reader is detached.
          this.externalSessionTailStateBySessionId.set(sessionId, {
              cursor: this.getExternalSessionTailCursor(sessionId),
              recoveryRequired: true,
          });
          this.deferredForwardLoadingSessions.add(sessionId);
          storage.getState().setSessionTranscriptLoadIssue(sessionId, { kind: 'source_discontinuity' });
      }

      /** While the person looks at a conversation the Home doesn't keep, the running Session tells the page when its Agent adds something. */
      async followRunningSessionConversation(sessionId: string, signal: AbortSignal): Promise<void> {
          if (!isRunningOutsideHome(storage.getState().sessions[sessionId])) return;
          const leaseId = randomUUID();
          while (!signal.aborted) {
              // The first wait answers once it is accepted; from then on the Session keeps what it adds between two waits.
              await this.withSessionRequestLifetime(signal, requestSignal => waitForRunningSessionContent({
                  sessionId, serverId: this.getExternalSessionServerScope(sessionId), leaseId, signal: requestSignal ?? signal,
              }));
              await this.getOrCreateMessagesSync(sessionId).invalidateAndAwait({ signal });
          }
      }

      getAcceptedExternalSessionTailCursor(sessionId: string): string | null {
          return this.getExternalSessionTailCursor(sessionId);
      }

      subscribeAcceptedExternalSessionTailCursor(
          sessionId: string,
          listener: () => void,
      ): () => void {
          const listeners =
              this.externalSessionTailCursorListenersBySessionId.get(sessionId)
              ?? new Set<() => void>();
          listeners.add(listener);
          this.externalSessionTailCursorListenersBySessionId.set(sessionId, listeners);
          return () => {
              listeners.delete(listener);
              if (listeners.size === 0) {
                  this.externalSessionTailCursorListenersBySessionId.delete(sessionId);
              }
          };
      }

      private notifyAcceptedExternalSessionTailCursorChanged(sessionId: string): void {
          for (
              const listener
              of this.externalSessionTailCursorListenersBySessionId.get(sessionId) ?? []
          ) {
              listener();
          }
      }

      private setExternalSessionTailCursor(sessionId: string, cursor: string | null): void {
          const parsed = ExternalSessionRefreshCursorV1Schema.safeParse(cursor);
          const normalized = parsed.success ? parsed.data : null;
          const previous = this.getExternalSessionTailCursor(sessionId);
          const accepted = this.externalSessionTailStateBySessionId.get(sessionId);
          // Continuous tail growth preserves this accepted window's identity,
          // so it cannot invalidate a healthy older-page request. Reset and
          // observed discontinuity replace the record instead.
          if (accepted) accepted.cursor = normalized;
          else this.externalSessionTailStateBySessionId.set(sessionId, { cursor: normalized, recoveryRequired: false });
          saveExternalSessionTailCursor(sessionId, normalized, this.getExternalSessionCursorScope(sessionId));
          if (previous !== normalized) {
              this.notifyAcceptedExternalSessionTailCursorChanged(sessionId);
          }
      }

      private clearExternalSessionTailCursor(sessionId: string): void {
          const previous = this.getExternalSessionTailCursor(sessionId);
          this.externalSessionTailStateBySessionId.delete(sessionId);
          saveExternalSessionTailCursor(sessionId, null, this.getExternalSessionCursorScope(sessionId));
          if (previous !== null) {
              this.notifyAcceptedExternalSessionTailCursorChanged(sessionId);
          }
      }

      private isExternalSessionTranscriptAuthorityFenced(
          sessionId: string,
          authorityKey: string,
      ): boolean {
          return this.externalSessionTranscriptFenceAuthorityKeyBySessionId.get(sessionId) === authorityKey;
      }

      private fenceExternalSessionTranscriptAuthority(
          sessionId: string,
          authorityKey: string,
      ): void {
          // Keep the prior transcript visible, but remove every cursor and pagination fact
          // that could let this proven-replaced authority apply another source window.
          this.resetSessionTranscriptState(sessionId, { resetMessages: false });
          this.externalSessionTranscriptFenceAuthorityKeyBySessionId.set(sessionId, authorityKey);
          storage.getState().setSessionTranscriptLoadIssue(sessionId, {
              kind: 'source_discontinuity',
          });
      }

      private createServerScopeGuard(): () => boolean {
          const generation = this.serverScopeGeneration;
          const scope = this.embedSessionScope;
          return () => this.serverScopeGeneration === generation && (!scope || this.embedSessionScope === scope && scope.isCurrent());
      }

      private async fetchExternalSessionMessages(
          sessionId: string,
          externalSessionLink: ReturnType<typeof readExternalSessionLink> extends infer T ? Exclude<T, null> : never,
          options?: Readonly<{ mode: 'replace' | 'merge_latest' }>,
          transcriptSignal?: AbortSignal,
      ): Promise<boolean> {
          if (options && !this.isExternalSessionLiveTail(sessionId)) {
              this.deferredForwardLoadingSessions.add(sessionId);
              return false;
          }
          const serverScopeIsCurrent = this.createServerScopeGuard();
          const initialSession = storage.getState().sessions[sessionId] ?? null;
          if (!initialSession) return false;
          const retainedSessionId = initialSession.currentStorageState === 'machine_only'
              && deriveLinkFromHostedMetadata(readSessionOwnerMetadataView(initialSession), { requireExactSource: true })
              ? sessionId : undefined;
          const expectedAuthorityKey = externalSessionTranscriptAuthorityKey(
              this.resolveTranscriptAuthority(initialSession, externalSessionLink),
          );
          const acceptedCursor = this.getExternalSessionTailCursor(sessionId);
          const acceptedWindow = this.externalSessionTailStateBySessionId.get(sessionId);
          const prefixMessageIds = options?.mode === 'merge_latest' ? this.readExternalSessionPrefixMessageIds(sessionId) : [];
          const prefixMaterializedMessageIds = options?.mode === 'merge_latest'
              ? storage.getState().sessionMessages[sessionId]?.messageIdsOldestFirst ?? [] : [];
          const authorityIsCurrent = () => {
              if (transcriptSignal?.aborted || !serverScopeIsCurrent()) return false;
              if (this.isExternalSessionTranscriptAuthorityFenced(sessionId, expectedAuthorityKey)) {
                  return false;
              }
              const currentSession = storage.getState().sessions[sessionId] ?? null;
              if (!currentSession) return false;
              return externalSessionTranscriptAuthorityKey(
                  this.resolveTranscriptAuthority(
                      currentSession,
                      readExternalSessionLinkFromSession(currentSession),
                  ),
              ) === expectedAuthorityKey;
          };
          const shouldContinue = () => authorityIsCurrent()
              && this.externalSessionTailStateBySessionId.get(sessionId) === acceptedWindow
              && this.getExternalSessionTailCursor(sessionId) === acceptedCursor;
          const stagedPages: Array<Readonly<{
              items: ExternalSessionTranscriptRawMessageV1[];
              nextCursor: string | null;
          }>> = [];
          const applyOrStagePage = async (page: Readonly<{
              items: ExternalSessionTranscriptRawMessageV1[];
              nextCursor: string | null;
          }>): Promise<void> => {
              if (!shouldContinue()) return;
              stagedPages.push(page);
          };
          const initialWindow = await readInitialTranscriptSourceWindow({
              shouldContinue,
              direction: readBuiltInExternalSessionTranscriptInitialDirection(externalSessionLink.source),
              pageInitial: async ({ direction }) => {
                  const page = await this.withSessionRequestLifetime(transcriptSignal, signal => readOutsideConversationPage({
                      machineId: externalSessionLink.machineId,
                      agentId: externalSessionLink.agentId,
                      remoteSessionId: externalSessionLink.remoteSessionId,
                      source: externalSessionLink.source,
                      direction,
                      ...(retainedSessionId ? { retainedSessionId } : {}),
                  }, { serverId: this.getExternalSessionServerScope(sessionId), linkedSessionId: sessionId, signal }));
                  if (!page.ok) {
                      if (shouldContinue()) {
                          storage.getState().setSessionTranscriptLoadIssue(sessionId, {
                              kind: 'read_failed',
                              errorCode: page.errorCode,
                          });
                      }
                      throw new ExternalSessionTranscriptRpcError(page);
                  }
                  return {
                      items: page.items,
                      nextCursor: page.nextCursor ?? null,
                      tailCursor: page.tailCursor ?? null,
                      hasMore: page.hasMore === true,
                      truncated: page.truncated === true,
                  };
              },
              readAfter: async ({ cursor }) => {
                  const tail = await this.withSessionRequestLifetime(transcriptSignal, signal => readOutsideConversationAfter({
                      machineId: externalSessionLink.machineId,
                      agentId: externalSessionLink.agentId,
                      remoteSessionId: externalSessionLink.remoteSessionId,
                      source: externalSessionLink.source,
                      cursor,
                  }, { serverId: this.getExternalSessionServerScope(sessionId), linkedSessionId: sessionId, signal }));
                  if (!tail.ok) {
                      if (shouldContinue()) {
                          storage.getState().setSessionTranscriptLoadIssue(sessionId, {
                              kind: 'read_failed',
                              errorCode: tail.errorCode,
                          });
                      }
                      throw new ExternalSessionTranscriptRpcError(tail);
                  }
                  return {
                      items: tail.items,
                      nextCursor: tail.nextCursor ?? null,
                      truncated:
                          externalSessionTranscriptReadAfterRequiresResyncV1(
                              tail,
                              cursor,
                          ),
                  };
              },
              onPageItems: applyOrStagePage,
              onTailItems: applyOrStagePage,
          });
          if (!shouldContinue()) return false;

          if (initialWindow.truncated === true) {
              storage.getState().setSessionTranscriptLoadIssue(sessionId, {
                  kind: 'source_discontinuity',
              });
              return false;
          }

          if (options) {
              if (!shouldContinue()) return false;
              if (!this.isExternalSessionLiveTail(sessionId)) {
                  this.deferredForwardLoadingSessions.add(sessionId);
                  return false;
              }
              if (options.mode === 'replace') this.resetSessionTranscriptState(sessionId, { resetMessages: false });
          }
          // The request was admitted above; its own replacement retires the old
          // cursor record. Keep the authority fence without rejecting that commit.
          if (!authorityIsCurrent()) return false;
          const applied = this.applyExternalSessionTranscriptPages(
              sessionId,
              stagedPages,
              expectedAuthorityKey,
              { replaceExisting: options?.mode === 'replace' },
          );
          if (!applied) return false;
          if (options?.mode === 'merge_latest') {
              const previous = this.sessionMessagesTailDiscontinuityBySessionId.get(sessionId);
              this.commitSessionTailDiscontinuity(sessionId, openTailDiscontinuityFromOpaqueSnapshot({
                  prev: previous?.kind === 'opaque' ? previous : null,
                  prefixMessageIds, prefixMaterializedMessageIds,
                  snapshotMessageIds: applied.sourceMessageIds,
                  snapshotMaterializedMessageIds: applied.changedMessageIds,
                  nextCursor: initialWindow.hasMoreOlder ? initialWindow.olderCursor : null,
              }));
          } else {
              this.externalSessionOlderCursorBySessionId.set(sessionId, initialWindow.olderCursor);
              this.externalSessionHasMoreOlderBySessionId.set(sessionId, initialWindow.hasMoreOlder);
          }
          const nextWindow = this.externalSessionTailStateBySessionId.get(sessionId);
          if (nextWindow) this.externalSessionTailStateBySessionId.set(sessionId, { ...nextWindow, recoveryRequired: false });
          if (options?.mode !== 'replace') {
              storage.getState().applyMessagesLoaded(sessionId);
          }
          storage.getState().setSessionTranscriptLoadIssue(sessionId, null);
          if (initialWindow.hasMoreNewer) this.deferredForwardLoadingSessions.add(sessionId);
          else this.deferredForwardLoadingSessions.delete(sessionId);
          return true;
      }

      private isExternalSessionLiveTail(sessionId: string): boolean {
          return this.getSessionViewport(sessionId)?.isPinned !== false
              && !this.getSessionTargetWindowState(sessionId).isWindowMode;
      }

      private readExternalSessionSourceMessageIds(
          items: ReadonlyArray<ExternalSessionTranscriptRawMessageV1>,
          sourceIdentity: Readonly<{ agentId: string; remoteSessionId: string }>,
      ): readonly string[] {
          return items.map((item) => makeExternalSessionHistoricalImportLocalId({ ...sourceIdentity, directItemId: item.id }));
      }

      private recordExternalSessionSourcePage(
          sessionId: string,
          items: ReadonlyArray<ExternalSessionTranscriptRawMessageV1>,
          sourceIdentity: Readonly<{ agentId: string; remoteSessionId: string }>,
      ): readonly string[] {
          const ids = this.readExternalSessionSourceMessageIds(items, sourceIdentity);
          const accepted = this.externalSessionTailStateBySessionId.get(sessionId);
          if (accepted && ids.length > 0) accepted.lastSourceMessageIds = ids;
          return ids;
      }

      private readExternalSessionPrefixMessageIds(sessionId: string): readonly string[] {
          const receipt = this.externalSessionTailStateBySessionId.get(sessionId)?.lastSourceMessageIds;
          if (receipt?.length) return receipt;
          const reducer = storage.getState().sessionMessages[sessionId]?.reducerState;
          if (!reducer) return [];
          // Warm caches retain canonical source-namespaced IDs, not raw provider
          // IDs. These use the same Protocol identity as new page receipts.
          const ids = new Set(reducer.messageIds.keys());
          for (const message of reducer.messages.values()) if (message.realID) ids.add(message.realID);
          return [...ids];
      }

      private readExternalSessionPageMaterializedIds(
          sessionId: string,
          messages: readonly NormalizedMessage[],
          changed: readonly string[],
      ): readonly string[] {
          const reducer = storage.getState().sessionMessages[sessionId]?.reducerState;
          const ids = new Set(changed);
          for (const message of messages) {
              const id = reducer?.messageIds.get(message.id)
                  ?? (message.localId ? reducer?.localIds.get(message.localId) : undefined);
              if (id) ids.add(id);
          }
          return [...ids];
      }

      /**
       * Canonical bracket for newer-catch-up work that has no other co-lifecycle to release the
       * §13 signal: the on-open incremental/snapshot catch-up (`fetchMessages`), the external-session
       * tail catch-up, stale-region repair, and reconnect invalidation all funnel through here so the bottom-anchored
       * CatchUpProgressOverlay shows for the full duration. Ref-counting (see TranscriptLoadingDomain)
       * makes overlapping brackets safe (e.g. an on-open catch-up overlapping a resume drain), and the
       * finally guarantees release on every return/throw path. (`loadNewerMessages` brackets the same
       * signal inline because its begin/end share one lifecycle with its paging-key guard.)
       */
      private async withSessionCatchUpNewer<T>(sessionId: string, work: () => Promise<T>): Promise<T> {
          storage.getState().beginSessionCatchUpNewer(sessionId);
          try {
              return await work();
          } finally {
              storage.getState().endSessionCatchUpNewer(sessionId);
          }
      }

      private async catchUpExternalSessionMessages(
          sessionId: string,
          externalSessionLink: ReturnType<typeof readExternalSessionLink> extends infer T ? Exclude<T, null> : never,
          options?: Readonly<{ allowAdjacentPage?: boolean }>,
          transcriptSignal?: AbortSignal,
      ): Promise<boolean> {
          const canApplyInCurrentViewport = () => !this.getSessionTargetWindowState(sessionId).isWindowMode
              && (options?.allowAdjacentPage === true || this.isExternalSessionLiveTail(sessionId));
          if (!canApplyInCurrentViewport()) {
              this.deferredForwardLoadingSessions.add(sessionId);
              return false;
          }
          // §13 catch-up signal: surface the bottom-anchored CatchUpProgressOverlay while the resume
          // catch-up runs. `withSessionCatchUpNewer` ref-counts begin/end (see TranscriptLoadingDomain)
          // so overlapping flows for one session compose correctly and release on every return path.
          return await this.withSessionCatchUpNewer(sessionId, async () => {
              if (this.externalSessionTailStateBySessionId.get(sessionId)?.recoveryRequired) {
                  return await this.fetchExternalSessionMessages(sessionId, externalSessionLink, { mode: 'replace' }, transcriptSignal);
              }
              const serverScopeIsCurrent = this.createServerScopeGuard();
              const initialSession = storage.getState().sessions[sessionId] ?? null;
              if (!initialSession) return false;
              const expectedAuthorityKey = externalSessionTranscriptAuthorityKey(
                  this.resolveTranscriptAuthority(initialSession, externalSessionLink),
              );
              const acceptedCursor = this.getExternalSessionTailCursor(sessionId);
              const acceptedWindow = this.externalSessionTailStateBySessionId.get(sessionId);
              const shouldContinue = () => {
                  if (transcriptSignal?.aborted || !serverScopeIsCurrent()) return false;
                  if (this.externalSessionTailStateBySessionId.get(sessionId) !== acceptedWindow
                      || this.getExternalSessionTailCursor(sessionId) !== acceptedCursor) return false;
                  if (this.isExternalSessionTranscriptAuthorityFenced(sessionId, expectedAuthorityKey)) {
                      return false;
                  }
                  const currentSession = storage.getState().sessions[sessionId] ?? null;
                  if (!currentSession) return false;
                  return externalSessionTranscriptAuthorityKey(
                      this.resolveTranscriptAuthority(
                          currentSession,
                          readExternalSessionLinkFromSession(currentSession),
                      ),
                      ) === expectedAuthorityKey;
              };
              const cursor = acceptedCursor ?? 'tail';
              const forwardOnly = readBuiltInExternalSessionTranscriptInitialDirection(externalSessionLink.source) === 'newer';
              let hasMore = false;
              let recoveryRequired = false;
              const stagedPages: Array<Readonly<{
                  items: ReadonlyArray<ExternalSessionTranscriptRawMessageV1>;
                  nextCursor: string | null;
              }>> = [];
              const tail = await catchUpTranscriptSourceWindow({
                  cursor,
                  shouldContinue,
                  readAfter: async ({ cursor: nextCursor }) => {
                      const response = await this.withSessionRequestLifetime(transcriptSignal, signal => readOutsideConversationAfter({
                          machineId: externalSessionLink.machineId,
                          agentId: externalSessionLink.agentId,
                          remoteSessionId: externalSessionLink.remoteSessionId,
                          source: externalSessionLink.source,
                          cursor: nextCursor,
                      }, { serverId: this.getExternalSessionServerScope(sessionId), linkedSessionId: sessionId, signal }));
                      if (!response.ok) {
                          if (shouldContinue()) {
                              storage.getState().setSessionTranscriptLoadIssue(sessionId, {
                                  kind: 'read_failed',
                                  errorCode: response.errorCode,
                              });
                          }
                          throw new ExternalSessionTranscriptRpcError(response);
                      }
                      hasMore = response.hasMore === true;
                      recoveryRequired = externalSessionTranscriptReadAfterRequiresResyncV1(
                          response, nextCursor, { allowAdjacentPage: true },
                      );
                      return {
                          items: response.items,
                          nextCursor: response.nextCursor ?? null,
                          truncated:
                              externalSessionTranscriptReadAfterRequiresResyncV1(
                                  response,
                                  nextCursor,
                                  { allowAdjacentPage: forwardOnly || (options?.allowAdjacentPage === true && !this.isExternalSessionLiveTail(sessionId)) },
                              ),
                      };
                  },
                  onItems: async (page) => {
                      if (!shouldContinue()) return;
                      stagedPages.push(page);
                  },
              });
              if (!shouldContinue()) return false;
              if (recoveryRequired) this.markExternalSessionTranscriptRecoveryRequired(sessionId);
              if (!canApplyInCurrentViewport()) {
                  this.deferredForwardLoadingSessions.add(sessionId);
                  return false;
              }

              if (tail.truncated === true) {
                  this.deferredForwardLoadingSessions.add(sessionId);
                  return await this.fetchExternalSessionMessages(sessionId, externalSessionLink, {
                      mode: recoveryRequired ? 'replace' : 'merge_latest',
                  }, transcriptSignal);
              }
              const didApply = this.applyExternalSessionTranscriptPages(
                  sessionId,
                  stagedPages,
                  expectedAuthorityKey,
              );
              if (didApply) {
                  if (hasMore) this.deferredForwardLoadingSessions.add(sessionId);
                  else this.deferredForwardLoadingSessions.delete(sessionId);
              }
              return didApply !== null;
          });
      }

      private collectLoadedExternalSessionsForResume(): Array<{ sessionId: string; externalSessionLink: ExternalSessionLink }> {
          const state = storage.getState();
          const loadedExternalSessions: Array<{ sessionId: string; externalSessionLink: ExternalSessionLink }> = [];
          for (const [sessionId, messages] of Object.entries(state.sessionMessages)) {
              if (messages?.isLoaded !== true) continue;
              if (!resolveSessionLiveConsumption(sessionId, this.getExternalSessionServerScope(sessionId)).isFullContentConsumer) continue;
              const session = state.sessions[sessionId] ?? null;
              const externalSessionLink = readExternalSessionLinkFromSession(session);
              if (!externalSessionLink) continue;
              loadedExternalSessions.push({ sessionId, externalSessionLink });
          }
          return loadedExternalSessions;
      }

      private async catchUpLoadedExternalSessionsOnResume(): Promise<void> {
          const loadedExternalSessions = this.collectLoadedExternalSessionsForResume();
          if (loadedExternalSessions.length === 0) return;

          await runTasksWithLimit(
              loadedExternalSessions.map(({ sessionId }) => async () => {
                  try {
                      await this.fetchMessages(sessionId);
                  } catch (error) {
                      syncReliabilityTelemetry.recordCritical('sync.externalSession.resumeCatchUpFailed', {
                          sessionId,
                          message: error instanceof Error ? error.message : String(error),
                      });
                  }
              }),
              this.syncTuning.messageCatchUpConcurrencyLimit,
          );
      }

      private async loadOlderMessagesForChain(params: Readonly<{
          sessionId: string;
          scope: SessionMessagesScope;
          sidechainId?: string | null;
          beforeSeqOverride?: number;
          limit?: number;
      }>): Promise<TranscriptOlderPageLoadResult> {
          if (params.scope === 'main') {
              const session = storage.getState().sessions[params.sessionId] ?? null;
              const externalSessionLink = readExternalSessionLinkFromSession(session);
              const transcriptAuthority = session
                  ? this.resolveTranscriptAuthority(session, externalSessionLink)
                  : null;
              if (externalSessionLink && transcriptAuthority?.kind === 'live_agent') {
                  const authorityKey = externalSessionTranscriptAuthorityKey(transcriptAuthority);
                  if (this.isExternalSessionTranscriptAuthorityFenced(params.sessionId, authorityKey)) {
                      return {
                          loaded: 0,
                          hasMore: this.externalSessionHasMoreOlderBySessionId.get(params.sessionId) ?? false,
                          status: 'not_ready',
                      };
                  }
                  const appliedAuthorityKey = this.transcriptAuthorityKeyBySessionId.get(params.sessionId) ?? null;
                  if (appliedAuthorityKey !== null && appliedAuthorityKey !== authorityKey) {
                      await this.fetchMessages(params.sessionId);
                      return {
                          loaded: 0,
                          hasMore: this.externalSessionHasMoreOlderBySessionId.get(params.sessionId) ?? true,
                          status: 'not_ready',
                      };
                  }
                  if (this.externalSessionTailStateBySessionId.get(params.sessionId)?.recoveryRequired) {
                      await this.fetchExternalSessionMessages(params.sessionId, externalSessionLink, { mode: 'replace' });
                      return {
                          loaded: 0,
                          hasMore: this.externalSessionHasMoreOlderBySessionId.get(params.sessionId) ?? true,
                          status: 'not_ready',
                      };
                  }
                  const loadingKey = `${params.sessionId}:direct`;
                  if (this.sessionMessagesLoadingOlderByKey.has(loadingKey)) {
                      return {
                          loaded: 0,
                          hasMore: this.externalSessionHasMoreOlderBySessionId.get(params.sessionId) ?? true,
                          status: 'in_flight',
                      };
                  }

                  const knownHasMore = this.externalSessionHasMoreOlderBySessionId.get(params.sessionId);
                  const recordedGap = this.sessionMessagesTailDiscontinuityBySessionId.get(params.sessionId);
                  const opaqueGap = recordedGap?.kind === 'opaque' ? recordedGap : null;
                  if (opaqueGap ? opaqueGap.walkCursor === null : knownHasMore === false) {
                      return { loaded: 0, hasMore: false, status: 'no_more' };
                  }

                  const cursor = opaqueGap?.walkCursor ?? this.externalSessionOlderCursorBySessionId.get(params.sessionId) ?? null;
                  if (!cursor) {
                      return { loaded: 0, hasMore: knownHasMore ?? false, status: 'not_ready' };
                  }

                  this.sessionMessagesLoadingOlderByKey.add(loadingKey);
                  try {
                      const serverScopeIsCurrent = this.createServerScopeGuard();
                      const acceptedWindow = this.externalSessionTailStateBySessionId.get(params.sessionId);
                      const shouldContinue = () => {
                          if (!serverScopeIsCurrent()) return false;
                          if (this.externalSessionTailStateBySessionId.get(params.sessionId) !== acceptedWindow) return false;
                          if (this.isExternalSessionTranscriptAuthorityFenced(params.sessionId, authorityKey)) {
                              return false;
                          }
                          const currentSession = storage.getState().sessions[params.sessionId] ?? null;
                          if (!currentSession) return false;
                          return externalSessionTranscriptAuthorityKey(
                              this.resolveTranscriptAuthority(
                                  currentSession,
                                  readExternalSessionLinkFromSession(currentSession),
                              ),
                          ) === authorityKey;
                      };
                      const requestedLimit =
                          typeof params.limit === 'number' && Number.isFinite(params.limit)
                              ? resolveSessionMessagesPageSize({ limit: params.limit })
                              : null;
                      const page = await this.withSessionRequestLifetime(undefined, signal => readOutsideConversationPage({
                          machineId: externalSessionLink.machineId,
                          agentId: externalSessionLink.agentId,
                          remoteSessionId: externalSessionLink.remoteSessionId,
                          source: externalSessionLink.source,
                          direction: 'older',
                          cursor,
                          ...(session?.currentStorageState === 'machine_only'
                              && deriveLinkFromHostedMetadata(readSessionOwnerMetadataView(session), { requireExactSource: true })
                              ? { retainedSessionId: params.sessionId } : {}),
                          ...(requestedLimit !== null ? { maxItems: requestedLimit } : {}),
                      }, { serverId: this.getExternalSessionServerScope(params.sessionId), linkedSessionId: params.sessionId, signal }));
                      if (!shouldContinue()) {
                          return { loaded: 0, hasMore: knownHasMore ?? true, status: 'not_ready' };
                      }

                      if (!page.ok) {
                          throw new Error(page.error);
                      }

                      // Discontinuity admission runs BEFORE normalization, row application and the
                      // cursor commit. `truncated` means the provider could not serve history
                      // continuous with the cursor we asked from — a physical source replacement or
                      // rotation — so the returned rows are NOT older history for the accepted
                      // transcript. Splicing them in and committing their `nextCursor` would publish
                      // replacement data as if it were the session's own past and permanently
                      // strand the real prefix behind an unaccounted cursor.
                      //
                      // Apply zero rows, keep the accepted cursor, and delegate to the SAME
                      // replacement hydration the tail catch-up already uses.
                      // The accepted tail state retains this recovery intent while
                      // detached; it is distinct from a replaced-authority fence.
                      if (page.truncated === true) {
                          this.markExternalSessionTranscriptRecoveryRequired(params.sessionId);
                          await this.fetchExternalSessionMessages(params.sessionId, externalSessionLink, {
                              mode: 'replace',
                          });
                          return {
                              loaded: 0,
                              hasMore: this.externalSessionHasMoreOlderBySessionId.get(params.sessionId)
                                  ?? knownHasMore
                                  ?? true,
                              status: 'not_ready',
                          };
                      }

                      const sourceMessageIds = this.readExternalSessionSourceMessageIds(page.items, externalSessionLink);
                      if (opaqueGap && page.hasMore === true && page.nextCursor === cursor
                          && applyTailDiscontinuityOpaqueOlderPage({
                              prev: opaqueGap, pageMessageIds: sourceMessageIds, pageMaterializedMessageIds: [], nextCursor: cursor,
                          }) !== null) {
                          console.error('Failed to load older external session messages: page cursor did not advance');
                          return { loaded: 0, hasMore: true, status: 'not_ready' };
                      }
                      const normalizedMessages = normalizeExternalSessionTranscriptMessages(page.items, {
                          agentId: externalSessionLink.agentId,
                          remoteSessionId: externalSessionLink.remoteSessionId,
                      });
                      let changedMessageIds: readonly string[] = [];
                      if (normalizedMessages.length > 0) {
                          changedMessageIds = this.applyMessages(params.sessionId, normalizedMessages, { notifyVoice: false }).changed;
                      }
                      if (opaqueGap) {
                          const nextGap = applyTailDiscontinuityOpaqueOlderPage({
                              prev: opaqueGap, pageMessageIds: sourceMessageIds,
                              pageMaterializedMessageIds: this.readExternalSessionPageMaterializedIds(params.sessionId, normalizedMessages, changedMessageIds),
                              nextCursor: page.hasMore ? page.nextCursor ?? null : null,
                          });
                          this.commitSessionTailDiscontinuity(params.sessionId, nextGap);
                          const hasMore = nextGap ? nextGap.walkCursor !== null : knownHasMore ?? false;
                          return { loaded: normalizedMessages.length, hasMore, status: hasMore ? 'loaded' : 'no_more' };
                      }

                      this.externalSessionOlderCursorBySessionId.set(params.sessionId, page.nextCursor ?? null);
                      this.externalSessionHasMoreOlderBySessionId.set(params.sessionId, page.hasMore === true);

                      return {
                          loaded: normalizedMessages.length,
                          hasMore: page.hasMore === true,
                          status: page.hasMore === true ? 'loaded' : 'no_more',
                      };
                  } catch (error) {
                      console.error('Failed to load older direct session messages:', error);
                      // A FAILED read, not an empty page: rows and the accepted older cursor are
                      // untouched, so the reader must see the failure and be able to retry it.
                      return { loaded: 0, hasMore: knownHasMore ?? true, status: 'retryable_error' };
                  } finally {
                      this.sessionMessagesLoadingOlderByKey.delete(loadingKey);
                      this.replayDeferredMessagesFetch(params.sessionId);
                  }
              }
              if (transcriptAuthority?.kind === 'unavailable') {
                  return { loaded: 0, hasMore: false, status: 'not_ready' };
              }
          }

          const pagingKey = this.buildSessionMessagesPaginationKey({
              sessionId: params.sessionId,
              scope: params.scope,
              sidechainId: params.sidechainId,
          });

          if (this.sessionMessagesLoadingOlderByKey.has(pagingKey)) {
              return {
                  loaded: 0,
                  hasMore: this.sessionMessagesHasMoreOlderByKey.get(pagingKey) ?? true,
                  status: 'in_flight',
              };
          }

          const knownHasMore = this.sessionMessagesHasMoreOlderByKey.get(pagingKey);
          const normalizedBeforeSeqOverride =
              typeof params.beforeSeqOverride === 'number' && Number.isFinite(params.beforeSeqOverride)
                  ? Math.max(1, Math.trunc(params.beforeSeqOverride))
                  : null;
          const recordedBeforeSeq = this.sessionMessagesBeforeSeqByKey.get(pagingKey) ?? null;
          // Tail-reset discontinuity walk: while a hole is open on the main chain, plain
          // older loads page DOWN FROM THE TAIL ISLAND (hole-fill), never from the
          // monotone-min cursor — that cursor still points below the pre-gap prefix and
          // paging from it skipped the hole forever. Cursor-override loads (fork parent
          // context) keep legacy behavior and never advance the walk.
          const recordedDiscontinuity = params.scope === 'main' && normalizedBeforeSeqOverride === null
              ? this.sessionMessagesTailDiscontinuityBySessionId.get(params.sessionId) ?? null
              : null;
          const tailDiscontinuity = recordedDiscontinuity?.kind === 'seq' ? recordedDiscontinuity : null;
          if (
              knownHasMore === false
              && (
                  normalizedBeforeSeqOverride === null
                  || (typeof recordedBeforeSeq === 'number' && recordedBeforeSeq <= normalizedBeforeSeqOverride)
              )
          ) {
              return { loaded: 0, hasMore: false, status: 'no_more' };
          }

          const supported = this.sessionMessagesPaginationSupportedByKey.get(pagingKey);
          if (supported === false) {
              return { loaded: 0, hasMore: false, status: 'no_more' };
          }

          const beforeSeq = tailDiscontinuity?.walkCursor ?? normalizedBeforeSeqOverride ?? recordedBeforeSeq;
          if (!beforeSeq) {
              // Pagination state is initialized during the initial `/messages` fetch. If we haven't
              // seen it yet, don't permanently disable pagination on the UI side.
              return { loaded: 0, hasMore: knownHasMore ?? true, status: 'not_ready' };
          }

          this.sessionMessagesLoadingOlderByKey.add(pagingKey);
          const session = storage.getState().sessions[params.sessionId] ?? null;
          const sessionEncryptionMode = session?.encryptionMode === 'plain' ? 'plain' : 'e2ee';
          try {
              return await this.withSessionTranscriptRead<TranscriptOlderPageLoadResult>(params.sessionId, async read => {
              const pageOptions = read.pageOptions;
              const result = await fetchAndApplyOlderMessages({
                  sessionId: params.sessionId,
                  serverId: read.serverId,
                  sessionEncryptionMode,
                  beforeSeq,
                  limit: resolveSessionMessagesPageSize({ limit: params.limit }),
                  scope: params.scope,
                  sidechainId: params.sidechainId ?? null,
                  getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
                  isSessionKnown: read.isSessionKnown,
                  request: read.request,
                  sessionReceivedMessages: this.sessionReceivedMessages,
                  applyMessages: (sid, messages) => this.applyMessages(sid, messages, { notifyVoice: false }),
                  ...pageOptions,
                  log,
              });

              // The page pipeline can return its missing-session sentinel after
              // decrypt. Do not reinterpret that empty page as terminal history:
              // delete-wins must leave pagination and deferred state absent.
              if (!read.isSessionKnown(params.sessionId) || !pageOptions.isCurrent()) {
                  return { loaded: 0, hasMore: knownHasMore ?? true, status: 'not_ready' };
              }

              if (result.page.messages.length === 0) {
                  this.updateSessionMessagesPaginationFromPage(
                      params.sessionId,
                      { scope: params.scope, sidechainId: params.sidechainId ?? null },
                      result.page,
                      { allowHasMoreInference: true },
                  );
                  if (tailDiscontinuity !== null) {
                      const nextDiscontinuity = applyTailDiscontinuityOlderPage({
                          prev: tailDiscontinuity,
                          pageMinSeq: null,
                          nextBeforeSeq: typeof result.page.nextBeforeSeq === 'number'
                              ? result.page.nextBeforeSeq
                              : null,
                      });
                      // Terminal network exhaustion does not make the stale prefix
                      // contiguous. Keep the canonical discontinuity record (and its
                      // deepest prefix authority) while hasMore=false stops this walk.
                      // A later tail reset can then restart from a new island without
                      // forgetting the still-disconnected prefix.
                      if (
                          nextDiscontinuity !== null
                          || typeof result.page.nextBeforeSeq === 'number'
                      ) {
                          this.commitSessionTailDiscontinuity(params.sessionId, nextDiscontinuity);
                      }
                      if (nextDiscontinuity !== null) {
                          return { loaded: 0, hasMore: true, status: 'loaded' };
                      }
                  }
                  if (normalizedBeforeSeqOverride !== null) {
                      const currentBeforeSeq = this.sessionMessagesBeforeSeqByKey.get(pagingKey);
                      this.sessionMessagesBeforeSeqByKey.set(
                          pagingKey,
                          typeof currentBeforeSeq === 'number'
                              ? Math.min(currentBeforeSeq, normalizedBeforeSeqOverride)
                              : normalizedBeforeSeqOverride,
                      );
                  }
                  const hasMore = this.sessionMessagesHasMoreOlderByKey.get(pagingKey) ?? false;
                  return {
                      loaded: 0,
                      hasMore,
                      status: hasMore ? 'loaded' : 'no_more',
                  };
              }

              this.updateSessionMessagesPaginationFromPage(
                  params.sessionId,
                  { scope: params.scope, sidechainId: params.sidechainId ?? null },
                  result.page,
                  { allowHasMoreInference: true },
              );

              if (tailDiscontinuity !== null) {
                  let pageMinSeq: number | null = null;
                  for (const message of result.page.messages) {
                      if (typeof message.seq === 'number' && Number.isFinite(message.seq)) {
                          pageMinSeq = pageMinSeq === null ? message.seq : Math.min(pageMinSeq, message.seq);
                      }
                  }
                  const nextDiscontinuity = applyTailDiscontinuityOlderPage({
                      prev: tailDiscontinuity,
                      pageMinSeq,
                      nextBeforeSeq: typeof result.page.nextBeforeSeq === 'number' ? result.page.nextBeforeSeq : null,
                  });
                  this.commitSessionTailDiscontinuity(params.sessionId, nextDiscontinuity);
                  if (nextDiscontinuity !== null) {
                      // The hole is still open: more older content exists by construction.
                      return { loaded: result.applied, hasMore: true, status: 'loaded' };
                  }
              }

              const hasMore = this.sessionMessagesHasMoreOlderByKey.get(pagingKey) ?? false;
              if (hasMore === false) {
                  return { loaded: result.applied, hasMore: false, status: 'no_more' };
              }

              return { loaded: result.applied, hasMore, status: 'loaded' };
              });
          } catch (error) {
              console.error('Failed to load older messages:', error);
              // A FAILED read, not an empty page: `beforeSeq` and the applied rows are
              // untouched, so the reader must see the failure and be able to retry it.
              return { loaded: 0, hasMore: knownHasMore ?? true, status: 'retryable_error' };
          } finally {
              this.sessionMessagesLoadingOlderByKey.delete(pagingKey);
              this.replayDeferredMessagesFetch(params.sessionId);
          }
      }

      public async loadOlderMessages(sessionId: string, options?: LoadOlderMessagesOptions): Promise<TranscriptOlderPageLoadResult> {
          if (options?.authority) {
              const authority = options.authority;
              const normalizedSessionId = String(sessionId ?? '').trim();
              const isCurrent = (): boolean => this.isServerAccountSessionReadCurrent(
                  authority,
                  normalizedSessionId,
              );
              if (
                  !normalizedSessionId
                  || !isCurrent()
              ) {
                  return { loaded: 0, hasMore: true, status: 'not_ready' };
              }
              const pagingKey = this.buildSessionMessagesPaginationKey({
                  sessionId: normalizedSessionId,
                  scope: 'main',
              });
              const knownHasMore = this.sessionMessagesHasMoreOlderByKey.get(pagingKey);
              if (knownHasMore === false) {
                  return { loaded: 0, hasMore: false, status: 'no_more' };
              }
              const beforeSeq = this.sessionMessagesBeforeSeqByKey.get(pagingKey) ?? null;
              if (!beforeSeq) {
                  return {
                      loaded: 0,
                      hasMore: knownHasMore ?? true,
                      status: 'not_ready',
                  };
              }
              const session = storage.getState().sessions[normalizedSessionId] ?? null;
              const result = await fetchAndApplyOlderMessages({
                  sessionId: normalizedSessionId,
                  serverId: authority.scope.serverId,
                  sessionEncryptionMode: session?.encryptionMode === 'plain' ? 'plain' : 'e2ee',
                  beforeSeq,
                  limit: resolveSessionMessagesPageSize({ limit: options.limit }),
                  scope: 'main',
                  getSessionEncryption: (id) =>
                      this.getSessionMessagesEncryptionForAuthority(authority, id),
                  isSessionKnown: () => isCurrent(),
                  request: (path) => authority.request(path, { method: 'GET' }),
                  sessionReceivedMessages: new Map(),
                  applyMessages: (sid, messages) => {
                      if (isCurrent()) {
                          this.applyMessages(sid, messages, { notifyVoice: false });
                      }
                  },
                  onMessagesPage: (page) => {
                      if (isCurrent()) {
                          this.updateSessionMessagesPaginationFromPage(
                              normalizedSessionId,
                              { scope: 'main' },
                              page,
                              { allowHasMoreInference: true },
                          );
                      }
                  },
                  ...this.getSessionMessagesPageOptions(normalizedSessionId, authority),
                  log,
              });
              if (!isCurrent()) {
                  return { loaded: 0, hasMore: true, status: 'not_ready' };
              }
              const hasMore = this.sessionMessagesHasMoreOlderByKey.get(pagingKey)
                  ?? result.page.hasMore === true;
              return {
                  loaded: result.applied,
                  hasMore,
                  status: hasMore ? 'loaded' : 'no_more',
              };
          }
          return this.loadOlderMessagesForChain({ sessionId, scope: 'main', limit: options?.limit });
      }

      public async loadOlderMessagesFromCursor(sessionId: string, beforeSeq: number, options?: LoadOlderMessagesOptions): Promise<TranscriptOlderPageLoadResult> {
          return this.loadOlderMessagesForChain({ sessionId, scope: 'main', beforeSeqOverride: beforeSeq, limit: options?.limit });
      }

      private readTargetWindowTargetSeq(target: LoadTargetWindowMessagesTarget): number | null {
          const raw = target.kind === 'seq' ? target.seq : target.seqHint;
          return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : null;
      }

      private buildTargetWindowId(
          sessionId: string,
          target: LoadTargetWindowMessagesTarget,
          targetSeq: number,
      ): string {
          if (target.kind === 'seq') {
              return `${sessionId}:main:seq:${targetSeq}`;
          }
          return `${sessionId}:main:route:${encodeURIComponent(target.routeMessageId)}:seq:${targetSeq}`;
      }

      private isRouteMessageIdLoaded(sessionId: string, routeMessageId: string): boolean {
          const sessionMessages = storage.getState().sessionMessages[sessionId];
          if (!sessionMessages) return false;
          return resolveSessionMessageRouteId({
              routeMessageId,
              messagesById: sessionMessages.messagesById,
              reducerState: sessionMessages.reducerState,
          }) !== null;
      }

      private readonly inactiveSessionMessagesWindowState = createInactiveSessionMessagesWindowState();
      private sessionTargetWindowStateListeners = new Map<string, Set<() => void>>();

      public getSessionTargetWindowState(sessionId: string): SessionMessagesWindowState {
          const normalizedSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
          if (!normalizedSessionId) return this.inactiveSessionMessagesWindowState;
          return this.sessionMessagesWindowStateBySessionId.get(normalizedSessionId)
              ?? this.inactiveSessionMessagesWindowState;
      }

      public subscribeSessionTargetWindowState(sessionId: string, listener: () => void): () => void {
          const normalizedSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
          if (!normalizedSessionId) return () => undefined;
          let listeners = this.sessionTargetWindowStateListeners.get(normalizedSessionId);
          if (!listeners) {
              listeners = new Set();
              this.sessionTargetWindowStateListeners.set(normalizedSessionId, listeners);
          }
          listeners.add(listener);
          return () => {
              listeners?.delete(listener);
              if (listeners && listeners.size === 0) {
                  this.sessionTargetWindowStateListeners.delete(normalizedSessionId);
              }
          };
      }

      private notifySessionTargetWindowStateListeners(sessionId: string): void {
          const listeners = this.sessionTargetWindowStateListeners.get(sessionId);
          if (!listeners) return;
          for (const listener of [...listeners]) {
              listener();
          }
      }

      private setSessionTargetWindowState(sessionId: string, state: SessionMessagesWindowState): void {
          this.sessionMessagesWindowStateBySessionId.set(sessionId, state);
          this.notifySessionTargetWindowStateListeners(sessionId);
      }

      public async loadTargetWindowMessages(
          sessionId: string,
          target: LoadTargetWindowMessagesTarget,
          options?: LoadTargetWindowMessagesOptions,
      ): Promise<LoadTargetWindowMessagesResult> {
          const normalizedSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
          const targetSeq = this.readTargetWindowTargetSeq(target);
          let windowId = normalizedSessionId && targetSeq !== null
              ? this.buildTargetWindowId(normalizedSessionId, target, targetSeq)
              : '';
          const currentWindowState = normalizedSessionId
              ? this.getSessionTargetWindowState(normalizedSessionId)
              : createInactiveSessionMessagesWindowState();
          if (options?.continuationWindowId) {
              if (!currentWindowState.isWindowMode || currentWindowState.windowId !== options.continuationWindowId
                  || currentWindowState.targetSeq !== targetSeq || options.direction === 'initial') {
                  return {
                      status: 'stale', windowId, targetSeq: targetSeq ?? 0, targetPresent: false, rawSeqs: [], appliedSeqs: [],
                      olderCursor: currentWindowState.olderCursor, newerCursor: currentWindowState.newerCursor,
                      hasMoreOlder: currentWindowState.hasMoreOlder, hasMoreNewer: currentWindowState.hasMoreNewer,
                  };
              }
              windowId = options.continuationWindowId;
          }
          if (!normalizedSessionId || targetSeq === null) {
              return {
                  status: 'not_ready',
                  windowId,
                  targetSeq: targetSeq ?? 0,
                  targetPresent: false,
                  rawSeqs: [],
                  appliedSeqs: [],
                  olderCursor: currentWindowState.olderCursor,
                  newerCursor: currentWindowState.newerCursor,
                  hasMoreOlder: currentWindowState.hasMoreOlder,
                  hasMoreNewer: currentWindowState.hasMoreNewer,
              };
          }

          const session = storage.getState().sessions[normalizedSessionId] ?? null;
          const externalSessionLink = readExternalSessionLinkFromSession(session);
          const transcriptAuthority = session
              ? this.resolveTranscriptAuthority(session, externalSessionLink)
              : null;
          if (
              transcriptAuthority?.kind === 'live_agent'
              || transcriptAuthority?.kind === 'unavailable'
          ) {
              return {
                  status: 'not_ready',
                  windowId,
                  targetSeq,
                  targetPresent: false,
                  rawSeqs: [],
                  appliedSeqs: [],
                  olderCursor: currentWindowState.olderCursor,
                  newerCursor: currentWindowState.newerCursor,
                  hasMoreOlder: currentWindowState.hasMoreOlder,
                  hasMoreNewer: currentWindowState.hasMoreNewer,
              };
          }

          const sessionEncryptionMode = session?.encryptionMode === 'plain' ? 'plain' : 'e2ee';
          const direction = options?.direction === 'older' || options?.direction === 'newer'
              ? options.direction
              : 'initial';

          try {
              return await this.withSessionTranscriptRead(normalizedSessionId, read => fetchAndApplyTargetWindowMessages({
                  sessionId: normalizedSessionId,
                  serverId: read.serverId,
                  windowId,
                  target,
                  direction,
                  limit: resolveSessionMessagesPageSize({ limit: options?.limit }),
                  scope: 'main',
                  sessionEncryptionMode,
                  getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
                  isSessionKnown: read.isSessionKnown,
                  isRouteMessageIdLoaded: (routeMessageId) => this.isRouteMessageIdLoaded(normalizedSessionId, routeMessageId),
                  request: read.request,
                  sessionReceivedMessages: this.sessionReceivedMessages,
                  applyMessages: (sid, messages) => this.applyMessages(sid, messages, { notifyVoice: false }),
                  getWindowState: () => this.getSessionTargetWindowState(normalizedSessionId),
                  setWindowState: (state) => this.setSessionTargetWindowState(normalizedSessionId, state),
                  now: () => Date.now(),
                  ...read.pageOptions,
                  log,
              }));
          } catch (error) {
              console.error('Failed to load target-window messages:', error);
              const state = this.getSessionTargetWindowState(normalizedSessionId);
              return {
                  status: isRetryableTargetWindowLoadError(error)
                      ? 'retryable_error'
                      : 'not_ready',
                  windowId,
                  targetSeq,
                  targetPresent: false,
                  rawSeqs: [],
                  appliedSeqs: [],
                  olderCursor: state.olderCursor,
                  newerCursor: state.newerCursor,
                  hasMoreOlder: state.hasMoreOlder,
                  hasMoreNewer: state.hasMoreNewer,
              };
          }
      }

      /**
       * A live Agent transcript has exactly ONE read authority and ONE cursor: the bounded
       * global Agent page walked by `loadOlderMessagesForChain`. Sidechain rows are not a
       * separate stream — they arrive in that same page carrying `sidechainId`, and the
       * reducer indexes them under it. There is no Agent sidechain read, and the hosted
       * server `/messages` sidechain scope is NOT peer authority here: the common apply
       * boundary correctly drops every persisted server row for a `live_agent` session, so
       * asking the server can only apply zero rows while looking like a completed load.
       */
      private isLiveAgentTranscriptSession(sessionId: string): boolean {
          const session = storage.getState().sessions[sessionId] ?? null;
          if (!session) return false;
          const externalSessionLink = readExternalSessionLinkFromSession(session);
          if (!externalSessionLink) return false;
          return this.resolveTranscriptAuthority(session, externalSessionLink).kind === 'live_agent';
      }

      private readLoadedSidechainRowCount(sessionId: string, sidechainId: string): number {
          return storage.getState().sessionMessages[sessionId]
              ?.reducerState
              ?.sidechains
              ?.get(sidechainId)
              ?.length
              ?? 0;
      }

      /**
       * Demand hydration for a live-Agent sidechain: the child rows either are already in
       * the common store or lie behind the session's own older Agent history. Advance the
       * one global cursor by a single page per call and report progress through the
       * existing statuses, so the caller's demand-retry owner drives the walk and no second
       * loop, timer or cursor is introduced here. `no_more` is an authoritative answer:
       * with the Agent history exhausted, an absent sidechain is empty, not pending.
       */
      private async ensureLiveAgentSidechainRowsLoaded(
          sessionId: string,
          sidechainId: string,
      ): Promise<'loaded' | 'not_ready' | 'in_flight'> {
          if (this.readLoadedSidechainRowCount(sessionId, sidechainId) > 0) return 'loaded';
          const older = await this.loadOlderMessagesForChain({ sessionId, scope: 'main' });
          if (this.readLoadedSidechainRowCount(sessionId, sidechainId) > 0) return 'loaded';
          switch (older.status) {
              case 'loaded':
              case 'in_flight':
                  return 'in_flight';
              case 'no_more':
                  return 'loaded';
              default:
                  return 'not_ready';
          }
      }

      public async ensureSidechainMessagesLoaded(sessionId: string, sidechainId: string): Promise<'loaded' | 'not_ready' | 'in_flight'> {
          const normalizedSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
          const normalizedSidechainId = typeof sidechainId === 'string' ? sidechainId.trim() : '';
          if (!normalizedSessionId || !normalizedSidechainId) return 'not_ready';

          if (this.isLiveAgentTranscriptSession(normalizedSessionId)) {
              return await this.ensureLiveAgentSidechainRowsLoaded(normalizedSessionId, normalizedSidechainId);
          }

          const pagingKey = this.buildSessionMessagesPaginationKey({
              sessionId: normalizedSessionId,
              scope: 'sidechain',
              sidechainId: normalizedSidechainId,
          });

          // A completed load covers the known Session head, including empty sidechains.
          // Renewed demand catches up only when durable activity advanced while away.
          const remoteSeqHint = this.readSessionMessagesRemoteSeqHint(normalizedSessionId);
          const fetchedThroughSeq = this.sessionMessagesFetchedLatestByKey.get(pagingKey);
          if (fetchedThroughSeq !== undefined && fetchedThroughSeq >= remoteSeqHint) {
              return 'loaded';
          }

          if (this.sessionMessagesFetchLatestInFlightByKey.has(pagingKey)) {
              return 'in_flight';
          }

          this.sessionMessagesFetchLatestInFlightByKey.add(pagingKey);
          const session = storage.getState().sessions[normalizedSessionId] ?? null;
          const sessionEncryptionMode = session?.encryptionMode === 'plain' ? 'plain' : 'e2ee';
          try {
              return await this.withSessionTranscriptRead<'loaded' | 'not_ready'>(normalizedSessionId, async read => {
              const pageOptions = read.pageOptions;
              const fetchParams = {
                  sessionId: normalizedSessionId,
                  serverId: read.serverId,
                  sessionEncryptionMode,
                  scope: 'sidechain',
                  sidechainId: normalizedSidechainId,
                  getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
                  isSessionKnown: read.isSessionKnown,
                  request: read.request,
                  sessionReceivedMessages: this.sessionReceivedMessages,
                  applyMessages: (sid, messages) => this.applyMessages(sid, messages, { notifyVoice: false }),
                  markMessagesLoaded: () => {},
                  onMessagesPage: (page) => {
                      this.updateSessionMessagesPaginationFromPage(
                          normalizedSessionId,
                          { scope: 'sidechain', sidechainId: normalizedSidechainId },
                          page,
                          { allowHasMoreInference: true, direction: fetchedThroughSeq === undefined ? 'older' : 'newer' },
                      );
                  },
                  ...pageOptions,
                  log,
              } satisfies Parameters<typeof fetchAndApplyMessages>[0];
              if (fetchedThroughSeq === undefined) {
                  await fetchAndApplyMessages(fetchParams);
              } else {
                  // Follow newer pages from the last covered head, rather than merging a
                  // latest snapshot that could strand a gap above retained older history.
                  let afterSeq = fetchedThroughSeq;
                  for (;;) {
                      const result = await fetchAndApplyNewerMessages({
                          ...fetchParams,
                          afterSeq,
                          limit: SESSION_MESSAGES_PAGE_SIZE,
                      });
                      if (result.page.messages.length === 0 || result.page.nextAfterSeq == null) break;
                      afterSeq = result.page.nextAfterSeq;
                  }
              }
              if (!pageOptions.isCurrent()) return 'not_ready';
              this.sessionMessagesFetchedLatestByKey.set(pagingKey, remoteSeqHint);
              return 'loaded';
              });
          } catch (error) {
              console.error('Failed to fetch sidechain messages:', error);
              return 'not_ready';
          } finally {
              this.sessionMessagesFetchLatestInFlightByKey.delete(pagingKey);
          }
      }

      public async loadOlderSidechainMessages(sessionId: string, sidechainId: string): Promise<TranscriptOlderPageLoadResult> {
          const normalizedSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
          const normalizedSidechainId = typeof sidechainId === 'string' ? sidechainId.trim() : '';
          if (!normalizedSessionId || !normalizedSidechainId) {
              return { loaded: 0, hasMore: true, status: 'not_ready' };
          }

          // Older sidechain history for a live Agent IS older global history; there is no
          // separate child cursor to initialize or advance.
          if (this.isLiveAgentTranscriptSession(normalizedSessionId)) {
              return await this.loadOlderMessagesForChain({
                  sessionId: normalizedSessionId,
                  scope: 'main',
              });
          }

          const pagingKey = this.buildSessionMessagesPaginationKey({
              sessionId: normalizedSessionId,
              scope: 'sidechain',
              sidechainId: normalizedSidechainId,
          });

          if (
              !this.sessionMessagesFetchedLatestByKey.has(pagingKey)
              && !this.sessionMessagesBeforeSeqByKey.has(pagingKey)
              && !this.sessionMessagesHasMoreOlderByKey.has(pagingKey)
              && !this.sessionMessagesPaginationSupportedByKey.has(pagingKey)
          ) {
              const init = await this.ensureSidechainMessagesLoaded(normalizedSessionId, normalizedSidechainId);
              if (init === 'in_flight') {
                  return { loaded: 0, hasMore: true, status: 'in_flight' };
              }
              if (init !== 'loaded') {
                  return { loaded: 0, hasMore: true, status: 'not_ready' };
              }
          }

          return this.loadOlderMessagesForChain({
              sessionId: normalizedSessionId,
              scope: 'sidechain',
              sidechainId: normalizedSidechainId,
          });
      }

        public async loadOlderMessagesForkAware(childSessionId: string, options?: LoadOlderMessagesOptions): Promise<TranscriptOlderPageLoadResult> {
            const fork = getForkedTranscriptSnapshotCached(storage.getState() as any, childSessionId);
            if (!fork) return this.loadOlderMessages(childSessionId, options);

            const request = resolveNextForkedTranscriptLoadOlderRequest({
                fork,
                getHasMoreOlder: (id) => this.readSessionOwnOlderMessagesAvailability(id) ?? undefined,
                getBeforeSeqCursor: (id) => {
                    const key = this.buildSessionMessagesPaginationKey({ sessionId: id, scope: 'main' });
                    return this.sessionMessagesBeforeSeqByKey.get(key);
                },
            });
            if (!request) {
                return { loaded: 0, hasMore: false, status: 'no_more' };
            }

            if (request.sessionId !== childSessionId) {
                const hydration = await this.ensureSessionVisibleForMessageRoute(request.sessionId);
                if (hydration.kind !== 'available') {
                    return { loaded: 0, hasMore: true, status: 'not_ready' };
                }
            }

            const result =
                request.kind === 'loadOlderFromCursor'
                    ? await this.loadOlderMessagesFromCursor(request.sessionId, request.beforeSeq, options)
                    : await this.loadOlderMessages(request.sessionId, options);

            const overallHasMore = computeForkedTranscriptHasMoreOlder({
                fork,
                getHasMoreOlder: (id) => this.readSessionOwnOlderMessagesAvailability(id) ?? undefined,
            });

            if (overallHasMore === false) {
                return { ...result, hasMore: false, status: 'no_more' };
            }
            // A forked transcript can page multiple segments (child first, then ancestors). If the selected
            // segment is exhausted (`status: no_more`) but older context remains in another segment, treat the
            // overall forked transcript as still having more. This avoids UI/FlashList consumers prematurely
            // terminating paging based on the segment-local status.
            const normalizedStatus = result.status === 'no_more' ? 'loaded' : result.status;
            return { ...result, hasMore: true, status: normalizedStatus };
        }

        /**
         * Prefetch fork ancestor context once nearer fork segments are exhausted.
         *
         * This does NOT materialize/copy messages into the child session. It only loads the relevant
         * ancestor session pages into the local cache (bounded by each segment's cutoff), and avoids
         * revealing older read-only context before the child transcript's own older pages are loaded.
         */
        public async prefetchForkedTranscriptContext(childSessionId: string): Promise<void> {
            const fork = getForkedTranscriptSnapshotCached(storage.getState() as any, childSessionId);
            if (!fork) return;

            const missingSegments = fork.segments.filter((seg, index) => {
                if (
                    seg.isReadOnlyContext !== true ||
                    typeof seg.cutoffSeqInclusive !== 'number' ||
                    !Number.isFinite(seg.cutoffSeqInclusive) ||
                    seg.cutoffSeqInclusive < 0 ||
                    (seg.messageIdsOldestFirst?.length ?? 0) > 0
                ) {
                    return false;
                }

                for (let i = index + 1; i < fork.segments.length; i += 1) {
                    const closerSegment = fork.segments[i];
                    if (!closerSegment) continue;
                    if (this.readSessionOwnOlderMessagesAvailability(closerSegment.sessionId) !== false) {
                        return false;
                    }
                }

                return true;
            });
            if (missingSegments.length === 0) return;

            for (const seg of missingSegments) {
                const hydration = await this.ensureSessionVisibleForMessageRoute(seg.sessionId);
                if (hydration.kind !== 'available') continue;

                const cutoff = Math.max(0, Math.trunc(seg.cutoffSeqInclusive as number));
                await this.loadOlderMessagesFromCursor(seg.sessionId, cutoff + 1).catch(() => {});
            }
        }

      public markSessionLiveTailIntent(sessionId: string): void {
          if (!sessionId) return;
          const hadDeferredForwardLoading = this.deferredForwardLoadingSessions.has(sessionId);
          this.sessionMessagesWindowStateBySessionId.set(
              sessionId,
              resetSessionMessagesWindowForLiveTail(this.getSessionTargetWindowState(sessionId)),
          );
          this.notifySessionTargetWindowStateListeners(sessionId);
          this.sessionViewport.set(sessionId, {
              isPinned: true,
              offsetY: 0,
              anchor: null,
              lastUpdatedAt: Date.now(),
              source: 'default',
          });
          // Another tab can write this session after this instance hydrates, so
          // durable live-tail deletion must not depend on an in-memory ID cache.
          deletePersistedSessionViewport(sessionId, getActiveServerAccountScope());
          if (hadDeferredForwardLoading) {
              this.getOrCreateMessagesSync(sessionId).invalidate();
          }
      }

      public onSessionViewportChange(sessionId: string, state: SessionViewportChangeState): void {
          if (!sessionId) return;
          if (state.shouldRestoreViewport !== true) {
              this.markSessionLiveTailIntent(sessionId);
              return;
          }
          if (state.isPinned === true) {
              const prevViewport = this.getSessionViewport(sessionId);
              if (prevViewport?.source === 'observed' && prevViewport.isPinned === false) {
                  return;
              }
              this.markSessionLiveTailIntent(sessionId);
              return;
          }
          const prevViewport = this.getSessionViewport(sessionId);
          const anchor = state.anchor === undefined
              ? prevViewport?.anchor ?? null
              : sanitizeSessionViewportAnchor(state.anchor);
          const offsetY = typeof state.offsetY === 'number' && Number.isFinite(state.offsetY)
              ? state.offsetY
              : prevViewport?.isPinned === false
                  ? prevViewport.offsetY
                  : 0;
          const lastUpdatedAt = Date.now();
          this.sessionViewport.set(sessionId, {
              isPinned: false,
              offsetY,
              anchor,
              lastUpdatedAt,
              source: 'observed',
          });
          if (state.shouldPersistViewport !== false) {
              this.persistSessionViewport(sessionId, { offsetY, anchor, lastUpdatedAt });
          }
      }

      public getSessionViewport(sessionId: string): SessionViewportSnapshot | null {
          if (!sessionId) return null;
          const snapshot = this.sessionViewport.get(sessionId);
          if (snapshot) return snapshot;
          if (this.embedSessionScope || isEmbedWindowContext()) return null;
          const persisted = readPersistedSessionViewport(sessionId, getActiveServerAccountScope());
          if (!persisted) return null;
          const restored: SessionViewportSnapshot = { ...persisted, source: 'observed' };
          this.sessionViewport.set(sessionId, restored);
          return restored;
      }

      private persistSessionViewport(
          sessionId: string,
          snapshot: Readonly<{ offsetY: number; anchor: SessionViewportAnchorSnapshot | null; lastUpdatedAt: number }>,
      ): void {
          if (this.embedSessionScope || isEmbedWindowContext()) return;
          const capturedMessageId = snapshot.anchor?.messageId?.trim() ?? '';
          const durable = capturedMessageId
              ? this.resolveDurableSessionMessageIdentity(sessionId, capturedMessageId)
              : null;
          upsertPersistedSessionViewport(sessionId, {
              isPinned: false,
              offsetY: snapshot.offsetY,
              lastUpdatedAt: snapshot.lastUpdatedAt,
              anchor: snapshot.anchor && durable
                  ? {
                      kind: snapshot.anchor.kind,
                      messageId: durable.messageId,
                      seq: snapshot.anchor.seq ?? durable.seq,
                      itemId: snapshot.anchor.itemId,
                      itemOffsetPx: snapshot.anchor.itemOffsetPx,
                      capturedAtMs: snapshot.anchor.capturedAtMs,
                  }
                  : null,
          }, getActiveServerAccountScope());
      }

      private resolveDurableSessionMessageIdentity(
          sessionId: string,
          messageId: string,
      ): Readonly<{ messageId: string; seq: number | null }> {
          const session = storage.getState().sessionMessages[sessionId];
          const messagesById = session?.messagesById ?? {};
          let message = messagesById[messageId] ?? null;
          if (!message) {
              for (const candidate of Object.values(messagesById)) {
                  if (candidate?.realID === messageId) {
                      message = candidate;
                      break;
                  }
              }
          }
          if (!message) return { messageId, seq: null };
          const realId = typeof message.realID === 'string' && message.realID.trim() ? message.realID.trim() : null;
          const seq = typeof message.seq === 'number' && Number.isFinite(message.seq) ? message.seq : null;
          return { messageId: realId ?? messageId, seq };
      }

      public hasDeferredNewerMessages(sessionId: string): boolean {
          return this.deferredForwardLoadingSessions.has(sessionId);
      }

      /**
       * Live-tail demand belongs to the catch-up policy. Detached readers can
       * request one adjacent history page; target windows retain their own cursors.
       */
      public maybeDrainDeferredNewerMessages(
          sessionId: string,
          viewport: Readonly<{ isPinned: boolean; distanceFromBottomPx: number }>,
      ): void {
          if (!sessionId || !this.hasDeferredNewerMessages(sessionId)) return;
          if (this.getSessionTargetWindowState(sessionId).isWindowMode) return;
          if (viewport.isPinned || this.getSessionViewport(sessionId)?.isPinned !== false) {
              this.getOrCreateMessagesSync(sessionId).invalidateCoalesced();
              return;
          }
          if (viewport.distanceFromBottomPx > this.syncTuning.transcriptForwardPrefetchThresholdPx) return;
          fireAndForget(this.loadNewerMessages(sessionId), { tag: 'Sync.maybeDrainDeferredNewerMessages' });
      }

      public async loadNewerMessages(sessionId: string): Promise<{
          loaded: number;
          hasMore: boolean;
          status: 'loaded' | 'no_more' | 'not_ready' | 'in_flight' | 'retryable_error';
      }> {
          const pagingKey = this.buildSessionMessagesPaginationKey({ sessionId, scope: 'main' });
          if (this.sessionMessagesLoadingNewerByKey.has(pagingKey)) {
              return { loaded: 0, hasMore: true, status: 'in_flight' };
          }

          const externalSession = storage.getState().sessions[sessionId] ?? null;
          const externalSessionLink = readExternalSessionLinkFromSession(externalSession);
          if (externalSession && externalSessionLink) {
              const authority = this.resolveTranscriptAuthority(externalSession, externalSessionLink);
              if (authority.kind === 'live_agent') {
                  if (this.getSessionTargetWindowState(sessionId).isWindowMode
                      || this.transcriptAuthorityKeyBySessionId.get(sessionId) !== externalSessionTranscriptAuthorityKey(authority)) {
                      this.deferredForwardLoadingSessions.add(sessionId);
                      return { loaded: 0, hasMore: true, status: 'not_ready' };
                  }
                  this.sessionMessagesLoadingNewerByKey.add(pagingKey);
                  const beforeCount = storage.getState().sessionMessages[sessionId]?.messageIdsOldestFirst.length ?? 0;
                  try {
                      const didApply = await this.catchUpExternalSessionMessages(sessionId, externalSessionLink, { allowAdjacentPage: true });
                      const afterCount = storage.getState().sessionMessages[sessionId]?.messageIdsOldestFirst.length ?? 0;
                      const hasMore = this.deferredForwardLoadingSessions.has(sessionId);
                      return { loaded: Math.max(0, afterCount - beforeCount), hasMore,
                          status: !didApply ? 'not_ready' : hasMore ? 'loaded' : 'no_more' };
                  } finally {
                      this.sessionMessagesLoadingNewerByKey.delete(pagingKey);
                  }
              }
              if (authority.kind !== 'hosted') {
                  return { loaded: 0, hasMore: true, status: 'not_ready' };
              }
          }

          const supported = this.sessionMessagesPaginationSupportedByKey.get(pagingKey);
          if (supported === false) {
              return { loaded: 0, hasMore: false, status: 'no_more' };
          }

          const afterSeq = this.readSessionMessagesCatchUpAfterSeq(sessionId);
          if (!afterSeq && !readTranscriptGap(this.deferredTranscriptState, sessionId)) {
              return { loaded: 0, hasMore: true, status: 'not_ready' };
          }

          this.sessionMessagesLoadingNewerByKey.add(pagingKey);
          // §13 catch-up signal: the deferred-newer backlog drain is a genuine catch-up (it only fires
          // when a missed-while-away forward backlog exists), so surface the overlay while it runs.
          storage.getState().beginSessionCatchUpNewer(sessionId);
          const session = storage.getState().sessions[sessionId] ?? null;
          const sessionEncryptionMode = session?.encryptionMode === 'plain' ? 'plain' : 'e2ee';
          try {
              return await this.withSessionTranscriptRead<Awaited<ReturnType<Sync['loadNewerMessages']>>>(sessionId, async read => {
              const pageOptions = read.pageOptions;
              const expectedGap = readTranscriptGap(this.deferredTranscriptState, sessionId);
              const pageServerId = read.serverId;
              const result = await fetchAndApplyNewerMessages({
                  sessionId,
                  serverId: pageServerId,
                  sessionEncryptionMode,
                  afterSeq,
                  limit: SESSION_MESSAGES_PAGE_SIZE,
                  getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
                  isSessionKnown: read.isSessionKnown,
                  request: read.request,
                  sessionReceivedMessages: this.sessionReceivedMessages,
                  applyMessages: (sid, messages) => this.applyMessages(sid, messages, { notifyVoice: false }),
                  onNormalizedMessages: (messages) => ingestWorkspaceMutationMessages(sessionId, messages, pageServerId),
                  onTaskLifecycleEvent: (event) => this.applySessionThinkingFromTaskLifecycle(sessionId, event),
                  onMessagesPage: (page) => {
                      this.updateSessionMessagesPaginationFromPage(sessionId, { scope: 'main' }, page, { allowHasMoreInference: true, direction: 'newer' });
                      this.deferredTranscriptState = acknowledgeTranscriptGap(this.deferredTranscriptState, sessionId, {
                          afterSeq, expectedGap, page,
                      });
                  },
                  ...pageOptions,
                  log,
              });

              if (!pageOptions.isCurrent()) return { loaded: 0, hasMore: true, status: 'not_ready' };
              if (result.page.messages.length === 0) {
                  this.deferredForwardLoadingSessions.delete(sessionId);
                  return { loaded: 0, hasMore: false, status: 'no_more' };
              }

              const hasMore = Boolean(result.page.nextAfterSeq);
              if (!hasMore) {
                  this.deferredForwardLoadingSessions.delete(sessionId);
                  return { loaded: result.applied, hasMore: false, status: 'no_more' };
              }

              return { loaded: result.applied, hasMore, status: 'loaded' };
              });
          } catch (error) {
              console.error('Failed to load newer messages:', error);
              return { loaded: 0, hasMore: true, status: 'retryable_error' };
          } finally {
              this.sessionMessagesLoadingNewerByKey.delete(pagingKey);
              storage.getState().endSessionCatchUpNewer(sessionId);
          }
      }

    private subscribeToUpdates = () => {
        apiSocket.onSessionConsumptionAdmitted(({ serverId, sessionIds }) => {
            const target = this.getAppliedTransportTarget();
            const credentials = this.credentials;
            if (!target || !areServerProfileIdentifiersEquivalent(serverId, target.serverId)) return;
            this.onSessionLiveConsumptionAdmittedForHome(serverId, sessionIds,
                () => this.credentials === credentials && this.isAppliedTransportTargetCurrent(target));
        });
        // Subscribe to message updates
        apiSocket.onMessage('update', this.handleUpdate.bind(this));
        apiSocket.onMessage('ephemeral', this.handleEphemeralUpdate.bind(this));
        // Broadcast-safe session events are optional hints; ignore by default.
        apiSocket.onMessage('session', () => {});

		          apiSocket.onStatusChange((status) => {
	              this.socketStatus = status;
	              if (status === 'connected') {
	                  const shouldClosePostSubscriptionGap = this.postSubscriptionChangesCatchUpPending;
	                  this.postSubscriptionChangesCatchUpPending = false;
	                  if (this.lastSocketDisconnectedAtMs != null) {
	                      this.lastSocketOfflineDurationMs = Date.now() - this.lastSocketDisconnectedAtMs;
	                      this.socketOfflineCatchUpConsumedSessionIds = new Set();
		                  }
		                  this.lastSocketDisconnectedAtMs = null;
	                  if (shouldClosePostSubscriptionGap) {
	                      this.requestChangesCatchUp();
	                  }
		                  return;
		              }
		              if (status === 'disconnected' || status === 'error' || status === 'paused') {
                          if (this.socketKeptWhileAway && status !== 'paused') {
                              // The socket kept through a routine pause is gone: tear down now, so nothing
                              // reconnects in the background; the return to the foreground resumes fully.
                              this.socketKeptWhileAway = false;
                              this.userRequestLeaseOwner.deferRoutineTeardown(() => this.teardownRoutineConnectivity());
                          }
                          markAccountSettingsHeadUnverified();
                          // A socket closed by a pause (hidden web tab, backgrounded app: the network is not
                          // allowed) is not an outage; the Home keeps presenting what it showed.
                          if (status !== 'paused' && !this.embedSessionScope && !isEmbedWindowContext()
                              && isServerReachabilityNetworkAllowed()) {
                              this.publishActiveSessionListObservation('offline');
                          }
		                  if (this.lastSocketDisconnectedAtMs == null) {
		                      this.lastSocketDisconnectedAtMs = Date.now();
		                      this.liveRevisionsMissedSinceMs = this.lastSocketDisconnectedAtMs;
		                      this.lastSocketOfflineDurationMs = null;
		                      this.socketOfflineCatchUpConsumedSessionIds.clear();
		                  }
		              }
		          });

          // Subscribe to connection state changes
          apiSocket.onReconnected(() => {
              if (!this.embedSessionScope) {
                  // A write pushed during the gap was missed: the owner checks the head once (no read if unmoved).
                  this.settingsSync.invalidate();
                  // Renew Account observation here. Machine projection currentness
                  // follows daemon state reconciled by resumeSync, not socket gaps.
                  const serverId = this.getAppliedTransportTarget()?.serverId;
                  if (serverId) {
                      // A reconnect (deploys restart the server) ends the per-connection features answer.
                      expireServerFeaturesSnapshotForReconnect({ serverId });
                      // resumeSync below runs this Home's changes catch-up for what changed while away.
                      publishHomeAccountChange(serverId, undefined, { source: 'connected', changesCatchUp: true });
                  }
              }
              fireAndForget(this.resumeSync('socket-reconnect'), { tag: 'Sync.resumeSync.socket-reconnect' });
          });
      }

      private async refetchStaleTranscriptRegion(
          sessionId: string,
          staleMinSeq: number | null,
          authoritativeUpdateMessageIds: ReadonlySet<string>,
          messageSeqs?: Readonly<Record<string, number>>,
          shouldStartPage?: (isCurrent: () => boolean) => boolean,
      ): Promise<ReadonlySet<string>> {
          let resolvedMessageIds: ReadonlySet<string> = new Set<string>();
          if (typeof staleMinSeq !== 'number' || !Number.isFinite(staleMinSeq) || staleMinSeq <= 0) {
              this.getOrCreateMessagesSync(sessionId).invalidateCoalesced();
              return resolvedMessageIds;
          }
          if (!storage.getState().sessions[sessionId]) {
              return resolvedMessageIds;
          }
          const targets = [...authoritativeUpdateMessageIds].map((messageId) => ({
              messageId,
              seq: messageSeqs?.[messageId]
                  ?? this.resolveDurableSessionMessageIdentity(sessionId, messageId).seq
                  ?? staleMinSeq,
          }));
          const session = storage.getState().sessions[sessionId] ?? null;
          const sessionEncryptionMode = session?.encryptionMode === 'plain' ? 'plain' : 'e2ee';
          // Hidden edits and changes-feed revisions can outlive the independent tail
          // probe, so their repair owns the catch-up signal until every page settles.
          return await this.withSessionCatchUpNewer(sessionId, () => this.withSessionTranscriptRead(sessionId, async read => {
              const pageServerId = read.serverId;
              try {
                  await fetchAndApplyTranscriptRepair({
                      sessionId,
                      serverId: pageServerId,
                      sessionEncryptionMode,
                      targets,
                      shouldStartPage,
                      pageSize: SESSION_MESSAGES_PAGE_SIZE,
                      // The transcript index knows every held row; `messageIds` leaves out an Agent's text. Text that
                      // streamed in keeps the Agent's id, so only the local id connects it to the Home's row.
                      isMessageMaterialized: (id, localId) => {
                          const reducerState = storage.getState().sessionMessages[sessionId]?.reducerState;
                          if (reducerState === undefined) return false;
                          const index = readTranscriptIndex(reducerState);
                          return reducerState.messageIds.has(id) || index.byId.has(id)
                              || (localId !== null && index.byLocalId.has(localId));
                      },
                      getSessionEncryption: (id) => read.encryption?.getSessionEncryption(id) ?? null,
                      isSessionKnown: read.isSessionKnown,
                      request: read.request,
                      sessionReceivedMessages: this.sessionReceivedMessages,
                      applyMessages: (sid, messages) => this.applyMessages(sid, messages, { notifyVoice: false }),
                      onNormalizedMessages: (messages) => ingestWorkspaceMutationMessages(sessionId, messages, pageServerId),
                      onResolvedMessageIds: (messageIds) => {
                          resolvedMessageIds = messageIds;
                      },
                      ...read.pageOptions,
                      log,
                  });
              } catch (error) {
                  console.error('Failed to refetch stale transcript region:', error);
              }

              return resolvedMessageIds;
          }));
	      }

      private repairStaleTranscriptIfNeeded(sessionId: string): void {
          if (!hasStaleTranscriptMarkers(this.deferredTranscriptState, sessionId)) return;
          // Both reopen and a late live hint repair exact rows in place, preserving older pages.
          fireAndForget(this.repairDeferredStaleTranscriptRegion(sessionId), { tag: 'Sync.repairStaleTranscriptIfNeeded' });
      }

      private async repairDeferredStaleTranscriptRegion(sessionId: string): Promise<void> {
          // A new edit replaces this snapshot even at the same sequence. Only a page
          // that still owns its Home, Account and exact Session reader can serve a reopen.
          const state = this.deferredTranscriptState;
          const snapshot = readStaleTranscriptMessageSeqs(state, sessionId);
          let currentPage: (() => boolean) | undefined;
          let resolved: ReadonlySet<string> | undefined;
          try {
              resolved = await this.refetchStaleTranscriptRegion(
                  sessionId,
                  readStaleTranscriptMinSeq(state, sessionId),
                  new Set(readStaleTranscriptMessageIds(state, sessionId)),
                  snapshot,
                  isCurrent => {
                      // Secondary Home authority acquisition can yield before the first page.
                      if (currentPage) return currentPage();
                      if (this.activeDeferredRepairs.get(snapshot)?.()) return false;
                      currentPage = isCurrent;
                      this.activeDeferredRepairs.set(snapshot, isCurrent);
                      return true;
                  },
              );
          } finally {
              if (currentPage && this.activeDeferredRepairs.get(snapshot) === currentPage) {
                  this.activeDeferredRepairs.delete(snapshot);
                  if (resolved?.size) {
                      this.deferredTranscriptState = clearResolvedStaleTranscriptMessageIds(
                          this.deferredTranscriptState, sessionId, resolved, snapshot,
                      );
                  }
              }
          }
      }

      /**
       * Live frames carry every revision while the socket is up. After an outage the changes feed says
       * only that rows were revised, so the held end of the transcript (one page) becomes stale: its first
       * row is the marker, and the repair page that starts there brings every newer revision after it.
       */
      private markTranscriptsRevisedDuringOutage(sessionIds: readonly string[]): void {
          if (this.liveRevisionsMissedSinceMs === null) return;
          for (const sessionId of sessionIds) {
              const transcript = storage.getState().sessionMessages[sessionId];
              if (!transcript?.isLoaded) continue;
              let newestSeq: number | null = null;
              let first: { messageId: string; seq: number } | null = null;
              for (let index = transcript.messageIdsOldestFirst.length - 1; index >= 0; index--) {
                  const message = transcript.messagesById[transcript.messageIdsOldestFirst[index]!];
                  if (!message?.realID || typeof message.seq !== 'number') continue;
                  newestSeq ??= message.seq;
                  if (message.seq <= newestSeq - SESSION_MESSAGES_PAGE_SIZE) break;
                  if (!first || message.seq < first.seq) first = { messageId: message.realID, seq: message.seq };
              }
              if (first) this.markSessionTranscriptStale(sessionId, { updateType: 'message-updated', ...first });
          }
      }

      private async repairSessionTranscriptRevision(repair: PlannedSessionTranscriptRepair): Promise<void> {
          // A revision this client already applied (usually from its live frame) is
          // materialized; only unknown, missing or newer revisions are read.
          const messageIds = repair.messageIds.filter((messageId) => !isSessionMessageRevisionHeld(
              this.sessionReceivedMessages, repair.sessionId, messageId, repair.messageUpdatedAts?.[messageId],
          ));
          // A marker set for the outage stays until its page was read, also across a failed attempt.
          const repairsHeldEnd = repair.revisedSinceCursor === true
              && hasStaleTranscriptMarkers(this.deferredTranscriptState, repair.sessionId);
          if (messageIds.length === 0 && !repairsHeldEnd) return;
          // Delivery follows consumption: a retained transcript nobody is viewing (Home shows only
          // its row) records the revision as stale, exactly as a hidden live edit does, and the
          // Session open repairs it once (`repairStaleTranscriptIfNeeded`).
          const isViewed = resolveSessionLiveConsumption(repair.sessionId).isFullContentConsumer;
          if (!isViewed || repairsHeldEnd) {
              for (const messageId of messageIds) {
                  this.markSessionTranscriptStale(repair.sessionId, {
                      updateType: 'message-updated',
                      seq: repair.messageSeqs?.[messageId] ?? repair.minSeq,
                      messageId,
                  });
              }
              if (!isViewed) return;
              await this.repairDeferredStaleTranscriptRegion(repair.sessionId);
              if (hasStaleTranscriptMarkers(this.deferredTranscriptState, repair.sessionId)) {
                  throw new Error('Transcript revisions of an outage could not be materialized');
              }
              return;
          }
          const minSeq = messageIds.length === repair.messageIds.length
              ? repair.minSeq
              : Math.min(...messageIds.map((messageId) => repair.messageSeqs?.[messageId] ?? repair.minSeq));
          const resolvedMessageIds = await this.refetchStaleTranscriptRegion(
              repair.sessionId,
              minSeq,
              new Set(messageIds),
              repair.messageSeqs,
          );
          if (!messageIds.every((messageId) => resolvedMessageIds.has(messageId))) {
              throw new Error('Durable transcript revision could not be materialized');
          }
      }

      private readTranscriptRetentionProtectedSessionIds(): ReadonlySet<string> {
          const protectedIds = new Set(readMountedSessionTranscriptConsumerSessionIdsForRetention());
          for (const sessionId of Object.keys(storage.getState().sessionMessages)) {
              if (protectedIds.has(sessionId)) continue;
              const liveConsumption = resolveSessionLiveConsumption(sessionId);
              if (liveConsumption.isVisible || liveConsumption.isFullContentConsumer) {
                  protectedIds.add(sessionId);
              }
          }
          return protectedIds;
      }

      /**
       * Canonical transcript memory release for bounded retention: drops the store
       * entry entirely (which also clears the per-session derived caches through
       * clearSessionTranscriptDerivedCachesForSession), resets sync-side per-session
       * transcript state so re-opening runs the first-open page-limited load pipeline,
       * and releases the session's live delta-assembly segments.
       */
      private evictSessionTranscript(sessionId: string): void {
          this.releaseSessionTranscriptState(sessionId);
          syncPerformanceTelemetry.count('sync.sessions.transcript.evicted', { evicted: 1 });
      }

      /**
       * Canonical local half of an already-authoritative session deletion.
       * The server DELETE remains the authority; this is deliberately
       * idempotent so its later socket echo repeats the same teardown safely.
       *
       * `serverId` is the Home whose answer proved the absence. Omitting it retires the
       * id on every Home, which is only correct when the caller has no Home in hand.
       */
      public retireLocalSession(
          sessionId: string,
          serverId?: string | null,
          options?: Readonly<{ observedBySessionList?: true; accountScope?: ServerAccountScope | null }>,
      ): void {
          const normalizedServerId = String(serverId ?? '').trim() || null;
          handleDeleteSessionSocketUpdate({
              sessionId,
              serverId: normalizedServerId,
              accountScope: options?.accountScope,
              // The socket teardown is addressed by the same Home this retirement is:
              // without it the socket falls back to the active Home and clears the
              // wrong addresses.
              dropSocketSessionWork: (targetSessionId, retireActiveCarrier) => dropSocketSessionWork(
                  targetSessionId,
                  normalizedServerId,
                  retireActiveCarrier,
              ),
              invalidateSessionHydration: options?.observedBySessionList
                  ? this.invalidateSessionByIdHydration
                  : this.invalidateDeletedSessionHydration,
              resetSessionTranscriptState: (targetSessionId) => this.releaseSessionTranscriptState(targetSessionId, true),
              deleteSession: (targetSessionId, targetServerId) => storage.getState().deleteSession(targetSessionId, targetServerId),
              removeSessionEncryption: (targetSessionId) => this.readSessionContentReader(this.encryption,
                  normalizedServerId ?? getActiveServerSnapshot().serverId)?.removeSessionEncryption(targetSessionId),
              removeProjectManagerSession: (targetSessionId) => projectManager.removeSession(targetSessionId),
              clearScmStatusForSession: (targetSessionId, carrierServerId) => scmStatusSync.clearForSession(targetSessionId, carrierServerId),
              log,
          });
      }

      private releaseSessionTranscriptState(sessionId: string, retired = false): void {
          const queue = this.messagesSync.get(sessionId);
          this.messagesSync.delete(sessionId);
          queue?.stop();
          const reads = this.sessionTranscriptReadControllers.get(sessionId);
          this.sessionTranscriptReadControllers.delete(sessionId);
          for (const read of reads ?? []) read.abort();
          this.sessionViewport.delete(sessionId);
          if (retired && !this.embedSessionScope && !isEmbedWindowContext()) {
              deletePersistedSessionViewport(sessionId, getActiveServerAccountScope());
          }
          this.resetSessionTranscriptState(sessionId, { release: true });
      }

      private resetSessionTranscriptState(
          sessionId: string,
          options?: Readonly<{ resetMessages?: boolean; release?: true }>,
      ): void {
          socketTranscriptStreamSegmentAssembler.releaseTranscriptStreamSegmentAssemblyForSession(sessionId);
          if (options?.resetMessages !== false) {
              const state = storage.getState();
              if (options?.release) state.evictSessionMessages(sessionId);
              else state.resetSessionMessages(sessionId);
              this.externalSessionTranscriptFenceAuthorityKeyBySessionId.delete(sessionId);
          }
          storage.getState().setSessionTranscriptLoadIssue(sessionId, null);
          storage.getState().setSessionCloudTranscriptObservation(sessionId, null);
          this.transcriptAuthorityKeyBySessionId.delete(sessionId);
          this.deferredTranscriptState = clearDeferredTranscriptStateForSession(this.deferredTranscriptState, sessionId);

          this.sessionReceivedMessages.delete(sessionId);
          this.deleteSessionMessagesPaginationStateForSession(sessionId);
          this.deferredMessagesFetchSessionIds.delete(sessionId);
          this.deferredForwardLoadingSessions.delete(sessionId);
          this.socketOfflineCatchUpConsumedSessionIds.delete(sessionId);
          if (options?.release) this.sessionMessagesWindowStateBySessionId.delete(sessionId);
          else {
              this.sessionMessagesWindowStateBySessionId.set(
                  sessionId,
                  resetSessionMessagesWindowForSessionSwitch(this.getSessionTargetWindowState(sessionId)),
              );
          }
          this.notifySessionTargetWindowStateListeners(sessionId);

          const hadMaterializedSeq = Object.hasOwn(this.sessionMaterializedMaxSeqById, sessionId);
          if (options?.release ? hadMaterializedSeq : (this.sessionMaterializedMaxSeqById[sessionId] ?? 0) !== 0) {
              const next = { ...this.sessionMaterializedMaxSeqById };
              if (options?.release) delete next[sessionId];
              else next[sessionId] = 0;
              this.sessionMaterializedMaxSeqById = next;
              this.sessionMaterializedMaxSeqDirty = true;
              this.scheduleSessionMaterializedMaxSeqFlush();
          }
      }

        private getOrCreateMessagesSync(sessionId: string) {
            let ex = this.messagesSync.get(sessionId);
            if (!ex) {
                let initialPage: (() => SessionMessagesPageV1 | undefined) | undefined;
                const queue = new InvalidateSync(() => this.fetchMessages(sessionId, () => {
                    const page = initialPage;
                    initialPage = undefined;
                    return page?.();
                }).finally(() => {
                    initialPage = undefined;
                }), {
                    pause: this.pauseController,
                    backoff: {
                        minDelayMs: this.syncTuning.invalidateSyncBackoffMinDelayMs,
                        maxDelayMs: this.syncTuning.invalidateSyncBackoffMaxDelayMs,
                        maxFailureCount: 'infinite',
                    },
                    shouldRetry: shouldRetrySyncInvalidation,
                });
                ex = Object.assign(queue, {
                    stageInitialPage: (read: () => SessionMessagesPageV1 | undefined) => { initialPage = read; },
                });
                this.messagesSync.set(sessionId, ex);
            }
            return ex;
        }

    private flushChangesCursorNow(): void {
        // Changes cursors are synchronously persisted by decideChangesCursorCheckpoint.
        // Hidden/background lifecycle calls this as an idempotent safety hook.
    }

    private rememberBlockedChangesCursorLag(params: Readonly<{
        blockedCursor: string;
        blockedReason: string;
        safeAdvanceCursor: string | null;
        nowMs?: number;
    }>): void {
        this.safeCursorLagState = rememberBlockedCursorLag(this.safeCursorLagState, {
            blockedCursor: params.blockedCursor,
            blockedReason: params.blockedReason,
            safeAdvanceCursor: params.safeAdvanceCursor,
            nowMs: params.nowMs ?? Date.now(),
        });
        this.evaluateSafeCursorLagTripwireNow(params.nowMs ?? Date.now());
    }

    private evaluateSafeCursorLagTripwireNow(nowMs: number = Date.now()): void {
        const evaluation = evaluateSafeCursorLagTripwire(this.safeCursorLagState, {
            nowMs,
            alertMs: this.syncTuning.safeCursorLagAlertMs,
        });
        this.safeCursorLagState = evaluation.state;
        if (!evaluation.event) return;
        syncReliabilityTelemetry.recordCritical('sync.cursor.safeCursorLagExceeded', {
            blockedCursor: evaluation.event.blockedCursor,
            blockedReason: evaluation.event.blockedReason,
            safeAdvanceCursor: evaluation.event.safeAdvanceCursor,
            lagMs: evaluation.event.lagMs,
            consecutiveOverThresholdTicks: evaluation.event.consecutiveOverThresholdTicks,
        });
    }

    private clearNativeInactiveCheckpointTimer(): void {
        if (!this.nativeInactiveCheckpointTimer) return;
        clearTimeout(this.nativeInactiveCheckpointTimer);
        this.nativeInactiveCheckpointTimer = null;
    }

    private flushBackgroundSyncCheckpointsNow(): void {
        try {
            this.flushPendingSettingsForCurrentScopeNow();
        } catch {
            // ignore
        }
        try {
            this.flushSessionMaterializedMaxSeq();
        } catch {
            // ignore
        }
        try {
            this.flushChangesCursorNow();
        } catch {
            // ignore
        }
    }

    private scheduleNativeInactiveCheckpoint(): void {
        this.clearNativeInactiveCheckpointTimer();
        const debounceMs = this.syncTuning.nativeInactiveCheckpointDebounceMs;
        if (debounceMs <= 0) {
            if (!this.isForeground) {
                this.flushBackgroundSyncCheckpointsNow();
            }
            return;
        }
        this.nativeInactiveCheckpointTimer = setTimeout(() => {
            this.nativeInactiveCheckpointTimer = null;
            if (!this.isForeground) {
                this.flushBackgroundSyncCheckpointsNow();
            }
        }, debounceMs);
    }

      private async resumeViaChanges(opts: {
          accountId: string;
          shouldContinue?: () => boolean;
          signal?: AbortSignal;
          pushedPage?: PushedAccountChangesPageV1;
      }): Promise<ResumeViaChangesOutcome> {
          const CHANGES_PAGE_LIMIT = this.syncTuning.changesPageLimit;
          const embedScope = this.embedSessionScope;
          const scopeGeneration = this.serverScopeGeneration;
          const afterCursor = this.changesCursor;
          // Only a catch-up that starts on the new connection covers the whole outage.
          const coveredOutageSinceMs = this.lastSocketDisconnectedAtMs === null ? this.liveRevisionsMissedSinceMs : null;
          const readRevisedSessionIds = (plan: Pick<PlannedChangeActions, 'sessionTranscriptRepairs'>) =>
              plan.sessionTranscriptRepairs.flatMap(repair => repair.revisedSinceCursor ? [repair.sessionId] : []);
          const shouldContinue = () => (opts.shouldContinue?.() ?? true)
              && (!embedScope || this.embedSessionScope === embedScope && embedScope.isCurrent());
          const invalidateForResume = async (syncUnit: InvalidateSync): Promise<void> => {
              if (!shouldContinue()) throw new SupersededOperationError();
              await syncUnit.invalidateAndAwait({ signal: opts.signal });
          };
          const appliedTransportTarget = this.getAppliedTransportTarget();
          // Before the first successful connection there is no applied target
          // yet; that bootstrap has no older socket to distinguish from its
          // selected target. Once one exists, every direct-socket decision
          // below stays on it until the next successful apply.
          const transportTarget = appliedTransportTarget ?? this.captureAppliedServerTarget();
          // A changes page arrives through Sync's direct socket. Its cursor and
          // Account projections therefore belong to that applied transport,
          // never to a Home merely staged in profile selection.
          const cursorScope = this.buildCursorScopeForServer(transportTarget.serverId);
          const sessionRecordChangeScope = appliedTransportTarget
              ? createServerAccountScope(appliedTransportTarget.serverId, this.serverID)
              : createServerAccountScope(transportTarget.serverId, this.serverID) ?? getActiveServerAccountScope();
          const isAppliedTransportCurrent = (): boolean => (
              !appliedTransportTarget || this.isAppliedTransportTargetCurrent(appliedTransportTarget)
          );
          let aborted = false;
          // Only a *completed* refresh counts: a failed one must still be retried by the resume tail.
          const refreshedByCatchUp = { sessions: false, machines: false, projectAccountRows: false };
          const finish = (status: ResumeViaChangesOutcome['status']): ResumeViaChangesOutcome => ({
              status,
              refreshedByCatchUp: { ...refreshedByCatchUp },
          });
          const liveCredentials = embedScope ? undefined : apiSocket.getPreparedAccountCredentials({
              endpoint: transportTarget.serverUrl,
              serverId: transportTarget.serverId,
              generation: transportTarget.generation,
          });
          if (liveCredentials === null) throw createNotAuthenticatedError();
          const credentials = liveCredentials ?? this.credentials;
          if (!credentials) return finish('fallback');
          const request = embedScope?.request ?? this.createAppliedTransportRequest(transportTarget);
          const publishedAccountChangeCursors = this.publishedAccountChangeCursors;
          const teamChangeCursorKey = `account:${TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1}`;

          const canWriteCursor = (): boolean => {
              if (shouldContinue()) {
                  return true;
              }
              aborted = true;
              return false;
          };

          const catchUp = await runSocketReconnectCatchUpViaChanges({
              credentials,
              accountId: opts.accountId,
              planContext: {
                  isSessionListMember: (sessionId) => embedScope ? sessionId === embedScope.scope.sessionId : this.isSessionListMemberOnHome(transportTarget.serverId, sessionId),
              },
              afterCursor,
              changesPageLimit: CHANGES_PAGE_LIMIT,
                fetchChanges: async (params) => {
                    const cursor = params.afterCursor === null ? -1 : Number(params.afterCursor);
                    const pushed = opts.pushedPage && Number.isSafeInteger(cursor)
                        ? projectContiguousPushedAccountChangesPage(opts.pushedPage, cursor) : null;
                    if (pushed) {
                        return { status: 'ok', changes: pushed.page.changes, nextCursor: String(pushed.page.nextCursor), full: pushed.full };
                    }
                    return fetchChanges({ ...params, request, serverId: transportTarget.serverId, ...(embedScope ? { sessionId: embedScope.scope.sessionId } : {}) });
                },
                fetchCurrentCursor: (params) => fetchCurrentChangesCursor({ ...params, request }),
                checkpointCursor: async (cursor, context) => {
                    if (!canWriteCursor()) {
                        return false;
                    }
                    if (embedScope) { this.changesCursor = cursor; return true; }
                    const checkpoint = decideChangesCursorCheckpoint({
                        currentCursor: this.changesCursor,
                        approvedCursor: cursor,
                        shouldAdvance: true,
                        scope: cursorScope,
                    });
                    if (checkpoint.status === 'storage-write-failed') {
                        syncReliabilityTelemetry.recordCritical('sync.cursor.checkpointStorageWriteFailed', {
                            cursor,
                            reason: context.reason,
                        });
                        return false;
                    }
                    this.changesCursor = checkpoint.cursor;
                    this.safeCursorLagState = null;
                    if (context.reason === 'snapshot-base') publishedAccountChangeCursors.clear();
                    else {
                        // ChangeEntry cursors are numeric. This only releases transient
                        // notification memory; the existing checkpoint owner decides safety.
                        const approved = Number(cursor);
                        for (const [key, publishedCursor] of publishedAccountChangeCursors) {
                            // Keep the last actually published Team row across pages. Advancing
                            // the feed cursor can skip a Team row that was coalesced into a later page.
                            if (key !== teamChangeCursorKey && publishedCursor <= approved) publishedAccountChangeCursors.delete(key);
                        }
                    }
                    syncReliabilityTelemetry.record('sync.cursor.checkpointAdvanced', {
                        cursor,
                        reason: context.reason,
                        changes: context.changes.length,
                    });
                    if (context.changes.length > 0) {
                        this.flushSessionMaterializedMaxSeq();
                        verifyChangesCursorMaterializationProofs({
                            changes: context.changes,
                            advancedCursor: cursor,
                            isSessionMessagesLoaded: (sessionId) => storage.getState().sessionMessages[sessionId]?.isLoaded === true,
                            loadSessionMaterializedMaxSeqById: () => loadSessionMaterializedMaxSeqById(this.pendingSettingsScope),
                            telemetry: syncReliabilityTelemetry,
                        });
                    }
                    return true;
                },
                onCursorBlocked: ({ blockedCursor, blockedReason, safeAdvanceCursor, changes }) => {
                    const blockedIndex = changes.findIndex(change => String(change.cursor) === blockedCursor);
                    const blockedChange = changes[blockedIndex];
                    // Account rows behind a held Session cursor can already have
                    // delivered their scoped wakes even though the page cannot checkpoint.
                    if (!embedScope && shouldContinue() && isAppliedTransportCurrent() && transportTarget.serverId
                        && this.blockedCursorWakePublished !== blockedCursor
                        && (blockedIndex < 0 || !changes.slice(blockedIndex).every(change =>
                            (change.kind === 'session' && isRowLevelSessionChangeHint(change.hint))
                            || (change !== blockedChange && change.kind === 'account'
                                && publishedAccountChangeCursors.get(`account:${change.entityId}`) === change.cursor)))) {
                        this.blockedCursorWakePublished = blockedCursor;
                        publishHomeAccountChange(transportTarget.serverId, undefined, { source: 'catch-up-pending' });
                    }
                    this.rememberBlockedChangesCursorLag({
                        blockedCursor,
                        blockedReason,
                        safeAdvanceCursor,
                    });
                    syncReliabilityTelemetry.recordCritical('sync.cursor.blocked', {
                        blockedCursor,
                        blockedReason,
                        safeAdvanceCursor,
                        kind: blockedChange?.kind ?? null,
                        entityId: blockedChange?.entityId ?? null,
                    });
	                    if (blockedReason === 'unsupported-kind') {
	                        syncReliabilityTelemetry.recordCritical('sync.changes.unsupportedKind', {
	                            cursor: blockedCursor,
	                            kind: blockedChange?.kind ?? null,
	                            entityId: blockedChange?.entityId ?? null,
	                        });
	                    }
	                },
	                onSnapshotBaseCursorFetchFailed: ({ trigger, fallbackCursor, error }) => {
	                    syncReliabilityTelemetry.recordCritical('sync.cursor.snapshotBaseFetchFailed', {
	                        trigger,
	                        fallbackCursor,
	                        error,
	                    });
	                },
	                onCursorContractAnomaly: ({ reason, afterCursor: anomalyAfterCursor, offendingCursor, nextCursor }) => {
	                    syncReliabilityTelemetry.recordCritical('sync.cursor.contractAnomaly', {
	                        reason,
	                        afterCursor: anomalyAfterCursor,
	                        offendingCursor,
	                        nextCursor,
	                    });
	                },
	                snapshotRefresh: async () => {
	                    if (!shouldContinue()) throw new StaleServerGenerationError();
	                    // The feed does not reach back to what this device read, so any transcript it holds may have been revised.
	                    const heldSessionIds = Object.keys(storage.getState().sessionMessages);
	                    this.markTranscriptsRevisedDuringOutage(heldSessionIds);
	                    // The base cursor is already captured. Reads acquired during
	                    // repair start after that base and are served by its replay.
	                    // A device's first connection to this Home holds nothing to repair: the first
	                    // destination paints before the inventories it does not draw are read.
	                    if (afterCursor === null && !embedScope) await whenLaunchUsable();
	                    const resetCollectionWatches = captureActivePluginCollectionUiQueryReset();
	                    const resetSettingsWatches = captureActiveScopedPluginSettingsChangeReset();
	                    const snapshot = await this.snapshotRefreshOnResume({ mode: 'long-offline', reason: 'snapshot-refresh', shouldContinue, signal: opts.signal });
                        if (!shouldContinue()) throw new StaleServerGenerationError();
                        if (snapshot.status !== 'complete') return snapshot;
                        for (const sessionId of heldSessionIds) {
                            if (resolveSessionLiveConsumption(sessionId).isFullContentConsumer) this.repairStaleTranscriptIfNeeded(sessionId);
                        }
                        refreshedByCatchUp.sessions = true;
                        refreshedByCatchUp.machines = !embedScope;
                        if (embedScope) return snapshot;
                        refreshedByCatchUp.projectAccountRows = true;
	                    this.sessionEnvelopeDueReadPending = true;
	                    this.invalidateTeamEnvelopeRepairs();
	                    resetCollectionWatches();
	                    resetSettingsWatches();
                        return snapshot;
                },
                applyPlanned: async (planned) => {
                    if (!shouldContinue()) throw new StaleServerGenerationError();
                    const scope = embedScope;
                    if (scope) {
                        // The Session-scoped server page is consumed by the incumbent planner and
                        // applier. No Account projection or list materialization is admitted here.
                        const scopedPlan = planSyncActionsFromChanges(planned.changes.filter((change) =>
                            (change.kind === 'session' || change.kind === 'share') && change.entityId === scope.scope.sessionId,
                        ), { isSessionListMember: () => true, afterCursor: planned.afterCursor });
                        scopedPlan.sessionDrafts = [];
                        scopedPlan.sessionFolderAssignmentSessionIds = [];
                        scopedPlan.sessionOrganization = { mode: 'none' };
                        scopedPlan.invalidate.sessionFolderAssignments = false;
                        this.markTranscriptsRevisedDuringOutage(readRevisedSessionIds(scopedPlan));
                        const applied = await applyPlannedChangeActions({
                            planned: scopedPlan, credentials, shouldContinue,
                            isSessionMessagesLoaded: (sid) => storage.getState().sessionMessages[sid]?.isLoaded === true,
                            getSessionMaterializedMaxSeq: (sid) => this.sessionMaterializedMaxSeqById[sid] ?? 0,
                            invalidate: { sessions: () => this.refreshEmbedSessionSnapshot(), sessionRows: () => this.refreshEmbedSessionSnapshot() },
                            invalidateMessagesForSession: (sid) => invalidateForResume(this.getOrCreateMessagesSync(sid)),
                            repairSessionTranscriptRevision: (repair) => this.repairSessionTranscriptRevision(repair),
                            convergePendingForSession: (sid) => this.fetchPendingMessages(sid),
                            invalidateScmStatusForSession: () => {}, applyTodoSocketUpdates: async () => {},
                            kvBulkGet: (credentials, keys) => kvBulkGet(credentials, keys, { request }),
                            concurrencyLimit: this.syncTuning.resumeConcurrencyLimit,
                        });
                        // Exact embed feeds carry only Session/share rows. A Session wake is also
                        // the freshness signal for Session-bound approval artifacts created during
                        // a turn, so refresh the bounded approval inventory after any real row.
                        if (shouldContinue() && planned.changes.length > 0) {
                            await invalidateForResume(embedScope.approvalsSync);
                        }
                        return applied;
                    }
                    const plannedServerId = transportTarget.serverId || sessionRecordChangeScope?.serverId || '';
                    if (plannedServerId && sessionRecordChangeScope) {
                        await refreshUiActionAutomationsFromChangesV1({ serverId: plannedServerId,
                            accountId: sessionRecordChangeScope.accountId, changes: planned.changes });
                        if (!shouldContinue()) throw new StaleServerGenerationError();
                    }
                    if (changesRequireSessionMetadataUpgradeDiscovery(planned.changes)) {
                        this.metadataUpgradeDiscovery.invalidate();
                        // share rows already refresh the list. A narrow row or
                        // Team change needs only the independent migration owner.
                        if (!planned.invalidate.sessions) {
                            fireAndForget(this.refreshSessionMetadataUpgrades(), { tag: 'Sync.catchUp.metadataUpgradeDiscovery' });
                        }
                    }
                    this.markTranscriptsRevisedDuringOutage(readRevisedSessionIds(planned));
                    return await applyPlannedChangeActions({
                        planned,
                        shouldContinue,
                        credentials,
                        isSessionMessagesLoaded: (sessionId) => storage.getState().sessionMessages[sessionId]?.isLoaded === true,
                        shouldCatchUpSessionMessages: (sessionId) =>
                            resolveSessionLiveConsumption(sessionId).isFullContentConsumer,
                        getSessionMaterializedMaxSeq: (sessionId) => this.sessionMaterializedMaxSeqById[sessionId] ?? 0,
                        isSessionMessagesDeferred: (sessionId) => this.hasDeferredNewerMessages(sessionId),
                        hasAppliedMachineDaemonStatePush: (machineId, cursor) =>
                            storage.getState().machineRecordsByServerId[plannedServerId]?.[machineId]?.daemonStatePushCursor === cursor,
                        publishAccountChanges: (replayedChanges, materialization) => {
                            if (!shouldContinue() || !isAppliedTransportCurrent()) return;
                            const changes = replayedChanges.filter(change =>
                                publishedAccountChangeCursors.get(`${change.kind}:${change.entityId}`) !== change.cursor);
                            if (changes.length === 0) return;
                            if (sessionRecordChangeScope && isLegacyAuthCredentials(credentials) && credentials.custody !== 'historical') {
                                const pendingMachineIds = changes.flatMap(change => change.kind === 'machine'
                                    && change.hint && typeof change.hint === 'object'
                                    && 'contentRootUpgradePhase' in change.hint
                                    && change.hint.contentRootUpgradePhase === 'pending' ? [change.entityId] : []);
                                if (pendingMachineIds.length > 0) {
                                    // The feed names this request once, so its answer may outlive this catch-up pass.
                                    this.startMachineContentRootDelivery(transportTarget, {
                                        accountId: sessionRecordChangeScope.accountId, machineIds: pendingMachineIds,
                                        isCurrent: () => this.serverScopeGeneration === scopeGeneration && isAppliedTransportCurrent(),
                                    });
                                }
                            }
                            if (sessionRecordChangeScope) for (const change of changes) {
                                if (change.kind !== 'account' || !change.entityId.startsWith(REQUESTER_SIGN_IN_RENEWAL_CHANGE_PREFIX_V1)) continue;
                                this.reconcileWaitingRequesterSignIns(credentials, sessionRecordChangeScope,
                                    () => this.serverScopeGeneration === scopeGeneration && isAppliedTransportCurrent(),
                                    change.entityId.slice(REQUESTER_SIGN_IN_RENEWAL_CHANGE_PREFIX_V1.length));
                            }
                            const repairProfile = this.bootstrapEnvelopeRepairProfile;
                            if (changes.some(change => change.kind === 'account'
                                && change.entityId === TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1)) {
                                // The existing full Team wake supersedes the pending bootstrap selection.
                                if (repairProfile?.isCurrent()) this.bootstrapEnvelopeRepairProfile = null;
                                this.invalidateTeamEnvelopeRepairs({ rerunIfStarted: true });
                            } else if (repairProfile?.isCurrent()) {
                                // A scoped durable change can arrive after the Profile snapshot
                                // and before the deferred bootstrap census starts.
                                for (const change of changes) {
                                    if (change.kind === 'artifact') repairProfile.changes.artifacts = true;
                                    if (change.kind === 'savedSecretResource') repairProfile.changes.savedSecrets = true;
                                    if (change.kind === 'kv' && readTaskResourceChangeEntityIdV1(change.entityId)) {
                                        repairProfile.changes.tasks = true;
                                    }
                                    if (change.kind === 'account' && change.entityId === MACHINE_PRESETS_ACCOUNT_CHANGE_ENTITY_ID_V1) {
                                        repairProfile.changes.machinePresets = true;
                                    }
                                }
                            }
                            // A failed row still retries through the full materialization
                            // plan. Only newly observed rows describe a new projection wake.
                            const publishedPlan = changes.length === replayedChanges.length ? planned : planSyncActionsFromChanges(changes, {
                                isSessionListMember: sessionId => this.isSessionListMemberOnHome(plannedServerId, sessionId),
                                afterCursor: planned.afterCursor,
                            });
                            if (publishedPlan.invalidate.accountPlan) invalidateAccountPlan(plannedServerId);
                            // Recipient/access changes need not alter the published Machine blobs.
                            // Their dedicated focused AccountChange cursor is the freshness signal.
                            for (const change of changes) {
                                if (change.kind === MACHINE_RECIPIENT_ACCESS_CHANGE_KIND_V1) {
                                    this.machineRecipientChangeCursors.set(change.entityId, change.cursor);
                                }
                            }
                            if (plannedServerId && sessionRecordChangeScope) {
                                publishMountedDiscussionChanges({
                                    serverId: plannedServerId,
                                    accountId: sessionRecordChangeScope.accountId,
                                    changes,
                                    afterCursor: planned.afterCursor,
                                });
                            }
                            if (sessionRecordChangeScope) {
                                for (const repository of this.sessionSystemRecordRepositories.values()) {
                                    invalidateSessionSystemRecordsFromChanges({ scope: sessionRecordChangeScope, changes, repository });
                                }
                            }
                            // Withdraw changed mode facts before a Home observer
                            // starts its replacement read from this exact page.
                            invalidateAccountEncryptionModeCacheForChanges(changes, { serverId: plannedServerId });
                            // The planner already selected exact KV keys. A hinted KV
                            // row's generic self id is not an Account-settings change.
                            // Unhinted/full KV rows retain their conservative identity.
                            // The Settings document uses a legacy Account address on the wire.
                            // Publish its source separately from the other Account row identities.
                            let settingsDocumentChanges = 0;
                            const settingsDocumentVersions: number[] = [];
                            const changedEntityIds = changes.flatMap(change => {
                                const settingsVersion = readAccountSettingsVersionChangeV1(change);
                                if (settingsVersion !== null) {
                                    settingsDocumentChanges++;
                                    settingsDocumentVersions.push(settingsVersion);
                                    return [];
                                }
                                return change.kind !== 'kv' || publishedPlan.kv.type === 'refresh-feature' ? [change.entityId] : [];
                            });
                            const activeSettingsScope = this.pendingSettingsScope ?? storage.getState().settingsScope;
                            const changedAccountSettingsKeys = settingsDocumentChanges === 1
                                && settingsDocumentVersions.length === 1
                                && activeSettingsScope
                                ? readAccountSettingsChangedKeysForVersion(activeSettingsScope, settingsDocumentVersions[0]!)
                                : undefined;
                            if (publishedPlan.kv.type === 'bulk-keys')
                              changedEntityIds.push(...publishedPlan.kv.keys);
                            if (plannedServerId && (changedEntityIds.length > 0 || settingsDocumentChanges > 0)) {
                                // The focused-Home page has already passed through
                                // the canonical change planner. Publish that exact
                                // filtered-list decision instead of asking the list
                                // to reinterpret AccountChange hints or reacting a
                                // second time to the earlier content-free wake.
                                const usageQuotaScope = readProviderAccountUsageChangeScopeV1(changes);
                                const knownArtifacts = storage.getState().artifacts;
                                const resolveKnownArtifactStoredKind = (artifactId: string): string | null => {
                                    const artifact = knownArtifacts[artifactId];
                                    const header = artifact?.rawHeader ?? artifact?.header;
                                    return header && typeof header === 'object' ? tryDeriveArtifactStoredKindV1(header as Record<string, unknown>) ?? null : null;
                                };
                                const sourcePlan = publishedPlan.projectSourceChanges;
                                const sourceChanges = sessionRecordChangeScope && sourcePlan && !sourcePlan.needsRefresh
                                    ? { accountId: sessionRecordChangeScope.accountId, rows: sourcePlan.rows }
                                    : undefined;
                                publishHomeAccountChange(plannedServerId, changedEntityIds, {
                                    feedPageConsumed: true,
                                    ...(sourceChanges ? { sourceChanges } : {}),
                                    teamIds: readTeamChangeTargetsV1(changes, cursor => cursor === publishedAccountChangeCursors.get(teamChangeCursorKey)),
                                    deploymentSavedCheckEnvironmentIds: readDeploymentSavedCheckChangeTargetsV1(changes),
                                    sessionFollowSourceIds: plannedSessionFollowSourceIds(publishedPlan),
                                    entityRevisions: Object.fromEntries(changes.flatMap(change => {
                                        const receiptRevision = readDeploymentAccountChangeV1(change)?.revision;
                                        if (receiptRevision !== undefined) return [[change.entityId, receiptRevision]];
                                        const hint = change.hint;
                                        if (!hint || typeof hint !== 'object' || !('revision' in hint)
                                            || typeof hint.revision !== 'number' || !Number.isSafeInteger(hint.revision) || hint.revision < 0) return [];
                                        return [[change.entityId, hint.revision]];
                                    })),
                                    changeKinds: changes.map(change => change.kind),
                                    artifactKinds: plannedArtifactKinds(publishedPlan, resolveKnownArtifactStoredKind),
                                    resourceSpaceMembershipSpaceIds: publishedPlan.resourceSpaceMembershipSpaceIds,
                                    workflowSectionChanges: publishedPlan.workflowSectionChanges,
                                    reviewCommentChanges: plannedReviewCommentChanges(publishedPlan),
                                    reviewChangeScopes: plannedReviewChangeScopes(publishedPlan),
                                    sessionReadinessChanges: plannedSessionReadinessChanges(publishedPlan),
                                    ...(materialization?.workflowRunsMaterialized ? { workflowRunsMaterialized: true as const } : {}),
                                    workflowRunChanges: materialization?.workflowRunChanges,
                                    ...(materialization?.savedSecretResourcesRefreshStarted ? { savedSecretResourcesRefreshStarted: true as const } : {}),
                                    sessionListQueryAffects: materialization?.workflowRunsMaterialized ? false : plannedChangesAffectSessionListQuery(publishedPlan),
                                    sessionListRowFacets: plannedSessionListRowMembershipFacets(publishedPlan),
                                    profileCatalogAffects: materialization?.workflowRunsMaterialized ? false : plannedChangesAffectProfileCatalog(publishedPlan, resolveKnownArtifactStoredKind, changedAccountSettingsKeys),
                                    publicProfileAffects: publishedPlan.invalidate.publicProfile,
                                    connectedAccountProfileAffects: publishedPlan.connectedAccountProfileAffects === true,
                                    workflowTriggersAffect: materialization?.workflowRunsMaterialized ? false : plannedChangesAffectWorkflowTriggers(publishedPlan, resolveKnownArtifactStoredKind, changedAccountSettingsKeys),
                                    workflowDefinitionsAffect: materialization?.workflowRunsMaterialized ? false : plannedChangesAffectWorkflowDefinitions(publishedPlan, resolveKnownArtifactStoredKind),
                                    workflowPluginSourcesAffect: materialization?.workflowRunsMaterialized ? false : plannedChangesAffectWorkflowPluginSources(publishedPlan, resolveKnownArtifactStoredKind, changedAccountSettingsKeys),
                                    automationRunsAffect: materialization?.workflowRunsMaterialized ? false : plannedChangesAffectAutomationRuns(publishedPlan),
                                    ...(materialization?.workflowRunsMaterialized ? {} : { workflowDefinitionAutomationIds: plannedWorkflowDefinitionAutomationIds(publishedPlan, resolveKnownArtifactStoredKind) }),
                                    machineResourcesAffect: plannedChangesAffectMachineResources(publishedPlan),
                                    teamSharedResourcesAffect: Boolean(sourcePlan && !sourceChanges)
                                        || plannedChangesAffectTeamSharedResources(publishedPlan),
                                    managedMachineInventoryAffect: plannedChangesAffectManagedMachineInventory(publishedPlan),
                                    managedMachineChangedIds: publishedPlan.managedMachineChangedIds,
                                    accountSettingsAffects: materialization?.workflowRunsMaterialized ? false : publishedPlan.invalidate.settings || publishedPlan.unsupportedChanges.length > 0,
                                    ...(settingsDocumentChanges > 0 ? {
                                        settingsDocumentChange: settingsDocumentChanges === changes.length ? 'only' : 'mixed',
                                    } : {}),
                                    ...(changedAccountSettingsKeys !== undefined ? { changedAccountSettingsKeys } : {}),
                                    usageQueryAffects: materialization?.workflowRunsMaterialized ? false : plannedChangesAffectUsageQuery(publishedPlan),
                                    usageAccountingAffects: materialization?.workflowRunsMaterialized ? false : plannedChangesAffectUsageAccounting(publishedPlan),
                                    providerAccountUsageRecordIds: usageQuotaScope?.recordIds,
                                    providerAccountUsageBindingServiceKeys: usageQuotaScope?.bindingServiceKeys,
                                    providerAccountUsageDayChange: readProviderAccountUsageDayChangeV1(changes),
                                });
                            }
                            publishActivePluginCollectionUiQueryChanges(changes, publishedPlan.kv);
                            if (publishedPlan.kv.type !== 'none') {
                                // KV prefix subscribers hear only socket pushes otherwise; a write made
                                // while this client was away or reconnecting reaches them here.
                                dispatchKvFeedChanges({ credentials, keys: publishedPlan.kv.type === 'bulk-keys' ? publishedPlan.kv.keys : null,
                                    cursor: Math.max(...changes.filter(change => change.kind === 'kv').map(change => change.cursor)) });
                            }
                            publishActiveScopedPluginSettingsChanges(changes);
                            const changedAvailabilityPluginIds = this.pluginAvailabilityProjectionHydrator.invalidate(changes);
                            if (changedAvailabilityPluginIds.length > 0 && this.pluginAvailabilitySync.hasDemand()) {
                                // AccountChange is a freshness observation, not
                                // withdrawal authority. Retain confirmed facts
                                // until each named plugin read replaces them.
                                // An in-flight read was superseded by invalidate;
                                // preserve a trailing refresh for the new facts.
                                this.pluginAvailabilitySync.invalidate();
                            }
                            for (const change of changes) {
                                publishedAccountChangeCursors.set(`${change.kind}:${change.entityId}`, change.cursor);
                            }
                        },
                        refreshWorkflowRuns: async (runIds) => {
                            const lifetime = captureActiveServerAccountScopeLifetime();
                            if (!readWorkflowRunReadDemand(lifetime)) {
                                if (lifetime?.isCurrent()) {
                                    const state = storage.getState();
                                    const loadedIds = runIds.filter(runId => state.workflowRunsById[workflowRunStoreKey(runId, lifetime.scope)] !== undefined);
                                    if (loadedIds.length > 0) markWorkflowRunIdsDeferred(lifetime, loadedIds);
                                }
                                return false;
                            }
                            await refreshWorkflowRunsByIds(runIds);
                            return true;
                        },
                        invalidate: {
                            settings: () => {
                                const settingsVersions = planned.changes.flatMap(change => {
                                    const version = readAccountSettingsVersionChangeV1(change);
                                    return version !== null ? [version] : [];
                                });
                                const activeScope = this.pendingSettingsScope ?? storage.getState().settingsScope;
                                if (
                                    settingsVersions.length > 0
                                    && settingsVersions.length === planned.changes.length
                                    && activeScope
                                    && Object.keys(this.pendingSettings).length === 0
                                ) {
                                    const latestVersion = Math.max(...settingsVersions);
                                    const state = storage.getState();
                                    const retained = readRetainedAccountSettingsRawSnapshot(activeScope);
                                    if (state.settingsVersion === latestVersion && retained?.version === latestVersion) {
                                        return Promise.resolve();
                                    }
                                }
                                return invalidateForResume(this.settingsSync);
                            },
                            profile: () => invalidateForResume(this.profileSync),
                            machines: async machineIds => {
                                this.selectMachineRefresh(machineIds);
                                await invalidateForResume(this.machinesSync);
                                refreshedByCatchUp.machines = true;
                            },
                            machinePools: async () => {
                                if (
                                    !plannedServerId
                                    || !isAppliedTransportCurrent()
                                    || !areServerProfileIdentifiersEquivalent(
                                        plannedServerId,
                                        transportTarget.serverId,
                                    )
                                ) {
                                    throw new Error('Machine Pool AccountChange scope changed before refresh');
                                }
                                await invalidateMachinePoolProjection(plannedServerId, { forceFeatures: true });
                            },
                            artifacts: artifactIds => this.refreshArtifactsByIds(artifactIds, { includeApprovalBodies: true }),
                            friends: () => invalidateForResume(this.friendsSync),
                            feed: () => invalidateForResume(this.feedSync),
                            automations: async options => {
                                if (this.deferUndemandedAutomationCatalogRefresh()) return;
                                const maxCursor = options?.maxCursor;
                                const needsRuns = !options?.summariesOnly
                                    && readAutomationRunHistoryDemand(captureActiveServerAccountScopeLifetime()).length > 0;
                                const isCovered = (cursor: number) =>
                                    this.automationSummariesAppliedCursor >= cursor
                                    && (!needsRuns || this.automationRunsAppliedCursor >= cursor);
                                if (typeof maxCursor === 'number' && maxCursor > 0) {
                                    if (isCovered(maxCursor)) return;
                                    if (this.automationsSync.hasPendingWork()
                                        && this.automationRefreshRequestedCursor >= maxCursor
                                        && (!needsRuns || this.automationFullRefreshRequestedCursor >= maxCursor || this.automationInFlightIncludesRuns)) {
                                        await this.automationsSync.awaitQueue();
                                        if (isCovered(maxCursor)) return;
                                    }
                                }
                                await this.refreshAutomationsAndAwait(options, opts.signal);
                            },
                            pets: () => this.fetchAccountPets(),
                            savedSecretResources: () => {
                                const scope = storage.getState().settingsScope;
                                if (!scope || !plannedServerId || !areServerProfileIdentifiersEquivalent(scope.serverId, plannedServerId)) {
                                    throw new Error('Saved Secret catalog AccountChange scope changed before refresh');
                                }
                                return invalidateSavedSecretCatalogProjection(scope);
                            },
                            sessions: async ({ requiredHydrationSessionIds, prioritizeSessionIds }) => {
                                const demandedSessionIds = new Set((requiredHydrationSessionIds ?? [])
                                    .filter(sessionId => this.isSessionHydrationDemanded(sessionId, plannedServerId)));
                                const projectionSessionIds = (requiredHydrationSessionIds ?? [])
                                    .filter(sessionId => !demandedSessionIds.has(sessionId));
                                await this.fetchSessionListForCatchUp(
                                    [...demandedSessionIds],
                                    (prioritizeSessionIds ?? []).filter(sessionId => this.isSessionHydrationDemanded(sessionId, plannedServerId)),
                                );
                                if (!shouldContinue()) return;
                                await this.refreshListedSessionRows(plannedServerId, projectionSessionIds);
                                refreshedByCatchUp.sessions = true;
                            },
                            sessionRows: (sessionIds) => {
                                const changeCursors = new Map<string, number>();
                                for (const change of planned.changes) {
                                    if (change.kind === 'session') {
                                        changeCursors.set(change.entityId, Math.max(change.cursor, changeCursors.get(change.entityId) ?? change.cursor));
                                    }
                                }
                                return this.refreshListedSessionRows(plannedServerId, sessionIds, changeCursors);
                            },
                            sessionFolderAssignments: async (sessionIds) => {
                                if (
                                    !plannedServerId
                                    || !isAppliedTransportCurrent()
                                    || !areServerProfileIdentifiersEquivalent(
                                        plannedServerId,
                                        transportTarget.serverId,
                                    )
                                ) {
                                    throw new Error('Cannot refresh session folder assignments without an active server');
                                }
                                await fetchAndApplySessionFolderAssignments({
                                    credentials,
                                    serverId: plannedServerId,
                                    sessionIds,
                                });
                            },
                            todos: () => invalidateForResume(this.todosSync),
                        },
                        refreshSessionOrganization: async (plan) => {
                            const serverSnapshot = transportTarget;
                            if (
                                !plannedServerId
                                || !shouldContinue()
                                || !isAppliedTransportCurrent()
                                || !areServerProfileIdentifiersEquivalent(plannedServerId, serverSnapshot.serverId)
                            ) {
                                throw new Error('Session organization AccountChange scope changed before refresh');
                            }
                            await fetchAndApplySessionOrganizationSnapshot({
                                credentials,
                                serverId: plannedServerId,
                                serverUrl: serverSnapshot.serverUrl,
                                shouldContinue,
                                request: {
                                    includeFolders: plan.includeFolders,
                                    includeTags: plan.includeTags,
                                    includeLabels: plan.includeLabels,
                                    includeAttentionStandings: true,
                                    includeSessionAppearances: true,
                                    includeAttentionReminderTimes: true,
                                    assignmentSessionIds: plan.assignmentSessionIds,
                                    folderIds: plan.folderIds,
                                    tagIds: plan.tagIds,
                                    orderScopes: plan.orderScopes,
                                },
                            });
                        },
                        applyAuthoritativeSessionOrganizationDeletions: (plan) => {
                            if (sessionRecordChangeScope && plan.deletedTagIds.length > 0) {
                                // The change hint proves that a delete committed, while the
                                // just-refreshed canonical snapshot decides whether that ID is
                                // still absent now. A later upsert of the same opaque ID must not
                                // be undone by an older catch-up page.
                                const confirmedDeletedTagIds = plan.deletedTagIds.filter((tagId) => (
                                    storage.getState().sessionOrganizationTagsByTagKey[
                                        buildSessionOrganizationServerKey(sessionRecordChangeScope.serverId, tagId)
                                    ] === undefined
                                ));
                                if (confirmedDeletedTagIds.length === 0) return;
                                removeAuthoritativelyDeletedSessionListTagsForAccount(
                                    sessionRecordChangeScope,
                                    confirmedDeletedTagIds,
                                );
                            }
                        },
                        invalidateMessagesForSession: async (sessionId) => {
                            // §13 catch-up signal: socket-reconnect invalidation re-pulls newer activity,
                            // so surface the overlay while the coalesced refetch-and-merge runs.
                            await this.withSessionCatchUpNewer(sessionId, () =>
                                invalidateForResume(this.getOrCreateMessagesSync(sessionId)));
                        },
                        repairSessionTranscriptRevision: (repair) => this.repairSessionTranscriptRevision(repair),
                        invalidateScmStatusForSession: (sessionId) => scmStatusSync.invalidate(sessionId),
                        applyTodoSocketUpdates: (changes) => this.applyTodoSocketUpdates(changes),
                        kvBulkGet: (credentials, keys) => kvBulkGet(credentials, keys, { request }),
                        convergePendingForSession: (sessionId) => this.fetchPendingMessages(sessionId),
                        materializeAuthoringMemory: async (key) => {
                            if (!shouldContinue() || !isAppliedTransportCurrent()) throw new Error('Authoring memory transport retired');
                            const runtime = await this.ensureAuthoringMemoryRuntime();
                            if (!shouldContinue() || !isAppliedTransportCurrent()) throw new Error('Authoring memory transport retired');
                            await runtime.refresh(key);
                            if (!shouldContinue() || !isAppliedTransportCurrent()) throw new Error('Authoring memory transport retired');
                        },
                        materializeProjectAccountRows: async (keys) => {
                            if (!shouldContinue() || !isAppliedTransportCurrent()) throw new Error('Project row transport retired');
                            const owner = await this.ensureProjectAccountRowsRuntime();
                            if (!shouldContinue() || !isAppliedTransportCurrent()) throw new Error('Project row transport retired');
                            const completed = await owner.refreshKeys(keys);
                            if (!shouldContinue() || !isAppliedTransportCurrent()) throw new Error('Project row transport retired');
                            return completed;
                        },
                        materializeSessionDraft: async (address, revision) => {
                            if (
                                !sessionRecordChangeScope
                                || !shouldContinue()
                                || !isAppliedTransportCurrent()
                            ) {
                                throw new Error('Session draft scope changed before materialization');
                            }
                            await materializeExactSessionDraft(sessionRecordChangeScope, address, revision);
                            if (
                                !shouldContinue()
                                || !isAppliedTransportCurrent()
                            ) {
                                throw new Error('Session draft scope changed during materialization');
                            }
                        },
                        concurrencyLimit: this.syncTuning.resumeConcurrencyLimit,
                    });
                },
            });

          if (aborted) {
              return finish('aborted');
          }
          if (catchUp.status === 'fallback') {
              return finish('fallback');
          }
          // Revised rows are read or marked now; from here on live frames carry every revision.
          if (coveredOutageSinceMs !== null && this.liveRevisionsMissedSinceMs === coveredOutageSinceMs) {
              this.liveRevisionsMissedSinceMs = null;
          }

          if (catchUp.shouldPersistCursor) {
              if (!canWriteCursor()) {
                  return finish('aborted');
              }
              if (embedScope) { this.changesCursor = catchUp.nextCursor; return finish('ok'); }
              const checkpoint = decideChangesCursorCheckpoint({
                  currentCursor: this.changesCursor,
                  approvedCursor: catchUp.nextCursor,
                  shouldAdvance: true,
                  scope: cursorScope,
              });
              if (checkpoint.status === 'storage-write-failed') {
                  syncReliabilityTelemetry.recordCritical('sync.cursor.checkpointStorageWriteFailed', {
                      cursor: catchUp.nextCursor,
                      reason: 'final-result',
                  });
                  return finish('fallback');
              }
              this.changesCursor = checkpoint.cursor;
              this.safeCursorLagState = null;
          }

          if (!embedScope && sessionRecordChangeScope && shouldContinue() && isAppliedTransportCurrent()) {
              this.takePendingSessionEnvelopeDueRead(sessionRecordChangeScope, scopeGeneration,
                  () => shouldContinue() && isAppliedTransportCurrent(), opts.signal);
          }

          return finish('ok');
      }

    onEmbedScopeCommitted(lifetime: ServerAccountScopeLifetime): void {
        if (this.embedSessionScope || !areServerAccountScopesEqual(getActiveServerAccountScope(), lifetime.scope)) return;
        this.scheduleSessionEnvelopeDueDelivery(lifetime.scope, this.serverScopeGeneration, () => lifetime.isCurrent());
    }

    /** Bootstrap and the changes catch-up share one due read per connection; whichever finishes first takes it. */
    private takePendingSessionEnvelopeDueRead(
        scope: ServerAccountScope, scopeGeneration: number, isCurrent: () => boolean, signal?: AbortSignal,
    ): void {
        if (!this.sessionEnvelopeDueReadPending) return;
        this.sessionEnvelopeDueReadPending = false;
        this.scheduleSessionEnvelopeDueDelivery(scope, scopeGeneration, isCurrent, signal);
    }

    private scheduleSessionEnvelopeDueDelivery(
        scope: ServerAccountScope, scopeGeneration: number, isCurrent: () => boolean, signal?: AbortSignal,
    ): void {
        if (!this.encryption) return;
        const repair = async () => {
            const { deliverDueSessionDataKeyEnvelopes } = await import('@/sync/api/session/sessionDataKeyEnvelopesApi');
            if (!isCurrent()) return;
            try {
                await deliverDueSessionDataKeyEnvelopes({
                    scope, scopeGeneration, isCurrent, signal, requestConcurrencyLimit: this.syncTuning.resumeConcurrencyLimit,
                });
            } catch (error) {
                // The next catch-up repeats an unfinished read, for example after an offline start.
                if (this.serverScopeGeneration === scopeGeneration) this.sessionEnvelopeDueReadPending = true;
                if (isCurrent()) throw error;
            }
        };
        fireAndForget(repair(), { tag: 'Sync.deliverDueSessionDataKeyEnvelopes' });
    }

    private handleUpdate = async (update: unknown) => {
          const scope = this.embedSessionScope;
          if (scope) {
              if (!scope.isCurrent()) return;
              const parsed = parseUpdateContainer(update);
              if (!parsed) return;
              const body = parsed.body;
              if (body.t === 'account-change') { this.requestChangesCatchUp(); return; }
              const id = 'sid' in body ? body.sid : 'sessionId' in body ? body.sessionId : 'id' in body ? body.id : null;
              if (id !== scope.scope.sessionId) return;
              if (body.t === 'new-session' || body.t === 'session-shared' || body.t === 'session-share-updated' || body.t === 'session-share-revoked'
                  || body.t === 'public-share-created' || body.t === 'public-share-updated' || body.t === 'public-share-deleted') {
                  await this.ensureSessionVisibleForMessageRoute(scope.scope.sessionId, { forceRefresh: true });
                  return;
              }
              if (body.t === 'update-session') {
                  // Detail is the sole capability and bounded metadata producer for this frame.
                  // Legacy plain metadata socket payloads can contain private owner fields.
                  const { access: _access, ownerMetadata, metadata, metadataLayoutVersion: _layout, ...sessionBody } = body;
                  if (metadata != null || ownerMetadata != null) {
                      await this.ensureSessionVisibleForMessageRoute(scope.scope.sessionId, {
                          forceRefresh: true, hydrateMessages: false,
                      });
                      if (this.embedSessionScope !== scope || !scope.isCurrent()) return;
                  }
                  update = { ...parsed, body: sessionBody };
              } else if (body.t !== 'new-message' && body.t !== 'message-updated' && body.t !== 'pending-changed' && body.t !== 'delete-session') return;
          }
          const appliedTransportTarget = this.getAppliedTransportTarget();
          if (!appliedTransportTarget) return;
          const sourceServerId = appliedTransportTarget.serverId;
          const serverScopeGuard = this.createServerScopeGuard();
          const shouldContinue = () => (
              serverScopeGuard()
              && this.isAppliedTransportTargetCurrent(appliedTransportTarget)
          );
          const updateBody = update && typeof update === 'object' && 'body' in update ? update.body : null;
          const accountUpdate = updateBody && typeof updateBody === 'object' && 't' in updateBody && updateBody.t === 'update-account'
              ? parseUpdateContainer(update) : null;
          if (!this.embedSessionScope && accountUpdate?.body.t === 'update-account'
              && accountUpdate.body.id === this.serverID && accountUpdate.body.plan === true && shouldContinue()) {
              invalidateAccountPlan(sourceServerId);
          }
          if (!this.embedSessionScope && accountUpdate?.body.t === 'update-account'
              && accountUpdate.body.id === this.serverID && accountUpdate.body.encryptionCurrentness && this.credentials) {
              const credentials = this.credentials;
              const currentCredentials = await TokenStorage.getCredentialsForServerUrl(appliedTransportTarget.serverUrl, { serverId: sourceServerId });
              if (!shouldContinue() || this.credentials !== credentials || !currentCredentials
                  || !areCredentialsEqual(currentCredentials, credentials)) return;
              const encryption = await resolveScopedAccountEncryption({ serverId: sourceServerId,
                  serverUrl: appliedTransportTarget.serverUrl, credentials: currentCredentials });
              if (!shouldContinue() || this.credentials !== credentials) return;
              if (encryption !== this.encryption) {
                  // A persisted material change replaces the installed runtime
                  // through its existing lifecycle, including the socket's cipher.
                  await this.switchServer(credentials, appliedTransportTarget);
                  return;
              }
              this.wakeSelectedAccountReseal(storage.getState().profile);
          }
          await this.applySocketUpdateForScope(update, {
              serverId: sourceServerId,
              encryption: this.encryption,
              credentials: this.credentials ?? null,
              parsedUpdate: accountUpdate ?? undefined,
              shouldContinue,
              readAccountMode: async () => {
                  const credentials = this.credentials;
                  if (!credentials || !shouldContinue()) throw new Error('machine_target_changed');
                  const result = await fetchAccountEncryptionMode(credentials, { request: this.createAppliedTransportRequest(appliedTransportTarget), usage: 'identity' });
                  if (!shouldContinue() || this.credentials !== credentials) throw new Error('machine_target_changed');
                  return result.mode;
              },
          });
    }

    private applySocketUpdateForScope = async (update: unknown, context: Readonly<{
        serverId: string;
        encryption: Encryption | null;
        credentials: AuthCredentials | null;
        shouldContinue: () => boolean;
        readAccountMode?: () => Promise<'plain' | 'e2ee'>;
        sessionId?: string;
        parsedUpdate?: ApiUpdateContainer;
    }>) => {
        const sourceServerId = context.serverId;
        const shouldContinue = context.shouldContinue;
        const parsedUpdate = context.parsedUpdate ?? parseUpdateContainer(update);
        if (!this.embedSessionScope && !context.sessionId && parsedUpdate && this.serverID && shouldContinue()) {
            publishSessionRecordHistorySocketUpdate(sourceServerId, this.serverID, parsedUpdate.body);
        }
        if (!this.embedSessionScope && !context.sessionId && shouldContinue()
            && parsedUpdate && socketRequiresSessionMetadataUpgradeDiscovery(parsedUpdate.body)) {
            this.metadataUpgradeDiscovery.invalidate();
            // The socket owner applies the row itself; only the independent migration owner runs here.
            fireAndForget(this.refreshSessionMetadataUpgrades(), { tag: 'Sync.handleUpdate.metadataUpgradeDiscovery' });
        }
        const hasCurrentCarrier = (sessionId: string) => {
            const session = storage.getState().sessions[sessionId];
            if (!session) return !context.sessionId;
            return areServerProfileIdentifiersEquivalent(session.serverId ?? getActiveServerSnapshot().serverId, sourceServerId);
        };
          const callbacks: Omit<Parameters<typeof handleSocketUpdate>[0], 'update'> = {
              encryption: context.encryption,
              sessionContentReader: this.readSessionContentReader(context.encryption, sourceServerId),
              credentials: context.credentials,
              readAccountMode: context.readAccountMode,
              settingsSecretsKey: this.settingsSecretsKey,
              settingsSecretsReadKeys: this.settingsSecretsReadKeys,
              settingsScope: this.pendingSettingsScope,
              sourceServerId,
              shouldContinue,
              onAccountChangeWake: (wake) => {
                  // A current-view push already applied this exact Session
                  // publication. Keep the history cursor unchanged: an uncovered
                  // wake/reconnect still consumes every durable feed row.
                  if (wake.t === 'account-change' && wake.changeKinds?.length === 1
                      && wake.changeKinds[0] === 'session' && wake.entityIds?.length
                      && wake.sessionSystemRecords?.length === 0 && parsedUpdate
                      && context.credentials === this.credentials && shouldContinue()
                      && wake.entityIds.every((sessionId: string) => {
                          const address = normalizeSessionAddress(sourceServerId, sessionId);
                          const observed = address ? sessionRuntimeObservations.read(address) : undefined;
                          return observed?.serverObservationAccountId === this.serverID
                              && observed.serverObservationCursor === parsedUpdate.seq;
                      })) return;
                  // A kv-batch-update push at this exact cursor already delivered every
                  // workspace-namespace key directly to prefix subscribers. Keep the history
                  // cursor unchanged so any uncovered wake/reconnect still reads durable rows.
                  if (wake.t === 'account-change' && wake.changeKinds?.length === 1
                      && wake.changeKinds[0] === 'kv' && wake.entityIds?.length === 1
                      && wake.entityIds[0] === 'self' && parsedUpdate
                      && context.credentials === this.credentials && shouldContinue()
                      && hasPushedSelfContainedKvCursor(context.credentials, parsedUpdate.seq)) return;
                  // A contiguous update-account push already opened, applied, and retained this
                  // exact settings document at currentCursor + 1. Checkpoint directly via the
                  // single cursor owner and publish the narrowed consumed event without /v2/changes.
                  if (wake.t === 'account-settings-changed' && parsedUpdate && parsedUpdate.seq > 0
                      && context.credentials === this.credentials && shouldContinue()
                      && !this.embedSessionScope && this.changesCursor !== null
                      && hasPushedSelfContainedAccountSettingsCursor(
                          context.credentials,
                          parsedUpdate.seq,
                          wake.settingsVersion,
                      )) {
                      const currentCursor = Number(this.changesCursor);
                      if (Number.isSafeInteger(currentCursor) && parsedUpdate.seq === currentCursor + 1) {
                          const checkpoint = decideChangesCursorCheckpoint({
                              currentCursor: this.changesCursor,
                              approvedCursor: String(parsedUpdate.seq),
                              shouldAdvance: true,
                              scope: this.buildCursorScopeForServer(sourceServerId),
                          });
                          if (checkpoint.status === 'advanced' || checkpoint.status === 'unchanged') {
                              this.changesCursor = checkpoint.cursor;
                              this.safeCursorLagState = null;
                              this.publishedAccountChangeCursors.set('account:self', parsedUpdate.seq);
                              if (sourceServerId) {
                                  const activeSettingsScope = this.pendingSettingsScope ?? storage.getState().settingsScope;
                                  const changedAccountSettingsKeys = activeSettingsScope
                                      ? readAccountSettingsChangedKeysForVersion(activeSettingsScope, wake.settingsVersion)
                                      : undefined;
                                  publishConsumedAccountSettingsChange(
                                      sourceServerId,
                                      wake.settingsVersion,
                                      changedAccountSettingsKeys !== undefined ? { changedAccountSettingsKeys } : undefined,
                                  );
                              }
                              return;
                          }
                          if (checkpoint.status === 'storage-write-failed') {
                              syncReliabilityTelemetry.recordCritical('sync.cursor.checkpointStorageWriteFailed', {
                                  cursor: String(parsedUpdate.seq),
                                  reason: 'pushed-account-settings',
                              });
                          }
                      }
                  }
                  // Catalogs that need current rows independently of the history
                  // cursor opt into this wake at the existing snapshot lifecycle.
                  if (shouldContinue() && sourceServerId) {
                      const activeSettingsScope = this.pendingSettingsScope ?? storage.getState().settingsScope;
                      const changedAccountSettingsKeys = wake.t === 'account-settings-changed' && activeSettingsScope
                          ? readAccountSettingsChangedKeysForVersion(activeSettingsScope, wake.settingsVersion)
                          : undefined;
                      publishHomeAccountChangeWake(
                          sourceServerId,
                          wake,
                          'catch-up-pending',
                          undefined,
                          parsedUpdate ?? undefined,
                          changedAccountSettingsKeys !== undefined ? { changedAccountSettingsKeys } : undefined,
                      );
                  }
                  // The Account wake's envelope seq is its committed feed cursor.
                  // Advisory ids and Machine payloads cannot advance that checkpoint.
                  const wakeCursor = (wake.t === 'account-change' || wake.t === 'account-settings-changed')
                      && parsedUpdate && parsedUpdate.seq > 0
                      ? parsedUpdate.seq : undefined;
                  const pushedPage = wakeCursor !== undefined && !this.embedSessionScope
                      && context.credentials === this.credentials && shouldContinue()
                      ? readPushedChangesPageForAccountCatchUp(wake) : undefined;
                  this.requestChangesCatchUp(wakeCursor, pushedPage);
              },
              artifactDataKeys: this.artifactDataKeys,
              applySessions: (sessions) => {
                  if (parsedUpdate && context.credentials === this.credentials) for (const session of sessions) {
                      const address = normalizeSessionAddress(sourceServerId, session.id);
                      if (address) sessionRuntimeObservations.recordServerObservation(address, parsedUpdate.seq, session, this.serverID);
                  }
                  this.applySessions(sessions, parsedUpdate?.body.t === 'new-session' ? 'full' : 'projection');
              },
	              fetchSessions: () => {
                      if (this.embedSessionScope || context.sessionId) return;
	                  fireAndForget(this.fetchSessions(), { tag: 'Sync.handleUpdate.fetchSessions', logError: false });
	              },
	              hydrateSessionById: (sessionId, reason) => {
                      if (reason === 'socket-update-owner-metadata' && context.credentials && parsedUpdate?.body.t === 'update-session') {
                          fireAndForget(this.hydrateSessionMetadataUpdateForHome({ update: parsedUpdate, serverId: sourceServerId,
                              encryption: context.encryption, credentials: context.credentials, isCurrent: shouldContinue }),
                              { tag: 'Sync.handleUpdate.hydrateSessionMetadata' });
                          return;
                      }
                      if (context.sessionId && reason !== 'socket-update-turn-projection') return;
	                  const hydrationReason = this.resolveSocketHydrationReasonForUpdate(update, reason);
	                  fireAndForget(
	                      this.hydrateSessionFromSocketUpdate(sessionId, hydrationReason, sourceServerId, shouldContinue),
	                      {
	                          tag: `Sync.handleUpdate.hydrateSessionById.${hydrationReason}`,
	                          logError: false,
	                      },
	                  );
                  },
                  invalidateSessionHydration: this.invalidateDeletedSessionHydration,
                  refreshPendingForRecipient: (sessionId, recipient) => this.fetchPendingMessages(sessionId, undefined, recipient),
	              resetSessionTranscriptState: (sessionId) => this.releaseSessionTranscriptState(sessionId, true),
	              applyMessages: (sessionId, messages) => this.applyMessages(sessionId, messages),
                  sessionReceivedMessages: this.sessionReceivedMessages,
                onSessionVisible: (sessionId) => { if (hasCurrentCarrier(sessionId)) this.onSessionVisible(sessionId); },
                isSessionMessagesLoaded: (sessionId) => hasCurrentCarrier(sessionId) && storage.getState().sessionMessages[sessionId]?.isLoaded === true,
                getSessionMaterializedMaxSeq: (sessionId) => hasCurrentCarrier(sessionId) ? this.sessionMaterializedMaxSeqById[sessionId] ?? 0 : 0,
              markSessionMaterializedMaxSeq: (sessionId, seq) => { if (hasCurrentCarrier(sessionId)) this.markSessionMaterializedMaxSeq(sessionId, seq); },
              markSessionKnownRemoteSeq: (sessionId, seq) => { if (hasCurrentCarrier(sessionId)) this.markSessionKnownRemoteSeq(sessionId, seq); },
              markSessionTranscriptDeferred: (sessionId, marker) => { if (hasCurrentCarrier(sessionId)) this.markSessionTranscriptDeferred(sessionId, marker); },
              markSessionTranscriptStale: (sessionId, marker) => { if (hasCurrentCarrier(sessionId)) this.markSessionTranscriptStale(sessionId, marker); },
              markSessionStateHydrationDeferred: (sessionId) => { if (hasCurrentCarrier(sessionId)) this.markSessionStateHydrationDeferred(sessionId); },
              onReadyProjectionAdvance: (sessionId, seq) => this.notifyReadyProjectionAdvance(sessionId, seq, sourceServerId),
              onTurnFailed: (sessionId, cause) => {
                  const address = normalizeSessionAddress(sourceServerId, sessionId);
                  if (address) voiceHooks.onTurnFailed(address, cause);
              },
              onMessageGapDetected: (sessionId, info) => { if (hasCurrentCarrier(sessionId)) this.recoverSessionMessageGap(sessionId, info); },
              assumeUsers: (userIds) => this.assumeUsers(userIds),
              applyTodoSocketUpdates: (changes) => this.applyTodoSocketUpdates(changes),
              invalidateMachines: machineId => {
                  this.selectMachineRefresh(machineId ? [machineId] : undefined);
                  this.machinesSync.invalidate();
              },
              invalidateSessions: () => { if (!context.sessionId) this.sessionsSync.invalidate(); },
              refreshSessionRows: (sessionIds) => {
                  if (context.sessionId) return;
                  if (this.embedSessionScope) { this.sessionsSync.invalidate(); return; }
                  // A known row's change is read and placed by the canonical batch row owner. A Home that
                  // is not the applied target, or a failed row read, keeps the list refresh repair.
                  fireAndForget(this.refreshListedSessionRows(sourceServerId, sessionIds).catch((error: unknown) => {
                      log.log(`Sync.handleUpdate.refreshSessionRows: row read failed, refreshing the Session list (${String(error)})`);
                      if (shouldContinue()) this.sessionsSync.invalidate();
                  }), { tag: 'Sync.handleUpdate.refreshSessionRows' });
              },
            invalidateArtifacts: artifactIds => {
                if (!shouldContinue()) return;
                this.selectArtifactRefresh(artifactIds);
                this.artifactsSync.invalidate();
            },
            invalidateFriends: () => this.friendsSync.invalidate(),
            invalidateFeed: () => this.feedSync.invalidate(),
            invalidateAutomations: options => this.requestAutomationsRefresh(options, false, parsedUpdate?.seq),
            invalidateAutomationsCoalesced: options => this.requestAutomationsRefresh(options, true, parsedUpdate?.seq),
            invalidateTodos: () => this.todosSync.invalidate(),
            onTaskLifecycleEvent: (sessionId, event) => {
                this.applySessionThinkingFromTaskLifecycle(sessionId, event);
                if (!this.embedSessionScope) publishSessionSupporterAskSignal(sourceServerId, sessionId, event.type);
            },
            log,
        };
        if (parsedUpdate) await handleUpdateContainer({
            ...callbacks,
            updateData: parsedUpdate,
            onSessionListMessage: this.embedSessionScope ? undefined
                : prepareSessionListLatestMessageUpdate(parsedUpdate.body, sourceServerId,
                    this.readSessionContentReader(context.encryption, sourceServerId), shouldContinue),
        });
    }

    async consumeSessionRealtimeUpdateForHome(input: SessionRealtimeHomeScope & Readonly<{ update: ApiUpdateContainer }>): Promise<void> {
        if (!input.isCurrent() || this.embedSessionScope) return;
        const body = input.update.body;
        if (body.t === 'update-session' && (body.metadata != null || body.ownerMetadata != null || body.metadataDocument === 'omitted')) {
            const sessionId = body.id;
            if (body.metadataDocument === 'omitted') await this.applySocketUpdateForScope(input.update, {
                serverId: input.serverId, encryption: input.encryption, credentials: input.credentials,
                sessionId, parsedUpdate: input.update, shouldContinue: input.isCurrent,
            });
            if (body.metadataDocument === 'omitted') return;
            await this.hydrateSessionMetadataUpdateForHome(input);
            return;
        }
        if (body.t !== 'new-message' && body.t !== 'message-updated' && body.t !== 'update-session') return;
        const sessionId = body.t === 'update-session' ? body.id : body.sid;
        const live = resolveSessionLiveConsumption(sessionId, input.serverId).isFullContentConsumer;
        const hasExactCarrier = () => areServerProfileIdentifiersEquivalent(storage.getState().sessions[sessionId]?.serverId, input.serverId);
        // A retained exact-Home transcript still needs the canonical stale and
        // deferred markers, even when it no longer consumes full content.
        // Opening/ACK owns missing shells. A body arriving without the exact
        // carrier can still update a visible list row through its preview owner.
        if (!hasExactCarrier() && (live || body.t === 'update-session' || body.delivery === 'hint'
            || !resolveSessionScmMutationSignal(sessionId, input.serverId))) {
            const preview = prepareSessionListLatestMessageUpdate(body, input.serverId,
                this.readSessionContentReader(input.encryption, input.serverId), input.isCurrent)?.();
            if (preview) await preview;
            return;
        }
        await this.applySocketUpdateForScope(input.update, { serverId: input.serverId,
            encryption: input.encryption, credentials: input.credentials, sessionId, parsedUpdate: input.update,
            shouldContinue: () => input.isCurrent() && (!live || hasExactCarrier()),
        });
    }

    private hydrateSessionMetadataUpdateForHome = async (input: SessionRealtimeHomeScope & Readonly<{ update: ApiUpdateContainer }>): Promise<void> => {
        const { update, serverId } = input;
        const body = update.body;
        if (body.t !== 'update-session') return;
        const sessionId = body.id;
        await hydrateSessionMetadataForHome({ sessionId, serverId,
            credentials: input.credentials, isCurrent: input.isCurrent,
            sequence: update.seq, revision: { metadataLayoutVersion: body.metadataLayoutVersion,
                metadataVersion: body.metadataDocument === 'omitted' ? body.metadataVersion : body.metadata?.version },
            activeRequest: this.requestViaConfiguredSocket,
            hydrate: (authority, currentDemand, contentDemand, fresh) => {
                const target = this.getAppliedTransportTarget();
                const credentials = authority.context.credentials;
                const preparedRead = target && input.credentials === this.credentials && credentials
                    && resolveAuthCredentialsScopeKey(credentials) === resolveAuthCredentialsScopeKey(input.credentials)
                    && areServerProfileIdentifiersEquivalent(target.serverId, authority.scope.serverId)
                    ? this.createAppliedReadTransport(target) : undefined;
                // Use the active Home transport for this same Home and Account
                // so hydration and tuple acquisition share the batch reader.
                const readAuthority = preparedRead ? { ...authority, readTransport: preparedRead } : authority;
                return contentDemand === 'session'
                    ? this.ensureSessionVisibleForMessageRoute(sessionId, { serverId, forceRefresh: true,
                        hydrateMessages: false, includeTurnsProjection: false, fresh, authority: readAuthority, scopeCurrentness: currentDemand })
                    : refreshSessionListProjection({ serverId, sessionId, accountId: authority.scope.accountId,
                        contentDemand: 'list-display', fresh,
                        read: { authority: readAuthority, activeCredentials: input.credentials, activeEncryption: input.encryption,
                            activeRequest: authority.request, sessionDataKeys: this.sessionDataKeys,
                            sessionDataKeyEnvelopes: this.sessionDataKeyEnvelopes, applySessions: this.applySessions },
                        pendingReads: this.sessionByIdHydrationInFlight, isScopeCurrent: currentDemand,
                        retireSession: () => this.retireLocalSession(sessionId, serverId, { accountScope: authority.scope }),
                        deferHydration: () => this.markSessionStateHydrationDeferred(sessionId) });
            },
        });
    };

    async consumeSessionRealtimeEphemeralForHome(input: SessionRealtimeHomeScope & Readonly<{
        update: Parameters<typeof handleTranscriptStreamSegmentSocketUpdate>[0]['update'];
    }>): Promise<void> {
        const sessionId = input.update.sessionId;
        const shouldContinue = () => input.isCurrent() && !this.embedSessionScope
            && areServerProfileIdentifiersEquivalent(storage.getState().sessions[sessionId]?.serverId, input.serverId);
        if (!shouldContinue()) return;
        await handleTranscriptStreamSegmentSocketUpdate({ update: input.update, sourceServerId: input.serverId,
            shouldContinue, ...this.transcriptSocketCallbacks({ serverId: input.serverId, encryption: input.encryption, shouldContinue }),
        });
    }

    onSessionLiveConsumptionAdmittedForHome(serverId: string, sessionIds: readonly string[], isCurrent: () => boolean): void {
        for (const sessionId of sessionIds) {
            fireAndForget((async () => {
                const currentDemand = () => isCurrent()
                    && resolveSessionLiveConsumption(sessionId, serverId).isFullContentConsumer;
                if (!currentDemand()) return;
                // ACK hydration establishes the exact Home carrier, then joins
                // initial acquisition and stale repair without reopening the surface.
                const authority = await captureServerRequestAuthorityForServerAccountScope({
                    serverId, activeRequest: this.requestViaConfiguredSocket,
                });
                try {
                    if (!currentDemand()) return;
                    await this.ensureSessionVisibleForMessageRoute(sessionId, { serverId,
                        hydrateMessages: false, includeTurnsProjection: true,
                        authority, scopeCurrentness: currentDemand });
                } finally { await authority.release(); }
                if (currentDemand() && areServerProfileIdentifiersEquivalent(storage.getState().sessions[sessionId]?.serverId, serverId)) {
                    this.ensureInitialSessionMessages(sessionId);
                    this.repairStaleTranscriptIfNeeded(sessionId);
                }
            })(), { tag: 'Sync.sessionConsumptionCatchUp' });
        }
    }

    private flushActivityUpdates = (updates: Map<string, ApiEphemeralActivityUpdate>, options?: ActivityUpdateFlushOptions) => {
        flushActivityUpdatesEngine({
            updates,
            ...options,
            applySessions: (sessions) => this.applySessions(sessions, 'projection'),
            hydrateSessionById: (sessionId, reason) => {
                fireAndForget(
                    this.hydrateSessionFromSocketUpdate(sessionId, reason, options?.sourceServerId),
                    {
                        tag: `Sync.flushActivityUpdates.hydrateSessionById.${reason}`,
                        logError: false,
                    },
                );
            },
        });
    }

    private flushMachineActivityUpdates = (updates: Map<string, MachineActivityUpdate>, options?: { sourceServerId?: string | null }) => {
        const scope = this.getAppliedTransportAccountScope();
        const reachabilityBefore = new Map<string, boolean>();
        for (const machineId of updates.keys()) {
            const machine = storage.getState().machines[machineId] ?? null;
            reachabilityBefore.set(machineId, machine !== null && isMachineReachable(scope, machine));
        }
        flushMachineActivityUpdatesEngine({
            updates,
            ...options,
        });
        const changedMachineIds = new Set<string>();
        for (const [machineId, wasReachable] of reachabilityBefore) {
            const machine = storage.getState().machines[machineId] ?? null;
            const isReachable = machine !== null && isMachineReachable(scope, machine);
            if (isReachable !== wasReachable) changedMachineIds.add(machineId);
        }
        if (changedMachineIds.size === 0) return;
        for (const sessionId of this.messagesSync.keys()) {
            const session = storage.getState().sessions[sessionId] ?? null;
            const link = readExternalSessionLinkFromSession(session);
            if (link && changedMachineIds.has(link.machineId)) {
                this.getOrCreateMessagesSync(sessionId).invalidateCoalesced();
            }
        }
    }

    private handleEphemeralUpdate = (
        update: unknown,
        messageContext: import('@/sync/api/session/apiSocket').SyncSocketMessageContext,
    ) => {
        const scope = this.embedSessionScope;
        if (scope) {
            if (!scope.isCurrent()) return;
            const parsed = parseEphemeralUpdate(update);
            if (!parsed || parsed.type === 'machine-activity' || parsed.type === 'session-personal-event') return;
            const id = 'sessionId' in parsed ? parsed.sessionId : parsed.type === 'activity' ? parsed.id : null;
            if (id !== scope.scope.sessionId) return;
        }
        if (parseSessionDraftSocketWake(update)) {
            const capturedScope = getActiveServerAccountScope();
            if (!capturedScope) return;
            fireAndForget(materializeSessionDraftSocketWake({
                payload: update,
                capturedScope,
                readActiveScope: getActiveServerAccountScope,
                materializeExact: materializeExactSessionDraft,
            }), { tag: 'Sync.handleSessionDraftSocketWake' });
            return;
        }
        const sourceServerId = messageContext.serverId;
        const accountScope = getActiveServerAccountScope();
        const shouldContinue = this.createServerScopeGuard();
        const actionOperationTransportTarget = this.getAppliedTransportTarget();
        const actionOperationCredentials = this.credentials;
        const actionOperationEncryption = this.encryption;
        const actionOperationAccountLifetime = captureActiveServerAccountScopeCurrentness();
        const actionOperationCipherLifetime = captureEncryptionGenerationCurrentness(actionOperationEncryption, {
            accountId: accountScope?.accountId, serverId: sourceServerId,
        });
        const actionOperationScopeIsCurrent = () => {
            return shouldContinue() && this.encryption === actionOperationEncryption
                && this.credentials === actionOperationCredentials
                && !!actionOperationTransportTarget && this.isAppliedTransportTargetCurrent(actionOperationTransportTarget)
                && actionOperationAccountLifetime.isCurrent() && actionOperationCipherLifetime.isCurrent()
                && !!accountScope && areServerProfileIdentifiersEquivalent(accountScope.serverId, sourceServerId);
        };
        fireAndForget(handleEphemeralSocketUpdate({
            update,
            sourceServerId,
            sourceAccountId: accountScope?.accountId ?? null,
            shouldContinue,
            addActivityUpdate: (ephemeralUpdate) => {
                const retirementFence = captureSessionListRetirementFence();
                this.activityAccumulator.addUpdate(ephemeralUpdate, {
                    shouldContinue: () => shouldContinue()
                        && !wasSessionRetiredSinceFence(retirementFence, sourceServerId, ephemeralUpdate.id),
                    sourceServerId,
                });
            },
            addMachineActivityUpdate: (machineUpdate) => {
                if (!shouldContinue()) return;
                this.flushMachineActivityUpdates(new Map([[machineUpdate.id, machineUpdate]]), { sourceServerId });
            },
            ...this.transcriptSocketCallbacks({ serverId: sourceServerId, encryption: this.encryption, shouldContinue }),
            updateExternalSessionTranscript: (ephemeralUpdate) => this.handleExternalSessionTranscriptEphemeralUpdate(
                ephemeralUpdate,
                { sourceServerId, shouldContinue },
            ),
            updateActionOperationSnapshot: accountScope && actionOperationCredentials && actionOperationTransportTarget
                ? async (ephemeralUpdate) => {
                    if (!actionOperationScopeIsCurrent()) return;
                    let mode: 'plain' | 'e2ee';
                    try {
                        mode = (await fetchAccountEncryptionMode(actionOperationCredentials, {
                            request: this.createAppliedTransportRequest(actionOperationTransportTarget),
                            usage: 'identity',
                        })).mode;
                    } catch {
                        // Unavailable Account mode never admits content by key presence.
                        return;
                    }
                    if (!actionOperationScopeIsCurrent()) return;
                    await consumeActionOperationSnapshotPush({
                        update: ephemeralUpdate,
                        accountId: accountScope.accountId,
                        accountEncryptionMode: mode,
                        sourceServerId,
                        ...(actionOperationEncryption ? {
                            openSnapshot: (ciphertext: string) => actionOperationEncryption.openActionOperationSnapshotRaw(ciphertext),
                        } : {}),
                        readSnapshot: (operationId) => getActionOperation({ operationId,
                            machineId: ephemeralUpdate.machineId, serverId: sourceServerId,
                            accountId: accountScope.accountId, requireCurrentDomainFacts: true }),
                        shouldContinue: actionOperationScopeIsCurrent,
                        onSnapshot: (snapshot) => actionOperationPresentationCoordinator.observe(snapshot),
                    });
                }
                : undefined,
        }), { tag: 'Sync.handleEphemeralUpdate' });
    }

    private transcriptSocketCallbacks(context: Readonly<{
        serverId: string | null;
        encryption: Encryption | null;
        shouldContinue: () => boolean;
    }>) {
        const getSession = (sessionId: string) => {
            const session = storage.getState().sessions[sessionId];
            return session && (!context.serverId || areServerProfileIdentifiersEquivalent(session.serverId, context.serverId))
                ? session : undefined;
        };
        return {
            getSession,
            getSessionEncryption: (sessionId: string) =>
                this.readSessionContentReader(context.encryption, context.serverId)?.getSessionEncryption(sessionId) ?? null,
            applyMessages: (sessionId: string, messages: NormalizedMessage[]) => {
                if (context.shouldContinue() && getSession(sessionId)) {
                    this.applyMessages(sessionId, messages, { notifyVoice: false });
                }
            },
        };
    }

    private async handleExternalSessionTranscriptEphemeralUpdate(
        ephemeralUpdate: ExternalSessionTranscriptInvalidationV1,
        options?: Readonly<{
            sourceServerId?: string | null;
            shouldContinue?: () => boolean;
        }>,
    ): Promise<void> {
        const shouldContinue = options?.shouldContinue ?? (() => true);
        if (!shouldContinue()) return;
        const binding = ephemeralUpdate.binding;
        const sourceServerId = String(options?.sourceServerId ?? '').trim();
        const bindingMatchesCurrentSession = (
            candidateSession: Session | null,
            candidateLink: ReturnType<typeof readExternalSessionLink>,
        ): candidateLink is NonNullable<ReturnType<typeof readExternalSessionLink>> => {
            if (
                !candidateSession
                || !candidateLink
                || !candidateLink.qualifiedIdentity
            ) {
                return false;
            }
            const candidateServerId = String(candidateSession.serverId ?? '').trim();
            if (
                sourceServerId
                && (
                    !candidateServerId
                    || !areServerProfileIdentifiersEquivalent(
                        candidateServerId,
                        sourceServerId,
                    )
                )
            ) {
                return false;
            }
            return candidateLink.machineId === binding.machineId
                && candidateLink.remoteSessionId === binding.link.remoteSessionId
                && String(candidateLink.linkedAtMs) === binding.link.generation
                && candidateLink.qualifiedIdentity.agent.pluginId
                    === binding.source.qualifiedIdentity.agent.pluginId
                && candidateLink.qualifiedIdentity.agent.localId
                    === binding.source.qualifiedIdentity.agent.localId
                && candidateLink.qualifiedIdentity.source.kind
                    === binding.source.qualifiedIdentity.source.kind
                && candidateLink.qualifiedIdentity.source.contractVersion
                    === binding.source.qualifiedIdentity.source.contractVersion;
        };
        let session = storage.getState().sessions[binding.sessionId] ?? null;
        let externalSessionLink = readExternalSessionLink(
            session ? readSessionOwnerMetadataView(session) : null,
        );
        if (!bindingMatchesCurrentSession(session, externalSessionLink)) {
            const hydration = await this.ensureSessionVisibleForMessageRoute(
                binding.sessionId,
                {
                    forceRefresh: true,
                    serverId: options?.sourceServerId ?? undefined,
                },
            );
            if (hydration.kind !== 'available' || !shouldContinue()) return;
            session = storage.getState().sessions[binding.sessionId] ?? null;
            externalSessionLink = readExternalSessionLink(
                session ? readSessionOwnerMetadataView(session) : null,
            );
        }
        if (!bindingMatchesCurrentSession(session, externalSessionLink)) return;
        if (!session || !externalSessionLink) return;
        const sessionServerId = String(session?.serverId ?? '').trim();
        const requestCursor = this.getExternalSessionTailCursor(binding.sessionId);
        const acceptedWindow = this.externalSessionTailStateBySessionId.get(binding.sessionId);
        if (!requestCursor) {
            return;
        }
        const selectedAuthority = this.resolveTranscriptAuthority(session, externalSessionLink);
        if (selectedAuthority.kind !== 'live_agent') {
            return;
        }
        const expectedAuthorityKey = externalSessionTranscriptAuthorityKey(selectedAuthority);

        if (!shouldContinue()) return;
        if (!this.isExternalSessionLiveTail(binding.sessionId)) {
            this.deferredForwardLoadingSessions.add(binding.sessionId);
            return;
        }
        if (this.externalSessionTailStateBySessionId.get(binding.sessionId)?.recoveryRequired) {
            await this.getOrCreateMessagesSync(binding.sessionId).invalidateAndAwait({ coalesce: true });
            return;
        }
        const resolvedServerId =
            this.getExternalSessionServerScope(binding.sessionId)
            ?? (sessionServerId || sourceServerId || undefined);
        const response = await this.withSessionRequestLifetime(undefined, signal => machineExternalSessionTranscriptRefreshReadAfter({
            v: 1,
            binding,
            cursor: requestCursor,
        }, { serverId: resolvedServerId, signal }));
        const currentSession = storage.getState().sessions[binding.sessionId] ?? null;
        const currentLink = readExternalSessionLinkFromSession(currentSession);
        if (
            !shouldContinue()
            || !currentSession
            || !bindingMatchesCurrentSession(currentSession, currentLink)
            || this.externalSessionTailStateBySessionId.get(binding.sessionId) !== acceptedWindow
            || this.getExternalSessionTailCursor(binding.sessionId) !== requestCursor
            || externalSessionTranscriptAuthorityKey(
                this.resolveTranscriptAuthority(currentSession, currentLink),
            ) !== expectedAuthorityKey
            || !externalSessionTranscriptRefreshBindingsEqualV1(binding, response.binding)
        ) {
            return;
        }

        const decision = decideExternalSessionTranscriptRefreshApplicationV1(
            binding,
            requestCursor,
            response,
        );
        if (response.result.outcome === 'gap_or_cursor_expired'
            || (response.result.outcome === 'advanced'
                && shouldResyncExternalSessionTranscriptReadAfterV1({
                    requestCursor,
                    nextCursor: response.result.nextCursor,
                    hasMore: response.result.hasMore,
                    diagnostics: response.result.diagnostics,
                    allowAdjacentPage: true,
                }))) {
            this.markExternalSessionTranscriptRecoveryRequired(binding.sessionId);
        }
        if ((decision.kind === 'apply' || decision.reason === 'resync_required' || decision.reason === 'already_current')
            && !this.isExternalSessionLiveTail(binding.sessionId)) {
            this.deferredForwardLoadingSessions.add(binding.sessionId);
            return;
        }
        if (decision.kind === 'apply') {
            const didApply = await this.applyExternalSessionTranscriptItems(binding.sessionId, decision.items, {
                nextCursor: decision.nextCursor,
                expectedAuthorityKey,
            });
            if (didApply) {
                storage.getState().setSessionTranscriptLoadIssue(binding.sessionId, null);
            }
            return;
        }
        if (decision.reason === 'already_current') {
            storage.getState().setSessionTranscriptLoadIssue(binding.sessionId, null);
            return;
        }
        if (decision.reason === 'resync_required') {
            // Admit the gap through the same queue as mounted viewport, focus and resume
            // catch-up. A running pre-gap read needs a fresh cycle; later consumers
            // join this recovery instead of issuing a competing latest-page request.
            if (this.externalSessionTailStateBySessionId.get(binding.sessionId)?.recoveryRequired) {
                await this.getOrCreateMessagesSync(binding.sessionId).invalidateAndAwait();
            } else {
                await this.fetchExternalSessionMessages(binding.sessionId, currentLink, { mode: 'merge_latest' });
            }
            return;
        }
        if (decision.reason === 'source_replaced') {
            this.fenceExternalSessionTranscriptAuthority(binding.sessionId, expectedAuthorityKey);
            // Revalidate after the fence. An older exact read can settle stale
            // without a later publication to re-arm the retired viewer cursor.
            const hydration = await this.ensureSessionVisibleForMessageRoute(
                binding.sessionId,
                {
                    fresh: true,
                    serverId: options?.sourceServerId ?? undefined,
                },
            );
            if (hydration.kind !== 'available' || !shouldContinue()) return;
            await this.getOrCreateMessagesSync(binding.sessionId).awaitQueue();
            return;
        }
        if (decision.reason === 'source_unavailable') {
            storage.getState().setSessionTranscriptLoadIssue(binding.sessionId, {
                kind: 'read_failed',
                errorCode: 'agent_unavailable',
            });
            return;
        }
        if (decision.reason === 'read_failed') {
            storage.getState().setSessionTranscriptLoadIssue(binding.sessionId, {
                kind: 'read_failed',
                errorCode: 'internal_error',
            });
        }
    }

    //
    // Apply store
    //

    private applyMessages = (
        sessionId: string,
        messages: NormalizedMessage[],
        /** `alreadyThere`: the page a Session opens with. Its messages supply Voice context. */
        options?: { notifyVoice?: boolean; replaceExisting?: boolean; alreadyThere?: boolean }
    ) => {
        const state = storage.getState();
        const session = state.sessions[sessionId] ?? null;
        const wasTranscriptLoaded = state.sessionMessages[sessionId]?.isLoaded === true;
        const notificationAddress = normalizeSessionAddress(session?.serverId, sessionId);
        const externalSessionLink = readExternalSessionLinkFromSession(session);
        const transcriptAuthority = session && externalSessionLink ? this.resolveTranscriptAuthority(session, externalSessionLink) : null;
        const admittedMessages = transcriptAuthority ? filterExternalSessionTranscriptAuthorityMessages(messages, transcriptAuthority) : messages;
        const authorityFilteredMessages = transcriptAuthority?.kind === 'live_agent' && options?.replaceExisting !== true
            ? placeLiveAgentAnswers(admittedMessages, storage.getState().sessionMessages[sessionId])
            : admittedMessages;
        const result = options?.replaceExisting === true
            ? storage.getState().replaceSessionMessages(sessionId, authorityFilteredMessages)
            : storage.getState().applyMessages(sessionId, authorityFilteredMessages);
        const checkpointSettings = storage.getState().settings;
        if (!this.embedSessionScope && checkpointSettings['scm.diffSummary.prefetch'] === true
            && checkpointSettings['scm.diffSummary.enabled'] !== false && result.changed.length > 0) {
            const lifetime = captureActiveServerAccountScopeLifetime();
            const messagesById = storage.getState().sessionMessages[sessionId]?.messagesMap;
            if (session && lifetime && messagesById) {
                const changedMessages = result.changed.flatMap((id) => {
                    const message = messagesById[id];
                    return message?.kind === 'tool-call' && message.tool.name === 'Diff' ? [message] : [];
                });
                const serverScopeIsCurrent = this.createServerScopeGuard();
                if (changedMessages.length > 0) fireAndForget(import('@/sync/ops/scmDiffSummary/checkpointPrefetch').then(({ prefetchCompletedCheckpointMessages }) => (
                    prefetchCompletedCheckpointMessages({ session, messages: changedMessages, settings: checkpointSettings, lifetime,
                        shouldContinue: () => serverScopeIsCurrent() && storage.getState().sessions[sessionId]?.serverId === session.serverId,
                    })
                )), { tag: 'Sync.applyMessages.prefetchCompletedCheckpoint', logError: false });
            }
        }
        const gap = this.sessionMessagesTailDiscontinuityBySessionId.get(sessionId);
        if (gap?.kind === 'opaque') {
            this.commitSessionTailDiscontinuity(sessionId, applyTailDiscontinuityOpaqueForwardPage({
                prev: gap, pageMaterializedMessageIds: result.changed,
            }));
        }
        let receivedCommittedUserLocalIds: Set<string> | null = null;
        for (const message of authorityFilteredMessages) {
            if (message.role === 'user' && typeof message.localId === 'string' && message.localId.length > 0) {
                (receivedCommittedUserLocalIds ??= new Set<string>()).add(message.localId);
            }
        }
        if (receivedCommittedUserLocalIds !== null) {
            const refreshedTargets = new Set<string | undefined>();
            for (const pending of storage.getState().sessionPending[sessionId]?.messages ?? []) {
                if (
                    pending.source !== 'server_pending'
                    || typeof pending.localId !== 'string'
                    || !receivedCommittedUserLocalIds.has(pending.localId)
                ) continue;
                const targetKey = pending.recipient?.runId;
                if (refreshedTargets.has(targetKey)) continue;
                refreshedTargets.add(targetKey);
                // Settlement publishes the committed message and pending receipt separately.
                // Even an unchanged committed twin requests the canonical snapshot: transcript
                // equality does not prove whether the durable row was removed or retained.
                // Main and Run queues have separate snapshots; refresh each matched target once.
                fireAndForget(this.fetchPendingMessages(sessionId, undefined, pending.recipient), {
                    tag: 'Sync.applyMessages.fetchPendingMessages',
                    logError: false,
                });
            }
        }
        if (options?.notifyVoice !== false) {
            let m: Message[] = [];
            for (let messageId of result.changed) {
                const message = storage.getState().sessionMessages[sessionId].messagesMap[messageId];
                if (message && !isRecoveredHistoryTranscriptObservation(message)) {
                    m.push(message);
                }
            }
            if (notificationAddress && m.length > 0) {
                voiceHooks.onMessages(notificationAddress, m, { alreadyThere: options?.alreadyThere === true });
            }
            if (notificationAddress && result.hasReadyEvent
                && this.shouldNotifyReadySeq(notificationAddress.serverId, sessionId, result.latestReadyEventSeq)
                && (options?.alreadyThere !== true || (!wasTranscriptLoaded
                    && isTimestampAfterVoiceSessionAttemptStart(result.latestReadyEventAt)))) {
                voiceHooks.onReady(notificationAddress, m);
            }
        }
        return result;
    }

    private publishSessionMessagesHistoryStartCoverage(sessionId: string): void {
        const pagingKey = this.buildSessionMessagesPaginationKey({ sessionId, scope: 'main' });
        // Partial tail snapshots retain the materialized start. Only a cache reset,
        // replacement, eviction or deletion revokes this coverage.
        if (this.sessionMessagesHasMoreOlderByKey.get(pagingKey) === false) {
            storage.getState().markSessionMessagesHistoryStartLoaded(sessionId);
        }
    }

    private updateSessionMessagesPaginationFromPage(
        sessionId: string,
        chain: { scope: SessionMessagesScope; sidechainId?: string | null },
        page: {
            messages: Array<{ seq: number }>;
            hasMore?: boolean;
            nextBeforeSeq?: number | null;
            nextAfterSeq?: number | null;
        },
        options?: { allowHasMoreInference?: boolean; direction?: 'older' | 'newer'; deferHistoryStartCoverage?: boolean },
    ): void {
        const pagingKey = this.buildSessionMessagesPaginationKey({
            sessionId,
            scope: chain.scope,
            sidechainId: chain.sidechainId,
        });

        const prev: SessionMessagesPaginationState = {
            beforeSeq: this.sessionMessagesBeforeSeqByKey.get(pagingKey) ?? null,
            hasMoreOlder: this.sessionMessagesHasMoreOlderByKey.has(pagingKey)
                ? (this.sessionMessagesHasMoreOlderByKey.get(pagingKey) as boolean)
                : null,
            paginationSupported: this.sessionMessagesPaginationSupportedByKey.has(pagingKey)
                ? (this.sessionMessagesPaginationSupportedByKey.get(pagingKey) as boolean)
                : null,
        };

        const update = computeSessionMessagesPaginationUpdateFromPage({
            prev,
            page,
            pageSize: SESSION_MESSAGES_PAGE_SIZE,
            allowHasMoreInference: options?.allowHasMoreInference === true,
            direction: options?.direction ?? 'older',
        });

        if (chain.scope === 'main' && typeof update.maxSeq === 'number') {
            this.markSessionMaterializedMaxSeq(sessionId, update.maxSeq);
        }

        if (typeof update.next.beforeSeq === 'number') {
            this.sessionMessagesBeforeSeqByKey.set(pagingKey, update.next.beforeSeq);
        }

        if (update.next.hasMoreOlder == null) {
            this.sessionMessagesHasMoreOlderByKey.delete(pagingKey);
        } else {
            this.sessionMessagesHasMoreOlderByKey.set(pagingKey, update.next.hasMoreOlder);
        }

        if (chain.scope === 'main' && options?.direction !== 'newer' && options?.deferHistoryStartCoverage !== true) {
            // Snapshot callbacks precede materialization; their completion callback
            // publishes coverage instead. Older pages arrive here after apply, even
            // when an empty final page adds no messages.
            this.publishSessionMessagesHistoryStartCoverage(sessionId);
        }

        if (update.next.paginationSupported == null) {
            this.sessionMessagesPaginationSupportedByKey.delete(pagingKey);
        } else {
            this.sessionMessagesPaginationSupportedByKey.set(pagingKey, update.next.paginationSupported);
        }
    }

    /**
     * Commit a tail-reset discontinuity transition (open/advance/close) for the session's
     * MAIN chain and publish the display floor the transcript tail consumes. `null` closes.
     */
    private commitSessionTailDiscontinuity(
        sessionId: string,
        record: SessionMessagesTailDiscontinuity | null,
    ): void {
        const previous = this.sessionMessagesTailDiscontinuityBySessionId.get(sessionId) ?? null;
        if (record) {
            this.sessionMessagesTailDiscontinuityBySessionId.set(sessionId, record);
            // While a hole is open there IS more older content by construction (the hole
            // and the prefix), regardless of page-size inference on individual walk pages.
            if (record.kind === 'seq') {
                const pagingKey = this.buildSessionMessagesPaginationKey({ sessionId, scope: 'main' });
                this.sessionMessagesHasMoreOlderByKey.set(pagingKey, true);
            }
        } else {
            this.sessionMessagesTailDiscontinuityBySessionId.delete(sessionId);
        }
        if (previous === record) return;
        storage.getState().setSessionTailContiguousBoundary(sessionId, record
            ? record.kind === 'seq' ? { kind: 'seq', seq: record.walkCursor } : { kind: 'messageIds', messageIds: record.boundaryMessageIds }
            : null);
    }

    /** Retained older availability belongs to the cursor, not a mounted list's lifetime. */
    getSessionOlderMessagesAvailability(sessionId: string): boolean | null {
        if (this.getSessionTargetWindowState(sessionId).isWindowMode) return null;
        const segments = readForkedTranscriptLineage(storage.getState(), sessionId);
        if (segments) {
            return computeForkedTranscriptHasMoreOlder({
                fork: { segments },
                getHasMoreOlder: (id) => this.readSessionOwnOlderMessagesAvailability(id) ?? undefined,
            });
        }
        return this.readSessionOwnOlderMessagesAvailability(sessionId);
    }

    /**
     * One Session's own older availability, whoever serves its transcript. A forked transcript asks this per
     * segment: an external Session read from its Agent keeps its cursor outside the Home's page state.
     */
    private readSessionOwnOlderMessagesAvailability(sessionId: string): boolean | null {
        const gap = this.sessionMessagesTailDiscontinuityBySessionId.get(sessionId);
        if (gap?.kind === 'opaque') return gap.walkCursor !== null;
        if (this.isLiveAgentTranscriptSession(sessionId)) {
            return this.externalSessionHasMoreOlderBySessionId.get(sessionId) ?? null;
        }
        // Complete materialized history can also arrive through a local corpus
        // without a network pagination cursor. A tail gap still owns its walk.
        if (!gap && storage.getState().sessionMessagesHistoryStartLoaded[sessionId]) return false;
        return this.sessionMessagesHasMoreOlderByKey.get(this.buildSessionMessagesPaginationKey({ sessionId, scope: 'main' }))
            ?? (gap ? true : null);
    }

    /**
     * Open (or extend) the tail-reset discontinuity from a snapshot latest page applied
     * over previously materialized content (C6/D2b fetch-then-merge). Without this, the
     * hole between the old prefix and the new island was unrepresentable: the monotone-min
     * older cursor kept paging below the prefix and the gap never filled (live defect
     * 2026-07-12).
     */
    private openSessionTailDiscontinuityFromSnapshotPage(
        sessionId: string,
        prefixMaxSeqBeforeSnapshot: number,
        page: { messages: Array<{ seq: number }> },
    ): void {
        if (!Array.isArray(page.messages) || page.messages.length === 0) return;
        let snapshotMinSeq = Number.POSITIVE_INFINITY;
        for (const message of page.messages) {
            if (typeof message.seq === 'number' && Number.isFinite(message.seq) && message.seq < snapshotMinSeq) {
                snapshotMinSeq = message.seq;
            }
        }
        if (!Number.isFinite(snapshotMinSeq)) return;
        const prev = this.sessionMessagesTailDiscontinuityBySessionId.get(sessionId) ?? null;
        const next = openTailDiscontinuityFromSnapshot({
            prev: prev?.kind === 'seq' ? prev : null,
            prefixMaxSeq: prefixMaxSeqBeforeSnapshot,
            snapshotMinSeq,
        });
        if (next !== prev) {
            this.commitSessionTailDiscontinuity(sessionId, next);
        }
    }

    private applySessions = (sessions: (Omit<Session, "presence"> & {
        presence?: "online" | number;
    })[], source: SessionPublicationSource = 'full') => {
        if (this.embedSessionScope) {
            if (!this.embedSessionScope.isCurrent()) return;
            const admitted = sessions.filter((session) => session.id === this.embedSessionScope?.scope.sessionId);
            for (const session of admitted) this.activeServerSessionIds.add(session.id);
            storage.getState().applySessions(admitted, source);
            return;
        }
        const activeServerId = this.getAppliedTransportTarget()?.serverId ?? '';
        const authorityBeforeBySessionId = new Map<string, string>();
        for (const incoming of sessions) {
            const current = storage.getState().sessions[incoming.id] ?? null;
            if (!current) continue;
            const previousHome = normalizeScopedServerId(current.serverId);
            const incomingHome = normalizeScopedServerId(incoming.serverId);
            if (previousHome && incomingHome && !areServerProfileIdentifiersEquivalent(previousHome, incomingHome)) {
                // The full carrier and transcript are keyed by bare id. A new exact
                // Home binding must retire the old body's cursors and repair markers
                // before publishing that carrier; same-Home refreshes retain history.
                this.resetSessionTranscriptState(incoming.id);
            }
            authorityBeforeBySessionId.set(
                incoming.id,
                externalSessionTranscriptAuthorityKey(
                    this.resolveTranscriptAuthority(current, readExternalSessionLinkFromSession(current)),
                ),
            );
        }

        // When multi-server mode is enabled, we use `activeServerSessionIds` as a conservative
        // guard to avoid cross-server message fetches after the initial session snapshot. Ensure
        // that any newly-applied sessions (via socket updates, create flows, etc.) are treated as
        // "known" on the active server too, otherwise message fetches can be incorrectly skipped.
        for (const session of sessions) {
            const sessionServerId = typeof session?.serverId === 'string' ? session.serverId.trim() : '';
            if (session?.id && (!sessionServerId || areServerProfileIdentifiersEquivalent(sessionServerId, activeServerId))) {
                this.activeServerSessionIds.add(session.id);
            }
        }
        storage.getState().applySessions(sessions, source);
        // Session hydration owns key readiness. Wake observed System Record
        // projections so they reopen their retained bytes from the newly current
        // Session context; this is deliberately not a record refetch.
        for (const incoming of sessions) {
            const recordAddress = normalizeSessionAddress(incoming.serverId, incoming.id);
            if (!recordAddress) continue;
            for (const repository of this.sessionSystemRecordRepositories.values()) {
                repository.notifyContentContextChanged(recordAddress);
            }
        }
        for (const incoming of sessions) {
            const previousAuthority = authorityBeforeBySessionId.get(incoming.id);
            const current = storage.getState().sessions[incoming.id] ?? null;
            if (!previousAuthority || !current) continue;
            const nextAuthority = externalSessionTranscriptAuthorityKey(
                this.resolveTranscriptAuthority(current, readExternalSessionLinkFromSession(current)),
            );
            if (
                nextAuthority !== previousAuthority
                && this.externalSessionTranscriptFenceAuthorityKeyBySessionId.get(incoming.id)
                    !== nextAuthority
            ) {
                this.externalSessionTranscriptFenceAuthorityKeyBySessionId.delete(incoming.id);
            }
            if (nextAuthority !== previousAuthority && this.messagesSync.has(incoming.id)) {
                this.getOrCreateMessagesSync(incoming.id).invalidateCoalesced();
            }
        }
    }

    public commitAckedOutboundUserMessage(params: AckedOutboundUserMessageCommitInput): void {
        const localId = params.localId || null;

        // A successful ACK may arrive after the server's authoritative whole-session deletion.
        // There is no carrier to normalize into, so retire the pending row here and stop — this is
        // the one path where a standalone removal is the ONLY writer.
        if (!storage.getState().sessions[params.sessionId]) {
            if (params.removePending !== false && localId) {
                storage.getState().removePendingMessage(params.sessionId, localId);
            }
            return;
        }

        const committed = normalizeRawMessage(params.ack.id, localId, params.createdAt, params.rawRecord, {
            seq: params.ack.seq,
        });
        if (committed) {
            // `applyMessages` retires the matching pending projection in the SAME store update, so
            // the transcript never publishes a frame carrying NEITHER row for this utterance. The
            // removal that used to run BEFORE this was a second writer whose only observable effect
            // was that empty frame — the send flicker, seen from the data side.
            this.commitAckedSessionMessage(params.sessionId, committed);
        } else if (localId) {
            // Nothing to apply, so the pending row has no twin arriving: retire it directly.
            storage.getState().removePendingMessage(params.sessionId, localId);
        }
    }

    public persistSessionTranscriptMessage = async (
        input: PersistSessionTranscriptMessageInput,
    ): Promise<void> => {
        const scope = getActiveServerAccountScope();
        if (!scope) {
            throw new Error('Voice transcript persistence requires an active server-account scope');
        }
        const activeCredentials = this.credentials;
        const activeEncryption = this.encryption;
        if (!activeCredentials) {
            throw new Error('Voice transcript persistence requires active account credentials');
        }
        const { isCapturedActiveServerCredentialAdmitted } = await import('@/sync/runtime/orchestration/connectionManager');
        const resolvedAuthority = await captureServerRequestAuthorityForServerAccountScope({
            scope,
            activeRequest: this.requestViaConfiguredSocket,
        });
        try {
        if (!isCapturedActiveServerCredentialAdmitted(resolvedAuthority.scope.serverId, resolvedAuthority.context.credentials, activeCredentials)) {
            throw new Error('Voice transcript persistence server-account credentials changed');
        }
        const authority: ServerAccountRequestAuthority = {
            ...resolvedAuthority,
            context: {
                ...resolvedAuthority.context,
                encryption: activeEncryption,
            },
        };
        const assertAuthorityCurrent = (): void => {
            if (!this.isServerAccountSessionAuthorityCurrent(authority)) {
                throw new Error('Voice transcript persistence server-account scope changed');
            }
        };
        assertAuthorityCurrent();

        let session = storage.getState().sessions[input.sessionId] ?? null;
        let readSessionEncryption = () => authority.context.encryption?.getSessionEncryption(input.sessionId) ?? null;
        let sessionEncryption = session?.encryptionMode === 'plain'
            ? null
            : readSessionEncryption();
        if (!session || (session.encryptionMode !== 'plain' && !sessionEncryption)) {
            const hydration = await this.ensureSessionVisibleForMessageRoute(
                input.sessionId,
                {
                    forceRefresh: true,
                    serverId: authority.scope.serverId,
                    authority,
                    onHydratedSessionReader: reader => { readSessionEncryption = reader; },
                },
            );
            assertAuthorityCurrent();
            if (hydration.kind !== 'available'
                && !(hydration.kind === 'missing' && hydration.cause === 'not_found')) {
                throwForFailedSessionRouteHydration(hydration);
            }
            if (
                hydration.kind !== 'available'
                || hydration.sessionId !== input.sessionId
            ) {
                throw new Error(`Session ${input.sessionId} not found`);
            }
            session = storage.getState().sessions[input.sessionId] ?? null;
            sessionEncryption = session?.encryptionMode === 'plain'
                ? null
                : readSessionEncryption();
        }
        if (!session) {
            throw new Error(`Session ${input.sessionId} not found`);
        }
        assertAuthorityCurrent();
        const sessionEncryptionMode = session.encryptionMode === 'plain' ? 'plain' : 'e2ee';
        const isTranscriptHistorySession = isVoiceTranscriptHistorySession({
            active: session.active,
            metadata: readSessionOwnerMetadataView(session),
        });
        let receivedAuthoritativeSessionNotFound = false;
        const persisted = await (async () => {
            try {
                return await persistSessionTranscriptMessageAtOwner({
                    request: async (path, init) => {
                        assertAuthorityCurrent();
                        const response = await authority.request(path, init);
                        const responseBody = response.status === 404
                            ? await response.clone().json().catch(() => null)
                            : null;
                        assertAuthorityCurrent();
                        // The current v2 write route uses this exact payload for a
                        // deleted or inaccessible session. Other 404 shapes may be
                        // a route/version failure and must leave local state alone.
                        receivedAuthoritativeSessionNotFound = response.status === 404
                            && looksLikeCurrentV2SessionNotFound404(responseBody);
                        return response;
                    },
                    sessionEncryptionMode,
                    ...(sessionEncryption
                        ? {
                            encryptRawRecord: async (rawRecord) => {
                                assertAuthorityCurrent();
                                const encrypted = await sessionEncryption.encryptRaw(rawRecord);
                                assertAuthorityCurrent();
                                return encrypted;
                            },
                        }
                        : {}),
                }, input);
            } catch (error) {
                assertAuthorityCurrent();
                if (receivedAuthoritativeSessionNotFound) {
                    this.retireLocalSession(input.sessionId, authority.scope.serverId, { accountScope: authority.scope });
                }
                throw error;
            }
        })();
        assertAuthorityCurrent();
        // A delete-session update may arrive while an earlier write response is
        // still in flight. The server-side whole-session deletion remains
        // authoritative: never recreate a local transcript bucket from a late
        // ACK for the deleted carrier (or any other deleted session).
        if (!storage.getState().sessions[input.sessionId]) {
            return;
        }
        this.commitAckedSessionMessage(input.sessionId, persisted.message, {
            advanceReadCursor: isTranscriptHistorySession,
        });
        } finally {
            await resolvedAuthority.release?.();
        }
    };

    private commitAckedSessionMessage(
        sessionId: string,
        committed: NormalizedMessage,
        options?: Readonly<{ advanceReadCursor?: boolean }>,
    ): void {
        this.applyMessages(sessionId, [committed]);
        const seq = committed.seq;
        if (typeof seq !== 'number' || !Number.isFinite(seq)) return;

        const prevMaterializedMaxSeq = this.sessionMaterializedMaxSeqById[sessionId] ?? 0;
        this.markSessionMaterializedMaxSeq(sessionId, seq);
        if (seq > prevMaterializedMaxSeq + 1 && storage.getState().sessionMessages[sessionId]?.isLoaded === true) {
            this.recoverSessionMessageGap(sessionId, { prevMaterializedMaxSeq, messageSeq: seq });
        }
        const currentSession = storage.getState().sessions[sessionId];
        if (currentSession) {
            this.applySessions([
                {
                    ...currentSession,
                    // Keep the acknowledged message's timestamp, not its later
                    // ACK-arrival time, without regressing a newer Session head.
                    updatedAt: Math.max(currentSession.updatedAt, committed.createdAt),
                    seq: Math.max(currentSession.seq ?? 0, seq),
                    ...(options?.advanceReadCursor === true
                        ? {
                            lastViewedSessionSeq: Math.max(
                                currentSession.lastViewedSessionSeq ?? 0,
                                seq,
                            ),
                        }
                        : {}),
                },
            ], 'projection');
        }
    }

    private readSessionMessagesRemoteSeqHint(sessionId: string): number {
        return Math.max(
            storage.getState().sessions[sessionId]?.seq ?? 0,
            readDeferredTranscriptDurableSeq(this.deferredTranscriptState, sessionId) ?? 0,
            readTranscriptGap(this.deferredTranscriptState, sessionId)?.throughSeq ?? 0,
        );
    }

    private readSessionMessagesCatchUpAfterSeq(sessionId: string): number {
        const materializedMaxSeq = this.sessionMaterializedMaxSeqById[sessionId] ?? 0;
        const gap = readTranscriptGap(this.deferredTranscriptState, sessionId);
        return gap ? Math.min(materializedMaxSeq, gap.afterSeq) : materializedMaxSeq;
    }

    private recoverSessionMessageGap(
        sessionId: string,
        info: Readonly<{ prevMaterializedMaxSeq: number; messageSeq: number | null }>,
    ): void {
        this.deferredTranscriptState = markTranscriptGap(this.deferredTranscriptState, sessionId, {
            afterSeq: info.prevMaterializedMaxSeq,
            throughSeq: info.messageSeq,
        });
        // Retain a later cycle when this observation races an already-running page.
        this.getOrCreateMessagesSync(sessionId).invalidate();
        this.repairStaleTranscriptIfNeeded(sessionId);
    }

    private markSessionMaterializedMaxSeq(sessionId: string, seq: number): void {
        if (!sessionId) return;
        if (typeof seq !== 'number' || !Number.isFinite(seq) || seq < 0) return;
        const prev = this.sessionMaterializedMaxSeqById[sessionId] ?? 0;
        if (seq <= prev) return;
        this.sessionMaterializedMaxSeqById = { ...this.sessionMaterializedMaxSeqById, [sessionId]: seq };
        this.sessionMaterializedMaxSeqDirty = true;
        this.scheduleSessionMaterializedMaxSeqFlush();
    }

    private markSessionKnownRemoteSeq(sessionId: string, seq: number): void {
        this.deferredTranscriptState = markDeferredTranscriptRemoteSeq(this.deferredTranscriptState, sessionId, seq);
    }

    private markSessionTranscriptDeferred(sessionId: string, marker: DeferredTranscriptMarker): void {
        this.deferredTranscriptState = markTranscriptDeferred(this.deferredTranscriptState, sessionId, marker);
    }

    private markSessionTranscriptStale(sessionId: string, marker: DeferredTranscriptMarker): void {
        this.deferredTranscriptState = markTranscriptStale(this.deferredTranscriptState, sessionId, marker);
    }

    private markSessionStateHydrationDeferred(sessionId: string): void {
        this.deferredSessionStateHydrationState = markSessionStateHydrationDeferred(
            this.deferredSessionStateHydrationState,
            sessionId,
        );
    }

    private shouldNotifyReadySeq(serverId: string, sessionId: string, seq: number | null | undefined): boolean {
        if (typeof seq !== 'number' || !Number.isFinite(seq)) return true;
        const normalizedSeq = Math.max(0, Math.trunc(seq));
        const addressKey = sessionAddressKey({ serverId, sessionId });
        const previousSeq = this.notifiedReadySeqByAddressKey[addressKey] ?? -1;
        if (normalizedSeq <= previousSeq) return false;
        this.notifiedReadySeqByAddressKey = {
            ...this.notifiedReadySeqByAddressKey,
            [addressKey]: normalizedSeq,
        };
        return true;
    }

    private notifyReadyProjectionAdvance(sessionId: string, seq: number, serverId: string | null): void {
        const address = normalizeSessionAddress(serverId, sessionId);
        if (!address || !this.shouldNotifyReadySeq(address.serverId, address.sessionId, seq)) return;
        voiceHooks.onReady(address, []);
    }

    private scheduleSessionMaterializedMaxSeqFlush(): void {
        if (this.sessionMaterializedMaxSeqFlushTimer) return;
        const scope = this.pendingSettingsScope;
        const generation = this.serverScopeGeneration;
        this.sessionMaterializedMaxSeqFlushTimer = setTimeout(() => {
            this.sessionMaterializedMaxSeqFlushTimer = null;
            if (
                this.serverScopeGeneration !== generation ||
                !areAccountSettingsScopesEqual(this.pendingSettingsScope, scope)
            ) {
                return;
            }
            this.flushSessionMaterializedMaxSeq();
        }, 2_000);
    }

    private flushSessionMaterializedMaxSeq(): void {
        this.flushSessionMaterializedMaxSeqForCurrentScopeNow();
    }

    private flushSessionMaterializedMaxSeqForCurrentScopeNow(): void {
        if (this.sessionMaterializedMaxSeqFlushTimer) {
            clearTimeout(this.sessionMaterializedMaxSeqFlushTimer);
            this.sessionMaterializedMaxSeqFlushTimer = null;
        }
        if (!this.sessionMaterializedMaxSeqDirty) return;
        this.sessionMaterializedMaxSeqDirty = false;
        if (!this.pendingSettingsScope) return;
        saveSessionMaterializedMaxSeqById(this.sessionMaterializedMaxSeqById, this.pendingSettingsScope);
    }
}

// Global singleton instance
export const sync = new Sync();

export type SyncEmbedSessionOptions = Readonly<{
    scope: Readonly<{ kind: 'embedSession'; sessionId: string }>;
    accountId: string;
    endpointUrl: string;
    /** From the admitted child grant; approval inventory is not required for Send. */
    approvalGranted: boolean;
    accountMode?: 'plain' | 'e2ee';
    sessionKey?: string | null;
    composerOptionsGrant?: ApiTokenGrantV1 | null;
    isCurrent: () => boolean;
    onCredentialRejected?: () => void;
}>;
export type SyncCreateOptions = SyncEmbedSessionOptions | Readonly<{ scope: Readonly<{ kind: 'account' }> }>;

export type SyncServerTarget = Readonly<{
    certificateEndpoint?: import('@/sync/runtime/homeClientCertificates/runtime').PreparedHomeCertificateEndpoint;
    onHomeAdmission?: import('@/sync/runtime/connectivity/homeAdmissionReadiness').HomeAdmissionReadObservation;
    readPreparedCredentials?: () => AuthCredentials;
    serverId: string;
    serverUrl: string;
    generation: number;
    runtimeOrigin?: string;
    carrier?: 'https' | 'iroh';
    homeCarrier?: HomeCarrier | null;
}>;

function isFocusedSyncServerTargetCurrent(target: SyncServerTarget): boolean {
    const current = getActiveServerSnapshot();
    return current.serverId === target.serverId
        && current.serverUrl === target.serverUrl
        && current.generation === target.generation;
}

function assertSyncServerTargetCurrent(target: SyncServerTarget | undefined): void {
    if (target && !isFocusedSyncServerTargetCurrent(target)) {
        throw new Error('Active Home changed while preparing its authenticated Sync runtime');
    }
}

function buildSyncSocketConfig(credentials: AuthCredentials, target?: SyncServerTarget) {
    const snapshot = target ?? getActiveServerSnapshot();
    const homeCarrier = target?.homeCarrier ?? getActiveServerHomeCarrier();
    const certificateEndpoint = target ? target.certificateEndpoint : getActiveServerCertificateEndpoint();
    return {
        endpoint: snapshot.serverUrl,
        token: credentials.token,
        credentials,
        serverId: snapshot.serverId,
        generation: snapshot.generation,
        ...(snapshot.runtimeOrigin ? { runtimeOrigin: snapshot.runtimeOrigin } : {}),
        ...(snapshot.carrier ? { carrier: snapshot.carrier } : {}),
        ...(certificateEndpoint ? { certificateEndpoint } : {}),
        ...(homeCarrier !== undefined ? { homeCarrier } : {}),
    };
}

//
// Init sequence
//

let isInitialized = false;
export async function syncCreate(credentials: AuthCredentials, target?: SyncServerTarget) {
    if (isInitialized) {
        console.warn('Sync already initialized: ignoring');
        return;
    }
    isInitialized = true;
    await syncInit(credentials, false, target);
}

/** Local restore phase: warm cache into the store, with no transport dependency. */
export function syncHydrateLocalState(credentials: AuthCredentials, target?: SyncServerTarget): void {
    sync.hydrateLocalState(credentials, target);
}

export async function syncRestore(credentials: AuthCredentials, target?: SyncServerTarget) {
    if (isInitialized) {
        console.warn('Sync already initialized: ignoring');
        return;
    }
    isInitialized = true;
    await syncInit(credentials, true, target);
}

export async function syncSwitchServer(credentials: AuthCredentials | null, target?: SyncServerTarget): Promise<void> {
    if (!credentials) {
        if (isInitialized) {
            sync.disconnectServer();
            isInitialized = false;
        }
        return;
    }

    if (!isInitialized) {
        await syncCreate(credentials, target);
        return;
    }

    await sync.switchServer(credentials, target);
}

let socketStateBoundToStore = false;

/**
 * The singleton socket has one store projection for the app's lifetime. Bind it before any
 * step of an init can fail: the connection owner's retry reaches the socket through
 * `switchServer`, which never returns here, and its connection must still reach the UI.
 */
function bindSocketStateToStoreOnce(): void {
    if (socketStateBoundToStore) return;
    socketStateBoundToStore = true;
    apiSocket.onStatusChange((status) => {
        storage.getState().setSocketStatus(status);
    });
    bindEndpointConnectivityStateToRealtimeStore({
        subscribe: apiSocket.onConnectionStateChange,
        onEndpointOnline: () => {
            queueMicrotask(() => {
                fireAndForget(sync.resumeSync('server-reachable'), { tag: 'Sync.resumeSync.server-reachable' });
            });
        },
    });
    bindSocketErrorToRealtimeStore(apiSocket.onError);
}

async function syncInit(credentials: AuthCredentials, restore: boolean, target?: SyncServerTarget) {
    bindSocketStateToStoreOnce();

    // Initialize sync engine
    const encryptionTarget = target ?? getActiveServerSnapshot();
    const preparedCredentials = target?.readPreparedCredentials?.() ?? credentials;
    const cancelCursorPrefetch = sync.prefetchInitialChangesCursor(preparedCredentials, target);
    try {
        const encryption = await resolveScopedAccountEncryption({
            serverId: encryptionTarget.serverId, serverUrl: encryptionTarget.serverUrl, credentials: preparedCredentials,
            onAdmission: target?.onHomeAdmission, seedSocketBootWitness: true,
        }).catch((error: unknown) => {
            // A locked device starts no Sync, but its shell must still reach Account
            // encryption settings, where this device reclassifies its keys.
            if (isAccountModeDowngradeUnverifiedError(error)) storage.getState().applyReady();
            throw error;
        });

        assertSyncServerTargetCurrent(target);

        // Initialize socket connection
        const installedCredentials = target?.readPreparedCredentials?.() ?? credentials;
        apiSocket.initialize(buildSyncSocketConfig(installedCredentials, target), encryption);

        // Initialize sessions engine
        if (restore) {
            await sync.restore(installedCredentials, encryption, target);
        } else {
            await sync.create(installedCredentials, encryption, target);
        }
    } catch (error) {
        cancelCursorPrefetch();
        throw error;
    }
}

registerSyncRuntime({
    sync, syncCreate, syncHydrateLocalState, syncRestore, syncSwitchServer,
    subscribeFocusedConnection: listener => apiSocket.onConnectionStateChange(listener),
    retireRefusedHomeRequests: () => apiSocket.invalidateRequests('transport-refused'),
    retainArtifactBodies: (ids, lifetime) => Sync.retainArtifactBodies(sync, ids, lifetime),
});
